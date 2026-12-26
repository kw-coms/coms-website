package com.coms.backend.service;

import com.coms.backend.domain.*;
import com.coms.backend.dto.StudyGroupDto.*;
import com.coms.backend.repository.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.*;
import java.util.stream.Collectors;

@Service
@Transactional
public class StudyGroupService {
    public static final int MAX_OPEN_GROUPS_PER_MEMBER = 5;
    public static final int CREATIONS_PER_HOUR = 10;
    /** Newest groups the list returns; the list is not paged, so this keeps one request bounded. */
    public static final int MAX_LISTED = 200;
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final Set<String> DAYS = Set.of("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN");
    private static final List<String> WEEK = List.of("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN");
    private static final List<String> WEEK_KO = List.of("월", "화", "수", "목", "금", "토", "일");
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Comparator<StudySession> NEXT_ROUND = Comparator.comparing(StudySession::getDate)
            .thenComparing(StudySession::getStartTime, Comparator.nullsLast(Comparator.naturalOrder())).thenComparing(StudySession::getRoundNo);
    private static final Set<String> BANDS = Set.of("MORNING", "AFTERNOON", "EVENING", "NIGHT");
    private final StudyGroupRepository groups;
    private final StudyGroupMemberRepository memberships;
    private final StudyInterestRepository interests;
    private final MemberRepository members;
    private final StudyAccessService access;
    private final PermissionService permissions;
    private final NotificationService notifications;
    private final GroupRoomService room;
    private final MeetingPollService polls;
    private final MemberGenerations generations;
    private final StudySessionRepository sessions;
    private final StudyHomeworkSubmissionRepository homework;
    private final Clock clock;

    public StudyGroupService(StudyGroupRepository groups, StudyGroupMemberRepository memberships,
                             StudyInterestRepository interests, MemberRepository members,
                             StudyAccessService access, PermissionService permissions,
                             NotificationService notifications, GroupRoomService room, MeetingPollService polls, MemberGenerations generations,
                             StudySessionRepository sessions, StudyHomeworkSubmissionRepository homework, Clock clock) {
        this.groups = groups;
        this.memberships = memberships;
        this.interests = interests;
        this.members = members;
        this.access = access;
        this.permissions = permissions;
        this.notifications = notifications;
        this.room = room;
        this.polls = polls;
        this.generations = generations;
        this.sessions = sessions;
        this.homework = homework;
        this.clock = clock;
    }

    /** The same rule as the room's own next meeting: over two hours after its start, or at the end of its day without one. */
    static boolean over(LocalDate date, String startTime, LocalDateTime now) {
        return (startTime == null ? date.plusDays(1).atStartOfDay() : date.atTime(LocalTime.parse(startTime)).plusHours(2)).isBefore(now);
    }

    @Transactional(readOnly = true)
    public List<Card> list(String actorId, String sort, StudyGroup.Kind kind) {
        Member actor = actorId == null ? null : members.findByStudentId(actorId).orElse(null);
        boolean signedIn = actor != null;
        Map<Long, StudyGroupMember.Status> mine = signedIn ? memberships.findByStudentId(actorId).stream()
                .collect(Collectors.toMap(StudyGroupMember::getGroupId, StudyGroupMember::getStatus)) : Map.of();
        Set<Long> joined = mine.entrySet().stream().filter(row -> row.getValue() == StudyGroupMember.Status.APPROVED).map(Map.Entry::getKey).collect(Collectors.toSet());
        boolean officer = signedIn && permissions.has(actor, Permission.ACTIVITY_WRITE);
        // Filtered in SQL: an anonymous visitor must not make the server read every row ever created.
        Collection<StudyGroup.Status> statuses = signedIn ? List.of(StudyGroup.Status.values())
                : List.of(StudyGroup.Status.RECRUITING, StudyGroup.Status.ACTIVE);
        List<StudyGroup> visible = groups.findListed(kind, statuses, officer, joined.isEmpty() ? List.of(-1L) : joined,
                LocalDate.now(clock.withZone(SEOUL)), PageRequest.of(0, MAX_LISTED));
        Map<String, String> names = names(visible.stream().map(StudyGroup::getLeaderStudentId).filter(Objects::nonNull).toList());
        Map<String, MemberGenerations.Person> leaders = generations.of(names.keySet());
        Map<Long, Long> unread = room.unreadCounts(actor, joined);
        Map<Long, Long> interestCounts = !signedIn || visible.isEmpty() ? Map.of() : counts(interests.countByGroupIds(visible.stream().map(StudyGroup::getId).toList()));
        Map<Long, Long> memberCounts = visible.isEmpty() ? Map.of() : counts(memberships.countByGroupIds(visible.stream().map(StudyGroup::getId).toList(), StudyGroupMember.Status.APPROVED));
        // Below USER the rooms are closed, so an approved row left behind gives nothing here either.
        boolean full = signedIn && actor.getRole().isAtLeast(Member.Role.USER);
        Set<Long> running = visible.stream().filter(g -> full && g.getStatus() != StudyGroup.Status.ENDED && joined.contains(g.getId())).map(StudyGroup::getId).collect(Collectors.toSet());
        LocalDateTime now = LocalDateTime.now(clock.withZone(SEOUL));
        Map<Long, StudySession> next = running.isEmpty() ? Map.of() : sessions.findByGroupIdInAndDateGreaterThanEqual(running, now.toLocalDate()).stream()
                .filter(round -> !over(round.getDate(), round.getStartTime(), now))
                .collect(Collectors.toMap(StudySession::getGroupId, round -> round, java.util.function.BinaryOperator.minBy(NEXT_ROUND)));
        Map<Long, Long> openHomework = running.isEmpty() ? Map.of() : counts(sessions.countOpenHomework(running, actorId));
        List<Long> ids = visible.stream().map(StudyGroup::getId).toList();
        Map<Long, List<CoLeader>> coLeaders = signedIn ? coLeaders(visible) : Map.of();
        // A CLUB card stays as it was.
        boolean reader = full && kind == StudyGroup.Kind.STUDY;
        Map<Long, Long> done = !reader || ids.isEmpty() ? Map.of() : counts(sessions.countDone(ids, now.toLocalDate()));
        Map<Long, Attendance> own = !reader || joined.isEmpty() ? Map.of() : sessions.countOwnAttendance(joined, actorId, now.toLocalDate(), LocalDateTime.now(clock)).stream()
                .collect(Collectors.toMap(StudySessionRepository.OwnAttendance::getGroupId, row -> new Attendance(row.getAttended(), row.getEligible())));
        List<Card> result = visible.stream().map(g -> {
            Long id = g.getId();
            boolean leader = full && actorId.equals(g.getLeaderStudentId());
            MyStatus status = leader ? MyStatus.LEADER : !full || mine.get(id) == null ? null : switch (mine.get(id)) {
                case APPROVED -> MyStatus.APPROVED;
                case PENDING -> MyStatus.PENDING;
                case REMOVED -> null;
            };
            StudySession round = next.get(id);
            return card(g, names, leaders, signedIn ? interestCounts.getOrDefault(id, 0L) : null, joined.contains(id) && full ? unread.getOrDefault(id, 0L) : null,
                    memberCounts.getOrDefault(id, 0L), status,
                    round == null ? null : new NextRound(round.getId(), round.getRoundNo(), round.getDate(), round.getStartTime(), round.getTopic(), round.getPlace()),
                    !running.contains(id) ? null : leader ? 0L : openHomework.getOrDefault(id, 0L),
                    full && mine.get(id) == StudyGroupMember.Status.REMOVED ? true : null,
                    coLeaders.getOrDefault(id, List.of()),
                    reader && (StudyAccessService.isPublished(g) || officer || joined.contains(id)) ? done.getOrDefault(id, 0L) : null,
                    reader && joined.contains(id) ? own.getOrDefault(id, new Attendance(0, 0)) : null,
                    full ? StudyGroupLookService.picture(g) : null);
        }).toList();
        if (!signedIn || !"interest".equals(sort)) return result;
        return result.stream().sorted(Comparator.comparingLong((Card c) -> c.interestCount() == null ? 0 : c.interestCount()).reversed().thenComparing(Card::id)).toList();
    }

