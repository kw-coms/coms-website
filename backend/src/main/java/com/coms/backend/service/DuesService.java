package com.coms.backend.service;

import com.coms.backend.domain.*;
import com.coms.backend.dto.DuesDto.*;
import com.coms.backend.repository.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.text.Normalizer;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.*;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * 회비 현황. Staff (the admin gate of /api/admin) manage periods and payment states; a member only ever
 * reads their own rows. Rows hang on members.id, so a student number reused later inherits nothing.
 */
@Service
@Transactional
public class DuesService {
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final String TARGET = "DUES_PERIOD";
    private final DuesPeriodRepository periods;
    private final DuesRecordRepository records;
    private final MemberRepository members;
    private final AuditLogService audit;
    private final AuditLogRepository auditRows;
    private final NotificationService notifications;
    private final Clock clock;

    public DuesService(DuesPeriodRepository periods, DuesRecordRepository records, MemberRepository members,
                       AuditLogService audit, AuditLogRepository auditRows, NotificationService notifications, Clock clock) {
        this.periods = periods;
        this.records = records;
        this.members = members;
        this.audit = audit;
        this.auditRows = auditRows;
        this.notifications = notifications;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<Mine> mine(String studentId) {
        Member member = members.findByStudentId(studentId).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        List<DuesRecord> own = records.findByMemberId(member.getId());
        Map<Long, DuesPeriod> byId = periods.findAllById(own.stream().map(DuesRecord::getPeriodId).toList()).stream()
                .collect(Collectors.toMap(DuesPeriod::getId, Function.identity()));
        return own.stream().filter(r -> byId.containsKey(r.getPeriodId()))
                .sorted(Comparator.comparing((DuesRecord r) -> byId.get(r.getPeriodId()).getDueDate()).reversed())
                .map(r -> mineView(byId.get(r.getPeriodId()), r)).toList();
    }

    /**
     * 입금했어요. The caller's own row only (looked up by member, never by a record id from the screen) moves to REPORTED
     * and waits for staff to confirm. A paid or exempt row is left alone.
     */
    public Mine report(String studentId, Long periodId, ReportWrite write) {
        Member member = members.findByStudentId(studentId).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        DuesPeriod period = lockedPeriod(periodId);
        DuesRecord row = records.findByPeriodIdAndMemberId(periodId, member.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "내 회비 항목을 찾을 수 없습니다."));
        if (row.getStatus() != DuesRecord.Status.UNPAID)
            throw new ResponseStatusException(HttpStatus.CONFLICT, row.getStatus() == DuesRecord.Status.REPORTED
                    ? "이미 입금 신고를 남겼습니다. 운영진이 확인할 때까지 기다려 주세요." : "이미 납부 또는 면제로 처리된 항목입니다.");
        DuesRecord.Status before = row.getStatus();
        row.setStatus(DuesRecord.Status.REPORTED);
        row.setReportNote(blankToNull(write == null ? null : write.note()));
        row.setReportedAt(LocalDateTime.now(clock).truncatedTo(java.time.temporal.ChronoUnit.MICROS)); // the column keeps microseconds; a one-click confirm sends this value back
        row.setUpdatedAt(LocalDateTime.now(clock));
        records.saveAndFlush(row);
        // The note stays on the row only; the audit line carries no payment text, so account removal can redact it by prefix.
        // No actor: the member is named only by the prefixed id in the detail, which account removal redacts.
        audit.record(null, "DUES_REPORT", TARGET, String.valueOf(periodId), "member=" + member.getId() + "; " + before + "->REPORTED", null);
        return mineView(period, row);
    }

    private static Mine mineView(DuesPeriod p, DuesRecord r) {
        return new Mine(p.getId(), p.getName(), p.getAmount(), p.getDueDate(), p.getGuideText(), r.getStatus(), r.getPaidOn(), r.getPaidAmount(),
                p.getBankName(), p.getAccountNumber(), p.getAccountHolder(), p.getDepositFormat(), r.getReportNote(), r.getReportedAt());
    }

    @Transactional(readOnly = true)
    public List<PeriodSummary> listPeriods() {
        return periods.findAllByOrderByDueDateDescIdDesc().stream().map(this::summary).toList();
    }

    public PeriodSummary createPeriod(PeriodWrite write, String actor) {
        DuesPeriod period = new DuesPeriod();
        period.setCreatedAt(LocalDateTime.now(clock));
        applyPeriod(period, write);
        period = periods.saveAndFlush(period);
        for (Member member : members.findAll()) {
            if (member.getRole().isAtLeast(Member.Role.USER)) records.save(newRecord(period.getId(), member.getId()));
        }
        audit.record(actor, "DUES_PERIOD_CREATE", TARGET, String.valueOf(period.getId()), period.getName() + " / " + period.getAmount() + "원", null);
        return summary(period);
    }

