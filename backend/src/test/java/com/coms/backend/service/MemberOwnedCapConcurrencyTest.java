package com.coms.backend.service;

import com.coms.backend.config.StudyConcurrencyDatabase;
import com.coms.backend.domain.Member;
import com.coms.backend.dto.MiniAppDocumentRequest;
import com.coms.backend.dto.TeamRandomizerRoomSnapshotRequest;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.MiniAppDocumentRepository;
import com.coms.backend.repository.TeamRandomizerRoomRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.function.IntConsumer;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Parallel first saves of new mini-app documents / TeamMate rooms must not pass the per-member
 * cap: each one counts the member's rows and then inserts, so without serializing on the member
 * they all read the same count. Runs on PostgreSQL when COMS_PG_TEST_URL is set (CI), else on H2.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "storage.location=./build/test-uploads/member-owned-cap-concurrency"
})
class MemberOwnedCapConcurrencyTest extends StudyConcurrencyDatabase {

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        StudyConcurrencyDatabase.configure(registry, "member_cap_concurrency");
    }

    private static final String OWNER = "2026000090";
    private static final int CAP = 50;
    private static final int PARALLEL = 16;

    @Autowired
    private MiniAppDocumentService documentService;
    @Autowired
    private TeamRandomizerRoomService roomService;
    @Autowired
    private MiniAppDocumentRepository documentRepository;
    @Autowired
    private TeamRandomizerRoomRepository roomRepository;
    @Autowired
    private MemberRepository memberRepository;

    @BeforeEach
    void setUp() {
        cleanUp();
        Member member = new Member();
        member.setStudentId(OWNER);
        member.setName("한도");
        member.setEmail(OWNER + "@example.com");
        member.setPassword("unused");
        member.setRole(Member.Role.USER);
        member.setEmailVerified(true);
        memberRepository.save(member);
    }

    @AfterEach
    void cleanUp() {
        documentRepository.deleteAll();
        roomRepository.deleteAll();
        memberRepository.deleteAll();
    }

    @Test
    void parallelNewDocumentsStopAtTheCap() throws Exception {
        IntConsumer save = i -> documentService.saveProfileDocument(OWNER, "worldcup", "result", "doc-" + i,
                new MiniAppDocumentRequest("문서 " + i, null, false, Map.of()));
        for (int i = 0; i < CAP - 1; i++) save.accept(i);

        int saved = race(i -> save.accept(1000 + i));

        assertThat(saved).isEqualTo(1);
        assertThat(documentRepository.countByOwnerStudentId(OWNER)).isEqualTo(CAP);
    }

    @Test
    void parallelNewRoomsStopAtTheCap() throws Exception {
        IntConsumer save = i -> roomService.saveSnapshot(OWNER, "room-" + i, new TeamRandomizerRoomSnapshotRequest(
                1, "room-" + i, "방 " + i, OWNER, "한도", List.of(), Map.of(), List.of(), Map.of(), Map.of(), List.of()));
        for (int i = 0; i < CAP - 1; i++) save.accept(i);

        int saved = race(i -> save.accept(1000 + i));

        assertThat(saved).isEqualTo(1);
        assertThat(roomRepository.countByOwnerStudentId(OWNER)).isEqualTo(CAP);
    }

    /** Runs {@code PARALLEL} saves at once and returns how many were accepted. */
    private static int race(IntConsumer save) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(PARALLEL);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<Boolean>> outcomes = new ArrayList<>();
        try {
            for (int i = 0; i < PARALLEL; i++) {
                int index = i;
                outcomes.add(pool.submit(() -> {
                    start.await();
                    try {
                        save.accept(index);
                        return true;
                    } catch (ResponseStatusException refused) {
                        return false;
                    }
                }));
            }
            start.countDown();
            int accepted = 0;
            for (Future<Boolean> outcome : outcomes) {
                if (outcome.get(30, TimeUnit.SECONDS)) accepted++;
            }
            return accepted;
        } finally {
            pool.shutdownNow();
        }
    }
}
