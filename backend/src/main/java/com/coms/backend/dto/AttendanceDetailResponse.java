package com.coms.backend.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.LocalDateTime;
import java.util.List;

/** An attendance check with who checked in, for members who may run attendance. */
public record AttendanceDetailResponse(
        AttendanceSessionResponse session,
        List<Attendee> attendees
) {
    /** One check-in; the profile id and generation let the name open the profile. */
    public record Attendee(String name, LocalDateTime checkedAt, String profileId,
                           @JsonInclude(JsonInclude.Include.NON_NULL) String generation) {
    }
}
