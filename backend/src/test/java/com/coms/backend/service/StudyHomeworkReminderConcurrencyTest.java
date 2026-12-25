package com.coms.backend.service;

import com.coms.backend.config.StudyConcurrencyDatabase;
import com.coms.backend.domain.*;
import com.coms.backend.dto.StudyAttendanceDto;
import com.coms.backend.repository.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/** Committed transactions on two threads: one reminder per deadline, one row per member. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "storage.location=./build/test-uploads/study-homework-reminder"
})
class StudyHomeworkReminderConcurrencyTest extends StudyConcurrencyDatabase {
    @Autowired MemberRepository members;
    @Autowired StudyGroupRepository groups;
    @Autowired StudyGroupMemberRepository memberships;
    @Autowired StudySessionRepository sessions;
    @Autowired StudyHomeworkSubmissionRepository submissions;
    @Autowired NotificationRepository notifications;
    @Autowired StudyAttendanceService rounds;
    @Autowired StudyHomeworkService homework;
    @Autowired TransactionTemplate transaction;
    private final LocalDateTime due = LocalDateTime.now(ZoneId.of("Asia/Seoul")).plusDays(1).withNano(0);
    private String leader;
    private String member;
    private long groupId;
    private long roundId;
    private long version;

    @DynamicPropertySource static void database(DynamicPropertyRegistry registry) { StudyConcurrencyDatabase.configure(registry, "study_homework_reminder"); }

    @BeforeEach void createRound() {
        leader = account();
        member = account();
        StudyGroup group = new StudyGroup();
        group.setName("과제 스터디");
        group.setTerm("2026 2학기");
        group.setStatus(StudyGroup.Status.ACTIVE);
        group.setCreatedBy(leader);
        group.setLeaderStudentId(leader);
        groupId = groups.saveAndFlush(group).getId();
        join(leader, StudyGroupMember.Role.LEADER);
        join(member, StudyGroupMember.Role.MEMBER);
        var round = rounds.create(groupId, write("연습 문제 3개", due, null), leader);
        roundId = round.id();
        version = round.version();
    }

    @Test void twoInstancesRemindOnceAndAnOpenEditFormStaysValid() throws Exception {
        long before = received("마감이 다가옵니다");
        assertThat(together(() -> homework.remind(roundId), () -> homework.remind(roundId))).isEqualTo(1);
        assertThat(received("마감이 다가옵니다") - before).isEqualTo(1);
        assertThat(homework.dueSoon()).doesNotContain(roundId);
        // The mark is not a user-visible edit: the version the leader's form holds is still the latest, and saving keeps the mark.
        var edited = rounds.edit(groupId, roundId, new StudyAttendanceDto.Write(due.toLocalDate(), "새 주제", null, version), leader);
        assertThat(edited.version()).isGreaterThan(version);
        assertThat(homework.remind(roundId)).isZero();
        // A new deadline may be reminded of again.
        rounds.edit(groupId, roundId, write(null, due.minusMinutes(1), edited.version()), leader);
        assertThat(homework.remind(roundId)).isEqualTo(1);
    }

    @Test void anEditThatWaitsForTheReminderDoesNotEraseItsMark() throws Exception {
        try (var pool = Executors.newSingleThreadExecutor()) {
            var edit = transaction.execute(status -> {
                homework.remind(roundId);
                var waiting = pool.submit(() -> rounds.edit(groupId, roundId, new StudyAttendanceDto.Write(due.toLocalDate(), "겹친 수정", null, version), leader));
                try { Thread.sleep(300); } catch (InterruptedException e) { throw new AssertionError(e); }
                assertThat(waiting.isDone()).isFalse();
                return waiting;
            });
            edit.get(10, TimeUnit.SECONDS);
        }
        StudySession stored = sessions.findById(roundId).orElseThrow();
        assertThat(stored.getTopic()).isEqualTo("겹친 수정");
        assertThat(stored.getHomeworkRemindedAt()).isNotNull();
    }

    @Test void aDoubleClickStoresOneSubmission() throws Exception {
        Callable<Integer> click = () -> { homework.save(groupId, roundId, "메모", member); return 1; };
        assertThat(together(click, click)).isEqualTo(2);
        assertThat(submissions.findBySessionIdIn(java.util.List.of(roundId))).hasSize(1);
    }

    private StudyAttendanceDto.Write write(String text, LocalDateTime dueAt, Long version) {
        return new StudyAttendanceDto.Write(due.toLocalDate(), "회차", null, version, null, null, null, text, dueAt, null, null);
    }

    private long received(String text) {
        return notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(member).stream().filter(n -> n.getMessage().contains(text)).count();
    }

    private static int together(Callable<Integer> one, Callable<Integer> two) throws Exception {
        CyclicBarrier start = new CyclicBarrier(2);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var a = pool.submit(() -> { start.await(); return one.call(); });
            var b = pool.submit(() -> { start.await(); return two.call(); });
            return a.get(15, TimeUnit.SECONDS) + b.get(15, TimeUnit.SECONDS);
        }
    }

    private String account() {
        Member row = new Member();
        row.setStudentId("hw-" + java.util.UUID.randomUUID().toString().substring(0, 10));
        row.setName("스터디 회원");
        row.setEmail(row.getStudentId() + "@example.com");
        row.setPassword("unused");
        row.setRole(Member.Role.USER);
        return members.saveAndFlush(row).getStudentId();
    }

    private void join(String studentId, StudyGroupMember.Role role) {
        StudyGroupMember row = new StudyGroupMember();
        row.setGroupId(groupId);
        row.setStudentId(studentId);
        row.setRole(role);
        row.setStatus(StudyGroupMember.Status.APPROVED);
        memberships.saveAndFlush(row);
    }
}
