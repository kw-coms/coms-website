package com.coms.backend.controller;

import com.coms.backend.domain.*;
import com.coms.backend.dto.GroupRoomDto.MessagePage;
import com.coms.backend.dto.GroupRoomDto.MessageWrite;
import com.coms.backend.repository.*;
import com.coms.backend.service.GroupRoomService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;
import java.util.concurrent.*;

import static org.assertj.core.api.Assertions.assertThat;

/** Real, separately committed transactions (no test-wide rollback), so lock behaviour is actually exercised. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:group-room-concurrency;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/group-room-concurrency"
})
class GroupRoomConcurrencyTest {
    private static final String A = "2026121001";
    private static final String B = "2026121002";
    @Autowired GroupRoomService rooms;
    @Autowired MemberRepository members;
    @Autowired StudyGroupRepository groups;
    @Autowired StudyGroupMemberRepository memberships;
    @Autowired GroupMessageRepository messageRows;
    @Autowired GroupReadStateRepository reads;
    @Autowired PlatformTransactionManager tx;
    private long groupId;

    @BeforeEach void setUp() {
        cleanUp();
        for (String id : List.of(A, B)) {
            Member member = new Member();
            member.setStudentId(id);
            member.setName(id);
            member.setEmail(id + "@example.com");
            member.setPassword("test");
            member.setRole(Member.Role.USER);
            members.saveAndFlush(member);
        }
        StudyGroup group = new StudyGroup();
        group.setName("동시성");
        group.setKind(StudyGroup.Kind.CLUB);
        group.setTerm("2026 2학기");
        group.setStatus(StudyGroup.Status.ACTIVE);
        group.setCreatedBy(A);
        group.setLeaderStudentId(A);
        groupId = groups.saveAndFlush(group).getId();
        for (String id : List.of(A, B)) {
            StudyGroupMember row = new StudyGroupMember();
            row.setGroupId(groupId);
            row.setStudentId(id);
            row.setStatus(StudyGroupMember.Status.APPROVED);
            memberships.saveAndFlush(row);
        }
    }

    @AfterEach void cleanUp() {
        messageRows.deleteAll();
        reads.deleteAll();
        memberships.deleteAll();
        groups.deleteAll();
        members.deleteAll();
    }

    @Test void aWriterWaitsForTheOneAheadSoNothingIsSkippedByThePoll() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch aPosted = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        Future<?> first = pool.submit(() -> new TransactionTemplate(tx).executeWithoutResult(status -> {
            rooms.postMessage(groupId, new MessageWrite("A"), A);
            aPosted.countDown();
            try { release.await(10, TimeUnit.SECONDS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        }));
        assertThat(aPosted.await(10, TimeUnit.SECONDS)).isTrue();
        Future<?> second = pool.submit(() -> rooms.postMessage(groupId, new MessageWrite("B"), B));
        Thread.sleep(500);
        assertThat(second.isDone()).as("B must wait for A's commit").isFalse();
        release.countDown();
        first.get(10, TimeUnit.SECONDS);
        second.get(10, TimeUnit.SECONDS);
        pool.shutdown();
        MessagePage all = rooms.listMessages(groupId, 0L, null, null, A);
        assertThat(all.messages()).extracting(m -> m.body()).containsExactly("A", "B");
        assertThat(all.cursor()).isEqualTo(2L);
        assertThat(rooms.listMessages(groupId, 1L, null, null, A).messages()).extracting(m -> m.body()).containsExactly("B");
    }

    @Test void twoFirstVisitsAtOnceBothSucceedAndLeaveOneReadRow() throws Exception {
        rooms.postMessage(groupId, new MessageWrite("hi"), A);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CyclicBarrier barrier = new CyclicBarrier(2);
        Callable<MessagePage> visit = () -> { barrier.await(); return rooms.listMessages(groupId, null, null, null, B); };
        Future<MessagePage> one = pool.submit(visit);
        Future<MessagePage> two = pool.submit(visit);
        assertThat(one.get(10, TimeUnit.SECONDS).messages()).hasSize(1);
        assertThat(two.get(10, TimeUnit.SECONDS).messages()).hasSize(1);
        pool.shutdown();
        long memberId = members.findByStudentId(B).orElseThrow().getId();
        assertThat(reads.findAll().stream().filter(r -> r.getMemberId() == memberId)).hasSize(1);
    }
}
