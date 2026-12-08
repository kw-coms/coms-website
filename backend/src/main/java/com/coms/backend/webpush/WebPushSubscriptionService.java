package com.coms.backend.webpush;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.WebPushSubscription;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.WebPushSubscriptionRepository;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.security.MessageDigest;
import java.util.List;

@Service
public class WebPushSubscriptionService {

    static final int MAX_PER_MEMBER = 10;

    private final WebPushSubscriptionRepository repository;
    private final MemberRepository members;
    private final TransactionTemplate transaction;

    public WebPushSubscriptionService(WebPushSubscriptionRepository repository, MemberRepository members,
                                      PlatformTransactionManager transactionManager) {
        this.repository = repository;
        this.members = members;
        this.transaction = new TransactionTemplate(transactionManager);
    }

    /**
     * Registers a device. An endpoint is a bearer address, so a known endpoint is only taken over by
     * someone who proves they hold the same browser keys (same browser, different login); a
     * different key set for another member's endpoint is refused and the row is left alone.
     */
    public void subscribe(String studentId, String endpoint, String p256dh, String auth) {
        if (!WebPushEndpointValidator.isAllowed(endpoint)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "지원하지 않는 알림 주소입니다.");
        }
        if (p256dh == null || auth == null || !WebPushEndpointValidator.areKeysValid(p256dh, auth)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "알림 키가 올바르지 않습니다.");
        }
        Long memberId = memberId(studentId);
        try {
            transaction.executeWithoutResult(status -> upsert(memberId, endpoint, p256dh, auth));
        } catch (DataIntegrityViolationException raced) {
            // A concurrent request created the same endpoint first: read it back and apply the same rule.
            transaction.executeWithoutResult(status -> upsert(memberId, endpoint, p256dh, auth));
        }
    }

    private void upsert(Long memberId, String endpoint, String p256dh, String auth) {
        String key = normalize(p256dh);
        String secret = normalize(auth);
        WebPushSubscription subscription = repository.findByEndpoint(endpoint).orElse(null);
        if (subscription == null) {
            List<WebPushSubscription> mine = repository.findByMemberIdOrderByCreatedAtAsc(memberId);
            // Oldest devices make room: a member who keeps re-installing should not be locked out.
            for (int i = 0; i <= mine.size() - MAX_PER_MEMBER; i++) {
                repository.delete(mine.get(i));
            }
            subscription = new WebPushSubscription();
            subscription.setEndpoint(endpoint);
        } else if (!memberId.equals(subscription.getMemberId())
                && !(sameKey(subscription.getP256dh(), key) && sameKey(subscription.getAuth(), secret))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 다른 계정에 연결된 기기입니다.");
        }
        subscription.setMemberId(memberId);
        subscription.setP256dh(key);
        subscription.setAuth(secret);
        subscription.setFailureCount(0);
        repository.saveAndFlush(subscription);
    }

    /** Idempotent and scoped to the caller: someone else's endpoint is left alone. */
    public void unsubscribe(String studentId, String endpoint) {
        if (endpoint == null) {
            return;
        }
        Long memberId = memberId(studentId);
        transaction.executeWithoutResult(status -> repository.findByEndpoint(endpoint)
                .filter(existing -> memberId.equals(existing.getMemberId()))
                .ifPresent(repository::delete));
    }

    private Long memberId(String studentId) {
        return members.findByStudentId(studentId).map(Member::getId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    }

    private static String normalize(String base64Url) {
        return WebPushCrypto.b64(WebPushCrypto.unb64(base64Url));
    }

    private static boolean sameKey(String stored, String submitted) {
        return MessageDigest.isEqual(WebPushCrypto.unb64(stored), WebPushCrypto.unb64(submitted));
    }
}