    private boolean isFullMember(String studentId) {
        return studentId != null && members.findByStudentId(studentId).map(m -> m.getRole().isAtLeast(Member.Role.USER)).orElse(false);
    }

    /** Whether this account may see the group at all: a hidden one looks missing to outsiders. */
    @Transactional(readOnly = true)
    public StudyGroup requireVisible(Long id, String actorId) {
        StudyGroup group = access.requireGroup(id);
        StudyGroupMember membership = memberships.findByGroupIdAndStudentId(id, actorId).orElse(null);
        if (group.isHidden() && !access.isManager(id, actorId) && (membership == null || membership.getStatus() == StudyGroupMember.Status.REMOVED) && !permissions.has(access.requireMember(actorId), Permission.ACTIVITY_WRITE))
            throw notFound();
        return group;
    }

    @Transactional(readOnly = true)
    public View view(Long id, String actorId) {
        StudyGroup group = requireVisible(id, actorId);
        boolean manager = access.isManager(id, actorId);
        StudyGroupMember membership = memberships.findByGroupIdAndStudentId(id, actorId).orElse(null);
        StudyInterest own = interests.findByGroupIdAndStudentId(id, actorId).orElse(null);
        // The video-meeting link lets anyone who has it walk in, so only participants get it.
        boolean participant = access.isApprovedMember(id, actorId);
        InterestSummary summary = interestSummary(id, manager);
        // Student ids are for administration: managers and activity officers get them, everyone else
        // gets the leader's profile link and whether they are the leader themself.
        boolean leader = actorId != null && actorId.equals(group.getLeaderStudentId());
        boolean admin = manager || actorId != null && members.findByStudentId(actorId)
                .map(actor -> permissions.has(actor, Permission.ACTIVITY_WRITE)).orElse(false);
        List<Member> coLeaders = access.coLeadersOf(List.of(group)).getOrDefault(id, List.of());
        return new View(group.getId(), group.getName(), group.getDescription(), tags(group.getTopicTags()),
                admin || leader ? group.getLeaderStudentId() : null, group.getLeaderStudentId() == null ? "리더 없음" : name(group.getLeaderStudentId()),
                group.getTerm(), group.getSchedule(), group.getPlace(),
                group.getCapacity(), group.getStatus(), admin || Objects.equals(actorId, group.getCreatedBy()) ? group.getCreatedBy() : null,
                group.getCreatedAt(), group.getUpdatedAt(),
                summary.total(), summary, membership == null ? null : memberView(membership, name(actorId), generations.of(Set.of(actorId)).get(actorId)),
                own == null ? null : new InterestOwn(slots(own.getPreferredSlots()), own.getLevel()), manager, group.getVersion(),
                group.getKind(), access.isApprovedMember(id, actorId) ? room.unreadCounts(members.findByStudentId(actorId).orElse(null), List.of(id)).getOrDefault(id, 0L) : null,
                group.getJoinMode(), days(group.getScheduleDays()), group.getStartTime(), participant ? group.getOnlineUrl() : null, group.getLevel(),
                group.getRoadmapNodeId(), manager ? group.getInviteCode() : null, group.isHidden(),
                generations.of(group.getLeaderStudentId()), generations.profileId(group.getLeaderStudentId()), leader,
                group.getAudience(), group.getPreparation(), group.isMaterialsOpen(),
                coLeaders.stream().map(StudyGroupService::coLeader).toList(), coLeaders.stream().anyMatch(m -> m.getStudentId().equals(actorId)),
                group.getColor(), isFullMember(actorId) ? StudyGroupLookService.picture(group) : null);
    }

