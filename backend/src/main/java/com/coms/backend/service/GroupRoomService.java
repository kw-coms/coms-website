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

/** Notices and chat inside a study/club group. Access reuses {@link StudyAccessService}. */
@Service
@Transactional
public class GroupRoomService {
    static final int PAGE = 50;
    private final GroupNoticeRepository notices;
    private final GroupMessageRepository messages;
    private final GroupReadStateRepository reads;
    private final StudyAccessService access;
    private final MemberRepository members;
    private final NotificationService notifications;
    private final Clock clock;
    private final SlidingWindowRateLimiter posts;

    public GroupRoomService(GroupNoticeRepository notices, GroupMessageRepository messages, GroupReadStateRepository reads,
                            StudyAccessService access, MemberRepository members, NotificationService notifications, Clock clock) {
        this.notices = notices;
        this.messages = messages;
        this.reads = reads;
        this.access = access;
        this.members = members;
        this.notifications = notifications;
        this.clock = clock;
        this.posts = new SlidingWindowRateLimiter(20, Duration.ofMinutes(1), clock);
    }

    @Transactional(readOnly = true)
    public List<NoticeView> listNotices(Long groupId, String actorId) {
        access.requireParticipant(groupId, actorId);
        List<GroupNotice> rows = notices.findByGroupIdOrderByPinnedDescIdDesc(groupId);
        Map<String, String> names = names(rows.stream().map(GroupNotice::getAuthorStudentId).filter(Objects::nonNull).toList());
        return rows.stream().map(n -> noticeView(n, names)).toList();
    }

    public NoticeView createNotice(Long groupId, NoticeWrite write, String actorId) {
        StudyGroup group = access.requireManager(groupId, actorId);
        GroupNotice row = new GroupNotice();
        row.setGroupId(groupId);
        row.setAuthorStudentId(actorId);
        row.setCreatedAt(LocalDateTime.now(clock));
        applyNotice(row, write);
        notices.saveAndFlush(row);
        Set<String> recipients = access.approvedMembers(groupId).stream().map(StudyGroupMember::getStudentId).collect(Collectors.toSet());
        notifications.notifyStudyMembers(recipients, actorId, groupId, group.getName() + " 새 공지: " + row.getTitle());
        return noticeView(row, names(List.of(actorId)));
    }

    public NoticeView updateNotice(Long groupId, Long noticeId, NoticeWrite write, String actorId) {
        access.requireManager(groupId, actorId);
        GroupNotice row = notice(groupId, noticeId);
        applyNotice(row, write);
        row.setUpdatedAt(LocalDateTime.now(clock));
        notices.saveAndFlush(row);
        return noticeView(row, names(row.getAuthorStudentId() == null ? List.of() : List.of(row.getAuthorStudentId())));
    }

    public void deleteNotice(Long groupId, Long noticeId, String actorId) {
        access.requireManager(groupId, actorId);
        notices.delete(notice(groupId, noticeId));
    }

    public MessagePage listMessages(Long groupId, Long after, Long before, Integer limit, LocalDateTime since, String actorId) {
        access.requireParticipant(groupId, actorId);
        int size = limit == null ? PAGE : Math.max(1, Math.min(limit, 100));
        List<GroupMessage> rows;
        if (after != null) {
            rows = messages.findByGroupIdAndIdGreaterThanOrderByIdAsc(groupId, after, PageRequest.of(0, size));
        } else {
            rows = new ArrayList<>(before != null
                    ? messages.findByGroupIdAndIdLessThanOrderByIdDesc(groupId, before, PageRequest.of(0, size))
                    : messages.findByGroupIdOrderByIdDesc(groupId, PageRequest.of(0, size)));
            Collections.reverse(rows);
        }
        if (before == null && !rows.isEmpty()) markRead(groupId, actorId, rows.get(rows.size() - 1).getId());
        Map<String, String> names = names(rows.stream().map(GroupMessage::getAuthorStudentId).distinct().toList());
        // ponytail: 5 s overlap so a delete committing during this request is still reported next poll
        LocalDateTime now = LocalDateTime.now(clock);
        List<Long> deleted = since == null ? List.of() : messages.findDeletedIdsSince(groupId, since);
        return new MessagePage(rows.stream().map(m -> messageView(m, names)).toList(), deleted, now.minusSeconds(5));
    }

