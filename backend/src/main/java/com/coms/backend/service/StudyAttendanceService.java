package com.coms.backend.service;

import com.coms.backend.domain.*;
import com.coms.backend.dto.StudyAttendanceDto;
import com.coms.backend.dto.StudyLogDto;
import com.coms.backend.repository.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

@Service
@Transactional
public class StudyAttendanceService {
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("M월 d일");
    static final DateTimeFormatter DAY_TIME = DateTimeFormatter.ofPattern("M월 d일 HH:mm");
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
    private final StudyHomeworkSubmissionRepository submissions;
    private final ArchiveFileRepository materials;

    public StudyAttendanceService(StudySessionRepository sessions,
                                  AttendanceSessionRepository attendanceSessions, AttendanceRecordRepository records,
                                  MemberRepository members, StudyAccessService access, AttendanceService attendance,
                                  NotificationService notifications, Clock clock, BannedStudentService banned,
                                  com.coms.backend.repository.GroupEventRepository groupEvents,
                                  StudyHomeworkSubmissionRepository submissions, ArchiveFileRepository materials) {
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
        this.submissions = submissions;
        this.materials = materials;
    }

    @Transactional(readOnly = true)
    public List<StudyAttendanceDto.Session> list(Long groupId, String actor) {
        StudyGroup group = access.requireGroup(groupId);
        boolean manager = viewerIsManager(group, actor);
        Set<Long> linked = groupEvents.findByGroupIdAndStudySessionIdIsNotNull(groupId).stream().map(GroupEvent::getStudySessionId).collect(Collectors.toSet());
        boolean member = access.isApprovedMember(groupId, actor);
        return views(sessions.findByGroupIdOrderByRoundNoAsc(groupId).stream().filter(round -> member || !linked.contains(round.getId())).toList(),
                group, manager, actor);
    }

    @Transactional(readOnly = true)
    public StudyAttendanceDto.Session get(Long groupId, Long sessionId, String actor) {
        StudyGroup group = access.requireGroup(groupId);
        boolean manager = viewerIsManager(group, actor);
        return view(require(groupId, sessionId, actor), group, manager, actor);
    }

