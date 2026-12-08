package com.coms.backend.dto;

import com.coms.backend.domain.DuesRecord;
import com.coms.backend.domain.Member;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

public final class DuesDto {
    private DuesDto() {}
    @Schema(name = "DuesPeriodWrite")
    public record PeriodWrite(@NotBlank @Size(max = 80) String name, @NotNull @Min(0) @Max(10_000_000) Integer amount,
                              @NotNull LocalDate dueDate, @Size(max = 1000) String guideText) {}
    @Schema(name = "DuesPeriodSummary")
    public record PeriodSummary(Long id, String name, int amount, LocalDate dueDate, String guideText,
                                long paid, long unpaid, long exempt, LocalDate lastRemindedOn) {}
    @Schema(name = "DuesRecordView", description = "Staff only: carries the student id and the memo")
    public record RecordView(String studentId, String name, Member.Role role, DuesRecord.Status status, LocalDate paidOn,
                             String memo, LocalDateTime updatedAt) {}
    @Schema(name = "DuesPeriodDetail")
    public record PeriodDetail(PeriodSummary period, List<RecordView> records) {}
    @Schema(name = "DuesCandidate")
    public record Candidate(String studentId, String name, Member.Role role) {}
    @Schema(name = "DuesBulkWrite", description = "memo: null keeps, blank clears")
    public record BulkWrite(@NotEmpty @Size(max = 500) List<@NotBlank String> studentIds, @NotNull DuesRecord.Status status,
                            LocalDate paidOn, @Size(max = 500) String memo) {}
    @Schema(name = "DuesTargetWrite")
    public record TargetWrite(@NotEmpty @Size(max = 500) List<@NotBlank String> studentIds) {}
    @Schema(name = "DuesReminderResult")
    public record ReminderResult(int sent) {}
    @Schema(name = "DuesHistoryView")
    public record HistoryView(String actorName, String action, String detail, LocalDateTime createdAt) {}
    @Schema(name = "DuesMine", description = "A member's own row. No memo and no other member's data.")
    public record Mine(Long periodId, String name, int amount, LocalDate dueDate, String guideText,
                       DuesRecord.Status status, LocalDate paidOn) {}
}
