package com.coms.backend.webpush;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.WebPushSubscription;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.RefreshSessionRepository;
import com.coms.backend.repository.WebPushSubscriptionRepository;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.security.MessageDigest;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;

@Service
public class WebPushSubscriptionService {

    static final int MAX_PER_MEMBER = 10;

    private final WebPushSubscriptionRepository repository;
    private final MemberRepository members;
    private final RefreshSessionRepository refreshSessions;
    private final Clock clock;
    private final TransactionTemplate transaction;

    public WebPushSubscriptionService(WebPushSubscriptionRepository repository, MemberRepository members,
                                      RefreshSessionRepository refreshSessions, Clock clock,
                                      PlatformTransactionManager transactionManager) {
        this.repository = repository;
        this.members = members;
        this.refreshSessions = refreshSessions;
        this.clock = clock;
        this.transaction = new TransactionTemplate(transactionManager);
    }

    /**
     * Registers a device. An endpoint is a bearer address, so a known endpoint is only taken over by
     * someone who proves they hold the same browser keys (same browser, different login); a
     * different key set for another member's endpoint is refused and the row is left alone.
     *
     * @param expectedMemberId the member the browser believes is signed in; a different logged-in
     *                         member (another tab switched accounts meanwhile) is refused with 409
     *                         so a device is never bound to someone who did not choose it
     * @param sessionFamily    the login session making the request; the subscription ends with it
     */
    public void subscribe(String studentId, Long expectedMemberId, String sessionFamily,
                          String endpoint, String p256dh, String auth) {
        if (!WebPushEndpointValidator.isAllowed(endpoint)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "지원하지 않는 알림 주소입니다.");
        }
        if (p256dh == null || auth == null || !WebPushEndpointValidator.areKeysValid(p256dh, auth)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "알림 키가 올바르지 않습니다.");
        }
        String canonical = WebPushEndpointValidator.normalize(endpoint);
        try {
            transaction.executeWithoutResult(status ->
                    upsert(studentId, expectedMemberId, sessionFamily, canonical, p256dh, auth));
        } catch (DataIntegrityViolationException raced) {
            // A concurrent request created the same endpoint first: read it back and apply the same rule.
            transaction.executeWithoutResult(status ->
                    upsert(studentId, expectedMemberId, sessionFamily, canonical, p256dh, auth));
        }
    }

    private void upsert(String studentId, Long expectedMemberId, String sessionFamily,
                        String endpoint, String p256dh, String auth) {
        // The destination member's row lock serialises every register/transfer for that member (the
        // device cap below) and every session revocation (which takes the same lock first).
        Long memberId = members.findWithLockByStudentId(studentId).map(Member::getId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        if (expectedMemberId != null && !expectedMemberId.equals(memberId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "로그인한 계정이 바뀌어 기기를 연결하지 않았습니다.");
        }
        if (sessionFamily != null && !refreshSessions.existsByFamilyAndRevokedAtIsNullAndExpiresAtAfter(
                sessionFamily, LocalDateTime.now(clock))) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        String key = normalize(p256dh);
        String secret = normalize(auth);
        WebPushSubscription subscription = repository.findByEndpoint(endpoint).orElse(null);
        if (subscription != null && !memberId.equals(subscription.getMemberId())
                && !(sameKey(subscription.getP256dh(), key) && sameKey(subscription.getAuth(), secret))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 다른 계정에 연결된 기기입니다.");
        }
        if (subscription == null || !memberId.equals(subscription.getMemberId())) {
            // A new device and a device moving to this member both count against the cap. Oldest
            // devices make room: a member who keeps re-installing should not be locked out.
            List<WebPushSubscription> mine = repository.findByMemberIdOrderByCreatedAtAsc(memberId);
            for (int i = 0; i <= mine.size() - MAX_PER_MEMBER; i++) {
                repository.delete(mine.get(i));
            }
        }
        if (subscription == null) {
            subscription = new WebPushSubscription();
            subscription.setEndpoint(endpoint);
        }
        subscription.setMemberId(memberId);
        subscription.setSessionFamily(sessionFamily);
        subscription.setP256dh(key);
        subscription.setAuth(secret);
        subscription.setFailureCount(0);
        repository.saveAndFlush(subscription);
    }

    /**
     * Idempotent and scoped to the caller. The owner check is part of the DELETE itself, so a
     * rebind that lands between a Java-side check and the delete cannot lose the new owner's row.
     */
    public void unsubscribe(String studentId, String endpoint) {
        if (endpoint == null || !WebPushEndpointValidator.isAllowed(endpoint)) {
            return;
        }
        Long memberId = memberId(studentId);
        repository.deleteByEndpointAndMemberId(WebPushEndpointValidator.normalize(endpoint), memberId);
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
