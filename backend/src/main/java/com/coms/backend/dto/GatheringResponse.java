package com.coms.backend.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.LocalDateTime;

/**
 * A gathering as the list shows it. {@code mine}, {@code canManage} and {@code joined} are
 * about the member asking. {@code full} is true when a limit is set and reached.
 */
public record GatheringResponse(
        Long id,
        Long opportunityId,
        String title,
        String description,
        String creatorName,
        boolean mine,
        boolean canManage,
        Integer capacity,
        String noteLabel,
        LocalDateTime closesAt,
        boolean open,
        boolean full,
        int participantCount,
        boolean joined,
        LocalDateTime createdAt,
        /** Who opened it: the profile id for the link and the "60기 홍길동" name tag; both are what the profile page shows. */
        String creatorProfileId,
        @JsonInclude(JsonInclude.Include.NON_NULL) String creatorGeneration
) {
}
