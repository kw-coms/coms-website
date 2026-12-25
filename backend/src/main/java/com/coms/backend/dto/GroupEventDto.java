package com.coms.backend.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.time.LocalDateTime;

public final class GroupEventDto {
    private GroupEventDto() {}
    @Schema(name = "GroupEventConfirm", description = "Picks one slot of a group poll: its date and start minute (from midnight)")
    public record Confirm(@NotNull LocalDate date, @NotNull Integer startMinute,
                          @Size(max = 160) String title, @Size(max = 200) String place) {}
    @Schema(name = "GroupEventView")
    public record View(Long id, String title, LocalDateTime startsAt, String place, Long pollId,
                       @Schema(description = "The round this meeting was confirmed into") Long studySessionId) {}
}
