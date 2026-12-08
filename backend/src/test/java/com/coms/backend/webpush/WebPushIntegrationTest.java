package com.coms.backend.webpush;

import com.coms.backend.config.StudyConcurrencyDatabase;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.WebPushSubscription;
import com.coms.backend.repository.BannedStudentRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.RefreshSessionRepository;
import com.coms.backend.repository.WebPushSubscriptionRepository;
import com.coms.backend.repository.WebPushVapidKeyRepository;
import com.coms.backend.service.RefreshSessionService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The parts of web push that only a real database can prove: insert-only key creation, conditional
 * writes after a slow send, and subscriptions that end with their login session. Runs on PostgreSQL
 * when COMS_PG_TEST_URL is set (CI), else on H2.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "storage.location=./build/test-uploads/web-push-it"
})
class WebPushIntegrationTest extends StudyConcurrencyDatabase {

    private static final String ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc";

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        StudyConcurrencyDatabase.configure(registry, "webpush_it");
    }

    @Autowired private WebPushSubscriptionRepository subscriptions;
    @Autowired private WebPushVapidKeyRepository vapidKeys;
    @Autowired private MemberRepository members;
    @Autowired private RefreshSessionRepository sessions;
    @Autowired private BannedStudentRepository banned;
    @Autowired private RefreshSessionService sessionService;
    @Autowired private WebPushSubscriptionService subscriptionService;
    @Autowired private PlatformTransactionManager transactionManager;
    @Autowired private JdbcTemplate jdbc;

    private final HttpClient http = mock(HttpClient.class);
    private WebPushSender sender;
    private Long alice;
    private Long bob;
    private final String p256dh = WebPushCrypto.b64(WebPushCrypto.publicKeyBytes(WebPushCrypto.generateKeyPair().getPublic()));
    private final String auth = WebPushCrypto.b64(new byte[16]);

    @BeforeEach
    void setUp() {
        cleanUp();
        alice = member("2026000201");
        bob = member("2026000202");
        sender = new WebPushSender(subscriptions, sessions, new WebPushKeyService(vapidKeys, "", ""), members, banned,
                "", http);
    }

    @AfterEach
    void cleanUp() {
        subscriptions.deleteAll();
        sessions.deleteAll();
        members.deleteAll();
        vapidKeys.deleteAll();
    }

    private Long member(String studentId) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("푸시" + studentId);
        member.setEmail(studentId + "@example.com");
        member.setPassword("unused");
        member.setRole(Member.Role.USER);
        member.setEmailVerified(true);
        return members.save(member).getId();
    }

    private void inTransaction(Runnable work) {
        new TransactionTemplate(transactionManager).executeWithoutResult(status -> work.run());
    }

    @SuppressWarnings("unchecked")
    private static CompletableFuture<HttpResponse<Void>> respond(int status) {
        HttpResponse<Void> response = mock(HttpResponse.class);
        when(response.statusCode()).thenReturn(status);
        return CompletableFuture.completedFuture(response);
    }

    private void answerWith(int status) {
        when(http.sendAsync(any(HttpRequest.class), any(HttpResponse.BodyHandler.class))).thenAnswer(i -> respond(status));
    }

    private WebPushSubscription row(String endpoint) {
        return subscriptions.findByEndpoint(endpoint).orElseThrow();
    }

    @Test
    void creatingTheVapidKeyTwiceLeavesOneKeyAndTheSecondInstanceServesTheWinner() {
        String first = new WebPushKeyService(vapidKeys, "", "").keys().publicKey();

        // A second instance that had already seen an empty table now runs its insert: it must not
        // replace the committed key (a merge-style save would have).
        String otherPublic = WebPushCrypto.b64(WebPushCrypto.publicKeyBytes(WebPushCrypto.generateKeyPair().getPublic()));
        int inserted = vapidKeys.insertIfAbsent(1L, otherPublic, "unused", LocalDateTime.now());

        assertThat(inserted).isZero();
        assertThat(vapidKeys.count()).isEqualTo(1);
        assertThat(new WebPushKeyService(vapidKeys, "", "").keys().publicKey()).isEqualTo(first);
        assertThat(vapidKeys.findById(1L).orElseThrow().getPublicKey()).isEqualTo(first);
    }

    @Test
    void aSendThatOutlivesARebindDoesNotRestoreTheOldOwnerOrDeleteTheNewOnes() {
        for (int status : new int[]{201, 410, 400, 503}) {
            subscriptions.deleteAll();
            subscriptionService.subscribe("2026000201", alice, null, ENDPOINT, p256dh, auth);
            // While the provider is "slow", the same browser signs in as bob and takes the device over.
            when(http.sendAsync(any(HttpRequest.class), any(HttpResponse.BodyHandler.class))).thenAnswer(i -> {
                subscriptionService.subscribe("2026000202", bob, null, ENDPOINT, p256dh, auth);
                return respond(status);
            });

            sender.sendToMember(alice, "t", "b", Map.of());

            WebPushSubscription after = row(ENDPOINT);
            assertThat(after.getMemberId()).as("status %d: owner", status).isEqualTo(bob);
            assertThat(after.getFailureCount()).as("status %d: failures", status).isZero();
            assertThat(after.getLastSuccessAt()).as("status %d: last success", status).isNull();
        }
    }

    @Test
    void sendsAreSignedForTheCanonicalOriginOfTheEndpoint() {
        subscriptionService.subscribe("2026000201", alice, null, "https://FCM.googleapis.com:443/fcm/send/abc", p256dh, auth);
        answerWith(201);

        sender.sendToMember(alice, "t", "b", Map.of());

        ArgumentCaptor<HttpRequest> request = ArgumentCaptor.forClass(HttpRequest.class);
        verify(http).sendAsync(request.capture(), any(HttpResponse.BodyHandler.class));
        assertThat(request.getValue().uri().toString()).isEqualTo(ENDPOINT);
        String authorization = request.getValue().headers().firstValue("Authorization").orElseThrow();
        Matcher jwt = Pattern.compile("t=([^.]+)\\.([^.]+)\\.").matcher(authorization);
        assertThat(jwt.find()).isTrue();
        String claims = new String(WebPushCrypto.unb64(jwt.group(2)), StandardCharsets.UTF_8);
        assertThat(claims).contains("\"aud\":\"https://fcm.googleapis.com\"");
        assertThat(row(ENDPOINT).getEndpoint()).isEqualTo(ENDPOINT);
        assertThat(row(ENDPOINT).getLastSuccessAt()).isNotNull();
    }

    @Test
    void throttlingAndOutagesNeverDeleteButRejectedRequestsDo() {
        subscriptionService.subscribe("2026000201", alice, null, ENDPOINT, p256dh, auth);

        for (int status : new int[]{429, 503, 500, 429, 503, 500, 429, 503, 500, 429, 503, 500}) {
            answerWith(status);
            sender.sendToMember(alice, "t", "b", Map.of());
        }
        assertThat(row(ENDPOINT).getFailureCount()).isZero();

        answerWith(201);
        sender.sendToMember(alice, "t", "b", Map.of());
        assertThat(row(ENDPOINT).getLastSuccessAt()).isNotNull();

        answerWith(403);
        for (int i = 0; i < WebPushSender.MAX_CONSECUTIVE_FAILURES; i++) {
            sender.sendToMember(alice, "t", "b", Map.of());
        }
        assertThat(subscriptions.findByEndpoint(ENDPOINT)).isEmpty();
    }

    @Test
    void goneAndLongSilentDevicesAreRemoved() {
        subscriptionService.subscribe("2026000201", alice, null, ENDPOINT, p256dh, auth);
        answerWith(410);
        sender.sendToMember(alice, "t", "b", Map.of());
        assertThat(subscriptions.findByEndpoint(ENDPOINT)).isEmpty();

        subscriptionService.subscribe("2026000201", alice, null, ENDPOINT, p256dh, auth);
        WebPushSubscription stale = row(ENDPOINT);
        stale.setLastSuccessAt(LocalDateTime.now().minusDays(31));
        subscriptions.save(stale);
        answerWith(503);
        sender.sendToMember(alice, "t", "b", Map.of());
        assertThat(subscriptions.findByEndpoint(ENDPOINT)).isEmpty();
    }

    @Test
    void aSubscriptionEndsWithTheLoginSessionThatRegisteredIt() {
        String family = sessionService.openSession("2026000201", false).family();
        subscriptionService.subscribe("2026000201", alice, family, ENDPOINT, p256dh, auth);
        assertThat(row(ENDPOINT).getSessionFamily()).isEqualTo(family);

        sessionService.revokeFamily(family);

        assertThat(subscriptions.findByEndpoint(ENDPOINT)).isEmpty();
        assertThatThrownBy(() -> subscriptionService.subscribe("2026000201", alice, family, ENDPOINT, p256dh, auth))
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> assertThat(e.getStatusCode().value()).isEqualTo(401));
    }

    @Test
    void passwordChangeAndAdminResetStyleRevocationEndEverySubscriptionOfTheMember() {
        String one = sessionService.openSession("2026000201", false).family();
        String two = sessionService.openSession("2026000201", false).family();
        subscriptionService.subscribe("2026000201", alice, one, ENDPOINT, p256dh, auth);
        subscriptionService.subscribe("2026000201", alice, two, "https://fcm.googleapis.com/fcm/send/second", p256dh, auth);
        String bobFamily = sessionService.openSession("2026000202", false).family();
        subscriptionService.subscribe("2026000202", bob, bobFamily, "https://fcm.googleapis.com/fcm/send/bobs", p256dh, auth);

        sessionService.revokeAllForStudent("2026000201");

        assertThat(subscriptions.findByMemberIdOrderByCreatedAtAsc(alice)).isEmpty();
        assertThat(subscriptions.findByMemberIdOrderByCreatedAtAsc(bob)).hasSize(1);
    }

    @Test
    void aSessionThatEndedWithoutLogoutStopsDeliveryAndTheRowIsRemoved() {
        String family = sessionService.openSession("2026000201", false).family();
        subscriptionService.subscribe("2026000201", alice, family, ENDPOINT, p256dh, auth);
        // Revoked underneath (expiry/direct row change): no service call cleaned the subscription.
        inTransaction(() -> sessions.revokeFamily(family, LocalDateTime.now()));

        sender.sendToMember(alice, "t", "b", Map.of());

        verify(http, never()).sendAsync(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
        assertThat(subscriptions.findByEndpoint(ENDPOINT)).isEmpty();
    }

    @Test
    void theRetentionSweepRemovesSubscriptionsWhoseSessionIsNoLongerLive() {
        String live = sessionService.openSession("2026000201", false).family();
        String dead = sessionService.openSession("2026000202", false).family();
        subscriptionService.subscribe("2026000201", alice, live, ENDPOINT, p256dh, auth);
        subscriptionService.subscribe("2026000202", bob, dead, "https://fcm.googleapis.com/fcm/send/bobs", p256dh, auth);
        inTransaction(() -> sessions.revokeFamily(dead, LocalDateTime.now()));

        int removed = new TransactionTemplate(transactionManager)
                .execute(status -> subscriptions.deleteWithoutLiveSession(LocalDateTime.now()));

        assertThat(removed).isEqualTo(1);
        assertThat(subscriptions.findByMemberIdOrderByCreatedAtAsc(alice)).hasSize(1);
    }

    @Test
    void aDeviceMovingToAMemberCountsAgainstTheirDeviceCap() {
        for (int i = 0; i < WebPushSubscriptionService.MAX_PER_MEMBER; i++) {
            subscriptionService.subscribe("2026000201", alice, null, "https://fcm.googleapis.com/fcm/send/a" + i, p256dh, auth);
        }
        subscriptionService.subscribe("2026000202", bob, null, ENDPOINT, p256dh, auth);

        subscriptionService.subscribe("2026000201", alice, null, ENDPOINT, p256dh, auth);

        List<WebPushSubscription> mine = subscriptions.findByMemberIdOrderByCreatedAtAsc(alice);
        assertThat(mine).hasSize(WebPushSubscriptionService.MAX_PER_MEMBER);
        assertThat(mine).extracting(WebPushSubscription::getEndpoint).contains(ENDPOINT)
                .doesNotContain("https://fcm.googleapis.com/fcm/send/a0");
    }

    @Test
    void aBrowserThatBelievesAnotherMemberIsSignedInDoesNotBindToTheCurrentOne() {
        assertThatThrownBy(() -> subscriptionService.subscribe("2026000202", alice, null, ENDPOINT, p256dh, auth))
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> assertThat(e.getStatusCode().value()).isEqualTo(409));
        assertThat(subscriptions.findByEndpoint(ENDPOINT)).isEmpty();
    }

    @Test
    void aQueuedJobForAMemberThatNoLongerExistsDoesNotReachAReplacementAccount() {
        subscriptionService.subscribe("2026000201", alice, null, ENDPOINT, p256dh, auth);
        // The job captured alice's primary key; her account is deleted and a new one reuses the 학번.
        subscriptions.deleteAll();
        members.deleteById(alice);
        Long replacement = member("2026000201");
        subscriptionService.subscribe("2026000201", replacement, null, "https://fcm.googleapis.com/fcm/send/new", p256dh, auth);
        answerWith(201);

        sender.sendToMember(alice, "t", "b", Map.of());

        verify(http, never()).sendAsync(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
    }

    @Test
    void deletingAMemberRemovesTheirSubscriptionsInTheDatabase() {
        Assumptions.assumeTrue(System.getenv("COMS_PG_TEST_URL") != null,
                "the foreign key comes from the Flyway migration, which only runs on PostgreSQL");
        subscriptionService.subscribe("2026000201", alice, null, ENDPOINT, p256dh, auth);

        jdbc.update("DELETE FROM members WHERE id = ?", alice);

        assertThat(subscriptions.findByEndpoint(ENDPOINT)).isEmpty();
    }
}
