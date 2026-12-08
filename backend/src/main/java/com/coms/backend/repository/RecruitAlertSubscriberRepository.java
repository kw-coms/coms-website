package com.coms.backend.repository;

import com.coms.backend.domain.RecruitAlertSubscriber;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface RecruitAlertSubscriberRepository extends JpaRepository<RecruitAlertSubscriber, Long> {
    Optional<RecruitAlertSubscriber> findByEmail(String email);

    Optional<RecruitAlertSubscriber> findByConfirmToken(String token);

    Optional<RecruitAlertSubscriber> findByUnsubscribeToken(String token);

    List<RecruitAlertSubscriber> findByConfirmedTrueAndNotifiedAtIsNullOrderByIdAsc(Pageable page);

    List<RecruitAlertSubscriber> findAllByOrderByIdDesc();

    @Query("select s from RecruitAlertSubscriber s where s.confirmed = false and s.confirmMailPending = true "
            + "and (s.confirmMailNextAt is null or s.confirmMailNextAt <= :now) order by s.id")
    List<RecruitAlertSubscriber> findPendingConfirmations(LocalDateTime now, Pageable page);

    long countByLastConfirmSentAtAfter(LocalDateTime since);

    @Modifying
    @Query("delete from RecruitAlertSubscriber s where s.createdAt < :cutoff or (s.confirmed = false and s.createdAt < :unconfirmedCutoff)")
    int purge(LocalDateTime cutoff, LocalDateTime unconfirmedCutoff);
}
