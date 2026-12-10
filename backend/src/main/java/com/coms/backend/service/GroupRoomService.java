package com.coms.backend.service;

import com.coms.backend.domain.*;
import com.coms.backend.dto.GroupRoomDto.*;
import com.coms.backend.repository.*;
import com.coms.backend.security.SlidingWindowRateLimiter;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Notices and chat inside a study/club group. Only the leader and APPROVED members (USER rank or above) take part.
 *
 * <p>Chat changes (new message, delete, purge) are published in commit order: every writer locks its own member row,
 * then the group row, bumps {@code room_seq} and stamps the message with it. Readers poll {@code changed_seq > since},
 * so nothing is skipped by a slower transaction and a deletion arrives as a tombstone.
 * ponytail: one lock per group serialises its writers; shard or batch if one room gets very busy.
 */
@Service
@Transactional
public class GroupRoomService {
    static final int PAGE = 50;
    private static final int PINNED_MAX = 20;
    private final GroupNoticeRepository notices;
    private final GroupMessageRepository messages;
    private final GroupReadStateRepository reads;
    private final StudyGroupRepository groups;
    private final StudyAccessService access;
    private final MemberRepository members;
    private final NotificationService notifications;
    private final NotificationRepository notificationRows;
    private final Clock clock;
    private final SlidingWindowRateLimiter posts;
    private final SlidingWindowRateLimiter noticePosts;

    public GroupRoomService(GroupNoticeRepository notices, GroupMessageRepository messages, GroupReadStateRepository reads,
                            StudyGroupRepository groups, StudyAccessService access, MemberRepository members,
                            NotificationService notifications, NotificationRepository notificationRows, Clock clock) {
        this.notices = notices;
        this.messages = messages;
        this.reads = reads;
        this.groups = groups;
        this.access = access;
        this.members = members;
        this.notifications = notifications;
        this.notificationRows = notificationRows;
        this.clock = clock;
        this.posts = new SlidingWindowRateLimiter(20, Duration.ofMinutes(1), clock);
        this.noticePosts = new SlidingWindowRateLimiter(5, Duration.ofMinutes(10), clock);
    }

    @Transactional(readOnly = true)
    public NoticePage listNotices(Long groupId, Long before, Integer limit, String actorId) {
        access.requireRoomMember(groupId, actorId);
        int size = limit == null ? 20 : Math.max(1, Math.min(limit, 50));
        List<GroupNotice> pinned = before == null ? notices.findByGroupIdAndPinnedTrueOrderByIdDesc(groupId, PageRequest.of(0, PINNED_MAX)) : List.of();
        List<GroupNotice> rows = before == null
                ? notices.findByGroupIdAndPinnedFalseOrderByIdDesc(groupId, PageRequest.of(0, size + 1))
                : notices.findByGroupIdAndPinnedFalseAndIdLessThanOrderByIdDesc(groupId, before, PageRequest.of(0, size + 1));
        boolean hasMore = rows.size() > size;
        if (hasMore) rows = rows.subList(0, size);
        Map<Long, Member> authors = membersById(java.util.stream.Stream.concat(pinned.stream(), rows.stream()).map(GroupNotice::getAuthorMemberId).toList());
        return new NoticePage(pinned.stream().map(n -> noticeView(n, authors)).toList(), rows.stream().map(n -> noticeView(n, authors)).toList(), hasMore);
    }

