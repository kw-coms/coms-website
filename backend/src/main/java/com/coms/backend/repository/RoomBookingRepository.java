package com.coms.backend.repository;

import com.coms.backend.domain.RoomBooking;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.List;

public interface RoomBookingRepository extends JpaRepository<RoomBooking, Long> {
    /**
     * Bookings in the range that hold a slot: approved ones, and requests still waiting whose start has not passed
     * (a stale request holds nothing, so the gap before the expiry job runs does not block anyone).
     */
    @Query("select b from RoomBooking b where b.startAt < :end and b.endAt > :start and (b.status = com.coms.backend.domain.RoomBooking.Status.APPROVED or (b.status = com.coms.backend.domain.RoomBooking.Status.REQUESTED and b.startAt > :now)) order by b.startAt")
    List<RoomBooking> findOverlapping(@Param("start") LocalDateTime start, @Param("end") LocalDateTime end, @Param("now") LocalDateTime now);

    /** What a viewer may see in the range: every slot-holding booking plus all of their own, whatever its state. */
    @Query("select b from RoomBooking b where b.startAt < :end and b.endAt > :start and (b.memberId = :me or b.status = com.coms.backend.domain.RoomBooking.Status.APPROVED or (b.status = com.coms.backend.domain.RoomBooking.Status.REQUESTED and b.startAt > :now)) order by b.startAt")
    List<RoomBooking> findVisible(@Param("start") LocalDateTime start, @Param("end") LocalDateTime end, @Param("me") Long me, @Param("now") LocalDateTime now);

    @Query("select count(b) from RoomBooking b where b.memberId = :member and b.endAt > :now and (b.status = com.coms.backend.domain.RoomBooking.Status.APPROVED or (b.status = com.coms.backend.domain.RoomBooking.Status.REQUESTED and b.startAt > :now))")
    long countUpcoming(@Param("member") Long memberId, @Param("now") LocalDateTime now);

    /** A group's bookings that still hold a slot and have not ended. */
    @Query("select b from RoomBooking b where b.studyGroupId = :group and b.endAt > :now and (b.status = com.coms.backend.domain.RoomBooking.Status.APPROVED or (b.status = com.coms.backend.domain.RoomBooking.Status.REQUESTED and b.startAt > :now)) order by b.startAt")
    List<RoomBooking> findUpcomingForGroup(@Param("group") Long groupId, @Param("now") LocalDateTime now);

    long countByMemberIdAndCreatedAtAfter(Long memberId, LocalDateTime since);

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
