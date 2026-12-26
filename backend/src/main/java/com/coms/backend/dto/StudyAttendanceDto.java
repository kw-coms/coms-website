package com.coms.backend.dto;

import com.coms.backend.domain.AttendanceRecord;
import com.coms.backend.domain.StudySessionLink;
import com.fasterxml.jackson.annotation.JsonInclude;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

public final class StudyAttendanceDto {
    private StudyAttendanceDto() {}

    @Schema(name = "StudySessionWrite")
    public record Write(@NotNull LocalDate date, @NotBlank @Size(max = 160) String topic, @Size(max = 5000) String notes,
                        @Schema(description = "Required when editing an existing round") Long version,
                        @Schema(description = "HH:mm; null keeps, blank clears") String startTime,
                        @Schema(description = "null keeps, blank clears") @Size(max = 200) String place,
                        @Schema(description = "https addresses, 10 at most; null keeps, [] clears") @Size(max = 10) List<StudySessionLink> links,
                        @Schema(description = "STUDY only; null keeps, blank removes the homework, its deadline and what members handed in") @Size(max = 5000) String homework,
                        @Schema(description = "Asia/Seoul local time; null keeps") LocalDateTime homeworkDueAt,
                        @Schema(description = "true removes only the deadline") Boolean clearHomeworkDue,
                        @Schema(description = "STUDY only: what was done, readable by every full member; null keeps, blank clears") @Size(max = 5000) String log) {
        /** What a screen from before the round form sends: everything newer stays as it is. */
        public Write(LocalDate date, String topic, String notes, Long version) {
            this(date, topic, notes, version, null, null, null, null, null, null, null);
        }
    }
    @Schema(name = "StudyHomeworkWrite")
    public record HomeworkWrite(@Size(max = 1000) String note) {}
    @Schema(name = "StudyMyHomework")
    public record MyHomework(String note, LocalDateTime doneAt, boolean late) {}
    @Schema(name = "StudyHomeworkRow", description = "For whoever runs the study only; doneAt is null for a member who is not done")
    public record HomeworkRow(String profileId, String name, String generation, String note, LocalDateTime doneAt, boolean late) {}
    @Schema(name = "StudyAttendanceOpen")
    public record Open(@NotNull @Min(5) @Max(180) Integer minutes) {}
    @Schema(name = "StudyAttendanceMark")
    public record Mark(@NotNull AttendanceRecord.Status status) {}
    @Schema(name = "StudySessionView")
    public record Session(Long id, Long groupId, int roundNo, LocalDate date, String topic, String notes,
                          Long attendanceSessionId, boolean attendanceOpen, String attendanceCode, long version,
                          String startTime, String place, List<StudySessionLink> links, String homework, LocalDateTime homeworkDueAt,
                          @Schema(description = "Approved members other than the leader who are done") int homeworkDoneCount, int homeworkTotal,
                          @Schema(description = "The viewer's own; null when not done") MyHomework myHomework, String log) {}
    @Schema(name = "StudyAttendanceRosterRow")
    public record RosterRow(String studentId, String name, AttendanceRecord.Status status,
                            AttendanceRecord.Source source, LocalDateTime checkedAt, boolean approvedMember,
                            @JsonInclude(JsonInclude.Include.NON_NULL) String generation,
                            @JsonInclude(JsonInclude.Include.NON_NULL) String profileId) {}
    @Schema(name = "StudyAttendanceRoster")
    public record Roster(List<RosterRow> members) {}
    @Schema(name = "StudyAttendanceRate")
    public record Rate(String studentId, String name, int attended, int eligible, double rate,
                       @JsonInclude(JsonInclude.Include.NON_NULL) String generation,
                       @JsonInclude(JsonInclude.Include.NON_NULL) String profileId) {}
}
