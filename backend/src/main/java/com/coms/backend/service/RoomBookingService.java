package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.RoomBlock;
import com.coms.backend.domain.RoomBooking;
import com.coms.backend.domain.RoomBookingGate;
import com.coms.backend.domain.StudyGroup;
import com.coms.backend.dto.BookingDto;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.RoomBlockRepository;
import com.coms.backend.repository.RoomBookingGateRepository;
import com.coms.backend.repository.RoomBookingRepository;
import com.coms.backend.repository.StudyGroupRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Club-room booking requests in 30-minute steps inside 09:00-22:00 of one day: at most 3 hours each, at most 14 days ahead, at most
 * three upcoming per member (requested or approved). A request holds its slot until an officer approves or rejects it, the member
 * cancels it, or its start passes undecided. Every write takes one lock row first, so the overlap check against
 * bookings and blocked times and the insert cannot interleave with another booking.
 */
@Service
@Transactional
public class RoomBookingService {
    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(RoomBookingService.class);
    static final int STEP_MINUTES = 30;
    static final Duration MAX_LENGTH = Duration.ofHours(3);
    static final int MAX_DAYS_AHEAD = 14;
    static final int MAX_UPCOMING = 3;
    /** Requests a member may create in any rolling 24 hours, whatever became of them. */
    static final int MAX_REQUESTS_PER_DAY = 10;
    static final LocalTime OPEN_AT = LocalTime.of(9, 0);
    static final LocalTime CLOSE_AT = LocalTime.of(22, 0);
    private static final int MAX_SPAN_DAYS = 31;
    private static final int MAX_VIEW_BACK = 7;
    private static final int MAX_VIEW_AHEAD = 60;

    private final RoomBookingRepository bookings;
    private final RoomBlockRepository blocks;
    private final RoomBookingGateRepository gate;
    private final MemberRepository members;
    private final NotificationService notifications;
    private final StudyAccessService access;
    private final StudyGroupRepository groups;
    private final BannedStudentService banned;
    private final TransactionTemplate freshTransaction;
    private final Clock clock;

    public RoomBookingService(RoomBookingRepository bookings, RoomBlockRepository blocks, RoomBookingGateRepository gate,
                              MemberRepository members, NotificationService notifications, StudyAccessService access,
                              StudyGroupRepository groups, BannedStudentService banned, PlatformTransactionManager transactions, Clock clock) {
        this.banned = banned;
        this.freshTransaction = new TransactionTemplate(transactions);
        this.freshTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.access = access;
        this.groups = groups;
        this.bookings = bookings;
        this.blocks = blocks;
        this.gate = gate;
        this.members = members;
        this.notifications = notifications;
        this.clock = clock;
    }