    public View create(Write write, String actorId, boolean direct) {
        // A CLUB opens straight into recruiting for any full member; a STUDY still goes through a proposal.
        boolean immediate = direct || write.kind() == StudyGroup.Kind.CLUB;
        String leaderId = direct && write.leaderStudentId() != null && !write.leaderStudentId().isBlank()
                ? write.leaderStudentId().trim() : actorId;
        if (direct && !leaderId.equals(actorId)) requireActivityWrite(access.requireMember(actorId));
        Member leaderAccount = lockLeaderAccount(leaderId);
        if (direct && leaderId.equals(actorId)) requireActivityWrite(leaderAccount);
        requireFullMember(leaderAccount);
        if (!direct) {
            // The account row is locked above, so two requests of one member cannot both pass the cap.
            if (groups.countByCreatedByAndStatusNot(actorId, StudyGroup.Status.ENDED) >= MAX_OPEN_GROUPS_PER_MEMBER)
                throw conflict("진행 중이거나 제안한 모임은 한 사람당 " + MAX_OPEN_GROUPS_PER_MEMBER + "개까지 만들 수 있습니다. 끝난 모임을 정리한 뒤 다시 만들어 주세요.");
            // Only groups that go public at once are rate limited; a proposal waits for an officer anyway.
            if (immediate && groups.countByCreatedByAndCreatedAtAfter(actorId, LocalDateTime.now(clock).minusHours(1)) >= CREATIONS_PER_HOUR)
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "모임을 너무 자주 만들고 있습니다. 잠시 뒤 다시 시도해 주세요.");
        }
        StudyGroup group = new StudyGroup();
        if (write.kind() != null) group.setKind(write.kind());
        applyWrite(group, write);
        group.setLeaderStudentId(leaderAccount.getStudentId());
        group.setCreatedBy(actorId);
        group.setStatus(immediate ? StudyGroup.Status.RECRUITING : StudyGroup.Status.PROPOSED);
        group = groups.saveAndFlush(group);
        StudyGroupMember leader = new StudyGroupMember();
        leader.setGroupId(group.getId());
        leader.setStudentId(leaderAccount.getStudentId());
        leader.setRole(StudyGroupMember.Role.LEADER);
        leader.setStatus(StudyGroupMember.Status.APPROVED);
        leader.setJoinedAt(LocalDateTime.now(clock));
        memberships.save(leader);
        if (group.getStatus() == StudyGroup.Status.PROPOSED) {
            // Everyone approve() lets through.
            Set<String> approvers = Set.copyOf(permissions.studentIdsWith(Permission.ACTIVITY_WRITE));
            notifications.notifyStudyMembers(approvers, actorId, group.getId(), leaderAccount.getName() + "님이 스터디를 제안했습니다: " + group.getName());
        }
        return view(group.getId(), actorId);
    }

    public View update(Long id, Write write, String actorId) {
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        access.requireManager(id, actorId);
        if (group.getStatus() == StudyGroup.Status.ENDED) throw conflict("종료된 스터디는 수정할 수 없습니다.");
        if (write.version() == null || write.version() != group.getVersion()) {
            throw conflict("스터디 정보가 변경되었습니다. 새로고침한 뒤 다시 수정해 주세요.");
        }
        applyWrite(group, write);
        if (group.getCapacity() != null && group.getCapacity() < memberships.countByGroupIdAndStatus(id, StudyGroupMember.Status.APPROVED))
            throw conflict("현재 승인된 인원보다 정원을 낮출 수 없습니다.");
        return view(groups.saveAndFlush(group).getId(), actorId);
    }

    public View approve(Long id, String actorId) {
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        requireActivityWrite(access.requireMember(actorId));
        if (group.getStatus() != StudyGroup.Status.PROPOSED) throw conflict("제안 상태의 스터디만 승인할 수 있습니다.");
        group.setStatus(StudyGroup.Status.RECRUITING);
        return view(groups.saveAndFlush(group).getId(), actorId);
    }

    public View activate(Long id, String actorId) {
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        access.requireManager(id, actorId);
        if (group.getStatus() != StudyGroup.Status.RECRUITING) throw conflict("모집 중인 스터디만 시작할 수 있습니다.");
        group.setStatus(StudyGroup.Status.ACTIVE);
        return view(groups.saveAndFlush(group).getId(), actorId);
    }

    public View end(Long id, String actorId) {
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        Member actor = access.requireMember(actorId);
        access.requireOwner(group, actor);
        if (group.getStatus() == StudyGroup.Status.ENDED) throw conflict("이미 종료된 스터디입니다.");
        group.setStatus(StudyGroup.Status.ENDED);
        return view(groups.saveAndFlush(group).getId(), actorId);
    }

    public View appointLeader(Long id, String newLeaderId, String actorId) {
        // An officer may bring anyone in as the leader; the leader hands the study to one of its members only. Both are refused
        // before the account is locked, so nobody can try out student ids here, and looked at again under the group's lock.
        boolean handover = !newLeaderId.equals(actorId) && !permissions.has(access.requireMember(actorId), Permission.ACTIVITY_WRITE);
        if (handover && !groups.existsByIdAndKindAndLeaderStudentId(id, StudyGroup.Kind.STUDY, actorId)) throw StudyAccessService.ownerOnly();
        if (handover && !memberships.existsByGroupIdAndStudentIdAndStatus(id, newLeaderId, StudyGroupMember.Status.APPROVED)) throw membersOnly();
        Member next = lockLeaderAccount(newLeaderId);
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        access.requireOwner(group, newLeaderId.equals(actorId) ? next : access.requireMember(actorId));
        requireFullMember(next);
        String previousLeaderId = group.getLeaderStudentId();
        if (group.getStatus() == StudyGroup.Status.ENDED && previousLeaderId != null) throw conflict("종료된 스터디입니다.");
        if (newLeaderId.equals(previousLeaderId)) return view(id, actorId);
        StudyGroupMember old = previousLeaderId == null ? null : memberships.findByGroupIdAndStudentId(id, previousLeaderId)
                .orElseThrow(() -> conflict("기존 리더 정보가 없습니다."));
        StudyGroupMember candidate = memberships.findByGroupIdAndStudentId(id, newLeaderId).orElse(null);
        if (handover && (candidate == null || candidate.getStatus() != StudyGroupMember.Status.APPROVED)) throw membersOnly();
        if (candidate == null) {
            checkCapacity(group);
            candidate = new StudyGroupMember();
            candidate.setGroupId(id);
            candidate.setStudentId(newLeaderId);
        } else if (candidate.getStatus() != StudyGroupMember.Status.APPROVED) {
            checkCapacity(group);
        }
        if (candidate.getStatus() != StudyGroupMember.Status.APPROVED) candidate.setJoinedAt(LocalDateTime.now(clock));
        candidate.setStatus(StudyGroupMember.Status.APPROVED);
        candidate.setRole(StudyGroupMember.Role.LEADER);
        if (old != null) old.setRole(StudyGroupMember.Role.MEMBER);
        memberships.save(candidate);
        group.setLeaderStudentId(newLeaderId);
        groups.saveAndFlush(group);
        return view(id, actorId);
    }

    public MemberView join(Long id, String actorId, String invite) {
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        Member actor = access.requireMember(actorId);
        requireFullMember(actor);
        if (group.isHidden() || (group.getStatus() != StudyGroup.Status.RECRUITING && group.getStatus() != StudyGroup.Status.ACTIVE))
            throw conflict("현재 가입 신청을 받지 않습니다.");
        StudyGroupMember existing = memberships.findByGroupIdAndStudentId(id, actorId).orElse(null);
        if (existing != null && existing.getStatus() == StudyGroupMember.Status.REMOVED)
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "리더가 제거한 멤버는 리더가 복원하기 전까지 다시 가입할 수 없습니다.");
        if (existing != null) throw conflict("이미 가입하거나 신청한 스터디입니다.");
        if (group.getJoinMode() == StudyGroup.JoinMode.INVITE && !inviteMatches(group.getInviteCode(), invite))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "초대 코드가 올바르지 않습니다.");
        boolean immediate = group.getJoinMode() != StudyGroup.JoinMode.APPROVAL;
        if (immediate) checkCapacity(group);
        StudyGroupMember row = new StudyGroupMember();
        row.setGroupId(id);
        row.setStudentId(actorId);
        row.setJoinedAt(LocalDateTime.now(clock));
        if (immediate) row.setStatus(StudyGroupMember.Status.APPROVED);
        memberships.saveAndFlush(row);
        Set<String> told = access.runnersToTell(id);
        // An application needs an answer: with nobody left who runs the group, the officers who may give it are told.
        if (told.isEmpty() && !immediate) told = Set.copyOf(permissions.studentIdsWith(Permission.ACTIVITY_WRITE));
        notifications.notifyStudyMembers(told, actorId, id, actor.getName() + (immediate ? "님이 참여했습니다." : "님이 가입을 신청했습니다."));
        return memberView(row, actor.getName(), generations.of(Set.of(actorId)).get(actorId));
    }

    public View setHidden(Long id, boolean hidden, String actorId) {
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        requireActivityWrite(access.requireMember(actorId));
        group.setHidden(hidden);
        return view(groups.saveAndFlush(group).getId(), actorId);
    }

    /** Also for an ended study, whose files are what later members look for. */
    public View setMaterialsOpen(Long id, boolean open, String actorId) {
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        access.requireStudy(id);
        access.requireOwner(group, access.requireMember(actorId));
        if (group.getStatus() == StudyGroup.Status.PROPOSED) throw conflict("승인된 뒤에 자료를 공개할 수 있습니다.");
        group.setMaterialsOpen(open);
        return view(groups.saveAndFlush(group).getId(), actorId);
    }

    /** Appoints or dismisses a co-leader. What one may do is decided in StudyAccessService.runs. */
    public MemberView setCoLeader(Long id, String studentId, boolean coLeader, String actorId) {
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        access.requireStudy(id);
        access.requireOwner(group, access.requireMember(actorId));
        if (group.getStatus() == StudyGroup.Status.ENDED) throw conflict("종료된 스터디입니다.");
        StudyGroupMember row = memberships.findByGroupIdAndStudentId(id, studentId).orElseThrow(() -> notFound());
        if (studentId.equals(group.getLeaderStudentId())) throw conflict("스터디장은 공동 스터디장이 될 수 없습니다.");
        if (row.getStatus() != StudyGroupMember.Status.APPROVED) throw conflict("승인된 스터디 멤버만 공동 스터디장이 될 수 있습니다.");
        if (coLeader) requireFullMember(access.requireMember(studentId));
        boolean appointed = coLeader && row.getRole() != StudyGroupMember.Role.CO_LEADER;
        row.setRole(coLeader ? StudyGroupMember.Role.CO_LEADER : StudyGroupMember.Role.MEMBER);
        if (appointed) notifications.notifyStudy(studentId, actorId, id, group.getName() + "의 공동 스터디장이 되었습니다.");
        return memberView(memberships.saveAndFlush(row), name(studentId), generations.of(Set.of(studentId)).get(studentId));
    }

    public View rotateInviteCode(Long id, String actorId) {
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        access.requireManager(id, actorId);
        group.setInviteCode(newInviteCode());
        return view(groups.saveAndFlush(group).getId(), actorId);
    }

    public void leave(Long id, String actorId) {
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        if (actorId.equals(group.getLeaderStudentId())) throw conflict("리더를 교체한 뒤 탈퇴할 수 있습니다.");
        StudyGroupMember row = memberships.findByGroupIdAndStudentId(id, actorId).orElseThrow(() -> notFound());
        if (row.getStatus() == StudyGroupMember.Status.REMOVED) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "리더가 제거한 멤버입니다.");
        memberships.delete(row);
        polls.dropAnswersInGroup(id, actorId);
    }

    @Transactional(readOnly = true)
    public List<MemberView> memberList(Long id, String actorId) {
        boolean manager = access.isManager(id, actorId);
        if (!manager) access.requireParticipant(id, actorId);
        List<StudyGroupMember> rows = memberships.findByGroupIdOrderByJoinedAtAscIdAsc(id).stream()
                .filter(row -> manager || row.getStatus() == StudyGroupMember.Status.APPROVED).toList();
        Map<String, String> names = names(rows.stream().map(StudyGroupMember::getStudentId).toList());
        Map<String, MemberGenerations.Person> gens = generations.of(names.keySet());
        // Members see each other by name and profile link; the manager needs the ids to approve or remove.
        return rows.stream().map(row -> memberView(row, names.get(row.getStudentId()), gens.get(row.getStudentId()),
                manager || row.getStudentId().equals(actorId))).toList();
    }

    /** Who took part, for every full member: approved members only, the leader and the co-leaders first. No student id, no attendance. */
    @Transactional(readOnly = true)
    public List<Participant> participants(Long id, String actorId) {
        access.requireStudyReader(id, actorId);
        List<StudyGroupMember> rows = access.approvedMembers(id).stream()
                .sorted(Comparator.comparing(StudyGroupMember::getRole).thenComparing(StudyGroupMember::getJoinedAt).thenComparing(StudyGroupMember::getId)).toList();
        Map<String, MemberGenerations.Person> people = generations.of(rows.stream().map(StudyGroupMember::getStudentId).toList());
        return rows.stream().filter(row -> people.containsKey(row.getStudentId())).map(row -> {
            MemberGenerations.Person person = people.get(row.getStudentId());
            return new Participant(person.name(), row.getRole(), person.profileId(), person.generation());
        }).toList();
    }

    /** For the officers' picker: members by name or student id, at most twenty. Only officers may look members up here. */
    @Transactional(readOnly = true)
    public List<MemberCandidate> memberCandidates(Long id, String query, String actorId) {
        requireActivityWrite(access.requireMember(actorId));
        access.requireGroup(id);
        String term = query.trim();
        if (term.length() < 2) return List.of();
        List<Member> found = members.findTop20ByNameContainingIgnoreCaseOrStudentIdContainingIgnoreCaseOrderByNameAsc(term, term);
        Map<String, MemberGenerations.Person> people = generations.of(found.stream().map(Member::getStudentId).toList());
        return found.stream().map(member -> new MemberCandidate(member.getStudentId(), member.getName(),
                MemberGenerations.gen(people, member.getStudentId()), member.getRole().isAtLeast(Member.Role.USER))).toList();
    }

    /**
     * An officer puts a full member in without an application; an application or an earlier removal is settled by it.
     * An ended study takes members too, so that a past one can show who took part.
     */
    public MemberView addMember(Long id, String studentId, String actorId) {
        // Before the student id is looked at.
        requireActivityWrite(access.requireMember(actorId));
        // The account first, then the group, as in appointLeader: a withdrawal at the same moment cannot leave a member without an account.
        Member member = members.findWithLockByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "회원을 찾을 수 없습니다."));
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        if (group.getStatus() == StudyGroup.Status.PROPOSED) throw conflict("제안을 승인한 뒤에 멤버를 넣을 수 있습니다.");
        if (!member.getRole().isAtLeast(Member.Role.USER)) throw conflict("정회원만 멤버로 넣을 수 있습니다.");
        StudyGroupMember row = memberships.findByGroupIdAndStudentId(id, studentId).orElseGet(StudyGroupMember::new);
        if (row.getStatus() == StudyGroupMember.Status.APPROVED) throw conflict("이미 멤버입니다.");
        checkCapacity(group);
        row.setGroupId(id);
        row.setStudentId(studentId);
        row.setStatus(StudyGroupMember.Status.APPROVED);
        row.setJoinedAt(LocalDateTime.now(clock));
        memberships.saveAndFlush(row);
        notifications.notifyStudy(studentId, actorId, id, group.getName() + "의 멤버로 추가되었습니다.");
        // Whoever runs the group always learns of it, also when officers put themselves in: a member reads the group's room.
        notifications.notifyStudyMembers(access.runnersToTell(id), actorId, id,
                member.getName() + "님이 멤버로 추가되었습니다.");
        return memberView(row, member.getName(), generations.of(Set.of(studentId)).get(studentId));
    }

    public MemberView decideMember(Long id, String studentId, boolean approved, String actorId) {
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        access.requireManager(id, actorId);
        if (group.getStatus() == StudyGroup.Status.ENDED) throw conflict("종료된 스터디입니다.");
        StudyGroupMember row = memberships.findByGroupIdAndStudentId(id, studentId).orElseThrow(() -> notFound());
        if (row.getRole() == StudyGroupMember.Role.LEADER) throw conflict("리더의 가입 상태는 변경할 수 없습니다.");
        if (row.getStatus() != StudyGroupMember.Status.PENDING) throw conflict("대기 중인 신청만 처리할 수 있습니다.");
        if (!approved) {
            memberships.delete(row);
            notifications.notifyStudy(studentId, actorId, id, "스터디 가입 신청 결과를 확인해 주세요.");
            return null;
        }
        requireFullMember(access.requireMember(studentId));
        checkCapacity(group);
        row.setStatus(StudyGroupMember.Status.APPROVED);
        row.setJoinedAt(LocalDateTime.now(clock));
        notifications.notifyStudy(studentId, actorId, id, "스터디 가입 신청이 승인되었습니다.");
        return memberView(memberships.save(row), name(studentId), generations.of(Set.of(studentId)).get(studentId));
    }

    public void removeMember(Long id, String studentId, String actorId) {
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        access.requireManager(id, actorId);
        if (studentId.equals(group.getLeaderStudentId())) throw conflict("리더를 교체한 뒤 제거할 수 있습니다.");
        StudyGroupMember row = memberships.findByGroupIdAndStudentId(id, studentId).orElse(null);
        if (row == null || row.getStatus() == StudyGroupMember.Status.REMOVED) return;
        if (row.getStatus() == StudyGroupMember.Status.PENDING) {
            memberships.delete(row);
            return;
        }
        // Taking the role away by removing the member is still taking the role away.
        if (row.getRole() == StudyGroupMember.Role.CO_LEADER) access.requireOwner(group, access.requireMember(actorId));
        row.setRole(StudyGroupMember.Role.MEMBER);
        // The row stays as REMOVED so an open group or a still-valid link cannot take the member straight back.
        row.setStatus(StudyGroupMember.Status.REMOVED);
        memberships.save(row);
        if (group.getInviteCode() != null) group.setInviteCode(newInviteCode());
        polls.dropAnswersInGroup(id, studentId);
    }

    /** The leader (or an officer who manages the group) lets a removed member back in. */
    public MemberView restoreMember(Long id, String studentId, String actorId) {
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        access.requireManager(id, actorId);
        if (group.getStatus() == StudyGroup.Status.ENDED) throw conflict("종료된 스터디입니다.");
        StudyGroupMember row = memberships.findByGroupIdAndStudentId(id, studentId).orElseThrow(() -> notFound());
        if (row.getStatus() != StudyGroupMember.Status.REMOVED) throw conflict("제거된 멤버만 복원할 수 있습니다.");
        requireFullMember(access.requireMember(studentId));
        checkCapacity(group);
        row.setStatus(StudyGroupMember.Status.APPROVED);
        row.setJoinedAt(LocalDateTime.now(clock));
        notifications.notifyStudy(studentId, actorId, id, "스터디 멤버로 복원되었습니다.");
        return memberView(memberships.save(row), name(studentId), generations.of(Set.of(studentId)).get(studentId));
    }

    @Transactional(readOnly = true)
    public InterestSummary interest(Long id, String actorId) {
        access.requireStudy(id);
        return interestSummary(id, access.isManager(id, actorId));
    }

    public InterestOwn setInterest(Long id, InterestWrite write, String actorId) {
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        if (group.getKind() != StudyGroup.Kind.STUDY) throw notFound();
        access.requireMember(actorId);
        if (group.getStatus() != StudyGroup.Status.PROPOSED && group.getStatus() != StudyGroup.Status.RECRUITING)
            throw conflict("관심 조사가 마감되었습니다.");
        if (write == null) throw badRequest("관심 정보를 입력해 주세요.");
        List<String> requested = write.slots() == null ? List.of() : write.slots();
        if (requested.size() > 28) throw badRequest("선호 시간은 28개 이하로 선택해 주세요.");
        LinkedHashSet<String> unique = new LinkedHashSet<>();
        for (String slot : requested) {
            if (slot == null) throw badRequest("선호 시간 형식이 올바르지 않습니다.");
            String[] parts = slot.split("_", -1);
            if (parts.length != 2 || !DAYS.contains(parts[0]) || !BANDS.contains(parts[1]))
                throw badRequest("선호 시간 형식이 올바르지 않습니다.");
            unique.add(slot);
        }
        StudyInterest row = interests.findByGroupIdAndStudentId(id, actorId).orElseGet(() -> {
            StudyInterest next = new StudyInterest();
            next.setGroupId(id);
            next.setStudentId(actorId);
            return next;
        });
        row.setPreferredSlots(String.join(",", unique));
        row.setLevel(write.level());
        interests.save(row);
        return new InterestOwn(List.copyOf(unique), write.level());
    }

    public void clearInterest(Long id, String actorId) {
        StudyGroup group = groups.findByIdForUpdate(id).orElseThrow(() -> notFound());
        if (group.getKind() != StudyGroup.Kind.STUDY) throw notFound();
        access.requireMember(actorId);
        if (group.getStatus() != StudyGroup.Status.PROPOSED && group.getStatus() != StudyGroup.Status.RECRUITING)
            throw conflict("관심 조사가 마감되었습니다.");
        interests.deleteByGroupIdAndStudentId(id, actorId);
    }

    /** Erase account-linked participation while retaining the group's historical record. */
    public void deleteDataForMember(String studentId) {
        if (studentId == null || studentId.isBlank()) return;
        List<StudyGroup> affected = groups.findAccountGroupsForUpdate(studentId);
        interests.deleteByStudentId(studentId);
        homework.deleteByStudentId(studentId);
        room.deleteDataForMember(studentId);
        memberships.deleteByStudentId(studentId);
        for (StudyGroup group : affected) {
            if (studentId.equals(group.getLeaderStudentId())) {
                group.setLeaderStudentId(null);
                group.setStatus(StudyGroup.Status.ENDED);
            }
            if (studentId.equals(group.getCreatedBy())) group.setCreatedBy("removed");
        }
    }

    private Member lockLeaderAccount(String studentId) {
        return members.findWithLockByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "리더로 지정할 회원을 찾을 수 없습니다."));
    }

    private InterestSummary interestSummary(Long id, boolean manager) {
        List<StudyInterest> rows = interests.findByGroupId(id);
        Map<String, Long> slotCounts = rows.stream().flatMap(row -> slots(row.getPreferredSlots()).stream())
                .collect(Collectors.groupingBy(String::valueOf, TreeMap::new, Collectors.counting()));
        Map<String, Long> levelCounts = rows.stream().map(StudyInterest::getLevel).filter(Objects::nonNull)
                .collect(Collectors.groupingBy(Enum::name, TreeMap::new, Collectors.counting()));
        List<InterestName> names = null;
        if (manager) {
            Map<String, String> display = names(rows.stream().map(StudyInterest::getStudentId).toList());
            Map<String, MemberGenerations.Person> gens = generations.of(display.keySet());
            names = rows.stream().map(row -> new InterestName(MemberGenerations.pid(gens, row.getStudentId()), display.get(row.getStudentId()), MemberGenerations.gen(gens, row.getStudentId()))).toList();
        }
        return new InterestSummary(rows.size(), slotCounts, levelCounts, names);
    }

    private Card card(StudyGroup group, Map<String, String> leaderNames, Map<String, MemberGenerations.Person> leaders, Long interestCount, Long unread,
                      long memberCount, MyStatus myStatus, NextRound nextRound, Long openHomeworkCount, Boolean removed,
                      List<CoLeader> coLeaders, Long roundsDone, Attendance myAttendance, Picture picture) {
        String leaderId = group.getLeaderStudentId();
        String leaderName = leaderId == null ? "리더 없음" : leaderNames.getOrDefault(leaderId, "탈퇴한 회원");
        return new Card(group.getId(), group.getName(), tags(group.getTopicTags()), group.getSchedule(),
                leaderName, group.getStatus(), interestCount,
                group.getKind(), unread, group.getJoinMode(), group.getLevel(), group.isHidden(),
                // identity of the leader only for signed-in viewers: guests got the leader's name and nothing more on main
                interestCount != null ? MemberGenerations.pid(leaders, leaderId) : null, interestCount != null ? MemberGenerations.gen(leaders, leaderId) : null,
                group.getCapacity(), memberCount, myStatus, nextRound, openHomeworkCount, removed,
                group.getTerm(), coLeaders, roundsDone, myAttendance, group.getColor(), picture);
    }

    private Map<Long, List<CoLeader>> coLeaders(Collection<StudyGroup> of) {
        return access.coLeadersOf(of).entrySet().stream().collect(Collectors.toMap(Map.Entry::getKey, row -> row.getValue().stream()
                .map(StudyGroupService::coLeader).toList()));
    }

    private static CoLeader coLeader(Member m) {
        return new CoLeader(m.getName(), m.getProfileId(), CommunityDisplayNames.generationNumber(m.getGeneration(), m.getStudentId()));
    }

    private static Map<Long, Long> counts(List<StudyInterestRepository.GroupCount> rows) {
        return rows.stream().collect(Collectors.toMap(StudyInterestRepository.GroupCount::getGroupId, StudyInterestRepository.GroupCount::getCount));
    }

    private void applyWrite(StudyGroup group, Write write) {
        if (write == null) throw badRequest("스터디 정보를 입력해 주세요.");
        group.setName(text(write.name(), 120, true));
        group.setDescription(text(write.description(), 5000, false));
        List<String> tags = write.topicTags() == null ? List.of() : write.topicTags();
        if (tags.size() > 10) throw badRequest("주제 태그는 10개 이하로 입력해 주세요.");
        LinkedHashSet<String> unique = new LinkedHashSet<>();
        for (String tag : tags) {
            String normalized = text(tag, 40, true);
            if (normalized.contains(",")) throw badRequest("주제 태그에 쉼표를 사용할 수 없습니다.");
            unique.add(normalized);
        }
        String tagText = String.join(",", unique);
        if (tagText.length() > 500) throw badRequest("주제 태그가 너무 깁니다.");
        group.setTopicTags(tagText);
        String term = write.term() == null || write.term().isBlank()
                ? ClubActivityTimelineStatus.term(LocalDate.now(clock.withZone(SEOUL))) : text(write.term(), 40, true);
        if (!term.matches("[0-9]{4} (1학기|여름방학|2학기|겨울방학)")) throw badRequest("학기가 올바르지 않습니다.");
        group.setTerm(term);
        group.setSchedule(text(write.schedule(), 200, false));
        group.setPlace(text(write.place(), 200, false));
        if (write.capacity() != null && write.capacity() < 1) throw badRequest("정원은 1명 이상이어야 합니다.");
        group.setCapacity(write.capacity());
        applyCustom(group, write);
    }

    /** Opening options. A null field keeps the stored value, so older clients that never send them change nothing. */
    private void applyCustom(StudyGroup group, Write write) {
        if (write.joinMode() != null) {
            boolean wasInvite = group.getJoinMode() == StudyGroup.JoinMode.INVITE;
            group.setJoinMode(write.joinMode());
            // A link belongs to one stretch of invite mode: leaving the mode drops it, coming back makes a new one.
            if (write.joinMode() != StudyGroup.JoinMode.INVITE) group.setInviteCode(null);
            else if (!wasInvite || group.getInviteCode() == null) group.setInviteCode(newInviteCode());
        }
        if (write.scheduleDays() != null) {
            if (write.scheduleDays().size() > 7) throw badRequest("요일이 올바르지 않습니다.");
            Set<String> picked = new HashSet<>();
            for (String day : write.scheduleDays()) {
                if (day == null || !DAYS.contains(day)) throw badRequest("요일이 올바르지 않습니다.");
                picked.add(day);
            }
            group.setScheduleDays(picked.isEmpty() ? null : WEEK.stream().filter(picked::contains).collect(Collectors.joining(",")));
        }
        if (write.startTime() != null) {
            String time = write.startTime().trim();
            if (!time.isEmpty() && !time.matches("([01][0-9]|2[0-3]):[0-5][0-9]")) throw badRequest("시작 시각은 HH:mm 형식이어야 합니다.");
            group.setStartTime(time.isEmpty() ? null : time);
        }
        if (write.onlineUrl() != null) group.setOnlineUrl(httpsUrl(write.onlineUrl().trim(), 300, "온라인 주소는 https:// 로 시작하는 주소여야 합니다."));
        if (write.level() != null) {
            String level = write.level().trim();
            try { group.setLevel(level.isEmpty() || "NONE".equals(level) ? null : StudyInterest.Level.valueOf(level)); }
            catch (IllegalArgumentException e) { throw badRequest("수준이 올바르지 않습니다."); }
        }
        if (write.roadmapNodeId() != null) {
            String node = write.roadmapNodeId().trim();
            if (!node.isEmpty() && group.getKind() != StudyGroup.Kind.STUDY) throw badRequest("스터디 지도는 스터디에만 연결할 수 있습니다.");
            if (!node.isEmpty()) StudyCourseProgressService.requireCourse(node);
            group.setRoadmapNodeId(node.isEmpty() ? null : node);
        }
        if (write.audience() != null) group.setAudience(studyText(group, write.audience(), 500));
        if (write.preparation() != null) group.setPreparation(studyText(group, write.preparation(), 1000));
        if (group.getSchedule() == null && group.getScheduleDays() != null) {
            String when = days(group.getScheduleDays()).stream().map(d -> WEEK_KO.get(WEEK.indexOf(d))).collect(Collectors.joining("·"));
            group.setSchedule("매주 " + when + (group.getStartTime() == null ? "" : " " + group.getStartTime()));
        }
    }

    /** Null for a blank value; anything but a plain https address without credentials is a 400 with the given message. */
    static String httpsUrl(String value, int max, String message) {
        if (value.isEmpty()) return null;
        try {
            URI uri = new URI(value);
            if (value.length() > max || value.chars().anyMatch(Character::isWhitespace) || !"https".equalsIgnoreCase(uri.getScheme())
                    || uri.getHost() == null || uri.getUserInfo() != null) throw badRequest(message);
        } catch (URISyntaxException e) {
            throw badRequest(message);
        }
        return value;
    }

    private static String newInviteCode() {
        byte[] bytes = new byte[24];
        RANDOM.nextBytes(bytes);
        return java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static boolean inviteMatches(String stored, String given) {
        if (stored == null || given == null) return false;
        return MessageDigest.isEqual(stored.getBytes(StandardCharsets.UTF_8), given.getBytes(StandardCharsets.UTF_8));
    }

    private static List<String> days(String raw) { return raw == null || raw.isBlank() ? List.of() : List.of(raw.split(",")); }

    private static String studyText(StudyGroup group, String value, int max) {
        String result = text(value, max, false);
        if (result != null && group.getKind() != StudyGroup.Kind.STUDY) throw badRequest("추천 대상과 참여 준비는 스터디에만 쓸 수 있습니다.");
        return result;
    }

    private static String text(String value, int max, boolean required) {
        String result = value == null ? "" : value.trim();
        if (required && result.isEmpty()) throw badRequest("필수 항목을 입력해 주세요.");
        if (result.length() > max) throw badRequest("입력한 내용이 너무 깁니다.");
        return result.isEmpty() ? null : result;
    }

    private void checkCapacity(StudyGroup group) {
        if (group.getCapacity() != null && memberships.countByGroupIdAndStatus(group.getId(), StudyGroupMember.Status.APPROVED) >= group.getCapacity())
            throw conflict("스터디 정원이 찼습니다.");
    }

    private void requireActivityWrite(Member actor) {
        if (!permissions.has(actor, Permission.ACTIVITY_WRITE)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "활동 관리 권한이 없습니다.");
    }

    private static void requireFullMember(Member actor) {
        if (!actor.getRole().isAtLeast(Member.Role.USER)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "정회원부터 스터디에 가입하거나 스터디를 제안하고 리더를 맡을 수 있습니다.");
    }

    private String name(String studentId) { return members.findByStudentId(studentId).map(Member::getName).orElse("탈퇴한 회원"); }
    private Map<String, String> names(List<String> ids) {
        if (ids.isEmpty()) return Map.of();
        return members.findByStudentIdIn(ids).stream().collect(Collectors.toMap(Member::getStudentId, Member::getName));
    }
    private static MemberView memberView(StudyGroupMember row, String name, MemberGenerations.Person person) {
        return memberView(row, name, person, true);
    }
    private static MemberView memberView(StudyGroupMember row, String name, MemberGenerations.Person person, boolean showId) {
        return new MemberView(showId ? row.getStudentId() : null, name, row.getRole(), row.getStatus(), row.getJoinedAt(),
                person == null ? null : person.generation(), person == null ? null : person.profileId());
    }
    private static List<String> tags(String raw) { return raw == null || raw.isBlank() ? List.of() : List.of(raw.split(",")); }
    private static List<String> slots(String raw) { return raw == null || raw.isBlank() ? List.of() : List.of(raw.split(",")); }
    private static ResponseStatusException badRequest(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, message); }
    private static ResponseStatusException conflict(String message) { return new ResponseStatusException(HttpStatus.CONFLICT, message); }
    private static ResponseStatusException membersOnly() { return conflict("스터디 멤버에게만 스터디장을 넘길 수 있습니다."); }
    private static ResponseStatusException notFound() { return new ResponseStatusException(HttpStatus.NOT_FOUND, "스터디를 찾을 수 없습니다."); }
}