    public NoticeView createNotice(Long groupId, NoticeWrite write, String actorId) {
        Member actor = lockActor(actorId);
        StudyGroup group = lockGroup(groupId);
        access.requireRoomMember(groupId, actorId);
        requireManager(groupId, actorId);
        GroupNotice row = new GroupNotice();
        row.setGroupId(groupId);
        row.setAuthorMemberId(actor.getId());
        row.setCreatedAt(LocalDateTime.now(clock));
        applyNotice(row, write); // bad input is a 400 before it can use up the posting allowance
        requirePinRoom(groupId, write.pinned(), true);
        if (!noticePosts.tryAcquire(String.valueOf(groupId))) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "공지를 너무 자주 올리고 있습니다. 잠시 후 다시 시도해 주세요.");
        notices.saveAndFlush(row);
        Set<String> recipients = approvedRoomStudentIds(groupId);
        notifications.notifyStudyMembersAt(recipients, actorId, noticeUrl(group, row.getId()), group.getName() + " 새 공지: " + row.getTitle());
        return noticeView(row, Map.of(actor.getId(), actor));
    }

    public NoticeView updateNotice(Long groupId, Long noticeId, NoticeWrite write, String actorId) {
        lockActor(actorId);
        lockGroup(groupId);
        access.requireRoomMember(groupId, actorId);
        requireManager(groupId, actorId);
        GroupNotice row = notice(groupId, noticeId);
        requirePinRoom(groupId, write != null && write.pinned(), !row.isPinned()); // counted before the edit, while the row is unchanged
        applyNotice(row, write);
        row.setUpdatedAt(LocalDateTime.now(clock));
        notices.saveAndFlush(row);
        return noticeView(row, membersById(List.of(row.getAuthorMemberId())));
    }

    public void deleteNotice(Long groupId, Long noticeId, String actorId) {
        lockActor(actorId);
        StudyGroup group = lockGroup(groupId);
        access.requireRoomMember(groupId, actorId);
        requireManager(groupId, actorId);
        GroupNotice row = notice(groupId, noticeId);
        notificationRows.deleteByTypeAndAcceptUrl(Notification.Type.STUDY_ACTIVITY, noticeUrl(group, row.getId()));
        notices.delete(row);
    }

    public MessagePage listMessages(Long groupId, Long since, Long before, Integer limit, String actorId) {
        Member me = access.requireRoomMember(groupId, actorId);
        int size = limit == null ? PAGE : Math.max(1, Math.min(limit, 100));
        List<GroupMessage> rows;
        Long cursor = null;
        if (since != null) {
            rows = messages.findByGroupIdAndChangedSeqGreaterThanOrderByChangedSeqAsc(groupId, since, PageRequest.of(0, size + 1));
        } else {
            // The cursor is read before the rows, so anything committed in between is simply delivered twice.
            if (before == null) cursor = groups.roomSeq(groupId);
            rows = new ArrayList<>(before != null
                    ? messages.findByGroupIdAndIdLessThanOrderByIdDesc(groupId, before, PageRequest.of(0, size + 1))
                    : messages.findByGroupIdOrderByIdDesc(groupId, PageRequest.of(0, size + 1)));
        }
        boolean hasMore = rows.size() > size;
        if (hasMore) rows = new ArrayList<>(rows.subList(0, size));
        if (since != null) cursor = rows.isEmpty() ? since : rows.get(rows.size() - 1).getChangedSeq();
        else Collections.reverse(rows);
        // Read position moves only up to what this response actually delivers.
        if (before == null && !rows.isEmpty()) {
            long lastId = rows.stream().mapToLong(GroupMessage::getId).max().orElse(0);
            lockActor(actorId); // two tabs of one member must not both create the row; purge holds the same lock
            reads.ensure(groupId, me.getId());
            reads.advance(groupId, me.getId(), lastId);
        }
        Map<Long, Member> authors = membersById(rows.stream().map(GroupMessage::getAuthorMemberId).filter(Objects::nonNull).toList());
        return new MessagePage(rows.stream().map(m -> messageView(m, authors)).toList(), cursor, hasMore);
    }

    public MessageView postMessage(Long groupId, MessageWrite write, String actorId) {
        String body = write == null || write.body() == null ? "" : write.body().replace("\r\n", "\n").strip();
        if (body.replaceAll("[\\s\\p{Z}\\p{Cf}]", "").isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "메시지를 입력해 주세요.");
        if (body.length() > 1000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "메시지는 1000자 이하로 입력해 주세요.");
        Member actor = lockActor(actorId);
        StudyGroup group = lockGroup(groupId);
        access.requireRoomMember(groupId, actorId);
        if (group.getStatus() == StudyGroup.Status.ENDED) throw new ResponseStatusException(HttpStatus.CONFLICT, "종료된 모임에서는 대화할 수 없습니다.");
        if (!posts.tryAcquire(actorId)) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "메시지를 너무 빨리 보내고 있습니다. 잠시 후 다시 시도해 주세요.");
        GroupMessage row = new GroupMessage();
        row.setGroupId(groupId);
        row.setAuthorMemberId(actor.getId());
        row.setBody(body);
        row.setChangedSeq(nextSeq(groupId));
        row.setCreatedAt(LocalDateTime.now(clock));
        messages.saveAndFlush(row);
        return messageView(row, Map.of(actor.getId(), actor));
    }

    public void deleteMessage(Long groupId, Long messageId, String actorId) {
        Member actor = lockActor(actorId);
        lockGroup(groupId);
        access.requireRoomMember(groupId, actorId);
        GroupMessage row = messages.findById(messageId).filter(m -> m.getGroupId().equals(groupId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "메시지를 찾을 수 없습니다."));
        if (!actor.getId().equals(row.getAuthorMemberId()) && !access.isManager(groupId, actorId))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "메시지를 삭제할 권한이 없습니다.");
        if (row.getDeletedAt() == null) tombstone(row, nextSeq(groupId));
    }

    /** Unread chat counts for the groups this member may read: one query for all of them. */
    @Transactional(readOnly = true)
    public Map<Long, Long> unreadCounts(Member member, Collection<Long> groupIds) {
        if (member == null || groupIds.isEmpty() || !member.getRole().isAtLeast(Member.Role.USER)) return Map.of();
        Map<Long, Long> counts = new HashMap<>();
        for (Object[] row : messages.unreadCounts(groupIds, member.getId())) counts.put((Long) row[0], (Long) row[1]);
        return counts;
    }

    /**
     * Account removal. Notices go (with their copies in other inboxes) and read marks go; chat messages become
     * tombstones, so no identity stays and the other members' open rooms drop the text too.
     * The caller holds this member's row lock; groups are then locked in id order.
     */
    public void deleteDataForMember(String studentId) {
        Long memberId = members.findByStudentId(studentId).map(Member::getId).orElse(null);
        if (memberId == null) return;
        List<GroupNotice> mine = notices.findByAuthorMemberId(memberId);
        for (GroupNotice notice : mine) {
            groups.findById(notice.getGroupId()).ifPresent(group ->
                    notificationRows.deleteByTypeAndAcceptUrl(Notification.Type.STUDY_ACTIVITY, noticeUrl(group, notice.getId())));
        }
        notices.deleteAll(mine);
        reads.deleteByMemberId(memberId);
        Map<Long, List<GroupMessage>> byGroup = messages.findByAuthorMemberId(memberId).stream()
                .collect(Collectors.groupingBy(GroupMessage::getGroupId, TreeMap::new, Collectors.toList()));
        for (Map.Entry<Long, List<GroupMessage>> entry : byGroup.entrySet()) {
            groups.findByIdForUpdate(entry.getKey()).orElseThrow();
            for (GroupMessage message : entry.getValue()) {
                if (message.getDeletedAt() == null) tombstone(message, nextSeq(entry.getKey()));
                message.setAuthorMemberId(null);
            }
        }
    }

    private void tombstone(GroupMessage row, long seq) {
        row.setBody("");
        row.setAuthorMemberId(null);
        row.setDeletedAt(LocalDateTime.now(clock));
        row.setChangedSeq(seq);
    }

    private long nextSeq(Long groupId) {
        groups.bumpRoomSeq(groupId);
        return groups.roomSeq(groupId);
    }

    private Member lockActor(String actorId) {
        return members.findWithLockByStudentId(actorId == null ? "" : actorId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."));
    }

    private StudyGroup lockGroup(Long groupId) {
        return groups.findByIdForUpdate(groupId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "모임을 찾을 수 없습니다."));
    }

    private void requireManager(Long groupId, String actorId) {
        if (!access.isManager(groupId, actorId)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "스터디 관리 권한이 없습니다.");
    }

    /** Same eligibility as reading the room: APPROVED rows whose account still has USER rank or above. */
    private Set<String> approvedRoomStudentIds(Long groupId) {
        List<String> approved = access.approvedMembers(groupId).stream().map(StudyGroupMember::getStudentId).toList();
        if (approved.isEmpty()) return Set.of();
        return members.findByStudentIdIn(approved).stream().filter(m -> m.getRole().isAtLeast(Member.Role.USER))
                .map(Member::getStudentId).collect(Collectors.toSet());
    }

    private static String noticeUrl(StudyGroup group, Long noticeId) {
        return (group.getKind() == StudyGroup.Kind.CLUB ? "/groups/" : "/study/groups/") + group.getId() + "?notice=" + noticeId;
    }

    private Map<Long, Member> membersById(Collection<Long> ids) {
        if (ids.isEmpty()) return Map.of();
        return members.findAllById(new HashSet<>(ids)).stream().collect(Collectors.toMap(Member::getId, m -> m));
    }

    private GroupNotice notice(Long groupId, Long noticeId) {
        return notices.findById(noticeId).filter(n -> n.getGroupId().equals(groupId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "공지를 찾을 수 없습니다."));
    }

    /** Under the group lock: a 21st pinned notice would drop out of both lists, so it is refused. */
    private void requirePinRoom(Long groupId, boolean pin, boolean newlyPinned) {
        if (pin && newlyPinned && notices.countByGroupIdAndPinnedTrue(groupId) >= PINNED_MAX)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "고정 공지는 " + PINNED_MAX + "개까지 둘 수 있습니다. 다른 공지의 고정을 먼저 풀어 주세요.");
    }

    private static void applyNotice(GroupNotice row, NoticeWrite write) {
        String title = write == null || write.title() == null ? "" : write.title().strip();
        String body = write == null || write.body() == null ? "" : write.body().strip();
        if (title.isEmpty() || body.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "제목과 내용을 입력해 주세요.");
        if (title.length() > 120 || body.length() > 5000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "입력한 내용이 너무 깁니다.");
        row.setTitle(title);
        row.setBody(body);
        row.setPinned(write.pinned());
    }

    private static NoticeView noticeView(GroupNotice n, Map<Long, Member> authors) {
        Member author = authors.get(n.getAuthorMemberId());
        return new NoticeView(n.getId(), n.getTitle(), n.getBody(), n.isPinned(), author == null ? null : author.getStudentId(),
                author == null ? "탈퇴한 회원" : author.getName(), n.getCreatedAt(), n.getUpdatedAt(), generationOf(author));
    }

    private static MessageView messageView(GroupMessage m, Map<Long, Member> authors) {
        boolean deleted = m.getDeletedAt() != null;
        Member author = deleted || m.getAuthorMemberId() == null ? null : authors.get(m.getAuthorMemberId());
        return new MessageView(m.getId(), author == null ? null : author.getStudentId(),
                deleted ? null : author == null ? "탈퇴한 회원" : author.getName(), deleted ? null : m.getBody(), deleted, m.getCreatedAt(),
                generationOf(author));
    }

    private static String generationOf(Member author) {
        return author == null ? null : CommunityDisplayNames.generationNumber(author.getGeneration(), author.getStudentId());
    }
}