    /**
     * The week (or any span up to 31 days) starting at {@code from}. Booking managers see every name and
     * purpose. A full member sees them on upcoming bookings and on their own; once a booking is over only
     * its owner and managers still see who and why. An associate gets time ranges only.
     */
    @Transactional(readOnly = true)
    public BookingDto.Schedule schedule(String studentId, LocalDate from, int days, boolean manager) {
        Member me = requireMember(studentId);
        LocalDate today = LocalDate.now(clock);
        if (from == null || days < 1 || days > MAX_SPAN_DAYS) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "조회 기간이 올바르지 않습니다.");
        if (from.isAfter(today.plusDays(MAX_VIEW_AHEAD)) || from.isBefore(manager ? today.minusYears(2) : today.minusDays(MAX_VIEW_BACK))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "조회할 수 없는 기간입니다.");
        }
        LocalDateTime start = from.atStartOfDay();
        LocalDateTime end = from.plusDays(days).atStartOfDay();
        LocalDateTime now = LocalDateTime.now(clock);
        boolean full = me.getRole().isAtLeast(Member.Role.USER);
        List<RoomBooking> inRange = bookings.findVisible(start, end, me.getId(), now);
        Map<Long, Member> people = members.findAllById(inRange.stream().map(RoomBooking::getMemberId).distinct().toList()).stream()
                .collect(Collectors.toMap(Member::getId, Function.identity()));
        Map<Long, StudyGroup> groupRows = groupsOf(inRange);
        Map<Long, Boolean> inGroup = new java.util.HashMap<>();
        List<BookingDto.Booking> shown = inRange.stream().map(b -> {
            boolean mine = b.getMemberId().equals(me.getId());
            boolean named = manager || mine || (full && b.getEndAt().isAfter(now));
            Member who = people.get(b.getMemberId());
            String name = !named ? null : who == null || who.getName() == null || who.getName().isBlank() ? "회원" : who.getName().trim();
            // A group is shown to managers, the booker, the group's own members, and otherwise only when the group itself is public.
            Long groupId = b.getStudyGroupId();
            StudyGroup row = groupId == null ? null : groupRows.get(groupId);
            boolean showGroup = row != null && (manager || mine || isPublic(row) || inGroup.computeIfAbsent(groupId, g -> access.isApprovedMember(g, studentId)));
            return link(dto(b, name, named ? b.getPurpose() : "", mine, mine || manager, now, showGroup ? groupRows.get(groupId) : null), who);
        }).toList();
        List<BookingDto.Block> blocked = blocks.findOverlapping(start, end).stream()
                .map(b -> new BookingDto.Block(b.getId(), b.getStartAt(), b.getEndAt(), b.getReason())).toList();
        return new BookingDto.Schedule(shown, blocked, full);
    }

    public BookingDto.Booking book(String studentId, BookingDto.BookingRequest request) {
        Member member = requireMember(studentId);
        if (!member.getRole().isAtLeast(Member.Role.USER)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "정회원만 예약할 수 있습니다.");
        LocalDateTime start = request.startAt();
        LocalDateTime end = request.endAt();
        validateShape(start, end);
        String purpose = purpose(request.purpose());
        // Lock order is group row, then gate. The leader and the status are read only once the group is locked, so a
        // leader change or an ending that was waiting on the same row is seen. 404 for outsiders, 403 for other members.
        StudyGroup group = null;
        if (request.groupId() != null) {
            access.lockAnyGroup(request.groupId());
            group = access.requireLeader(request.groupId(), studentId);
            if (group.getStatus() == StudyGroup.Status.ENDED) throw new ResponseStatusException(HttpStatus.CONFLICT, "종료된 모임입니다.");
            if (group.getStatus() == StudyGroup.Status.PROPOSED) throw new ResponseStatusException(HttpStatus.CONFLICT, "아직 시작하지 않은 모임입니다.");
        }
        lockGate();
        // The clock is read only now that the lock is held, so waiting for it cannot let a slot slip past its start.
        LocalDateTime now = LocalDateTime.now(clock);
        validateTime(start, end, now);
        if (bookings.countByMemberIdAndCreatedAtAfter(member.getId(), now.minusHours(24)) >= MAX_REQUESTS_PER_DAY) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "하루에 보낼 수 있는 예약 요청은 " + MAX_REQUESTS_PER_DAY + "건까지입니다. 내일 다시 요청해 주세요.");
        }
        if (bookings.countUpcoming(member.getId(), now) >= MAX_UPCOMING) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "앞으로 남은 예약은 최대 " + MAX_UPCOMING + "건까지입니다. 지난 예약이 끝나거나 하나를 취소해 주세요.");
        }
        if (!blocks.findOverlapping(start, end).isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT, "운영진이 막아 둔 시간입니다.");
        if (!bookings.findOverlapping(start, end, now).isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 다른 예약이 있는 시간입니다.");
        RoomBooking booking = new RoomBooking(member.getId(), start, end, purpose, now);
        if (group != null) booking.setStudyGroupId(group.getId());
        RoomBooking saved = bookings.save(booking);
        String who = displayName(member);
        notifyManagers(member.getId(), "예약 요청이 들어왔습니다: " + who + (group == null ? "" : " (" + group.getName() + ")") + " " + when(start, end));
        return dto(saved, who, purpose, true, true, null, group);
    }

    /** The groups (not ended) the member leads, to choose whom a booking is for. */
    @Transactional(readOnly = true)
    public List<BookingDto.LedGroup> ledGroups(String studentId) {
        return groups.findByLeaderStudentIdAndStatusNotOrderByNameAsc(studentId, StudyGroup.Status.ENDED).stream()
                .filter(g -> g.getStatus() != StudyGroup.Status.PROPOSED)
                .filter(g -> access.isApprovedMember(g.getId(), studentId))
                .map(g -> new BookingDto.LedGroup(g.getId(), g.getName(), g.getKind().name())).toList();
    }

    /** The group's upcoming bookings that hold a slot (waiting or approved), for the group's members only. */
    @Transactional(readOnly = true)
    public List<BookingDto.Booking> groupBookings(Long groupId, String studentId) {
        Member me = access.requireRoomMember(groupId, studentId);
        StudyGroup group = access.requireGroup(groupId);
        LocalDateTime now = LocalDateTime.now(clock);
        List<RoomBooking> list = bookings.findUpcomingForGroup(groupId, now);
        Map<Long, Member> people = members.findAllById(list.stream().map(RoomBooking::getMemberId).distinct().toList()).stream()
                .collect(Collectors.toMap(Member::getId, Function.identity()));
        return list.stream().map(b -> link(dto(b, people.containsKey(b.getMemberId()) ? displayName(people.get(b.getMemberId())) : "회원", b.getPurpose(),
                b.getMemberId().equals(me.getId()), false, now, group), people.get(b.getMemberId()))).toList();
    }

    /** Officers' queue: undecided requests that have not started, oldest first. */
    @Transactional(readOnly = true)
    public List<BookingDto.Booking> pending() {
        List<RoomBooking> list = bookings.findByStatusAndStartAtAfterOrderByCreatedAtAscIdAsc(RoomBooking.Status.REQUESTED, LocalDateTime.now(clock));
        Map<Long, Member> people = members.findAllById(list.stream().map(RoomBooking::getMemberId).distinct().toList()).stream()
                .collect(Collectors.toMap(Member::getId, Function.identity()));
        Map<Long, StudyGroup> groupRows = groupsOf(list);
        return list.stream().map(b -> link(dto(b, people.containsKey(b.getMemberId()) ? displayName(people.get(b.getMemberId())) : "회원", b.getPurpose(), false, true, null,
                b.getStudyGroupId() == null ? null : groupRows.get(b.getStudyGroupId())), people.get(b.getMemberId()))).toList();
    }

    public BookingDto.Booking approve(String managerStudentId, Long bookingId) {
        Member manager = requireMember(managerStudentId);
        lockGate();
        RoomBooking booking = requireBooking(bookingId);
        requireUndecidedAndNotStarted(booking);
        // An officer may approve their own request: this is a small club and the president books the room too.
        booking.approve(manager.getId(), LocalDateTime.now(clock));
        notifyOwner(booking, "예약이 승인됐습니다: " + when(booking.getStartAt(), booking.getEndAt()));
        notifyGroup(booking, "403호 예약이 확정됐어요");
        return dto(booking, ownerName(booking), booking.getPurpose(), false, true, null, groupOf(booking));
    }

    public BookingDto.Booking reject(String managerStudentId, Long bookingId, BookingDto.RejectRequest request) {
        Member manager = requireMember(managerStudentId);
        String reason = request == null || request.reason() == null ? "" : request.reason().trim();
        if (reason.length() > 200) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "거절 사유는 200자 이하로 적어 주세요.");
        lockGate();
        RoomBooking booking = requireBooking(bookingId);
        requireUndecidedAndNotStarted(booking);
        booking.reject(manager.getId(), LocalDateTime.now(clock), reason.isEmpty() ? null : reason);
        notifyOwner(booking, "예약 요청이 거절됐습니다: " + when(booking.getStartAt(), booking.getEndAt()) + (reason.isEmpty() ? "" : " (사유: " + reason + ")"));
        return dto(booking, ownerName(booking), booking.getPurpose(), false, true, null, groupOf(booking));
    }

    /** Every few minutes: requests whose start passed without a decision expire and free their slot. */
    public int expirePending() {
        lockGate();
        List<RoomBooking> stale = bookings.findByStatusAndStartAtLessThanEqual(RoomBooking.Status.REQUESTED, LocalDateTime.now(clock));
        for (RoomBooking b : stale) {
            b.expire();
            notifyOwner(b, "예약 요청이 승인되지 않아 만료됐습니다: " + when(b.getStartAt(), b.getEndAt()));
        }
        return stale.size();
    }

    /** The owner may cancel their own booking until it starts; booking managers may cancel any, any time. */
    public void cancel(String studentId, Long bookingId, boolean manager) {
        Member member = requireMember(studentId);
        lockGate();
        RoomBooking booking = requireBooking(bookingId);
        boolean owner = booking.getMemberId().equals(member.getId());
        if (!owner && !manager) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "내 예약만 취소할 수 있습니다.");
        if (!RoomBooking.Status.ACTIVE.contains(booking.getStatus())) throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 끝난 예약입니다.");
        if (!manager && !booking.getStartAt().isAfter(LocalDateTime.now(clock))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 시작한 예약은 취소할 수 없습니다. 운영진에게 문의해 주세요.");
        }
        boolean wasApproved = booking.getStatus() == RoomBooking.Status.APPROVED;
        booking.cancel();
        if (wasApproved) notifyGroup(booking, "403호 예약이 취소됐어요");
        if (!owner) notifyOwner(booking, "운영진이 예약을 취소했습니다: " + booking.getStartAt().toLocalDate() + " " + booking.getStartAt().toLocalTime());
    }

    public BookingDto.Block block(String studentId, BookingDto.BlockRequest request) {
        requireMember(studentId);
        LocalDateTime start = request.startAt();
        LocalDateTime end = request.endAt();
        validateShape(start, end);
        String reason = request.reason() == null ? "" : request.reason().trim();
        if (reason.length() > 100) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "사유는 100자 이하로 적어 주세요.");
        lockGate();
        int clash = bookings.findOverlapping(start, end, LocalDateTime.now(clock)).size();
        if (clash > 0) throw new ResponseStatusException(HttpStatus.CONFLICT, "겹치는 예약이 " + clash + "건 있습니다. 먼저 거절하거나 취소해 주세요.");
        RoomBlock saved = blocks.save(new RoomBlock(start, end, reason, LocalDateTime.now(clock)));
        return new BookingDto.Block(saved.getId(), start, end, reason);
    }

    public void unblock(Long blockId) {
        RoomBlock block = blocks.findById(blockId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "막힌 시간을 찾을 수 없습니다."));
        blocks.delete(block);
    }

    /** Part of removing a member. */
    public void deleteDataForMember(Long memberId) {
        bookings.deleteByMemberId(memberId);
    }

    /** Daily: bookings and blocks ended 180 days ago are removed. */
    public int purgeOld() {
        LocalDateTime cutoff = LocalDateTime.now(clock).minusDays(BookingRetention.DAYS);
        return bookings.deleteEndedBefore(cutoff) + blocks.deleteEndedBefore(cutoff);
    }

    /** One policy for bookings and blocks: a single day, 09:00-22:00, 30-minute steps, at most 3 hours. */
    private static void validateShape(LocalDateTime start, LocalDateTime end) {
        if (start == null || end == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "시작과 끝 시각을 정해 주세요.");
        checkStep(start);
        checkStep(end);
        if (!end.isAfter(start)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "끝나는 시각이 시작보다 늦어야 합니다.");
        if (!start.toLocalDate().equals(end.toLocalDate()) || start.toLocalTime().isBefore(OPEN_AT) || end.toLocalTime().isAfter(CLOSE_AT)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "운영 시간(09:00~22:00) 안에서 하루 안에 끝나게 정해 주세요.");
        }
        if (Duration.between(start, end).compareTo(MAX_LENGTH) > 0) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "한 번에 최대 3시간까지 예약할 수 있습니다.");
    }

    static void validateTime(LocalDateTime start, LocalDateTime end, LocalDateTime now) {
        // A request must start in the future: one that has already started could never be approved.
        if (!start.isAfter(now)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이미 시작했거나 지난 시간은 예약할 수 없습니다. 지금 이후 시각으로 정해 주세요.");
        if (end.isAfter(now.plusDays(MAX_DAYS_AHEAD))) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "예약은 " + MAX_DAYS_AHEAD + "일 앞까지 할 수 있습니다.");
    }

    private static void checkStep(LocalDateTime time) {
        if (time.getMinute() % STEP_MINUTES != 0 || time.getSecond() != 0 || time.getNano() != 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "시각은 30분 단위로 정해 주세요.");
        }
    }

    private static String purpose(String value) {
        String text = value == null ? "" : value.trim();
        if (text.length() > 60) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "목적은 60자 이하로 적어 주세요.");
        return text;
    }

    private RoomBooking requireBooking(Long id) {
        return bookings.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "예약을 찾을 수 없습니다."));
    }

    private void requireUndecidedAndNotStarted(RoomBooking booking) {
        if (booking.getStatus() != RoomBooking.Status.REQUESTED) throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 처리된 요청입니다.");
        if (!booking.getStartAt().isAfter(LocalDateTime.now(clock))) throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 시작 시각이 지난 요청입니다.");
    }

    private Map<Long, StudyGroup> groupsOf(List<RoomBooking> list) {
        List<Long> ids = list.stream().map(RoomBooking::getStudyGroupId).filter(java.util.Objects::nonNull).distinct().toList();
        return ids.isEmpty() ? Map.of() : groups.findAllById(ids).stream().collect(Collectors.toMap(StudyGroup::getId, Function.identity()));
    }

    private StudyGroup groupOf(RoomBooking b) {
        return b.getStudyGroupId() == null ? null : groups.findById(b.getStudyGroupId()).orElse(null);
    }

    /** Adds the booker's profile id and 기수 when the shown name is that member's own name; "회원" or no name stays plain. */
    private static BookingDto.Booking link(BookingDto.Booking booking, Member who) {
        if (who == null || booking.name() == null || who.getName() == null || !booking.name().equals(who.getName().trim())) return booking;
        return booking.linked(who.getProfileId(), CommunityDisplayNames.generationNumber(who.getGeneration(), who.getStudentId()));
    }

    /** {@code showRequestedAt}: only the owner and officers see when the request was made. {@code group}: null unless the viewer may see it. */
    private static BookingDto.Booking dto(RoomBooking b, String name, String purpose, boolean mine, boolean showRequestedAt, LocalDateTime now, StudyGroup group) {
        // A request whose start has passed no longer holds its slot, so it reads as expired before the job gets to it.
        boolean lapsed = now != null && b.getStatus() == RoomBooking.Status.REQUESTED && !b.getStartAt().isAfter(now);
        return new BookingDto.Booking(b.getId(), b.getStartAt(), b.getEndAt(), name, purpose, mine, lapsed ? RoomBooking.Status.EXPIRED.name() : b.getStatus().name(), b.getRejectReason(), showRequestedAt ? b.getCreatedAt() : null,
                group == null ? null : group.getId(), group == null ? null : group.getName());
    }

    private static String displayName(Member m) {
        return m.getName() == null || m.getName().isBlank() ? "회원" : m.getName().trim();
    }

    private String ownerName(RoomBooking b) {
        return members.findById(b.getMemberId()).map(RoomBookingService::displayName).orElse("회원");
    }

    private static String when(LocalDateTime start, LocalDateTime end) {
        return start.toLocalDate() + " " + start.toLocalTime() + "~" + end.toLocalTime();
    }

    /** Sent once the transaction has committed, so the lock row is not held while notes are written. */
    private void notifyOwner(RoomBooking booking, String message) {
        Long ownerId = booking.getMemberId();
        AfterCommit.run(() -> {
            try {
                members.findById(ownerId).ifPresent(m -> notifications.notifyBooking(m.getStudentId(), message));
            } catch (RuntimeException ex) {
                log.warn("Booking notification failed for member {}", ownerId, ex);
            }
        });
    }

    private static boolean isPublic(StudyGroup g) {
        return !g.isHidden() && (g.getStatus() == StudyGroup.Status.RECRUITING || g.getStatus() == StudyGroup.Status.ACTIVE);
    }

    /**
     * Tells the group's other full members once the booking transaction has committed. The audience is read in the notifying
     * transaction (so a member who left or was banned meanwhile is not told); an ended group gets nothing.
     */
    private void notifyGroup(RoomBooking booking, String headline) {
        Long groupId = booking.getStudyGroupId();
        if (groupId == null) return;
        Long ownerId = booking.getMemberId();
        String span = when(booking.getStartAt(), booking.getEndAt());
        AfterCommit.run(() -> {
            try {
                freshTransaction.executeWithoutResult(status -> {
                    StudyGroup group = groups.findById(groupId).orElse(null);
                    if (group == null || group.getStatus() == StudyGroup.Status.ENDED) return;
                    String actor = members.findById(ownerId).map(Member::getStudentId).orElse(null);
                    Set<String> recipients = new java.util.HashSet<>(access.fullMemberIds(groupId));
                    recipients.removeAll(banned.activeBansAmong(recipients));
                    String url = (group.getKind() == StudyGroup.Kind.CLUB ? "/groups/" : "/study/groups/") + groupId;
                    notifications.notifyStudyMembersAt(recipients, actor, url, group.getName() + " " + headline + ": " + span);
                });
            } catch (RuntimeException ex) {
                log.warn("Group booking notification failed for group {}", groupId, ex);
            }
        });
    }

    private void notifyManagers(Long requesterId, String message) {
        AfterCommit.run(() -> {
            try {
                for (Member.Role role : List.of(Member.Role.OFFICER, Member.Role.VICE_PRESIDENT, Member.Role.ADMIN)) {
                    for (Member m : members.findByRole(role)) if (!m.getId().equals(requesterId)) notifications.notifyBooking(m.getStudentId(), message);
                }
            } catch (RuntimeException ex) {
                log.warn("Booking request notification to managers failed", ex);
            }
        });
    }

    private void lockGate() {
        gate.lockGate().orElseThrow(() -> new IllegalStateException("room_booking_gate row is missing"));
    }

    /** Ensures the lock row exists (the migration inserts it; test schemas are built from entities). */
    public void ensureGate() {
        if (gate.findById(RoomBookingGate.ID).isEmpty()) gate.saveAndFlush(RoomBookingGate.create());
    }

    private Member requireMember(String studentId) {
        return members.findByStudentId(studentId).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."));
    }
}
