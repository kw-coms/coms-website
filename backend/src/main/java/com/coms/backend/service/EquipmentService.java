package com.coms.backend.service;

import com.coms.backend.domain.Equipment;
import com.coms.backend.domain.EquipmentLoan;
import com.coms.backend.domain.Member;
import com.coms.backend.dto.BookingDto;
import com.coms.backend.repository.EquipmentLoanRepository;
import com.coms.backend.repository.EquipmentRepository;
import com.coms.backend.repository.MemberRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Equipment loans. A full member asks to borrow one unit for up to 14 days; those who may run
 * club activities approve, refuse and take returns. Every change to a loan takes the item's row lock
 * first and reads the loan again, so decisions cannot cross and approved loans never pass the stock
 * on any day.
 */
@Service
@Transactional
public class EquipmentService {
    static final int MAX_LOAN_DAYS = 14;
    static final int MAX_DAYS_AHEAD = 14;
    static final int MAX_OPEN = 3;
    private static final List<EquipmentLoan.Status> OPEN = List.of(EquipmentLoan.Status.REQUESTED, EquipmentLoan.Status.APPROVED);
    private static final List<EquipmentLoan.Status> FINISHED = List.of(EquipmentLoan.Status.RETURNED, EquipmentLoan.Status.REJECTED, EquipmentLoan.Status.CANCELLED);
    private static final Logger log = LoggerFactory.getLogger(EquipmentService.class);

    private final EquipmentRepository equipment;
    private final EquipmentLoanRepository loans;
    private final MemberRepository members;
    private final NotificationService notifications;
    private final Clock clock;