    public MessageView postMessage(Long groupId, MessageWrite write, String actorId) {
        StudyGroup group = access.requireParticipant(groupId, actorId);
        if (group.getStatus() == StudyGroup.Status.ENDED) throw new ResponseStatusException(HttpStatus.CONFLICT, "종료된 모임에서는 대화할 수 없습니다.");
        String body = write == null || write.body() == null ? "" : write.body().replace("\r\n", "\n").strip();
        if (body.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "메시지를 입력해 주세요.");
        if (body.length() > 1000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "메시지는 1000자 이하로 입력해 주세요.");
        if (!posts.tryAcquire(actorId)) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "메시지를 너무 빨리 보내고 있습니다. 잠시 후 다시 시도해 주세요.");
        GroupMessage row = new GroupMessage();
        row.setGroupId(groupId);
        row.setAuthorStudentId(actorId);
        row.setBody(body);
        row.setCreatedAt(LocalDateTime.now(clock));
        messages.saveAndFlush(row);
        markRead(groupId, actorId, row.getId());
        return messageView(row, names(List.of(actorId)));
    }

    public void deleteMessage(Long groupId, Long messageId, String actorId) {
        access.requireParticipant(groupId, actorId);
        GroupMessage row = messages.findById(messageId).filter(m -> m.getGroupId().equals(groupId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "메시지를 찾을 수 없습니다."));
        if (!actorId.equals(row.getAuthorStudentId()) && !access.isManager(groupId, actorId))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "메시지를 삭제할 권한이 없습니다.");
        if (row.getDeletedAt() == null) row.setDeletedAt(LocalDateTime.now(clock));
    }

    @Transactional(readOnly = true)
    public long unread(Long groupId, String studentId) {
        long last = memberId(studentId).flatMap(id -> reads.findByGroupIdAndMemberId(groupId, id)).map(GroupReadState::getLastReadMessageId).orElse(0L);
        return messages.countUnread(groupId, studentId, last);
    }

    /** Same as community posts and comments: the member's chat, notices and read marks are deleted outright. */
    public void deleteDataForMember(String studentId) {
        messages.deleteByAuthorStudentId(studentId);
        memberId(studentId).ifPresent(reads::deleteByMemberId);
        notices.deleteAll(notices.findByAuthorStudentId(studentId));
    }

    private void markRead(Long groupId, String studentId, long lastId) {
        Long memberId = memberId(studentId).orElseThrow();
        GroupReadState state = reads.findByGroupIdAndMemberId(groupId, memberId).orElseGet(() -> {
            GroupReadState next = new GroupReadState();
            next.setGroupId(groupId);
            next.setMemberId(memberId);
            return next;
        });
        if (lastId > state.getLastReadMessageId()) {
            state.setLastReadMessageId(lastId);
            reads.save(state);
        }
    }

    private Optional<Long> memberId(String studentId) { return members.findByStudentId(studentId).map(Member::getId); }

    private GroupNotice notice(Long groupId, Long noticeId) {
        return notices.findById(noticeId).filter(n -> n.getGroupId().equals(groupId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "공지를 찾을 수 없습니다."));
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

    private Map<String, String> names(List<String> ids) {
        if (ids.isEmpty()) return Map.of();
        return members.findByStudentIdIn(ids).stream().collect(Collectors.toMap(Member::getStudentId, Member::getName));
    }

    private static NoticeView noticeView(GroupNotice n, Map<String, String> names) {
        String author = n.getAuthorStudentId();
        return new NoticeView(n.getId(), n.getTitle(), n.getBody(), n.isPinned(), author,
                author == null ? "탈퇴한 회원" : names.getOrDefault(author, "탈퇴한 회원"), n.getCreatedAt(), n.getUpdatedAt());
    }

    private static MessageView messageView(GroupMessage m, Map<String, String> names) {
        boolean deleted = m.getDeletedAt() != null;
        return new MessageView(m.getId(), m.getAuthorStudentId(), names.getOrDefault(m.getAuthorStudentId(), "탈퇴한 회원"),
                deleted ? null : m.getBody(), deleted, m.getCreatedAt());
    }
}
