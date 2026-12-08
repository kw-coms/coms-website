package com.coms.backend.repository;

import com.coms.backend.domain.RoomBlock;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.List;

public interface RoomBlockRepository extends JpaRepository<RoomBlock, Long> {
    @Query("select b from RoomBlock b where b.startAt < :end and b.endAt > :start order by b.startAt")
    List<RoomBlock> findOverlapping(@Param("start") LocalDateTime start, @Param("end") LocalDateTime end);

    @Modifying
    @Query("delete from RoomBlock b where b.endAt < :cutoff")
    int deleteEndedBefore(@Param("cutoff") LocalDateTime cutoff);
}
