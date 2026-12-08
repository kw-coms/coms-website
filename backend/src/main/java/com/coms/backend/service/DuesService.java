package com.coms.backend.service;

import com.coms.backend.domain.*;
import com.coms.backend.dto.DuesDto.*;
import com.coms.backend.repository.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.*;
import java.util.function.Function;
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
                .map(r -> {
                    DuesPeriod p = byId.get(r.getPeriodId());
                    return new Mine(p.getId(), p.getName(), p.getAmount(), p.getDueDate(), p.getGuideText(), r.getStatus(), r.getPaidOn());
                }).toList();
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
        DuesPeriod period = period(id);
        applyPeriod(period, write);
        audit.record(actor, "DUES_PERIOD_UPDATE", TARGET, String.valueOf(id), period.getName() + " / " + period.getAmount() + "원", null);
        return summary(periods.saveAndFlush(period));
    }

    public void deletePeriod(Long id, String actor) {
        DuesPeriod period = period(id);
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
                .sorted(Comparator.comparing(Member::getName, Comparator.nullsLast(String::compareTo)))
                .map(m -> new Candidate(m.getStudentId(), m.getName(), m.getRole())).toList();
    }

    public PeriodDetail update(Long id, BulkWrite write, String actor) {
        DuesPeriod period = period(id);
        LocalDate today = today();
        if (write.status() == DuesRecord.Status.PAID && write.paidOn() != null && write.paidOn().isAfter(today))
            throw badRequest("납부일은 오늘 이후로 정할 수 없습니다.");
        String memo = write.memo() == null ? null : write.memo().trim();
        Map<String, Member> byStudent = membersByStudentId(write.studentIds());
        Map<Long, DuesRecord> rows = records.findByPeriodIdAndMemberIdIn(id, byStudent.values().stream().map(Member::getId).toList()).stream()
                .collect(Collectors.toMap(DuesRecord::getMemberId, Function.identity()));
        for (String studentId : new LinkedHashSet<>(write.studentIds())) {
            Member member = byStudent.get(studentId);
            DuesRecord row = member == null ? null : rows.get(member.getId());
            if (row == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "이 회비 기간의 대상이 아닌 회원이 있습니다.");
        }
        for (String studentId : new LinkedHashSet<>(write.studentIds())) {
            DuesRecord row = rows.get(byStudent.get(studentId).getId());
            DuesRecord.Status before = row.getStatus();
            row.setStatus(write.status());
            row.setPaidOn(write.status() == DuesRecord.Status.PAID ? (write.paidOn() == null ? today : write.paidOn()) : null);
            if (memo != null) row.setMemo(memo.isEmpty() ? null : memo);
            row.setUpdatedAt(LocalDateTime.now(clock));
            records.save(row);
            audit.record(actor, "DUES_RECORD_UPDATE", TARGET, String.valueOf(id),
                    "student=" + studentId + " " + before + "->" + row.getStatus() + (row.getPaidOn() == null ? "" : " paidOn=" + row.getPaidOn())
                            + (memo == null ? "" : " memo=changed"), null);
        }
        records.flush();
        return new PeriodDetail(summary(period), recordViews(id));
    }

    public PeriodDetail addTargets(Long id, TargetWrite write, String actor) {
        DuesPeriod period = period(id);
        Map<String, Member> byStudent = membersByStudentId(write.studentIds());
        Set<Long> existing = records.findByPeriodId(id).stream().map(DuesRecord::getMemberId).collect(Collectors.toSet());
        for (String studentId : new LinkedHashSet<>(write.studentIds())) {
            Member member = byStudent.get(studentId);
            if (member == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "회원을 찾을 수 없습니다.");
            if (existing.add(member.getId())) {
                records.save(newRecord(id, member.getId()));
                audit.record(actor, "DUES_TARGET_ADD", TARGET, String.valueOf(id), "student=" + studentId, null);
            }
        }
        records.flush();
        return new PeriodDetail(summary(period), recordViews(id));
    }

    public PeriodDetail removeTargets(Long id, TargetWrite write, String actor) {
        DuesPeriod period = period(id);
        Map<String, Member> byStudent = membersByStudentId(write.studentIds());
        List<Long> ids = byStudent.values().stream().map(Member::getId).toList();
        Set<Long> present = records.findByPeriodIdAndMemberIdIn(id, ids).stream().map(DuesRecord::getMemberId).collect(Collectors.toSet());
        records.deleteByPeriodIdAndMemberIdIn(id, ids);
        records.flush();
        for (Member member : byStudent.values()) {
            if (present.contains(member.getId())) audit.record(actor, "DUES_TARGET_REMOVE", TARGET, String.valueOf(id), "student=" + member.getStudentId(), null);
        }
        return new PeriodDetail(summary(period), recordViews(id));
    }

    /** Reminds the unpaid, only them, at most once per day per period. Nothing is claimed when nobody is unpaid. */
    public ReminderResult remind(Long id, String actor) {
        DuesPeriod period = period(id);
        Map<Long, Member> byId = members.findAllById(records.findByPeriodIdAndStatus(id, DuesRecord.Status.UNPAID).stream()
                .map(DuesRecord::getMemberId).toList()).stream().collect(Collectors.toMap(Member::getId, Function.identity()));
        if (byId.isEmpty()) return new ReminderResult(0);
        if (periods.claimReminder(id, today()) == 0)
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "오늘은 이미 이 기간의 납부 안내를 보냈습니다. 내일 다시 보낼 수 있습니다.");
        Set<String> recipients = byId.values().stream().map(Member::getStudentId).collect(Collectors.toSet());
        notifications.notifyDuesReminder(recipients, actor, period.getName() + " 회비 납부 안내: 기한 " + period.getDueDate()
                + ", " + period.getAmount() + "원. 회비 현황에서 확인해 주세요.");
        audit.record(actor, "DUES_REMINDER", TARGET, String.valueOf(id), "sent=" + recipients.size(), null);
        return new ReminderResult(recipients.size());
    }

    @Transactional(readOnly = true)
    public List<HistoryView> history(Long id) {
        period(id);
        return auditRows.findByTargetTypeAndTargetIdOrderByCreatedAtDesc(TARGET, String.valueOf(id), PageRequest.of(0, 200)).stream()
                .map(row -> new HistoryView(row.getActorName(), row.getAction(), row.getDetail(), row.getCreatedAt())).toList();
    }

    @Transactional(readOnly = true)
    public String csv(Long id) {
        period(id);
        StringBuilder csv = new StringBuilder("studentId,name,role,status,paidOn,memo\r\n");
        for (RecordView row : recordViews(id)) {
            csv.append(cell(row.studentId())).append(',').append(cell(row.name())).append(',').append(cell(row.role().name())).append(',')
                    .append(cell(row.status().name())).append(',').append(cell(row.paidOn() == null ? "" : row.paidOn().toString())).append(',')
                    .append(cell(row.memo())).append("\r\n");
        }
        return csv.toString();
    }

    /** Account removal: the member's rows go with the account. Audit rows stay, like every other audit record. */
    public void deleteDataForMember(String studentId) {
        if (studentId == null || studentId.isBlank()) return;
        members.findByStudentId(studentId).ifPresent(member -> records.deleteByMemberId(member.getId()));
    }

    public static String cell(String value) {
        String raw = value == null ? "" : value;
        boolean formula = !raw.isEmpty() && "=+-@\t\r".indexOf(raw.charAt(0)) >= 0;
        String safe = raw.replace("\"", "\"\"").replace('\n', ' ').replace('\r', ' ');
        return '"' + (formula ? "'" : "") + safe + '"';
    }

    private List<RecordView> recordViews(Long id) {
        List<DuesRecord> rows = records.findByPeriodId(id);
        Map<Long, Member> byId = members.findAllById(rows.stream().map(DuesRecord::getMemberId).toList()).stream()
                .collect(Collectors.toMap(Member::getId, Function.identity()));
        return rows.stream().filter(r -> byId.containsKey(r.getMemberId())).map(r -> {
            Member m = byId.get(r.getMemberId());
            return new RecordView(m.getStudentId(), m.getName(), m.getRole(), r.getStatus(), r.getPaidOn(), r.getMemo(), r.getUpdatedAt());
        }).sorted(Comparator.comparing(RecordView::name, Comparator.nullsLast(String::compareTo)).thenComparing(RecordView::studentId)).toList();
    }

    private PeriodSummary summary(DuesPeriod p) {
        List<DuesRecord> rows = records.findByPeriodId(p.getId());
        return new PeriodSummary(p.getId(), p.getName(), p.getAmount(), p.getDueDate(), p.getGuideText(),
                rows.stream().filter(r -> r.getStatus() == DuesRecord.Status.PAID).count(),
                rows.stream().filter(r -> r.getStatus() == DuesRecord.Status.UNPAID).count(),
                rows.stream().filter(r -> r.getStatus() == DuesRecord.Status.EXEMPT).count(), p.getLastRemindedOn());
    }

    private void applyPeriod(DuesPeriod period, PeriodWrite write) {
        period.setName(write.name().trim());
        if (period.getName().isEmpty()) throw badRequest("이름을 입력해 주세요.");
        period.setAmount(write.amount());
        period.setDueDate(write.dueDate());
        String guide = write.guideText() == null ? "" : write.guideText().trim();
        period.setGuideText(guide.isEmpty() ? null : guide);
        period.setUpdatedAt(LocalDateTime.now(clock));
    }

    private DuesRecord newRecord(Long periodId, Long memberId) {
        DuesRecord row = new DuesRecord();
        row.setPeriodId(periodId);
        row.setMemberId(memberId);
        row.setUpdatedAt(LocalDateTime.now(clock));
        return row;
    }

    private Map<String, Member> membersByStudentId(List<String> studentIds) {
        return members.findByStudentIdIn(new ArrayList<>(new LinkedHashSet<>(studentIds))).stream()
                .collect(Collectors.toMap(Member::getStudentId, Function.identity()));
    }

    private DuesPeriod period(Long id) {
        return periods.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "회비 기간을 찾을 수 없습니다."));
    }

    private LocalDate today() { return LocalDate.now(clock.withZone(SEOUL)); }
    private static ResponseStatusException badRequest(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, message); }
}