    public EquipmentService(EquipmentRepository equipment, EquipmentLoanRepository loans, MemberRepository members,
                            NotificationService notifications, Clock clock) {
        this.equipment = equipment;
        this.loans = loans;
        this.members = members;
        this.notifications = notifications;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<BookingDto.EquipmentItem> list() {
        return equipment.findAllByOrderByNameAsc().stream().map(this::item).toList();
    }

    public BookingDto.EquipmentItem create(BookingDto.EquipmentRequest request) {
        Equipment saved = equipment.save(new Equipment(name(request.name()), text(request.description(), 500), quantity(request.quantity()),
                request.available() == null || request.available(), LocalDateTime.now(clock)));
        return item(saved);
    }

    /** Only the fields that are sent change; lowering the stock below what confirmed loans need is refused. */
    public BookingDto.EquipmentItem update(Long id, BookingDto.EquipmentRequest request) {
        Equipment e = lock(id);
        if (request.name() != null) e.setName(name(request.name()));
        if (request.description() != null) e.setDescription(text(request.description(), 500));
        if (request.quantity() != null) {
            int next = quantity(request.quantity());
            int needed = peakNeeded(loans.findByEquipmentIdAndStatus(id, EquipmentLoan.Status.APPROVED), today());
            if (next < needed) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "승인된 대여가 한꺼번에 " + needed + "개까지 필요해 그보다 줄일 수 없습니다. 먼저 반납을 처리해 주세요.");
            }
            e.setQuantity(next);
        }
        if (request.available() != null) e.setAvailable(request.available());
        return item(e);
    }

    /** An item with any loan record is kept (turn lending off instead); the records age out on their own. */
    public void delete(Long id) {
        Equipment e = lock(id);
        if (loans.existsByEquipmentId(id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "대여 기록이 있는 장비는 지울 수 없습니다. 대여 가능을 끄세요.");
        }
        equipment.delete(e);
    }

    public BookingDto.Loan request(String studentId, BookingDto.LoanRequest request) {
        Member found = requireFullMember(studentId);
        if (request.equipmentId() == null || request.startDate() == null || request.dueDate() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "장비와 기간을 정해 주세요.");
        }
        LocalDate today = today();
        if (request.startDate().isBefore(today)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "시작일은 오늘 이후여야 합니다.");
        if (request.startDate().isAfter(today.plusDays(MAX_DAYS_AHEAD))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "시작일은 " + MAX_DAYS_AHEAD + "일 안으로 정해 주세요.");
        }
        if (request.dueDate().isBefore(request.startDate())) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "반납 예정일이 시작일보다 앞섭니다.");
        if (ChronoUnit.DAYS.between(request.startDate(), request.dueDate()) + 1 > MAX_LOAN_DAYS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "한 번에 최대 " + MAX_LOAN_DAYS + "일까지 빌릴 수 있습니다.");
        }
        // One member row lock serialises this member's requests across items; then the item's lock keeps
        // availability and the insert from racing a suspension or a delete.
        Member member = members.findWithLockById(found.getId()).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."));
        Equipment e = equipment.lockById(request.equipmentId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "장비를 찾을 수 없습니다."));
        if (!e.isAvailable()) throw new ResponseStatusException(HttpStatus.CONFLICT, "지금은 빌릴 수 없는 장비입니다.");
        if (loans.countByMemberIdAndStatusIn(member.getId(), OPEN) >= MAX_OPEN) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "신청 중이거나 빌린 장비는 최대 " + MAX_OPEN + "건까지입니다.");
        }
        EquipmentLoan loan = loans.save(new EquipmentLoan(e.getId(), member.getId(), request.startDate(), request.dueDate(),
                text(request.note(), 200), LocalDateTime.now(clock)));
        return view(loan, Map.of(e.getId(), e), Map.of(member.getId(), member), false, member.getId());
    }

    @Transactional(readOnly = true)
    public List<BookingDto.Loan> mine(String studentId) {
        Member member = requireMember(studentId);
        return views(loans.findByMemberIdOrderByRequestedAtDesc(member.getId()), false, member.getId());
    }

    /** Every open loan, however old, plus the latest finished ones. */
    @Transactional(readOnly = true)
    public List<BookingDto.Loan> all(String studentId) {
        List<EquipmentLoan> list = new ArrayList<>(loans.findByStatusInOrderByRequestedAtDesc(OPEN));
        list.addAll(loans.findTop50ByStatusInOrderByClosedAtDesc(FINISHED));
        return views(list, true, requireMember(studentId).getId());
    }

    /** Someone else's loan and a missing one look the same (404). */
    public BookingDto.Loan cancel(String studentId, Long loanId) {
        Member member = requireMember(studentId);
        Long equipmentId = loans.findEquipmentIdForMember(loanId, member.getId()).orElseThrow(this::loanNotFound);
        lock(equipmentId);
        EquipmentLoan loan = requireLoan(loanId);
        if (!member.getId().equals(loan.getMemberId())) throw loanNotFound();
        if (loan.getStatus() != EquipmentLoan.Status.REQUESTED) throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 처리된 신청입니다.");
        close(loan, EquipmentLoan.Status.CANCELLED);
        return one(loan, false, member.getId());
    }

    /** Takes the item's lock, then finds the busiest day of the loan's period. */
    public BookingDto.Loan approve(String managerStudentId, Long loanId) {
        Member manager = requireMember(managerStudentId);
        Long equipmentId = loans.findEquipmentId(loanId).orElseThrow(this::loanNotFound);
        Equipment e = lock(equipmentId);
        EquipmentLoan loan = requireLoan(loanId);
        if (loan.getStatus() != EquipmentLoan.Status.REQUESTED) throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 처리된 신청입니다.");
        LocalDate today = today();
        if (loan.getDueDate().isBefore(today)) throw new ResponseStatusException(HttpStatus.CONFLICT, "기간이 이미 지난 신청입니다.");
        if (!e.isAvailable()) throw new ResponseStatusException(HttpStatus.CONFLICT, "대여 가능이 꺼진 장비입니다.");
        LocalDate from = loan.getStartDate().isBefore(today) ? today : loan.getStartDate();
        List<EquipmentLoan> holding = loans.findHolding(e.getId(), from, loan.getDueDate(), today, loan.getId());
        if (peak(holding, from, loan.getDueDate(), today) >= e.getQuantity()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "그 기간에는 남은 수량이 없습니다.");
        }
        loan.setStatus(EquipmentLoan.Status.APPROVED);
        loan.setDecidedAt(LocalDateTime.now(clock));
        notifyBorrower(loan, "대여가 승인됐습니다: " + e.getName() + " (~" + loan.getDueDate() + ")");
        return one(loan, true, manager.getId());
    }

    public BookingDto.Loan reject(String managerStudentId, Long loanId) {
        Member manager = requireMember(managerStudentId);
        Long equipmentId = loans.findEquipmentId(loanId).orElseThrow(this::loanNotFound);
        Equipment e = lock(equipmentId);
        EquipmentLoan loan = requireLoan(loanId);
        if (loan.getStatus() != EquipmentLoan.Status.REQUESTED) throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 처리된 신청입니다.");
        loan.setDecidedAt(LocalDateTime.now(clock));
        close(loan, EquipmentLoan.Status.REJECTED);
        notifyBorrower(loan, "대여 신청이 거절됐습니다: " + e.getName());
        return one(loan, true, manager.getId());
    }

    public BookingDto.Loan markReturned(String managerStudentId, Long loanId) {
        Member manager = requireMember(managerStudentId);
        Long equipmentId = loans.findEquipmentId(loanId).orElseThrow(this::loanNotFound);
        lock(equipmentId);
        EquipmentLoan loan = requireLoan(loanId);
        if (loan.getStatus() != EquipmentLoan.Status.APPROVED) throw new ResponseStatusException(HttpStatus.CONFLICT, "빌려 간 상태가 아닙니다.");
        loan.setReturnedAt(LocalDateTime.now(clock));
        close(loan, EquipmentLoan.Status.RETURNED);
        return one(loan, true, manager.getId());
    }

    /**
     * Daily: one reminder per day for each loan still out past its due date. Each loan is taken with a
     * conditional update of the reminder day only, so a return that lands meanwhile is never undone and a
     * second run cannot send the same note.
     */
    public int notifyOverdue() {
        LocalDate today = today();
        int sent = 0;
        for (Long id : loans.findOverdueIds(today)) {
            if (loans.claimOverdueNotice(id, today) != 1) continue;
            sent++;
            EquipmentLoan loan = loans.findById(id).orElse(null);
            if (loan == null) continue;
            String name = equipment.findById(loan.getEquipmentId()).map(Equipment::getName).orElse("장비");
            notifyBorrower(loan, "반납 예정일이 지났습니다: " + name + " (" + loan.getDueDate() + ")");
        }
        return sent;
    }

    /** Part of removing a member: finished loans go; a unit still out stays, with no name, and still counts in stock. */
    public void deleteDataForMember(Long memberId) {
        loans.deleteFinishedByMemberId(memberId);
        loans.detachOutstandingByMemberId(memberId);
    }

    /** Daily: loans finished 180 days ago (counted from when they ended) are removed. */
    public int purgeOld() {
        return loans.deleteFinishedBefore(LocalDateTime.now(clock).minusDays(BookingRetention.DAYS), today().minusDays(BookingRetention.DAYS));
    }

    /** Sent once the transaction has committed, so the item lock is not held while a notification is written. */
    private void notifyBorrower(EquipmentLoan loan, String message) {
        Long memberId = loan.getMemberId();
        if (memberId == null) return;
        AfterCommit.run(() -> {
            try {
                members.findById(memberId).ifPresent(m -> notifications.notifyBooking(m.getStudentId(), message));
            } catch (RuntimeException ex) {
                log.warn("Equipment notification failed for member {}", memberId, ex);
            }
        });
    }

    private void close(EquipmentLoan loan, EquipmentLoan.Status status) {
        loan.setStatus(status);
        loan.setClosedAt(LocalDateTime.now(clock));
    }

    /** Most units held on any one day of [from, to]; a loan overdue and still out holds every day from its start. */
    static int peak(List<EquipmentLoan> list, LocalDate from, LocalDate to, LocalDate today) {
        int best = 0;
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) {
            int count = 0;
            for (EquipmentLoan l : list) {
                if (!l.getStartDate().isAfter(d) && (!l.getDueDate().isBefore(d) || l.getDueDate().isBefore(today))) count++;
            }
            best = Math.max(best, count);
        }
        return best;
    }

    private static int peakNeeded(List<EquipmentLoan> approved, LocalDate today) {
        if (approved.isEmpty()) return 0;
        LocalDate last = approved.stream().map(EquipmentLoan::getDueDate).max(LocalDate::compareTo).get();
        return peak(approved, today, last.isBefore(today) ? today : last, today);
    }

    private ResponseStatusException loanNotFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "신청을 찾을 수 없습니다.");
    }

    private BookingDto.EquipmentItem item(Equipment e) {
        LocalDate today = today();
        int held = peak(loans.findHolding(e.getId(), today, today, today, -1L), today, today, today);
        return new BookingDto.EquipmentItem(e.getId(), e.getName(), e.getDescription(), e.getQuantity(), e.isAvailable(),
                Math.max(0, e.getQuantity() - held));
    }

    private BookingDto.Loan one(EquipmentLoan loan, boolean manager, Long viewerId) {
        return views(List.of(loan), manager, viewerId).get(0);
    }

    private List<BookingDto.Loan> views(List<EquipmentLoan> list, boolean manager, Long viewerId) {
        Map<Long, Equipment> items = equipment.findAllById(list.stream().map(EquipmentLoan::getEquipmentId).distinct().toList()).stream()
                .collect(Collectors.toMap(Equipment::getId, Function.identity()));
        Map<Long, Member> people = manager
                ? members.findAllById(list.stream().map(EquipmentLoan::getMemberId).filter(java.util.Objects::nonNull).distinct().toList()).stream().collect(Collectors.toMap(Member::getId, Function.identity()))
                : Map.of();
        return list.stream().map(l -> view(l, items, people, manager, viewerId)).toList();
    }

    private BookingDto.Loan view(EquipmentLoan l, Map<Long, Equipment> items, Map<Long, Member> people, boolean manager, Long viewerId) {
        Equipment e = items.get(l.getEquipmentId());
        Member who = l.getMemberId() == null ? null : people.get(l.getMemberId());
        boolean overdue = l.getStatus() == EquipmentLoan.Status.APPROVED && l.getDueDate().isBefore(today());
        return new BookingDto.Loan(l.getId(), l.getEquipmentId(), e == null ? "" : e.getName(),
                manager ? (l.getMemberId() == null ? "탈퇴 회원 · 미반납" : who != null && who.getName() != null ? who.getName() : "회원") : null,
                l.getStartDate(), l.getDueDate(), l.getNote(), l.getStatus().name(), overdue, l.getRequestedAt(), l.getMemberId() != null && l.getMemberId().equals(viewerId),
                manager && who != null ? who.getProfileId() : null,
                manager && who != null ? CommunityDisplayNames.generationNumber(who.getGeneration(), who.getStudentId()) : null);
    }

    private Equipment lock(Long id) {
        return equipment.lockById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "장비를 찾을 수 없습니다."));
    }

    private EquipmentLoan requireLoan(Long id) {
        return loans.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "신청을 찾을 수 없습니다."));
    }

    private LocalDate today() {
        return LocalDate.now(clock);
    }

    private Member requireMember(String studentId) {
        return members.findByStudentId(studentId).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."));
    }

    private Member requireFullMember(String studentId) {
        Member member = requireMember(studentId);
        if (!member.getRole().isAtLeast(Member.Role.USER)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "정회원만 신청할 수 있습니다.");
        return member;
    }

    private static String name(String value) {
        String text = value == null ? "" : value.trim();
        if (text.isEmpty() || text.length() > 100) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이름은 1자에서 100자 사이여야 합니다.");
        return text;
    }

    private static String text(String value, int max) {
        String text = value == null ? "" : value.trim();
        if (text.length() > max) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, max + "자 이하로 적어 주세요.");
        return text;
    }

    private static int quantity(Integer value) {
        if (value == null || value < 1 || value > 999) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "수량은 1개에서 999개 사이여야 합니다.");
        return value;
    }
}
