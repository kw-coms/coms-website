package com.coms.backend.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;

/** A meeting poll with everyone's answers, for the page that shows the shared grid. */
public record MeetingPollDetailResponse(
        MeetingPollSummaryResponse poll,
        List<Participant> participants
) {
    /** One member's answer. {@code mine} marks the asking member's own row; the student id and generation open the profile. */
    public record Participant(String name, boolean mine, String slots, String studentId,
                              @JsonInclude(JsonInclude.Include.NON_NULL) String generation) {
    }
}
