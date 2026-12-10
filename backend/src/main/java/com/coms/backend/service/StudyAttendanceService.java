package com.coms.backend.service;

import com.coms.backend.domain.*;
import com.coms.backend.dto.StudyAttendanceDto;
import com.coms.backend.repository.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.*;
import java.util.stream.Collectors;

@Service
@Transactional
public class StudyAttendanceService {
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private final StudySessionRepository sessions;
    private final AttendanceSessionRepository attendanceSessions;
    private final AttendanceRecordRepository records;
    private final MemberRepository members;
    private final StudyAccessService access;
    private final AttendanceService attendance;
    private final NotificationService notifications;
    private final Clock clock;
    private final BannedStudentService banned;
    private final com.coms.backend.repository.GroupEventRepository groupEvents;

    public StudyAttendanceService(StudySessionRepository sessions,
                                  AttendanceSessionRepository attendanceSessions, AttendanceRecordRepository records,
                                  MemberRepository members, StudyAccessService access, AttendanceService attendance,
                                  NotificationService notifications, Clock clock, BannedStudentService banned,
                                  com.coms.backend.repository.GroupEventRepository groupEvents) {
        this.sessions = sessions;
        this.attendanceSessions = attendanceSessions;
        this.records = records;
        this.members = members;
        this.access = access;
        this.attendance = attendance;
        this.notifications = notifications;
        this.clock = clock;
        this.banned = banned;
        this.groupEvents = groupEvents;
    }

    @Transactional(readOnly = true)
    public List<StudyAttendanceDto.Session> list(Long groupId, String actor) {
        StudyGroup group = access.requireGroup(groupId);
        boolean manager = viewerIsManager(group, actor);
        Set<Long> linked = groupEvents.findByGroupIdAndStudySessionIdIsNotNull(groupId).stream().map(GroupEvent::getStudySessionId).collect(Collectors.toSet());
        boolean member = access.isApprovedMember(groupId, actor);
        return sessions.findByGroupIdOrderByRoundNoAsc(groupId).stream().filter(round -> member || !linked.contains(round.getId()))
                .map(round -> view(round, group, manager)).toList();
    }

    @Transactional(readOnly = true)
    public StudyAttendanceDto.Session get(Long groupId, Long sessionId, String actor) {
        StudyGroup group = access.requireGroup(groupId);
        boolean manager = viewerIsManager(group, actor);
        return view(require(groupId, sessionId, actor), group, manager);
    }

    public StudyAttendanceDto.Session create(Long groupId, StudyAttendanceDto.Write write, String actor) {
        StudyGroup group = lockGroupForRoundChanges(groupId, actor);
        int next = sessions.findTopByGroupIdOrderByRoundNoDesc(groupId).map(s -> s.getRoundNo() + 1).orElse(1);
        StudySession session = new StudySession();
        session.setGroupId(groupId);
        session.setRoundNo(next);
        apply(session, write);
        return view(sessions.save(session), group, true);
    }