    public PeriodSummary updatePeriod(Long id, PeriodWrite write, String actor) {
        DuesPeriod period = lockedPeriod(id);
        LocalDate oldDeadline = period.getDueDate();
        applyPeriod(period, write);
        // A moved deadline is a new announcement: the 3-day and 1-day notices fire again for it.
        if (!write.dueDate().equals(oldDeadline)) { period.setReminder3dSentOn(null); period.setReminder1dSentOn(null); }
        audit.record(actor, "DUES_PERIOD_UPDATE", TARGET, String.valueOf(id), period.getName() + " / " + period.getAmount() + "원", null);
        return summary(periods.saveAndFlush(period));
    }

    public void deletePeriod(Long id, String actor) {
        DuesPeriod period = lockedPeriod(id);
        records.deleteByPeriodId(id);
        periods.delete(period);
        audit.record(actor, "DUES_PERIOD_DELETE", TARGET, String.valueOf(id), period.getName(), null);
    }

    @Transactional(readOnly = true)
    public PeriodDetail detail(Long id) {
        DuesPeriod period = period(id);
        return new PeriodDetail(summary(period), recordViews(id));
    }

    @Transactional(readOnly = true)
    public List<Candidate> candidates(Long id) {
        period(id);
        Set<Long> in = records.findByPeriodId(id).stream().map(DuesRecord::getMemberId).collect(Collectors.toSet());
        return members.findAll().stream().filter(m -> !in.contains(m.getId()))
                .sorted(Comparator.comparing((Member m) -> !m.getRole().isAtLeast(Member.Role.USER)).thenComparing(Member::getName, Comparator.nullsLast(String::compareTo)))
                .map(m -> new Candidate(m.getId(), m.getStudentId(), m.getName(), m.getRole(), m.getRole().isAtLeast(Member.Role.USER))).toList();
    }

