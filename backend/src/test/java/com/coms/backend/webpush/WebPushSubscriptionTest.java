package com.coms.backend.webpush;

import com.coms.backend.domain.WebPushSubscription;
import com.coms.backend.repository.BannedStudentRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.WebPushSubscriptionRepository;
import org.junit.jupiter.api.Test;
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
    private final WebPushSubscriptionRepository repository = mock(WebPushSubscriptionRepository.class);
    private final WebPushSubscriptionService service = new WebPushSubscriptionService(repository);
    private final String p256dh = WebPushCrypto.b64(WebPushCrypto.publicKeyBytes(WebPushCrypto.generateKeyPair().getPublic()));
    private final String auth = WebPushCrypto.b64(new byte[16]);

    private static WebPushSubscription owned(String owner, String endpoint) {
        WebPushSubscription subscription = new WebPushSubscription();
        subscription.setMemberStudentId(owner);
        subscription.setEndpoint(endpoint);
        return subscription;
    }

    @Test
    void anotherMemberCannotDeleteMySubscription() {
        WebPushSubscription mine = owned("2026000001", ENDPOINT);
        when(repository.findByEndpoint(ENDPOINT)).thenReturn(Optional.of(mine));

        service.unsubscribe("2026000002", ENDPOINT);
        verify(repository, never()).delete(any());

        service.unsubscribe("2026000001", ENDPOINT);
        verify(repository).delete(mine);
    }

    @Test
    void subscribingRebindsAKnownEndpointToTheCaller() {
        WebPushSubscription existing = owned("2026000001", ENDPOINT);
        existing.setFailureCount(3);
        when(repository.findByEndpoint(ENDPOINT)).thenReturn(Optional.of(existing));

        service.subscribe("2026000002", ENDPOINT, p256dh, auth);

        assertThat(existing.getMemberStudentId()).isEqualTo("2026000002");
        assertThat(existing.getFailureCount()).isZero();
        verify(repository).save(existing);
    }

    @Test
    void rejectsEndpointsAndKeysThatFailValidation() {
        assertThatThrownBy(() -> service.subscribe("2026000001", "https://169.254.169.254/x", p256dh, auth))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> service.subscribe("2026000001", ENDPOINT, p256dh, WebPushCrypto.b64(new byte[3])))
                .isInstanceOf(ResponseStatusException.class);
        verify(repository, never()).save(any());
    }

    @Test
    void theElevenDeviceEvictsTheOldest() {
        List<WebPushSubscription> mine = new ArrayList<>();
        for (int i = 0; i < WebPushSubscriptionService.MAX_PER_MEMBER; i++) {
            mine.add(owned("2026000001", "https://fcm.googleapis.com/fcm/send/" + i));
        }
        when(repository.findByEndpoint(ENDPOINT)).thenReturn(Optional.empty());
        when(repository.findByMemberStudentIdOrderByCreatedAtAsc("2026000001")).thenReturn(mine);

        service.subscribe("2026000001", ENDPOINT, p256dh, auth);

        verify(repository).delete(mine.get(0));
        verify(repository, never()).delete(mine.get(1));
    }

    @Test
    void goneSubscriptionsArePrunedAndRepeatedFailuresDropThem() {
        WebPushSubscriptionRepository repo = mock(WebPushSubscriptionRepository.class);
        WebPushSender sender = new WebPushSender(repo, mock(WebPushKeyService.class), mock(MemberRepository.class),
                mock(BannedStudentRepository.class), "");

        WebPushSubscription gone = owned("2026000001", ENDPOINT);
        sender.record(gone, 410);
        verify(repo).delete(gone);

        WebPushSubscription flaky = owned("2026000001", ENDPOINT);
        for (int i = 1; i < WebPushSender.MAX_CONSECUTIVE_FAILURES; i++) {
            sender.record(flaky, 503);
        }
        verify(repo, never()).delete(flaky);
        assertThat(flaky.getFailureCount()).isEqualTo(WebPushSender.MAX_CONSECUTIVE_FAILURES - 1);
        sender.record(flaky, 429);
        verify(repo).delete(flaky);

        WebPushSubscription recovered = owned("2026000001", ENDPOINT);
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
