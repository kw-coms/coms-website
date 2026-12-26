package com.coms.backend.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import java.time.LocalDate;

/** What every full member may read about a study's rounds. Kept apart from StudyAttendanceDto.Session, so a field added for members never reaches outsiders. */
public final class StudyLogDto {
    private StudyLogDto() {}

    @Schema(name = "StudyLogEntry")
    public record Entry(Long id, int roundNo, LocalDate date, String topic,
                        @Schema(description = "What was done; null when nobody wrote it down") String log,
                        @Schema(description = "null when no attendance was taken") Integer presentCount, long materialCount) {}
}
