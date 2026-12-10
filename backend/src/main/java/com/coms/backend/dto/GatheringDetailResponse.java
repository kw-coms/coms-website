package com.coms.backend.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.LocalDateTime;
import java.util.List;

/** A gathering with who signed up, in the order they did. */
public record GatheringDetailResponse(
        GatheringResponse gathering,
        List<GatheringParticipant> participants
) {
    /**
     * One name on the gathering, with the profile id and generation that open the profile and read "60기 홍길동".
     * Only signed-in members reach this list. {@code note} is sent to
     * whoever may manage the gathering and to the member who wrote it, and is null for
     * everyone else.
     */
    public record GatheringParticipant(Long id, String name, boolean mine, String note, LocalDateTime signedUpAt,
                                       String profileId, @JsonInclude(JsonInclude.Include.NON_NULL) String generation) {
    }
}
