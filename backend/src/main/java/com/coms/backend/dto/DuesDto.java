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
                              @NotNull LocalDate dueDate, @Size(max = 1000) String guideText,
                              @Size(max = 40) String bankName, @Size(max = 40) String accountNumber,
                              @Size(max = 40) String accountHolder, @Size(max = 80) String depositFormat) {}
    @Schema(name = "DuesPeriodSummary")
    public record PeriodSummary(Long id, String name, int amount, LocalDate dueDate, String guideText,
                                long paid, long unpaid, long exempt, LocalDate lastRemindedOn, long collected,
                                String bankName, String accountNumber, String accountHolder, String depositFormat, long reported) {}
    @Schema(name = "DuesRecordView", description = "Staff only. `id` is the period-scoped record id that edits and removals must send.")
    public record RecordView(Long id, Long memberId, String studentId, String name, Member.Role role, DuesRecord.Status status,
                             LocalDate paidOn, Integer paidAmount, String memo, LocalDateTime updatedAt,
                             String reportNote, LocalDateTime reportedAt, String confirmedByName) {}
    @Schema(name = "DuesPeriodDetail")
    public record PeriodDetail(PeriodSummary period, List<RecordView> records) {}
    @Schema(name = "DuesCandidate", description = "eligible: USER rank or above (a member who joined the full-member tier after the period was made)")
    public record Candidate(Long memberId, String studentId, String name, Member.Role role, boolean eligible) {}
    @Schema(name = "DuesBulkWrite", description = "paidOn blank keeps an existing payment date. memo blank keeps memos; clearMemo wipes them")
    public record BulkWrite(@NotEmpty @Size(max = 500) List<@NotNull Long> recordIds, @NotNull WriteStatus status,
                            LocalDate paidOn, @Size(max = 500) String memo, Boolean clearMemo,
                            @Schema(description = "One-click confirm: the report time the screen showed. A row no longer REPORTED at that time is refused with 409.")
                            LocalDateTime expectedReportedAt) {}
    /** What staff may set. REPORTED is only ever set by the member, so it is not accepted here. */
    @Schema(name = "DuesWriteStatus")
    public enum WriteStatus { UNPAID, PAID, EXEMPT }
    @Schema(name = "DuesAddTargets")
    public record AddTargets(@NotEmpty @Size(max = 500) List<@NotNull Long> memberIds) {}
    @Schema(name = "DuesRemoveTargets")
    public record RemoveTargets(@NotEmpty @Size(max = 500) List<@NotNull Long> recordIds) {}
    @Schema(name = "DuesReminderResult")
    public record ReminderResult(int sent) {}
    @Schema(name = "DuesHistoryView")
    public record HistoryView(String actorName, String action, String detail, LocalDateTime createdAt) {}
    @Schema(name = "DuesMine", description = "A member's own row plus the period's payment guide. No staff memo and no other member's data.")
    public record Mine(Long periodId, String name, int amount, LocalDate dueDate, String guideText,
                       DuesRecord.Status status, LocalDate paidOn, Integer paidAmount,
                       String bankName, String accountNumber, String accountHolder, String depositFormat,
                       String reportNote, LocalDateTime reportedAt) {}
    @Schema(name = "DuesReportWrite", description = "A member says they have paid; staff confirm it. note is optional.")
    public record ReportWrite(@Size(max = 200) String note) {}
}
