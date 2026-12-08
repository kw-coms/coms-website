package com.coms.backend.webpush;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.WebPushSubscription;
import com.coms.backend.repository.BannedStudentRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.WebPushSubscriptionRepository;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class WebPushSubscriptionTest {

    private static final String ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc";
    private static final Long ALICE = 1L;
    private static final Long BOB = 2L;
    private final WebPushSubscriptionRepository repository = mock(WebPushSubscriptionRepository.class);
    private final MemberRepository members = mock(MemberRepository.class);
    private final WebPushSubscriptionService service =
            new WebPushSubscriptionService(repository, members, mock(PlatformTransactionManager.class));
    private final String p256dh = newKey();
    private final String auth = WebPushCrypto.b64(new byte[16]);

    WebPushSubscriptionTest() {
        member("alice", ALICE);
        member("bob", BOB);
    }

    private void member(String studentId, Long id) {
        Member member = mock(Member.class);
        when(member.getId()).thenReturn(id);
        when(members.findByStudentId(studentId)).thenReturn(Optional.of(member));
    }

    private static String newKey() {
        return WebPushCrypto.b64(WebPushCrypto.publicKeyBytes(WebPushCrypto.generateKeyPair().getPublic()));
    }

    private static WebPushSubscription owned(Long owner, String endpoint) {
        WebPushSubscription subscription = new WebPushSubscription();
        subscription.setMemberId(owner);
        subscription.setEndpoint(endpoint);
        return subscription;
    }

    private WebPushSubscription aliceRow() {
        WebPushSubscription row = owned(ALICE, ENDPOINT);
        row.setP256dh(p256dh);
        row.setAuth(auth);
        when(repository.findByEndpoint(ENDPOINT)).thenReturn(Optional.of(row));
        return row;
    }

    @Test
    void anotherMemberCannotDeleteMySubscription() {
        WebPushSubscription mine = aliceRow();

        service.unsubscribe("bob", ENDPOINT);
        verify(repository, never()).delete(any());

        service.unsubscribe("alice", ENDPOINT);
        verify(repository).delete(mine);
    }

    @Test
    void anotherMemberWithOtherKeysCannotTakeOverMyEndpoint() {
        WebPushSubscription mine = aliceRow();
        String otherAuth = WebPushCrypto.b64(new byte[]{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16});

        assertThatThrownBy(() -> service.subscribe("bob", ENDPOINT, newKey(), otherAuth))
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> assertThat(e.getStatusCode().value()).isEqualTo(409));
        assertThatThrownBy(() -> service.subscribe("bob", ENDPOINT, p256dh, otherAuth))
                .isInstanceOf(ResponseStatusException.class);

        assertThat(mine.getMemberId()).isEqualTo(ALICE);
        assertThat(mine.getP256dh()).isEqualTo(p256dh);
        verify(repository, never()).saveAndFlush(any());
    }

    @Test
    void sameBrowserKeysRebindToTheCurrentMember() {
        WebPushSubscription row = aliceRow();
        row.setFailureCount(3);

        service.subscribe("bob", ENDPOINT, p256dh, auth);

        assertThat(row.getMemberId()).isEqualTo(BOB);
        assertThat(row.getFailureCount()).isZero();
        verify(repository).saveAndFlush(row);
    }

    @Test
    void theOwnerCanRefreshTheirKeys() {
        WebPushSubscription row = aliceRow();
        String fresh = newKey();

        service.subscribe("alice", ENDPOINT, fresh, auth);

        assertThat(row.getMemberId()).isEqualTo(ALICE);
        assertThat(row.getP256dh()).isEqualTo(fresh);
        verify(repository).saveAndFlush(row);
    }

    @Test
    void aRaceOnTheUniqueEndpointIsJudgedAgainstTheWinnersRow() {
        WebPushSubscription winner = owned(ALICE, ENDPOINT);
        winner.setP256dh(p256dh);
        winner.setAuth(auth);
        when(repository.findByEndpoint(ENDPOINT)).thenReturn(Optional.empty()).thenReturn(Optional.of(winner));
        when(repository.saveAndFlush(any())).thenThrow(new DataIntegrityViolationException("duplicate"));

        assertThatThrownBy(() -> service.subscribe("bob", ENDPOINT, newKey(), auth))
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> assertThat(e.getStatusCode().value()).isEqualTo(409));
        assertThat(winner.getMemberId()).isEqualTo(ALICE);
    }

    @Test
    void rejectsEndpointsAndKeysThatFailValidation() {
        assertThatThrownBy(() -> service.subscribe("alice", "https://169.254.169.254/x", p256dh, auth))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> service.subscribe("alice", ENDPOINT, p256dh, WebPushCrypto.b64(new byte[3])))
                .isInstanceOf(ResponseStatusException.class);
        verify(repository, never()).saveAndFlush(any());
    }

    @Test
    void theElevenDeviceEvictsTheOldest() {
        List<WebPushSubscription> mine = new ArrayList<>();
        for (int i = 0; i < WebPushSubscriptionService.MAX_PER_MEMBER; i++) {
            mine.add(owned(ALICE, "https://fcm.googleapis.com/fcm/send/" + i));
        }
        when(repository.findByEndpoint(ENDPOINT)).thenReturn(Optional.empty());
        when(repository.findByMemberIdOrderByCreatedAtAsc(ALICE)).thenReturn(mine);

        service.subscribe("alice", ENDPOINT, p256dh, auth);

        verify(repository).delete(mine.get(0));
        verify(repository, never()).delete(mine.get(1));
    }

    @Test
    void aMemberThatNoLongerExistsGetsNoPush() {
        WebPushKeyService keyService = mock(WebPushKeyService.class);
        WebPushSender sender = new WebPushSender(repository, keyService, members, mock(BannedStudentRepository.class), "");

        sender.sendToMember("withdrawn", "t", "b", Map.of());

        verify(repository, never()).findByMemberIdOrderByCreatedAtAsc(any());
        verify(keyService, never()).keys();
    }

    @Test
    void goneSubscriptionsArePrunedAndRepeatedFailuresDropThem() {
        WebPushSubscriptionRepository repo = mock(WebPushSubscriptionRepository.class);
        WebPushSender sender = new WebPushSender(repo, mock(WebPushKeyService.class), mock(MemberRepository.class),
                mock(BannedStudentRepository.class), "");

        WebPushSubscription gone = owned(ALICE, ENDPOINT);
        sender.record(gone, 410);
        verify(repo).delete(gone);

        WebPushSubscription flaky = owned(ALICE, ENDPOINT);
        for (int i = 1; i < WebPushSender.MAX_CONSECUTIVE_FAILURES; i++) {
            sender.record(flaky, 503);
        }
        verify(repo, never()).delete(flaky);
        assertThat(flaky.getFailureCount()).isEqualTo(WebPushSender.MAX_CONSECUTIVE_FAILURES - 1);
        sender.record(flaky, 429);
        verify(repo).delete(flaky);

        WebPushSubscription recovered = owned(ALICE, ENDPOINT);
        recovered.setFailureCount(3);
        sender.record(recovered, 201);
        assertThat(recovered.getFailureCount()).isZero();
        assertThat(recovered.getLastSuccessAt()).isNotNull();
    }

    @Test
    void payloadUrlStaysSameOriginAndBodyIsTrimmed() {
        assertThat(WebPushSender.urlFor(Map.of("url", "https://evil.example/x"))).isEqualTo("/");
        assertThat(WebPushSender.urlFor(Map.of("url", "//evil.example/x"))).isEqualTo("/");
        assertThat(WebPushSender.urlFor(Map.of("url", "/study/groups/3"))).isEqualTo("/study/groups/3");
        assertThat(WebPushSender.urlFor(Map.of("postId", "9"))).isEqualTo("/community/9");
        assertThat(WebPushSender.urlFor(Map.of("noticeId", "4"))).isEqualTo("/notices/4");
        assertThat(WebPushSender.payload("t", "x".repeat(500), Map.of()).get("body")).hasSize(120);
    }
}
