package com.coms.backend.webpush;

import com.coms.backend.domain.WebPushSubscription;
import com.coms.backend.repository.WebPushSubscriptionRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

@Service
@Transactional
public class WebPushSubscriptionService {

    static final int MAX_PER_MEMBER = 10;

    private final WebPushSubscriptionRepository repository;

    public WebPushSubscriptionService(WebPushSubscriptionRepository repository) {
        this.repository = repository;
    }

    /** Upserts by endpoint; an endpoint already known is rebound to the calling member. */
    public void subscribe(String memberStudentId, String endpoint, String p256dh, String auth) {
        if (!WebPushEndpointValidator.isAllowed(endpoint)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "지원하지 않는 알림 주소입니다.");
        }
        if (p256dh == null || auth == null || !WebPushEndpointValidator.areKeysValid(p256dh, auth)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "알림 키가 올바르지 않습니다.");
        }
        WebPushSubscription subscription = repository.findByEndpoint(endpoint).orElse(null);
        if (subscription == null) {
            List<WebPushSubscription> mine = repository.findByMemberStudentIdOrderByCreatedAtAsc(memberStudentId);
            // Oldest devices make room: a member who keeps re-installing should not be locked out.
            for (int i = 0; i <= mine.size() - MAX_PER_MEMBER; i++) {
                repository.delete(mine.get(i));
            }
            subscription = new WebPushSubscription();
            subscription.setEndpoint(endpoint);
        }
        subscription.setMemberStudentId(memberStudentId);
        subscription.setP256dh(p256dh);
        subscription.setAuth(auth);
        subscription.setFailureCount(0);
        repository.save(subscription);
    }

    /** Idempotent and scoped to the caller: someone else's endpoint is left alone. */
    public void unsubscribe(String memberStudentId, String endpoint) {
        if (endpoint == null) {
            return;
        }
        repository.findByEndpoint(endpoint)
                .filter(existing -> memberStudentId.equals(existing.getMemberStudentId()))
                .ifPresent(repository::delete);
    }
}
