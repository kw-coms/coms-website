package com.coms.backend.service;

import com.coms.backend.domain.*;
import com.coms.backend.dto.StudyAttendanceDto.HomeworkRow;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.StudyHomeworkSubmissionRepository;
import com.coms.backend.repository.StudySessionRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

/** What members hand in for a round's homework. A note is read by its author and the study's current leader, nobody else. */
@Service
@Transactional
public class StudyHomeworkService {
    private final StudyHomeworkSubmissionRepository submissions;
    private final StudySessionRepository sessions;
    private final MemberRepository members;
    private final StudyAccessService access;
    private final StudyAttendanceService rounds;
    private final MemberGenerations generations;
    private final NotificationService notifications;
    private final BannedStudentService banned;
    private final Clock clock;

    public StudyHomeworkService(StudyHomeworkSubmissionRepository submissions, StudySessionRepository sessions, MemberRepository members,
                                StudyAccessService access, StudyAttendanceService rounds, MemberGenerations generations,
                                NotificationService notifications, BannedStudentService banned, Clock clock) {
        this.submissions = submissions;
        this.sessions = sessions;
        this.members = members;
        this.access = access;
        this.rounds = rounds;
        this.generations = generations;
        this.notifications = notifications;
        this.banned = banned;
        this.clock = clock;
    }

    /** Marks the homework done. Sending it again changes the note only; the first completion time stays. No note (null) keeps the one there is. */
    public void save(Long groupId, Long sessionId, String note, String actor) {
        StudySession round = requireOpenRound(groupId, sessionId, actor);
        if (round.getHomework() == null) throw new ResponseStatusException(HttpStatus.CONFLICT, "과제가 없는 회차입니다.");
        StudyHomeworkSubmission row = submissions.findBySessionIdAndStudentId(sessionId, actor)
                .orElseGet(() -> new StudyHomeworkSubmission(sessionId, actor, LocalDateTime.now(clock)));
        if (note != null) row.setNote(StudyAttendanceService.clean(note));
        submissions.save(row);
    }

    public void undo(Long groupId, Long sessionId, String actor) {
        requireOpenRound(groupId, sessionId, actor);
        submissions.deleteBySessionIdAndStudentId(sessionId, actor);
    }

    @Transactional(readOnly = true)
    public List<HomeworkRow> list(Long groupId, Long sessionId, String actor) {
        StudyGroup group = access.requireGroup(groupId);
        StudySession round = requireRound(group, sessionId, actor);
        if (!actor.equals(group.getLeaderStudentId())) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "제출 내용은 스터디장만 볼 수 있습니다.");
        if (round.getHomework() == null) return List.of();
        List<String> ids = rounds.assignedMembers(group).stream().sorted(Comparator.comparing(StudyGroupMember::getId)).map(StudyGroupMember::getStudentId).toList();
        Map<String, MemberGenerations.Person> people = generations.of(ids);
        Map<String, StudyHomeworkSubmission> done = submissions.findBySessionIdIn(List.of(sessionId)).stream()
                .collect(Collectors.toMap(StudyHomeworkSubmission::getStudentId, row -> row));
        return ids.stream().map(id -> {
            MemberGenerations.Person person = people.get(id);
            StudyHomeworkSubmission row = done.get(id);
            return new HomeworkRow(person == null ? null : person.profileId(), person == null ? "탈퇴한 회원" : person.name(), person == null ? null : person.generation(),
                    row == null ? null : row.getNote(), row == null ? null : row.getDoneAt(), row != null && row.isLate(round.getHomeworkDueAt()));
        }).toList();
    }

    /** Rounds whose homework is due by the end of tomorrow and has not been reminded of. */
    @Transactional(readOnly = true)
    public List<Long> dueSoon() {
        LocalDateTime now = LocalDateTime.now(clock);
        return sessions.findHomeworkToRemind(now, endOfTomorrow(now));
    }

    /**
     * Reminds the members who are not done, once per deadline. The mark is taken by a conditional update before anything is sent
     * and commits together with the notifications, so a second run or instance finds it taken and a failure gives it back.
     */
    public int remind(Long sessionId) {
        Long groupId = sessions.findGroupIdById(sessionId).orElse(null);
        if (groupId == null) return 0;
        // The group lock keeps an edit of the round from writing the old mark back.
        StudyGroup group = access.lockAnyGroup(groupId);
        if (group.isHidden() || !open(group)) return 0;
        LocalDateTime now = LocalDateTime.now(clock);
        if (sessions.claimHomeworkReminder(sessionId, now, endOfTomorrow(now)) != 1) return 0;
        StudySession round = sessions.findById(sessionId).orElseThrow();
        Set<String> ids = new HashSet<>(access.fullMemberIds(groupId));
        ids.remove(group.getLeaderStudentId());
        ids.removeAll(banned.activeBansAmong(ids));
        submissions.findBySessionIdIn(List.of(sessionId)).forEach(row -> ids.remove(row.getStudentId()));
        notifications.notifyStudyMembersAt(ids, null, "/study/groups/" + groupId + "?round=" + sessionId, group.getName() + " " + round.getRoundNo()
                + "회차 과제 마감이 다가옵니다: " + StudyAttendanceService.DAY_TIME.format(round.getHomeworkDueAt()));
        return ids.size();
    }

    private static LocalDateTime endOfTomorrow(LocalDateTime now) { return now.toLocalDate().plusDays(2).atStartOfDay(); }

    private static boolean open(StudyGroup group) {
        return group.getStatus() == StudyGroup.Status.RECRUITING || group.getStatus() == StudyGroup.Status.ACTIVE;
    }

    /** Locks the account, then the group, in the order the member purge takes them: nothing is handed in for an account being deleted. */
    private StudySession requireOpenRound(Long groupId, Long sessionId, String actor) {
        members.findWithLockByStudentId(actor).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."));
        StudyGroup group = access.lockAnyGroup(groupId);
        StudySession round = requireRound(group, sessionId, actor);
        if (!open(group)) throw new ResponseStatusException(HttpStatus.CONFLICT, "모집 중이거나 진행 중인 스터디에서만 과제 완료를 바꿀 수 있습니다.");
        return round;
    }

    /** Same order as reading the round: participants first, then a round tied to a confirmed meeting is 404 for anyone but its members. */
    private StudySession requireRound(StudyGroup group, Long sessionId, String actor) {
        rounds.viewerIsManager(group, actor);
        StudySession round = rounds.require(group.getId(), sessionId, actor);
        if (!access.isApprovedMember(group.getId(), actor)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "승인된 스터디 멤버만 할 수 있습니다.");
        if (group.getKind() != StudyGroup.Kind.STUDY) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "과제는 스터디에만 있습니다.");
        return round;
    }
}
