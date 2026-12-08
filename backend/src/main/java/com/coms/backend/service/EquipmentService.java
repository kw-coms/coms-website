package com.coms.backend.service;

import com.coms.backend.domain.Equipment;
import com.coms.backend.domain.EquipmentLoan;
import com.coms.backend.domain.Member;
import com.coms.backend.dto.BookingDto;
import com.coms.backend.repository.EquipmentLoanRepository;
import com.coms.backend.repository.EquipmentRepository;
import com.coms.backend.repository.MemberRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Equipment loans. A full member asks to borrow one unit for up to 14 days; those who may run
 * club activities approve, refuse and take returns. An approval takes the item's row lock, so
 * approved loans in the same days can never pass the stock.
 */
@Service
@Transactional
public class EquipmentService {
    static final int MAX_LOAN_DAYS = 14;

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
        LocalDate today = today();
        return equipment.findAllByOrderByNameAsc().stream()
                .map(e -> new BookingDto.EquipmentItem(e.getId(), e.getName(), e.getDescription(), e.getQuantity(), e.isAvailable(),
                        (int) Math.max(0, e.getQuantity() - loans.countHolding(e.getId(), today, today, today, -1L))))
                .toList();
    }

    public BookingDto.EquipmentItem create(BookingDto.EquipmentRequest request) {
        Equipment saved = equipment.save(new Equipment(name(request.name()), text(request.description(), 500), quantity(request.quantity()),
                request.available() == null || request.available(), LocalDateTime.now(clock)));
        return item(saved);
    }

    public BookingDto.EquipmentItem update(Long id, BookingDto.EquipmentRequest request) {
        Equipment e = lock(id);
        e.setName(name(request.name()));
        e.setDescription(text(request.description(), 500));
        e.setQuantity(quantity(request.quantity()));
        if (request.available() != null) e.setAvailable(request.available());
        return item(e);
    }

    public void delete(Long id) {
        Equipment e = lock(id);
        if (loans.existsByEquipmentIdAndStatusIn(id, List.of(EquipmentLoan.Status.REQUESTED, EquipmentLoan.Status.APPROVED))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "신청 중이거나 빌려 간 기록이 있어 지울 수 없습니다. 대여 가능을 끄세요.");
        }
        equipment.delete(e);
    }

    public BookingDto.Loan request(String studentId, BookingDto.LoanRequest request) {
        Member member = requireFullMember(studentId);
        if (request.equipmentId() == null || request.startDate() == null || request.dueDate() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "장비와 기간을 정해 주세요.");
        }
        LocalDate today = today();
        if (request.startDate().isBefore(today)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "시작일은 오늘 이후여야 합니다.");
        if (request.dueDate().isBefore(request.startDate())) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "반납 예정일이 시작일보다 앞섭니다.");
        if (ChronoUnit.DAYS.between(request.startDate(), request.dueDate()) + 1 > MAX_LOAN_DAYS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "한 번에 최대 " + MAX_LOAN_DAYS + "일까지 빌릴 수 있습니다.");
        }
        Equipment e = equipment.findById(request.equipmentId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "장비를 찾을 수 없습니다."));
        if (!e.isAvailable()) throw new ResponseStatusException(HttpStatus.CONFLICT, "지금은 빌릴 수 없는 장비입니다.");
        EquipmentLoan loan = loans.save(new EquipmentLoan(e.getId(), member.getId(), request.startDate(), request.dueDate(),
                text(request.note(), 200), LocalDateTime.now(clock)));
        return view(loan, Map.of(e.getId(), e), Map.of(member.getId(), member), false, member.getId());
    }

    @Transactional(readOnly = true)
    public List<BookingDto.Loan> mine(String studentId) {
        Member member = requireMember(studentId);
        return views(loans.findByMemberIdOrderByRequestedAtDesc(member.getId()), false, member.getId());
    }

    @Transactional(readOnly = true)
    public List<BookingDto.Loan> all(String studentId) {
        return views(loans.findTop300ByOrderByRequestedAtDesc(), true, requireMember(studentId).getId());
    }

    public BookingDto.Loan cancel(String studentId, Long loanId) {
        Member member = requireMember(studentId);
        EquipmentLoan loan = requireLoan(loanId);
        if (!loan.getMemberId().equals(member.getId())) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "내 신청만 취소할 수 있습니다.");
        if (loan.getStatus() != EquipmentLoan.Status.REQUESTED) throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 처리된 신청입니다.");
        loan.setStatus(EquipmentLoan.Status.CANCELLED);
        return one(loan, false, member.getId());
    }

    /** Takes the item's lock, then counts the approved loans in the same days. */
    public BookingDto.Loan approve(String managerStudentId, Long loanId) {
        Member manager = requireMember(managerStudentId);
        Long equipmentId = loans.findEquipmentId(loanId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "신청을 찾을 수 없습니다."));
        Equipment e = lock(equipmentId);
        EquipmentLoan loan = requireLoan(loanId);
        if (loan.getStatus() != EquipmentLoan.Status.REQUESTED) throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 처리된 신청입니다.");
        LocalDate today = today();
        if (loan.getDueDate().isBefore(today)) throw new ResponseStatusException(HttpStatus.CONFLICT, "기간이 이미 지난 신청입니다.");
        if (!e.isAvailable()) throw new ResponseStatusException(HttpStatus.CONFLICT, "대여 가능이 꺼진 장비입니다.");
        long holding = loans.countHolding(e.getId(), loan.getStartDate(), loan.getDueDate(), today, loan.getId());
        if (holding >= e.getQuantity()) throw new ResponseStatusException(HttpStatus.CONFLICT, "그 기간에는 남은 수량이 없습니다.");
        loan.setStatus(EquipmentLoan.Status.APPROVED);
        loan.setDecidedAt(LocalDateTime.now(clock));
        notifyBorrower(loan, e, "대여가 승인됐습니다: " + e.getName() + " (~" + loan.getDueDate() + ")");
        return one(loan, true, manager.getId());
    }

    public BookingDto.Loan reject(String managerStudentId, Long loanId) {
        Member manager = requireMember(managerStudentId);
        EquipmentLoan loan = requireLoan(loanId);
        if (loan.getStatus() != EquipmentLoan.Status.REQUESTED) throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 처리된 신청입니다.");
        loan.setStatus(EquipmentLoan.Status.REJECTED);
        loan.setDecidedAt(LocalDateTime.now(clock));
        equipment.findById(loan.getEquipmentId()).ifPresent(e -> notifyBorrower(loan, e, "대여 신청이 거절됐습니다: " + e.getName()));
        return one(loan, true, manager.getId());
    }

    public BookingDto.Loan markReturned(String managerStudentId, Long loanId) {
        Member manager = requireMember(managerStudentId);
        EquipmentLoan loan = requireLoan(loanId);
        if (loan.getStatus() != EquipmentLoan.Status.APPROVED) throw new ResponseStatusException(HttpStatus.CONFLICT, "빌려 간 상태가 아닙니다.");
        loan.setStatus(EquipmentLoan.Status.RETURNED);
        loan.setReturnedAt(LocalDateTime.now(clock));
        return one(loan, true, manager.getId());
    }

    /** Daily: tells each borrower once per day while a loan is past its due date and not returned. */
    public int notifyOverdue() {
        LocalDate today = today();
        List<EquipmentLoan> late = loans.findOverdueToNotify(today);
        for (EquipmentLoan loan : late) {
            equipment.findById(loan.getEquipmentId()).ifPresent(e -> notifyBorrower(loan, e, "반납 예정일이 지났습니다: " + e.getName() + " (" + loan.getDueDate() + ")"));
            loan.setOverdueNotifiedOn(today);
        }
        return late.size();
    }

    /** Part of removing a member. */
    public void deleteDataForMember(Long memberId) {
        loans.deleteByMemberId(memberId);
    }

    /** Daily: finished loans 180 days past their due date are removed. */
    public int purgeOld() {
        return loans.deleteFinishedBefore(today().minusDays(BookingRetention.DAYS));
    }

    private void notifyBorrower(EquipmentLoan loan, Equipment e, String message) {
        members.findById(loan.getMemberId()).ifPresent(m -> notifications.notifyBooking(m.getStudentId(), message));
    }

    private BookingDto.EquipmentItem item(Equipment e) {
        LocalDate today = today();
        return new BookingDto.EquipmentItem(e.getId(), e.getName(), e.getDescription(), e.getQuantity(), e.isAvailable(),
                (int) Math.max(0, e.getQuantity() - loans.countHolding(e.getId(), today, today, today, -1L)));
    }

    private BookingDto.Loan one(EquipmentLoan loan, boolean manager, Long viewerId) {
        return views(List.of(loan), manager, viewerId).get(0);
    }

    private List<BookingDto.Loan> views(List<EquipmentLoan> list, boolean manager, Long viewerId) {
        Map<Long, Equipment> items = equipment.findAllById(list.stream().map(EquipmentLoan::getEquipmentId).distinct().toList()).stream()
                .collect(Collectors.toMap(Equipment::getId, Function.identity()));
        Map<Long, Member> people = manager
                ? members.findAllById(list.stream().map(EquipmentLoan::getMemberId).distinct().toList()).stream().collect(Collectors.toMap(Member::getId, Function.identity()))
                : Map.of();
        return list.stream().map(l -> view(l, items, people, manager, viewerId)).toList();
    }

    private BookingDto.Loan view(EquipmentLoan l, Map<Long, Equipment> items, Map<Long, Member> people, boolean manager, Long viewerId) {
        Equipment e = items.get(l.getEquipmentId());
        Member who = people.get(l.getMemberId());
        boolean overdue = l.getStatus() == EquipmentLoan.Status.APPROVED && l.getDueDate().isBefore(today());
        return new BookingDto.Loan(l.getId(), l.getEquipmentId(), e == null ? "" : e.getName(),
                manager && who != null ? (who.getName() == null ? "회원" : who.getName()) : null,
                l.getStartDate(), l.getDueDate(), l.getNote(), l.getStatus().name(), overdue, l.getRequestedAt(), l.getMemberId().equals(viewerId));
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
