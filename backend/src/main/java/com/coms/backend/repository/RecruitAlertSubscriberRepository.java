package com.coms.backend.repository;

import com.coms.backend.domain.RecruitAlertSubscriber;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import org.springframework.transaction.annotation.Transactional;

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

    // 확인 메일 일꾼은 자기 기록 칸만 조건부로 고친다: 그 사이 확인된 행을 오래된 사본으로 덮어쓰면 안 된다.
    @Transactional
    @Modifying
    @Query("update RecruitAlertSubscriber s set s.confirmMailPending = false, s.confirmMailAttempts = 0, s.lastConfirmSentAt = :now "
            + "where s.id = :id and s.confirmedAt is null")
    int markConfirmMailSent(Long id, LocalDateTime now);

    @Transactional
    @Modifying
    @Query("update RecruitAlertSubscriber s set s.confirmMailPending = :pending, s.confirmMailAttempts = :attempts, s.confirmMailNextAt = :next "
            + "where s.id = :id and s.confirmedAt is null")
    int markConfirmMailFailed(Long id, boolean pending, int attempts, LocalDateTime next);

    @Modifying
    @Query("delete from RecruitAlertSubscriber s where s.createdAt < :cutoff or (s.confirmed = false and coalesce(s.confirmTokenIssuedAt, s.createdAt) < :unconfirmedCutoff)")
    int purge(LocalDateTime cutoff, LocalDateTime unconfirmedCutoff);
}
