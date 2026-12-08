package com.coms.backend.repository;

import com.coms.backend.domain.RoomBooking;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.List;

public interface RoomBookingRepository extends JpaRepository<RoomBooking, Long> {
    @Query("select b from RoomBooking b where b.startAt < :end and b.endAt > :start order by b.startAt")
    List<RoomBooking> findOverlapping(@Param("start") LocalDateTime start, @Param("end") LocalDateTime end);

    long countByMemberIdAndEndAtAfter(Long memberId, LocalDateTime now);

    List<RoomBooking> findByMemberIdAndEndAtAfterOrderByStartAtAsc(Long memberId, LocalDateTime now);

    @Modifying
    @Query("delete from RoomBooking b where b.memberId = :memberId")
    void deleteByMemberId(@Param("memberId") Long memberId);

    @Modifying
    @Query("delete from RoomBooking b where b.endAt < :cutoff")
    int deleteEndedBefore(@Param("cutoff") LocalDateTime cutoff);
}