    public PeriodDetail update(Long id, BulkWrite write, String actor) {
        DuesPeriod period = lockedPeriod(id);
        LocalDate today = today();
        DuesRecord.Status target = DuesRecord.Status.valueOf(write.status().name());
        Long actorId = members.findByStudentId(actor).map(Member::getId).orElse(null);
        if (target == DuesRecord.Status.PAID && write.paidOn() != null && write.paidOn().isAfter(today))
            throw badRequest("납부일은 오늘 이후로 정할 수 없습니다.");
        String memo = write.memo() == null ? "" : write.memo().trim();
        List<DuesRecord> rows = selected(id, write.recordIds());
        if (write.expectedReportedAt() != null && rows.stream().anyMatch(r -> r.getStatus() != DuesRecord.Status.REPORTED
                || !write.expectedReportedAt().equals(r.getReportedAt())))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "다른 운영진이 먼저 처리했습니다. 화면을 새로고침해 주세요.");
        for (DuesRecord row : rows) {
            DuesRecord.Status before = row.getStatus();
            LocalDate paidBefore = row.getPaidOn();
            row.setStatus(target);
            // A blank date keeps the date already on record; only a first payment defaults to today.
            row.setPaidOn(target != DuesRecord.Status.PAID ? null
                    : write.paidOn() != null ? write.paidOn() : paidBefore != null ? paidBefore : today);
            // A confirmed payment keeps the member's report; any other outcome closes it.
            // Who confirmed and what was paid are fixed at the moment the row becomes PAID; re-saving a PAID row keeps them.
            if (target != DuesRecord.Status.PAID) { row.setConfirmedBy(null); row.setPaidAmount(null); }
            else if (before != DuesRecord.Status.PAID) { row.setConfirmedBy(actorId); row.setPaidAmount(period.getAmount()); }
            if (target != DuesRecord.Status.PAID) { row.setReportNote(null); row.setReportedAt(null); }
            if (Boolean.TRUE.equals(write.clearMemo())) row.setMemo(null);
            else if (!memo.isEmpty()) row.setMemo(memo);
            row.setUpdatedAt(LocalDateTime.now(clock));
            records.save(row);
            audit.record(actor, "DUES_RECORD_UPDATE", TARGET, String.valueOf(id),
                    "member=" + row.getMemberId() + "; " + before + "->" + row.getStatus() + "; paidOn=" + paidBefore + "->" + row.getPaidOn()
                            + (Boolean.TRUE.equals(write.clearMemo()) ? "; memo=cleared" : memo.isEmpty() ? "" : "; memo=changed"), null);
        }
        records.flush();
        return new PeriodDetail(summary(period), recordViews(id));
    }

    public PeriodDetail addTargets(Long id, AddTargets write, String actor) {
        DuesPeriod period = lockedPeriod(id);
        Set<Long> wanted = new LinkedHashSet<>(write.memberIds());
        Map<Long, Member> found = members.findAllById(wanted).stream().collect(Collectors.toMap(Member::getId, Function.identity()));
        if (found.size() != wanted.size()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "회원을 찾을 수 없습니다. 화면을 새로고침해 주세요.");
        Set<Long> existing = records.findByPeriodId(id).stream().map(DuesRecord::getMemberId).collect(Collectors.toSet());
        for (Long memberId : wanted) {
            if (existing.add(memberId)) {
                records.save(newRecord(id, memberId));
                audit.record(actor, "DUES_TARGET_ADD", TARGET, String.valueOf(id), "member=" + memberId + ";", null);
            }
        }
        records.flush();
        return new PeriodDetail(summary(period), recordViews(id));
    }

    public PeriodDetail removeTargets(Long id, RemoveTargets write, String actor) {
        DuesPeriod period = lockedPeriod(id);
        List<DuesRecord> rows = selected(id, write.recordIds());
        records.deleteAll(rows);
        records.flush();
        for (DuesRecord row : rows) audit.record(actor, "DUES_TARGET_REMOVE", TARGET, String.valueOf(id), "member=" + row.getMemberId() + ";", null);
        return new PeriodDetail(summary(period), recordViews(id));
    }

    /**
     * Reminds the unpaid, only them, at most once per day. The period row is locked first, so a payment being
     * recorded right now either lands before this reads the list or waits for it. Each recipient is then locked by
     * member PK (the lock account purge takes): a member removed in the meantime is skipped, and the notification
     * and push go to the member that was picked, never to whoever holds that student number later.
     * The day is claimed only when at least one notification was made.
     */
    public ReminderResult remind(Long id, String actor) {
        DuesPeriod period = lockedPeriod(id);
        LocalDate today = today();
        if (period.getLastRemindedOn() != null && !period.getLastRemindedOn().isBefore(today))
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "오늘은 이미 이 기간의 납부 안내를 보냈습니다. 내일 다시 보낼 수 있습니다.");
        Set<String> recipients = unpaidRecipients(id);
        if (recipients.isEmpty()) return new ReminderResult(0);
        notifications.notifyDuesReminder(recipients, actor, period.getName() + " 회비 납부 안내: 기한 " + period.getDueDate()
                + ", " + period.getAmount() + "원. 회비 현황에서 확인해 주세요.");
        period.setLastRemindedOn(today);
        periods.saveAndFlush(period);
        audit.record(actor, "DUES_REMINDER", TARGET, String.valueOf(id), "sent=" + recipients.size(), null);
        return new ReminderResult(recipients.size());
    }

    /** Unpaid, not reported: someone who says they paid is not nagged. */
    private Set<String> unpaidRecipients(Long periodId) {
        List<Long> unpaid = records.findByPeriodIdAndStatus(periodId, DuesRecord.Status.UNPAID).stream().map(DuesRecord::getMemberId).toList();
        if (unpaid.isEmpty()) return Set.of();
        return members.lockAllByIdIn(unpaid).stream()
                .filter(m -> m.getRole().isAtLeast(Member.Role.USER)).map(Member::getStudentId).collect(Collectors.toSet());
    }

    /** Periods whose deadline is 1 to 3 days away: the only ones the daily job may need to remind. */
    @Transactional(readOnly = true)
    public List<Long> periodsNearDeadline() {
        LocalDate today = today();
        return periods.findByDueDateBetween(today.plusDays(1), today.plusDays(3)).stream().map(DuesPeriod::getId).toList();
    }

    /**
     * The automatic notice: once at 3 days (2 or 3 days left, so a missed run still catches up) and once at 1 day before
     * the deadline. The marker is set only when someone was notified, under the same period lock as the manual reminder.
     */
    public int remindBeforeDeadline(Long id) {
        DuesPeriod period = lockedPeriod(id);
        LocalDate today = today();
        long left = java.time.temporal.ChronoUnit.DAYS.between(today, period.getDueDate());
        boolean lastNotice = left == 1;
        if (!lastNotice && (left < 2 || left > 3)) return 0;
        if ((lastNotice ? period.getReminder1dSentOn() : period.getReminder3dSentOn()) != null) return 0;
        Set<String> recipients = unpaidRecipients(id);
        if (recipients.isEmpty()) return 0;
        notifications.notifyDuesReminder(recipients, null, period.getName() + " 회비 납부 기한이 " + left + "일 남았습니다 (" + period.getDueDate()
                + ", " + period.getAmount() + "원). 회비 현황에서 확인해 주세요.");
        if (lastNotice) period.setReminder1dSentOn(today); else period.setReminder3dSentOn(today);
        periods.saveAndFlush(period);
        audit.record(null, "DUES_AUTO_REMINDER", TARGET, String.valueOf(id), "daysLeft=" + left + "; sent=" + recipients.size(), null);
        return recipients.size();
    }

    @Transactional(readOnly = true)
    public List<HistoryView> history(Long id) {
        period(id);
        List<AuditLog> rows = auditRows.findByTargetTypeAndTargetIdOrderByCreatedAtDesc(TARGET, String.valueOf(id), PageRequest.of(0, 200));
        Pattern ref = Pattern.compile("^member=(\\d+);");
        Set<Long> ids = new HashSet<>();
        for (AuditLog row : rows) {
            Matcher m = row.getDetail() == null ? null : ref.matcher(row.getDetail());
            if (m != null && m.find()) ids.add(Long.valueOf(m.group(1)));
        }
        Map<Long, Member> byId = members.findAllById(ids).stream().collect(Collectors.toMap(Member::getId, Function.identity()));
        return rows.stream().map(row -> {
            String detail = row.getDetail();
            Matcher m = detail == null ? null : ref.matcher(detail);
            if (m != null && m.find()) {
                Member who = byId.get(Long.valueOf(m.group(1)));
                detail = (who == null ? "탈퇴한 회원" : who.getName() + "(" + who.getStudentId() + ")") + ";" + detail.substring(m.end());
            }
            return new HistoryView(row.getActorName(), row.getAction(), detail, row.getCreatedAt());
        }).toList();
    }

    public String csv(Long id, String actor) {
        period(id);
        StringBuilder csv = new StringBuilder("studentId,name,role,status,paidOn,memo,reportNote\r\n");
        for (RecordView row : recordViews(id)) {
            csv.append(cell(row.studentId())).append(',').append(cell(row.name())).append(',').append(cell(row.role().name())).append(',')
                    .append(cell(row.status().name())).append(',').append(cell(row.paidOn() == null ? "" : row.paidOn().toString())).append(',')
                    .append(cell(row.memo())).append(',').append(cell(row.reportNote())).append("\r\n");
        }
        audit.record(actor, "DUES_EXPORT", TARGET, String.valueOf(id), "rows=" + recordViews(id).size(), null);
        return csv.toString();
    }

    /**
     * Account removal: the member's rows go with the account, and the audit lines that name them lose the member and
     * the payment details (action, actor and time stay). Runs under the purge's member lock.
     */
    public void deleteDataForMember(String studentId) {
        if (studentId == null || studentId.isBlank()) return;
        members.findByStudentId(studentId).ifPresent(member -> {
            records.deleteByMemberId(member.getId());
            auditRows.redactDetailByPrefix(TARGET, "member=" + member.getId() + ";%", "(탈퇴한 회원의 기록 삭제됨)");
        });
    }

    /** A cell that a spreadsheet would run as a formula gets a leading quote, judged after NFKC (full-width ＝) and without leading blanks. */
    public static String cell(String value) {
        String raw = value == null ? "" : value;
        String folded = Normalizer.normalize(raw, Normalizer.Form.NFKC);
        int i = 0;
        while (i < folded.length() && (Character.isWhitespace(folded.charAt(i)) || Character.isISOControl(folded.charAt(i)) || folded.charAt(i) == '\u200B' || folded.charAt(i) == '\uFEFF')) i++;
        boolean formula = (i < folded.length() && "=+-@".indexOf(folded.charAt(i)) >= 0) || (!raw.isEmpty() && "\t\r".indexOf(raw.charAt(0)) >= 0);
        String safe = raw.replace("\"", "\"\"").replace('\n', ' ').replace('\r', ' ');
        return '"' + (formula ? "'" : "") + safe + '"';
    }

    private List<RecordView> recordViews(Long id) {
        List<DuesRecord> rows = records.findByPeriodId(id);
        Map<Long, Member> byId = members.findAllById(rows.stream().map(DuesRecord::getMemberId).toList()).stream()
                .collect(Collectors.toMap(Member::getId, Function.identity()));
        Map<Long, Member> confirmers = members.findAllById(rows.stream().map(DuesRecord::getConfirmedBy).filter(Objects::nonNull).toList()).stream()
                .collect(Collectors.toMap(Member::getId, Function.identity()));
        return rows.stream().filter(r -> byId.containsKey(r.getMemberId())).map(r -> {
            Member m = byId.get(r.getMemberId());
            Member by = r.getConfirmedBy() == null ? null : confirmers.get(r.getConfirmedBy());
            return new RecordView(r.getId(), m.getId(), m.getStudentId(), m.getName(), m.getRole(), r.getStatus(), r.getPaidOn(), r.getPaidAmount(), r.getMemo(), r.getUpdatedAt(),
                    r.getReportNote(), r.getReportedAt(), by == null ? null : by.getName());
        }).sorted(Comparator.comparing(RecordView::name, Comparator.nullsLast(String::compareTo)).thenComparing(RecordView::studentId)).toList();
    }

    private PeriodSummary summary(DuesPeriod p) {
        List<DuesRecord> rows = records.findByPeriodId(p.getId());
        return new PeriodSummary(p.getId(), p.getName(), p.getAmount(), p.getDueDate(), p.getGuideText(),
                rows.stream().filter(r -> r.getStatus() == DuesRecord.Status.PAID).count(),
                rows.stream().filter(r -> r.getStatus() == DuesRecord.Status.UNPAID).count(),
                rows.stream().filter(r -> r.getStatus() == DuesRecord.Status.EXEMPT).count(), p.getLastRemindedOn(),
                // What was recorded at payment time; rows paid before that was stored count at the period's amount.
                rows.stream().filter(r -> r.getStatus() == DuesRecord.Status.PAID).mapToLong(r -> r.getPaidAmount() != null ? r.getPaidAmount() : p.getAmount()).sum(),
                p.getBankName(), p.getAccountNumber(), p.getAccountHolder(), p.getDepositFormat(),
                rows.stream().filter(r -> r.getStatus() == DuesRecord.Status.REPORTED).count());
    }

    private void applyPeriod(DuesPeriod period, PeriodWrite write) {
        period.setName(write.name().trim());
        if (period.getName().isEmpty()) throw badRequest("이름을 입력해 주세요.");
        period.setAmount(write.amount());
        period.setDueDate(write.dueDate());
        // An omitted field keeps what is stored; only an explicit empty string clears it.
        period.setGuideText(keepOrSet(period.getGuideText(), write.guideText()));
        period.setBankName(keepOrSet(period.getBankName(), write.bankName()));
        period.setAccountNumber(keepOrSet(period.getAccountNumber(), write.accountNumber()));
        period.setAccountHolder(keepOrSet(period.getAccountHolder(), write.accountHolder()));
        period.setDepositFormat(keepOrSet(period.getDepositFormat(), write.depositFormat()));
        period.setUpdatedAt(LocalDateTime.now(clock));
    }

    private DuesRecord newRecord(Long periodId, Long memberId) {
        DuesRecord row = new DuesRecord();
        row.setPeriodId(periodId);
        row.setMemberId(memberId);
        row.setUpdatedAt(LocalDateTime.now(clock));
        return row;
    }

    /** The rows picked in the screen, all of which must still belong to this period (a stale pick is rejected, never remapped). */
    private List<DuesRecord> selected(Long periodId, List<Long> recordIds) {
        Set<Long> wanted = new LinkedHashSet<>(recordIds);
        List<DuesRecord> rows = records.findAllById(wanted);
        if (rows.size() != wanted.size() || rows.stream().anyMatch(r -> !r.getPeriodId().equals(periodId)))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "선택한 항목이 바뀌었습니다. 화면을 새로고침한 뒤 다시 선택해 주세요.");
        return rows;
    }

    private DuesPeriod lockedPeriod(Long id) {
        return periods.findByIdForUpdate(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "회비 기간을 찾을 수 없습니다."));
    }

    private DuesPeriod period(Long id) {
        return periods.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "회비 기간을 찾을 수 없습니다."));
    }

    private static String keepOrSet(String current, String incoming) { return incoming == null ? current : blankToNull(incoming); }

    private static String blankToNull(String value) {
        String trimmed = value == null ? "" : value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private LocalDate today() { return LocalDate.now(clock.withZone(SEOUL)); }
    private static ResponseStatusException badRequest(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, message); }
}