    public StudyAttendanceDto.Session edit(Long groupId, Long sessionId, StudyAttendanceDto.Write write, String actor) {
        StudyGroup group = lockGroupForRoundChanges(groupId, actor);
        StudySession session = require(groupId, sessionId, actor);
        // Editing also rewrites the confirmed meeting, so only the current leader may do it.
        if (!groupEvents.findByStudySessionId(sessionId).isEmpty() && !access.isLeader(groupId, actor)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "확정된 모임 회차는 리더만 고칠 수 있습니다.");
        }
        if (write.version() == null || write.version() != session.getVersion()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "회차 정보가 변경되었습니다. 새로고침한 뒤 다시 수정해 주세요.");
        }
        if (write.date().isAfter(LocalDate.now(clock.withZone(SEOUL))) && attendanceSessions.existsByStudySessionId(sessionId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "출석을 시작한 회차는 미래 날짜로 옮길 수 없습니다.");
        }
        apply(session, write);
        // A meeting that was confirmed into this round moves with it, so the schedule and the next-meeting card never show the old day.
        for (GroupEvent event : groupEvents.findByStudySessionId(sessionId)) {
            event.setStartsAt(write.date().atTime(event.getStartsAt().toLocalTime()));
            String topic = session.getTopic();
            event.setTitle(topic.length() > 160 ? topic.substring(0, 160) : topic);
        }
        return view(sessions.saveAndFlush(session), group, true);
    }

    public StudyAttendanceDto.Session open(Long groupId, Long sessionId, StudyAttendanceDto.Open request, String actor) {
        StudyGroup group = lockGroupForRoundChanges(groupId, actor);
        StudySession round = require(groupId, sessionId, actor);
        requireAttendanceDate(round);
        attendance.openStudy(round.getId(), attendanceTitle(group, round), request.minutes(), actor);
        Set<String> studentIds = group.getKind() == StudyGroup.Kind.CLUB ? new java.util.HashSet<>(access.fullMemberIds(groupId))
                : access.approvedMembers(groupId).stream().map(StudyGroupMember::getStudentId).collect(Collectors.toCollection(java.util.HashSet::new));
        studentIds.removeAll(banned.activeBansAmong(studentIds));
        String url = (group.getKind() == StudyGroup.Kind.CLUB ? "/groups/" : "/study/groups/") + groupId;
        notifications.notifyStudyMembersAt(studentIds, actor, url, group.getName() + " " + round.getRoundNo() + "회 출석이 열렸습니다.");
        return view(round, group, true);
    }

    public StudyAttendanceDto.Session close(Long groupId, Long sessionId, String actor) {
        access.lockAnyGroup(groupId);
        StudyGroup group = requireManage(groupId, actor);
        StudySession round = require(groupId, sessionId, actor);
        AttendanceSession session = attendanceSessions.findByStudySessionId(round.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "열린 출석이 없습니다."));
        if (session.isOpenAt(LocalDateTime.now(clock))) session.setClosedAt(LocalDateTime.now(clock));
        return view(round, group, true);
    }

    public StudyAttendanceDto.Roster mark(Long groupId, Long sessionId, String studentId,
                                          StudyAttendanceDto.Mark mark, String actor) {
        StudyGroup group = access.lockAnyGroup(groupId);
        requireManage(groupId, actor);
        StudySession round = require(groupId, sessionId, actor);
        requireAttendanceDate(round);
        if (!access.isApprovedMember(groupId, studentId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "승인된 스터디 멤버만 출석 처리할 수 있습니다.");
        }
        AttendanceSession check = attendanceSessions.findByStudySessionId(round.getId())
                .orElseGet(() -> attendance.startManualStudy(round.getId(), attendanceTitle(group, round), actor));
        Member member = access.requireMember(studentId);
        AttendanceRecord row = records.findBySessionIdAndStudentId(check.getId(), studentId).orElseGet(AttendanceRecord::new);
        row.setSessionId(check.getId());
        row.setStudentId(studentId);
        row.setMemberName(member.getName());
        row.setStatus(mark.status());
        row.setSource(AttendanceRecord.Source.MANUAL);
        row.setCheckedAt(mark.status() == AttendanceRecord.Status.ABSENT ? null : LocalDateTime.now(clock));
        records.save(row);
        return roster(groupId, sessionId, actor);
    }

    @Transactional(readOnly = true)
    public StudyAttendanceDto.Roster roster(Long groupId, Long sessionId, String actor) {
        StudyGroup group = access.requireGroup(groupId);
        if (group.getKind() == StudyGroup.Kind.CLUB) access.requireRoomMember(groupId, actor);
        else access.requireParticipant(groupId, actor);
        StudySession round = require(groupId, sessionId, actor);
        // Only whoever marks attendance needs the ids; members see each other by name and profile link.
        boolean manager = group.getKind() == StudyGroup.Kind.CLUB ? actor.equals(group.getLeaderStudentId()) : access.isManager(groupId, actor);
        Optional<AttendanceSession> check = attendanceSessions.findByStudySessionId(round.getId());
        Map<String, AttendanceRecord> recorded = check.map(s -> records.findBySessionIdOrderByCheckedAtAscIdAsc(s.getId()).stream()
                .collect(Collectors.toMap(AttendanceRecord::getStudentId, r -> r)))
                .orElse(Map.of());
        List<StudyGroupMember> approved = access.approvedMembers(groupId);
        Map<String, Member> people = members.findByStudentIdIn(approved.stream().map(StudyGroupMember::getStudentId).toList())
                .stream().collect(Collectors.toMap(Member::getStudentId, m -> m));
        List<StudyAttendanceDto.RosterRow> rows = new ArrayList<>(approved.stream().map(m -> {
            AttendanceRecord r = recorded.get(m.getStudentId());
            Member person = people.get(m.getStudentId());
            return new StudyAttendanceDto.RosterRow(idFor(m.getStudentId(), manager, actor), person == null ? "탈퇴한 회원" : person.getName(),
                    r == null ? null : r.getStatus(), r == null ? null : r.getSource(), r == null ? null : r.getCheckedAt(), true, generationOf(person),
                    person == null ? null : person.getProfileId());
        }).toList());
        Set<String> currentIds = approved.stream().map(StudyGroupMember::getStudentId).collect(Collectors.toSet());
        recorded.values().stream().filter(r -> !currentIds.contains(r.getStudentId()))
                .sorted(Comparator.comparing(AttendanceRecord::getStudentId))
                .forEach(r -> rows.add(new StudyAttendanceDto.RosterRow(idFor(r.getStudentId(), manager, actor), r.getMemberName(),
                        r.getStatus(), r.getSource(), r.getCheckedAt(), false, null, null)));
        return new StudyAttendanceDto.Roster(rows);
    }

    @Transactional(readOnly = true)
    public List<StudyAttendanceDto.Rate> rates(Long groupId, String actor) {
        requireManage(groupId, actor);
        List<StudySession> rounds = sessions.findByGroupIdOrderByRoundNoAsc(groupId);
        Map<Long, AttendanceSession> opened = attendanceSessions.findByStudySessionIdIn(rounds.stream().map(StudySession::getId).toList())
                .stream().collect(Collectors.toMap(AttendanceSession::getStudySessionId, s -> s));
        Map<Long, List<AttendanceRecord>> bySession = records.findBySessionIdIn(opened.values().stream().map(AttendanceSession::getId).toList())
                .stream().collect(Collectors.groupingBy(AttendanceRecord::getSessionId));
        List<StudyGroupMember> approved = access.approvedMembers(groupId);
        Map<String, Member> people = members.findByStudentIdIn(approved.stream().map(StudyGroupMember::getStudentId).toList())
                .stream().collect(Collectors.toMap(Member::getStudentId, m -> m));
        LocalDateTime now = LocalDateTime.now(clock);
        LocalDate today = LocalDate.now(clock.withZone(SEOUL));
        return approved.stream().map(member -> {
            int eligible = 0, attended = 0;
            for (StudySession round : rounds) {
                AttendanceSession check = opened.get(round.getId());
                if (check == null || round.getDate().isAfter(today)
                        || check.getFirstOpenedAt().isAfter(now)
                        || member.getJoinedAt().isAfter(check.getFirstOpenedAt())) continue;
                eligible++;
                if (bySession.getOrDefault(check.getId(), List.of()).stream().anyMatch(r ->
                        r.getStudentId().equals(member.getStudentId()) && r.getStatus() != AttendanceRecord.Status.ABSENT)) attended++;
            }
            Member person = people.get(member.getStudentId());
            return new StudyAttendanceDto.Rate(member.getStudentId(), person == null ? "탈퇴한 회원" : person.getName(),
                    attended, eligible, eligible == 0 ? 0 : (double) attended / eligible, generationOf(person),
                    person == null ? null : person.getProfileId());
        }).toList();
    }

    @Transactional(readOnly = true)
    public String ratesCsv(Long groupId, String actor) {
        StringBuilder csv = new StringBuilder("studentId,name,attended,eligible,rate\r\n");
        for (StudyAttendanceDto.Rate rate : rates(groupId, actor)) {
            csv.append(csvCell(rate.studentId())).append(',').append(csvCell(rate.name())).append(',')
                    .append(rate.attended()).append(',').append(rate.eligible()).append(',')
                    .append(String.format(Locale.ROOT, "%.1f%%", rate.rate() * 100)).append("\r\n");
        }
        return csv.toString();
    }

    private static String csvCell(String value) {
        String safe = value == null ? "" : value.replace("\"", "\"\"").replace('\n', ' ').replace('\r', ' ');
        if (!safe.isEmpty() && "=+-@\t".indexOf(safe.charAt(0)) >= 0) safe = "'" + safe;
        return '"' + safe + '"';
    }

    private void apply(StudySession session, StudyAttendanceDto.Write write) {
        session.setDate(write.date());
        session.setTopic(write.topic().trim());
        session.setNotes(write.notes() == null ? null : write.notes().trim());
    }

    /** CLUB: only room members get in (404 otherwise) and only the leader manages. STUDY: unchanged. */
    private boolean viewerIsManager(StudyGroup group, String actor) {
        if (group.getKind() != StudyGroup.Kind.CLUB) return access.requireParticipantAndCheckManager(group, actor);
        access.requireRoomMember(group.getId(), actor);
        return actor.equals(group.getLeaderStudentId());
    }

    private StudyGroup requireManage(Long groupId, String actor) {
        StudyGroup group = access.requireGroup(groupId);
        requireManage(group, actor);
        return group;
    }

    private void requireManage(StudyGroup group, String actor) {
        if (group.getKind() != StudyGroup.Kind.CLUB) {
            access.requireManager(group.getId(), actor);
        } else if (!viewerIsManager(group, actor)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "리더만 할 수 있습니다.");
        }
    }

    private StudyGroup lockGroupForRoundChanges(Long groupId, String actor) {
        StudyGroup group = access.lockAnyGroup(groupId);
        requireManage(group, actor);
        if (group.getStatus() != StudyGroup.Status.RECRUITING && group.getStatus() != StudyGroup.Status.ACTIVE) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "모집 중이거나 진행 중인 스터디에서만 회차를 수정하거나 출석을 열 수 있습니다.");
        }
        return group;
    }

    /** A round that a confirmed meeting is tied to has the meeting's visibility: leader and approved full members only, 404 for anyone else. */
    private StudySession require(Long groupId, Long id, String actor) {
        StudySession round = sessions.findByIdAndGroupId(id, groupId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "스터디 회차를 찾을 수 없습니다."));
        if (!groupEvents.findByStudySessionId(id).isEmpty() && !access.isApprovedMember(groupId, actor)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "스터디 회차를 찾을 수 없습니다.");
        }
        return round;
    }

    private void requireAttendanceDate(StudySession round) {
        if (round.getDate().isAfter(LocalDate.now(clock.withZone(SEOUL)))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "미래 회차에는 출석을 처리할 수 없습니다.");
        }
    }

    private static String attendanceTitle(StudyGroup group, StudySession round) {
        String suffix = " " + round.getRoundNo() + "회";
        String name = group.getName();
        int end = Math.min(name.length(), 100 - suffix.length());
        if (end < name.length() && Character.isHighSurrogate(name.charAt(end - 1))) end--;
        return name.substring(0, end) + suffix;
    }

    private StudyAttendanceDto.Session view(StudySession round, StudyGroup group, boolean manager) {
        AttendanceSession check = attendanceSessions.findByStudySessionId(round.getId()).orElse(null);
        boolean open = check != null && check.isOpenAt(LocalDateTime.now(clock))
                && group.getStatus() != StudyGroup.Status.ENDED;
        return new StudyAttendanceDto.Session(round.getId(), round.getGroupId(), round.getRoundNo(), round.getDate(), round.getTopic(),
                round.getNotes(), check == null ? null : check.getId(), open,
                open && manager ? check.getCode() : null, round.getVersion());
    }

    private static String idFor(String studentId, boolean manager, String actor) {
        return manager || studentId.equals(actor) ? studentId : null;
    }

    private static String generationOf(Member person) {
        return person == null ? null : CommunityDisplayNames.generationNumber(person.getGeneration(), person.getStudentId());
    }
}
