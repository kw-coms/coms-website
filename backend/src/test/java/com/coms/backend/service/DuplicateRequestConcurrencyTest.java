package com.coms.backend.service;

import com.coms.backend.config.StudyConcurrencyDatabase;
import com.coms.backend.domain.ClubEvent;
import com.coms.backend.domain.ClubEventEntry;
import com.coms.backend.domain.ClubEventRsvp;
import com.coms.backend.domain.CommunityPost;
import com.coms.backend.domain.Member;
import com.coms.backend.repository.ClubEventEntryRepository;
import com.coms.backend.repository.ClubEventRepository;
import com.coms.backend.repository.ClubEventRsvpRepository;
import com.coms.backend.repository.ClubEventVoteRepository;
import com.coms.backend.repository.CommunityPostBookmarkRepository;
import com.coms.backend.repository.CommunityPostRepository;
import com.coms.backend.repository.CommunityPostVoteRepository;
import com.coms.backend.repository.MemberRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalDateTime;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * A member's duplicate request (double-click, retry) that races the first one must succeed with
 * the stored state instead of ending in a 500. Runs on PostgreSQL when COMS_PG_TEST_URL is set:
 * there a failed insert aborts the whole transaction, so catching the unique-constraint error and
 * re-reading cannot work. H2 does not abort the transaction, which is why the old code passed.
 *
 * Not @Transactional: the two requests must commit on their own threads.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "storage.location=./build/test-uploads/duplicate-request-concurrency"
})
class DuplicateRequestConcurrencyTest extends StudyConcurrencyDatabase {
    private static final String MEMBER = "2026000701";

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        StudyConcurrencyDatabase.configure(registry, "dup_request_concurrency");
    }

    @Autowired ClubEventService events;
    @Autowired CommunityService community;
    @Autowired MemberRepository members;
    @Autowired ClubEventRepository eventRepository;
    @Autowired ClubEventEntryRepository entryRepository;
    @Autowired ClubEventVoteRepository eventVotes;
    @Autowired ClubEventRsvpRepository rsvps;
    @Autowired CommunityPostRepository posts;
    @Autowired CommunityPostVoteRepository postVotes;
    @Autowired CommunityPostBookmarkRepository bookmarks;
    @Autowired PlatformTransactionManager transactions;

    @BeforeEach
    void setUp() {
        cleanUp();
        Member member = new Member();
        member.setStudentId(MEMBER);
        member.setName("중복 요청");
        member.setEmail(MEMBER + "@example.test");
        member.setPassword("unused");
        member.setRole(Member.Role.USER);
        member.setEmailVerified(true);
        members.saveAndFlush(member);
    }

    @AfterEach
    void cleanUp() {
        eventVotes.deleteAll();
        rsvps.deleteAll();
        entryRepository.deleteAll();
        eventRepository.deleteAll();
        postVotes.deleteAll();
        bookmarks.deleteAll();
        posts.deleteAll();
        members.deleteAll();
    }

    @Test
    void duplicateEventVoteStoresOneVoteAndBothCallersSucceed() throws Exception {
        ClubEvent event = openEvent();
        ClubEventEntry entry = entry(event);

        var results = raceDuplicates(
                () -> events.vote(event.getId(), entry.getId(), MEMBER),
                () -> events.vote(event.getId(), entry.getId(), MEMBER));

        assertThat(results.first().myEntryId()).isEqualTo(entry.getId());
        assertThat(results.second().myEntryId()).isEqualTo(entry.getId());
        assertThat(eventVotes.count()).isEqualTo(1);
    }

    @Test
    void duplicateEventRsvpStoresOneRowAndBothCallersSucceed() throws Exception {
        ClubEvent event = openEvent();

        var results = raceDuplicates(
                () -> events.rsvp(event.getId(), MEMBER, "GOING"),
                () -> events.rsvp(event.getId(), MEMBER, "GOING"));

        assertThat(results.first().myRsvpStatus()).isEqualTo(ClubEventRsvp.Status.GOING.name());
        assertThat(results.second().myRsvpStatus()).isEqualTo(ClubEventRsvp.Status.GOING.name());
        assertThat(rsvps.count()).isEqualTo(1);
    }

    @Test
    void duplicateCommunityVoteStoresOneVoteAndBothCallersSucceed() throws Exception {
        CommunityPost post = post();

        raceDuplicates(
                () -> community.vote(MEMBER, post.getId(), 1),
                () -> community.vote(MEMBER, post.getId(), 1));

        var stored = postVotes.findAll();
        assertThat(stored).hasSize(1);
        assertThat(stored.get(0).getValue()).isEqualTo(1);
    }

    @Test
    void duplicateBookmarkStoresOneRowAndBothCallersReportBookmarked() throws Exception {
        CommunityPost post = post();

        var results = raceDuplicates(
                () -> community.toggleBookmark(post.getId(), MEMBER),
                () -> community.toggleBookmark(post.getId(), MEMBER));

        assertThat(results.first()).isTrue();
        assertThat(results.second()).isTrue();
        assertThat(bookmarks.count()).isEqualTo(1);
    }

    @Test
    void sequentialBookmarkStillToggles() {
        CommunityPost post = post();

        assertThat(community.toggleBookmark(post.getId(), MEMBER)).isTrue();
        assertThat(community.toggleBookmark(post.getId(), MEMBER)).isFalse();
        assertThat(bookmarks.count()).isZero();
    }

    @Test
    void sequentialVoteStillChangesAndTogglesOff() {
        CommunityPost post = post();

        community.vote(MEMBER, post.getId(), 1);
        community.vote(MEMBER, post.getId(), -1);
        assertThat(postVotes.findAll()).extracting(v -> v.getValue()).containsExactly(-1);
        community.vote(MEMBER, post.getId(), -1);
        assertThat(postVotes.count()).isZero();
    }

    private record Pair<T>(T first, T second) {}

    /**
     * The first request does its work and holds its transaction open; the duplicate then starts and
     * has to wait on the first one (a row lock or the unique index) until it commits. That makes
     * the "second request lost the race" path deterministic instead of timing-dependent.
     */
    private <T> Pair<T> raceDuplicates(Callable<T> first, Callable<T> second) throws Exception {
        CountDownLatch firstDone = new CountDownLatch(1);
        CountDownLatch allowFirstCommit = new CountDownLatch(1);
        CountDownLatch secondStarted = new CountDownLatch(1);
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var firstRequest = executor.submit(() -> new TransactionTemplate(transactions).execute(status -> {
                try {
                    T result = first.call();
                    firstDone.countDown();
                    if (!allowFirstCommit.await(10, TimeUnit.SECONDS)) throw new AssertionError("First transaction timed out");
                    return result;
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            }));
            assertThat(firstDone.await(10, TimeUnit.SECONDS)).isTrue();
            var secondRequest = executor.submit(() -> {
                secondStarted.countDown();
                return second.call();
            });
            try {
                assertThat(secondStarted.await(5, TimeUnit.SECONDS)).isTrue();
                assertThatThrownBy(() -> secondRequest.get(500, TimeUnit.MILLISECONDS))
                        .isInstanceOf(TimeoutException.class);
            } finally {
                allowFirstCommit.countDown();
            }
            return new Pair<>(firstRequest.get(10, TimeUnit.SECONDS), secondRequest.get(10, TimeUnit.SECONDS));
        }
    }

    private ClubEvent openEvent() {
        ClubEvent event = new ClubEvent();
        event.setTitle("중복 요청 이벤트");
        event.setStartsAt(LocalDateTime.now().minusDays(1));
        event.setEndsAt(LocalDateTime.now().plusDays(1));
        event.setCreatedBy(MEMBER);
        event.setCreatedByName("중복 요청");
        event.setCreatedAt(LocalDateTime.now());
        event.setUpdatedAt(LocalDateTime.now());
        return eventRepository.saveAndFlush(event);
    }

    private ClubEventEntry entry(ClubEvent event) {
        ClubEventEntry entry = new ClubEventEntry();
        entry.setClubEventId(event.getId());
        entry.setTitle("작품");
        entry.setAuthorName("작성자");
        entry.setStoredName("entry.png");
        entry.setOriginalName("entry.png");
        entry.setMimeType("image/png");
        entry.setFileSize(1L);
        entry.setPosition(1);
        entry.setCreatedAt(LocalDateTime.now());
        return entryRepository.saveAndFlush(entry);
    }

    private CommunityPost post() {
        CommunityPost post = new CommunityPost();
        post.setTitle("중복 요청 글");
        post.setContent("본문");
        post.setAuthorStudentId(MEMBER);
        post.setAuthorName("중복 요청");
        return posts.saveAndFlush(post);
    }
}
