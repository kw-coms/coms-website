package com.coms.backend.controller;

import com.coms.backend.domain.*;
import com.coms.backend.dto.GroupEventDto;
import com.coms.backend.dto.MeetingPollRequest;
import com.coms.backend.repository.*;
import com.coms.backend.service.GroupScheduleService;
import com.coms.backend.service.MeetingPollService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.util.List;
import java.util.concurrent.*;

import static org.assertj.core.api.Assertions.assertThat;

/** Separately committed transactions: a vote and a confirmation (or a delete) at the same moment must serialise on the group row. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:group-poll-concurrency;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/group-poll-concurrency"
})
class GroupPollConcurrencyTest {
    private static final String LEADER = "2026122001";
    private static final String MEMBER = "2026122002";
    @Autowired MeetingPollService polls;
    @Autowired GroupScheduleService schedule;
    @Autowired MemberRepository members;
    @Autowired StudyGroupRepository groups;
    @Autowired StudyGroupMemberRepository memberships;
    @Autowired MeetingPollRepository pollRows;
    @Autowired MeetingPollAvailabilityRepository answers;
    @Autowired GroupEventRepository events;
    @Autowired PlatformTransactionManager tx;
    private long groupId;
    private long pollId;
    private LocalDate day;

    @BeforeEach void setUp() {
        cleanUp();
        for (String id : List.of(LEADER, MEMBER)) {
            Member member = new Member();
            member.setStudentId(id);
            member.setName(id);
            member.setEmail(id + "@example.com");
            member.setPassword("test");
            member.setRole(Member.Role.USER);
            members.saveAndFlush(member);
        }
        StudyGroup group = new StudyGroup();
        group.setName("투표 동시성");
        group.setKind(StudyGroup.Kind.CLUB);
        group.setTerm("2026 2학기");
        group.setStatus(StudyGroup.Status.ACTIVE);
        group.setCreatedBy(LEADER);
        group.setLeaderStudentId(LEADER);
        groupId = groups.saveAndFlush(group).getId();
        for (String id : List.of(LEADER, MEMBER)) {
            StudyGroupMember row = new StudyGroupMember();
            row.setGroupId(groupId);
            row.setStudentId(id);
            row.setStatus(StudyGroupMember.Status.APPROVED);
            memberships.saveAndFlush(row);
        }
        day = LocalDate.now().plusDays(3);
        pollId = polls.createForGroup(groupId, new MeetingPollRequest("t", null, List.of(day), 600, 660), LEADER).poll().id();
    }

    @AfterEach void cleanUp() {
        events.deleteAll();
        answers.deleteAll();
        pollRows.deleteAll();
        memberships.deleteAll();
        groups.deleteAll();
        members.deleteAll();
    }

    @Test void aVoteThatWaitedForTheConfirmationIsRefusedAfterIt() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch confirmed = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        Future<?> leader = pool.submit(() -> new TransactionTemplate(tx).executeWithoutResult(status -> {
            schedule.confirm(groupId, pollId, new GroupEventDto.Confirm(day, 600, null, null), LEADER);
            confirmed.countDown();
            try { release.await(10, TimeUnit.SECONDS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        }));
        assertThat(confirmed.await(10, TimeUnit.SECONDS)).isTrue();
        Future<?> vote = pool.submit(() -> polls.saveAvailability(pollId, MEMBER, "11"));
        Thread.sleep(500);
        assertThat(vote.isDone()).as("the vote must wait for the confirmation to commit").isFalse();
        release.countDown();
        leader.get(10, TimeUnit.SECONDS);
        assertThat(statusOf(vote)).isEqualTo(HttpStatus.CONFLICT);
        assertThat(answers.findByPollIdIn(List.of(pollId))).isEmpty();
        pool.shutdown();
    }

    @Test void aVoteThatWaitedForTheDeletionGetsNotFoundNotAServerError() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch deleted = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        Future<?> leader = pool.submit(() -> new TransactionTemplate(tx).executeWithoutResult(status -> {
            polls.delete(pollId, LEADER);
            deleted.countDown();
            try { release.await(10, TimeUnit.SECONDS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        }));
        assertThat(deleted.await(10, TimeUnit.SECONDS)).isTrue();
        Future<?> vote = pool.submit(() -> polls.saveAvailability(pollId, MEMBER, "11"));
        Thread.sleep(500);
        assertThat(vote.isDone()).isFalse();
        release.countDown();
        leader.get(10, TimeUnit.SECONDS);
        assertThat(statusOf(vote)).isEqualTo(HttpStatus.NOT_FOUND);
        pool.shutdown();
    }

    private static HttpStatus statusOf(Future<?> call) throws Exception {
        try {
            call.get(10, TimeUnit.SECONDS);
            return HttpStatus.OK;
        } catch (ExecutionException e) {
            return HttpStatus.valueOf(((ResponseStatusException) e.getCause()).getStatusCode().value());
        }
    }
}
