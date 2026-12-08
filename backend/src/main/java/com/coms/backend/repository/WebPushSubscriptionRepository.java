package com.coms.backend.repository;

import com.coms.backend.domain.WebPushSubscription;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface WebPushSubscriptionRepository extends JpaRepository<WebPushSubscription, Long> {
    Optional<WebPushSubscription> findByEndpoint(String endpoint);

    List<WebPushSubscription> findByMemberStudentIdOrderByCreatedAtAsc(String memberStudentId);

    void deleteByMemberStudentId(String memberStudentId);
}