    /** The study log: every full member reads it, member of the study or not. Nothing else about a round goes out here. */
    @Transactional(readOnly = true)
    public List<StudyLogDto.Entry> log(Long groupId, String actor) {
        StudyGroup group = access.requireStudy(groupId);
        if (group.isHidden() && !access.canReadMaterials(groupId, actor)) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "스터디를 찾을 수 없습니다.");
        if (!access.requireMember(actor).getRole().isAtLeast(Member.Role.USER)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "정회원부터 스터디 일지를 볼 수 있습니다.");
        List<StudySession> rounds = sessions.findByGroupIdAndDateLessThanEqualOrderByDateDescRoundNoDesc(groupId, today());
        List<Long> ids = rounds.stream().map(StudySession::getId).toList();
        Map<Long, Long> checks = attendanceSessions.findByStudySessionIdIn(ids).stream()
                .collect(Collectors.toMap(AttendanceSession::getStudySessionId, AttendanceSession::getId));
        Map<Long, Long> present = records.findBySessionIdIn(checks.values()).stream().filter(row -> row.getStatus() != AttendanceRecord.Status.ABSENT)
                .collect(Collectors.groupingBy(AttendanceRecord::getSessionId, Collectors.counting()));
        Map<Long, Long> files = materials.countByRounds(ids).stream()
                .collect(Collectors.toMap(StudyInterestRepository.GroupCount::getGroupId, StudyInterestRepository.GroupCount::getCount));
        return rounds.stream().map(round -> {
            Long check = checks.get(round.getId());
            return new StudyLogDto.Entry(round.getId(), round.getRoundNo(), round.getDate(), round.getTopic(), round.getLog(),
                    check == null ? null : present.getOrDefault(check, 0L).intValue(), files.getOrDefault(round.getId(), 0L));
        }).toList();
    }

    public StudyAttendanceDto.Session create(Long groupId, StudyAttendanceDto.Write write, String actor) {
        StudyGroup group = lockGroupForRoundChanges(groupId, actor);
        StudySession round = add(group, write);
        // A round written down after the fact is a record, not news, unless it brings homework.
        if (!round.getDate().isBefore(today()) || round.getHomework() != null) {
            tellMembers(group, round, true, actor, "가 올라왔습니다: " + when(round) + "." + (round.getHomework() == null ? "" : " 과제가 있습니다" + due(round) + ".")
                    + " 주제: " + round.getTopic());
        }
        return view(round, group, true, actor);
    }

    /** The round of a meeting that was just confirmed. The caller sends its own notice, so none goes out here. */
    Long createForMeeting(Long groupId, GroupEvent event, String actor) {
        return add(lockGroupForRoundChanges(groupId, actor), new StudyAttendanceDto.Write(event.getStartsAt().toLocalDate(), event.getTitle(), null, null,
                event.getStartsAt().toLocalTime().truncatedTo(ChronoUnit.MINUTES).toString(), event.getPlace(), null, null, null, null, null)).getId();
    }

    private StudySession add(StudyGroup group, StudyAttendanceDto.Write write) {
        Long groupId = group.getId();
        int next = sessions.findTopByGroupIdOrderByRoundNoDesc(groupId).map(s -> s.getRoundNo() + 1).orElse(1);
        StudySession session = new StudySession();
        session.setGroupId(groupId);
        session.setRoundNo(next);
        apply(group, session, write);
        return sessions.saveAndFlush(session); // flushed: writing the links can raise the version the caller gets back
    }

    public StudyAttendanceDto.Session edit(Long groupId, Long sessionId, StudyAttendanceDto.Write write, String actor) {
        StudyGroup group = lockGroupForRoundChanges(groupId, actor);
        StudySession session = require(groupId, sessionId, actor);
        // Editing also rewrites the confirmed meeting, so only whoever runs the group may do it.
        if (!groupEvents.findByStudySessionId(sessionId).isEmpty() && !access.runs(groupId, actor)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "확정된 모임 회차는 리더만 고칠 수 있습니다.");
        }
        if (write.version() == null || write.version() != session.getVersion()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "회차 정보가 변경되었습니다. 새로고침한 뒤 다시 수정해 주세요.");
        }
        if (write.date().isAfter(LocalDate.now(clock.withZone(SEOUL))) && attendanceSessions.existsByStudySessionId(sessionId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "출석을 시작한 회차는 미래 날짜로 옮길 수 없습니다.");
        }
        LocalDate oldDate = session.getDate();
        String oldTime = session.getStartTime(), oldPlace = session.getPlace(), oldHomework = session.getHomework();
        apply(group, session, write);
        if (oldHomework != null && session.getHomework() == null) submissions.deleteBySessionId(sessionId);
        // A meeting that was confirmed into this round moves with it, so the schedule and the next-meeting card never show the old day.
        for (GroupEvent event : groupEvents.findByStudySessionId(sessionId)) {
            // A confirmed meeting always has a time, so clearing it keeps the old one.
            if (session.getStartTime() == null) session.setStartTime(event.getStartsAt().toLocalTime().truncatedTo(ChronoUnit.MINUTES).toString());
            event.setStartsAt(write.date().atTime(LocalTime.parse(session.getStartTime())));
            if (write.place() != null) event.setPlace(session.getPlace());
            String topic = session.getTopic();
            event.setTitle(topic.length() > 160 ? topic.substring(0, 160) : topic);
        }
        sessions.saveAndFlush(session);
        boolean ahead = !oldDate.isBefore(today()) || !session.getDate().isBefore(today());
        boolean moved = ahead && (!oldDate.equals(session.getDate()) || !Objects.equals(oldTime, session.getStartTime()) || !Objects.equals(oldPlace, session.getPlace()));
        boolean assigned = oldHomework == null && session.getHomework() != null;
        if (moved || assigned) {
            tellMembers(group, session, true, actor, (assigned ? "에 과제가 올라왔습니다" + due(session) + "." : "") + (assigned && moved ? " 일정도 바뀌었습니다: " : moved ? " 일정이 바뀌었습니다: " : "")
                    + (moved ? when(session) + (session.getPlace() == null ? "" : ", " + session.getPlace()) : ""));
        }
        return view(session, group, true, actor);
    }

    /** Whoever may edit the round may delete it, until it carries attendance or a confirmed meeting. Its materials stay in the group. */
    public void delete(Long groupId, Long sessionId, String actor) {
        StudyGroup group = lockGroupForRoundChanges(groupId, actor);
        StudySession session = require(groupId, sessionId, actor);
        if (attendanceSessions.existsByStudySessionId(sessionId)) throw new ResponseStatusException(HttpStatus.CONFLICT, "출석을 시작한 회차는 지울 수 없습니다.");
        if (!groupEvents.findByStudySessionId(sessionId).isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT, "확정된 모임의 회차는 지울 수 없습니다.");
        if (!session.getDate().isBefore(today())) tellMembers(group, session, false, actor, "가 취소되었습니다: " + when(session) + ". 주제: " + session.getTopic());
        submissions.deleteBySessionId(sessionId);
        materials.detachStudySession(sessionId);
        sessions.deleteById(sessionId);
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
        return view(round, group, true, actor);
    }

    public StudyAttendanceDto.Session close(Long groupId, Long sessionId, String actor) {
        access.lockAnyGroup(groupId);
        StudyGroup group = requireManage(groupId, actor);
        StudySession round = require(groupId, sessionId, actor);
        AttendanceSession session = attendanceSessions.findByStudySessionId(round.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "열린 출석이 없습니다."));
        if (session.isOpenAt(LocalDateTime.now(clock))) session.setClosedAt(LocalDateTime.now(clock));
        return view(round, group, true, actor);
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

    private void apply(StudyGroup group, StudySession session, StudyAttendanceDto.Write write) {
        session.setDate(write.date());
        session.setTopic(write.topic().trim());
        session.setNotes(write.notes() == null ? null : write.notes().trim());
        // From here on null means an older screen that does not know the field, so it keeps the stored value.
        if (write.startTime() != null) {
            String time = clean(write.startTime());
            if (time != null && !time.matches("([01][0-9]|2[0-3]):[0-5][0-9]")) throw badRequest("시작 시각은 HH:mm 형식이어야 합니다.");
            session.setStartTime(time);
        }
        if (write.place() != null) session.setPlace(clean(write.place()));
        if (write.links() != null) session.setLinks(write.links().stream().map(StudyAttendanceService::link).toList());
        if (write.log() != null) {
            String log = clean(write.log());
            if (log != null && group.getKind() == StudyGroup.Kind.CLUB) throw badRequest("스터디 일지는 스터디에만 쓸 수 있습니다.");
            session.setLog(log);
        }
        applyHomework(group, session, write);
    }

    private static void applyHomework(StudyGroup group, StudySession session, StudyAttendanceDto.Write write) {
        String homework = write.homework() == null ? session.getHomework() : clean(write.homework());
        if (group.getKind() == StudyGroup.Kind.CLUB && (homework != null || write.homeworkDueAt() != null)) throw badRequest("과제는 스터디에만 낼 수 있습니다.");
        if (homework == null && write.homework() == null && write.homeworkDueAt() != null) throw badRequest("과제 없이 마감만 정할 수 없습니다.");
        LocalDateTime due = write.homeworkDueAt() == null ? session.getHomeworkDueAt() : write.homeworkDueAt().truncatedTo(ChronoUnit.SECONDS);
        session.setHomework(homework, homework == null || Boolean.TRUE.equals(write.clearHomeworkDue()) ? null : due);
    }

    private static StudySessionLink link(StudySessionLink given) {
        String label = given == null || given.label() == null ? "" : given.label().strip();
        String url = given == null || given.url() == null ? "" : given.url().strip();
        // Invisible formatting characters could make a label or an address read as something else; U+200D only joins emoji.
        if (label.length() > 120 || (label + url).codePoints().anyMatch(c -> Character.isISOControl(c) || Character.getType(c) == Character.FORMAT && c != 0x200D))
            throw badRequest("링크 이름이 120자를 넘거나 쓸 수 없는 문자가 들어 있습니다.");
        String checked = StudyGroupService.httpsUrl(url, 500, "링크는 https:// 로 시작하는 주소여야 합니다.");
        if (checked == null) throw badRequest("링크 주소를 입력해 주세요.");
        return new StudySessionLink(label, checked);
    }

    /** Trimmed, blank as null. Control characters other than line breaks and tabs are refused (PostgreSQL cannot store NUL); direction marks, which make an address read as another one, are dropped. */
    static String clean(String value) {
        String text = value == null ? "" : value.replaceAll("[\\u202A-\\u202E\\u2066-\\u2069]", "").strip(); // trim() would silently drop a NUL at either end
        if (text.chars().anyMatch(c -> Character.isISOControl(c) && c != '\n' && c != '\r' && c != '\t')) throw badRequest("쓸 수 없는 문자가 들어 있습니다.");
        return text.isEmpty() ? null : text;
    }

    private static ResponseStatusException badRequest(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, message); }

    private LocalDate today() { return LocalDate.now(clock.withZone(SEOUL)); }

    private static String when(StudySession round) {
        return DAY.format(round.getDate()) + (round.getStartTime() == null ? "" : " " + round.getStartTime());
    }

    private static String due(StudySession round) {
        return round.getHomeworkDueAt() == null ? "" : "(마감 " + DAY_TIME.format(round.getHomeworkDueAt()) + ")";
    }

    /** Round news goes to STUDY members who can open the room; a CLUB keeps the notices it had. */
    private void tellMembers(StudyGroup group, StudySession round, boolean openRound, String actor, String message) {
        if (group.getKind() != StudyGroup.Kind.STUDY) return;
        Set<String> ids = new HashSet<>(access.fullMemberIds(group.getId()));
        ids.removeAll(banned.activeBansAmong(ids));
        notifications.notifyStudyMembersAt(ids, actor, "/study/groups/" + group.getId() + (openRound ? "?round=" + round.getId() : ""),
                group.getName() + " " + round.getRoundNo() + "회차" + message);
    }

    /** CLUB: only room members get in (404 otherwise) and only the leader manages. STUDY: unchanged. */
    boolean viewerIsManager(StudyGroup group, String actor) {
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
    StudySession require(Long groupId, Long id, String actor) {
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

    private StudyAttendanceDto.Session view(StudySession round, StudyGroup group, boolean manager, String actor) {
        return views(List.of(round), group, manager, actor).get(0);
    }

    private List<StudyAttendanceDto.Session> views(List<StudySession> rounds, StudyGroup group, boolean manager, String actor) {
        List<Long> ids = rounds.stream().map(StudySession::getId).toList();
        Map<Long, AttendanceSession> checks = attendanceSessions.findByStudySessionIdIn(ids).stream()
                .collect(Collectors.toMap(AttendanceSession::getStudySessionId, check -> check));
        boolean homework = rounds.stream().anyMatch(round -> round.getHomework() != null);
        Set<String> assigned = homework ? assignedMembers(group).stream().map(StudyGroupMember::getStudentId).collect(Collectors.toSet()) : Set.of();
        Map<Long, List<StudyHomeworkSubmission>> done = homework ? submissions.findBySessionIdIn(ids).stream()
                .collect(Collectors.groupingBy(StudyHomeworkSubmission::getSessionId)) : Map.of();
        return rounds.stream().map(round -> view(round, group, manager, actor, checks.get(round.getId()), assigned, done.getOrDefault(round.getId(), List.of()))).toList();
    }

    /** Who homework is set for: approved members except the leader. */
    List<StudyGroupMember> assignedMembers(StudyGroup group) {
        return access.approvedMembers(group.getId()).stream().filter(member -> !member.getStudentId().equals(group.getLeaderStudentId())).toList();
    }

    private StudyAttendanceDto.Session view(StudySession round, StudyGroup group, boolean manager, String actor, AttendanceSession check,
                                            Set<String> assigned, List<StudyHomeworkSubmission> done) {
        boolean open = check != null && check.isOpenAt(LocalDateTime.now(clock))
                && group.getStatus() != StudyGroup.Status.ENDED;
        return new StudyAttendanceDto.Session(round.getId(), round.getGroupId(), round.getRoundNo(), round.getDate(), round.getTopic(),
                round.getNotes(), check == null ? null : check.getId(), open,
                open && manager ? check.getCode() : null, round.getVersion(),
                round.getStartTime(), round.getPlace(), List.copyOf(round.getLinks()), round.getHomework(), round.getHomeworkDueAt(),
                (int) done.stream().filter(row -> assigned.contains(row.getStudentId())).count(), round.getHomework() == null ? 0 : assigned.size(),
                // Only the viewer's own note: everyone else's is read by whoever runs the study through the homework list.
                done.stream().filter(row -> row.getStudentId().equals(actor)).findFirst()
                        .map(row -> new StudyAttendanceDto.MyHomework(row.getNote(), row.getDoneAt(), row.isLate(round.getHomeworkDueAt()))).orElse(null), round.getLog());
    }

    private static String idFor(String studentId, boolean manager, String actor) {
        return manager || studentId.equals(actor) ? studentId : null;
    }

    private static String generationOf(Member person) {
        return person == null ? null : CommunityDisplayNames.generationNumber(person.getGeneration(), person.getStudentId());
    }
}
