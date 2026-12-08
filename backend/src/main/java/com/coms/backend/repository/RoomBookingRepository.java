package com.coms.backend.repository;

import com.coms.backend.domain.RoomBooking;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.List;

public interface RoomBookingRepository extends JpaRepository<RoomBooking, Long> {
    /** Requested and approved bookings in the range: the ones that hold a slot. */
    default List<RoomBooking> findOverlapping(LocalDateTime start, LocalDateTime end) {
        return findOverlapping(start, end, RoomBooking.Status.ACTIVE);
    }

    @Query("select b from RoomBooking b where b.startAt < :end and b.endAt > :start and b.status in :statuses order by b.startAt")
    List<RoomBooking> findOverlapping(@Param("start") LocalDateTime start, @Param("end") LocalDateTime end, @Param("statuses") List<RoomBooking.Status> statuses);

    /** What a viewer may see in the range: every slot-holding booking plus all of their own, whatever its state. */
    @Query("select b from RoomBooking b where b.startAt < :end and b.endAt > :start and (b.status in :active or b.memberId = :me) order by b.startAt")
    List<RoomBooking> findVisible(@Param("start") LocalDateTime start, @Param("end") LocalDateTime end, @Param("me") Long me, @Param("active") List<RoomBooking.Status> active);

    default long countUpcoming(Long memberId, LocalDateTime now) {
        return countByMemberIdAndStatusInAndEndAtAfter(memberId, RoomBooking.Status.ACTIVE, now);
    }

    long countByMemberIdAndStatusInAndEndAtAfter(Long memberId, List<RoomBooking.Status> statuses, LocalDateTime now);

    /** Oldest first. */
    List<RoomBooking> findByStatusAndStartAtAfterOrderByCreatedAtAscIdAsc(RoomBooking.Status status, LocalDateTime now);

    List<RoomBooking> findByStatusAndStartAtLessThanEqual(RoomBooking.Status status, LocalDateTime now);

    @Modifying
    @Query("delete from RoomBooking b where b.memberId = :memberId")
    void deleteByMemberId(@Param("memberId") Long memberId);

    @Modifying
    @Query("delete from RoomBooking b where b.endAt < :cutoff")
    int deleteEndedBefore(@Param("cutoff") LocalDateTime cutoff);
}
