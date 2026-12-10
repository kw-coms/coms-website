package com.coms.backend.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * A meeting poll as the list shows it. {@code mine}, {@code canDelete} and {@code answered}
 * are about the member asking; {@code creatorProfileId} and {@code creatorGeneration} let the name open the profile.
 */
public record MeetingPollSummaryResponse(
        Long id,
        String title,
        String description,
        String creatorName,
        boolean mine,
        boolean canDelete,
        List<LocalDate> dates,
        int startMinute,
        int endMinute,
        int slotMinutes,
        LocalDateTime createdAt,
        int participantCount,
        boolean answered,
        Long studyGroupId,
        boolean confirmed,
        String creatorProfileId,
        @JsonInclude(JsonInclude.Include.NON_NULL) String creatorGeneration
) {
}
