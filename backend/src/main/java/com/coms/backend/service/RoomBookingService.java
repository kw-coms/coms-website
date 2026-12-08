package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.RoomBlock;
import com.coms.backend.domain.RoomBooking;
import com.coms.backend.domain.RoomBookingGate;
import com.coms.backend.dto.BookingDto;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.RoomBlockRepository;
import com.coms.backend.repository.RoomBookingGateRepository;
import com.coms.backend.repository.RoomBookingRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Club-room bookings in 30-minute steps: at most 3 hours each, at most 14 days ahead, at most
 * three upcoming per member. Every write takes one lock row first, so the overlap check against
 * bookings and blocked times and the insert cannot interleave with another booking.
 */
@Service
@Transactional
public class RoomBookingService {
    static final int STEP_MINUTES = 30;
    static final Duration MAX_LENGTH = Duration.ofHours(3);
    static final int MAX_DAYS_AHEAD = 14;
    static final int MAX_UPCOMING = 3;

    private final RoomBookingRepository bookings;
    private final RoomBlockRepository blocks;
    private final RoomBookingGateRepository gate;
    private final MemberRepository members;
    private final NotificationService notifications;
    private final Clock clock;

    public RoomBookingService(RoomBookingRepository bookings, RoomBlockRepository blocks, RoomBookingGateRepository gate,
                              MemberRepository members, NotificationService notifications, Clock clock) {
        this.bookings = bookings;
        this.blocks = blocks;
        this.gate = gate;
        this.members = members;
        this.notifications = notifications;
        this.clock = clock;
    }

    /** The week (or any span up to 31 days) starting at {@code from}. */
    @Transactional(readOnly = true)
    public BookingDto.Schedule schedule(String studentId, LocalDate from, int days) {
        Member me = requireMember(studentId);
        LocalDateTime start = from.atStartOfDay();
        LocalDateTime end = from.plusDays(Math.min(Math.max(days, 1), 31)).atStartOfDay();
        List<RoomBooking> inRange = bookings.findOverlapping(start, end);
        Map<Long, Member> people = members.findAllById(inRange.stream().map(RoomBooking::getMemberId).distinct().toList()).stream()
                .collect(Collectors.toMap(Member::getId, Function.identity()));
        List<BookingDto.Booking> shown = inRange.stream().map(b -> {
            Member who = people.get(b.getMemberId());
            String name = who == null || who.getName() == null || who.getName().isBlank() ? "회원" : who.getName().trim();
            return new BookingDto.Booking(b.getId(), b.getStartAt(), b.getEndAt(), name, b.getPurpose(), b.getMemberId().equals(me.getId()));
        }).toList();
        List<BookingDto.Block> blocked = blocks.findOverlapping(start, end).stream()
                .map(b -> new BookingDto.Block(b.getId(), b.getStartAt(), b.getEndAt(), b.getReason())).toList();
        return new BookingDto.Schedule(shown, blocked, me.getRole().isAtLeast(Member.Role.USER));
    }

    public BookingDto.Booking book(String studentId, BookingDto.BookingRequest request) {
        Member member = requireMember(studentId);
        if (!member.getRole().isAtLeast(Member.Role.USER)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "정회원만 예약할 수 있습니다.");
        LocalDateTime start = request.startAt();
        LocalDateTime end = request.endAt();
        validateSlot(start, end);
        String purpose = purpose(request.purpose());
        lockGate();
        LocalDateTime now = LocalDateTime.now(clock);
        if (bookings.countByMemberIdAndEndAtAfter(member.getId(), now) >= MAX_UPCOMING) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "앞으로 남은 예약은 최대 " + MAX_UPCOMING + "건까지입니다. 지난 예약이 끝나거나 하나를 취소해 주세요.");
        }
        if (!blocks.findOverlapping(start, end).isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT, "운영진이 막아 둔 시간입니다.");
        if (!bookings.findOverlapping(start, end).isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 다른 예약이 있는 시간입니다.");
        RoomBooking saved = bookings.save(new RoomBooking(member.getId(), start, end, purpose, now));
        return new BookingDto.Booking(saved.getId(), start, end, member.getName() == null ? "회원" : member.getName().trim(), purpose, true);
    }

    /** The owner may cancel their own booking; those who run activities may cancel anyone's. */
    public void cancel(String studentId, Long bookingId, boolean manager) {
        Member member = requireMember(studentId);
        RoomBooking booking = bookings.findById(bookingId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "예약을 찾을 수 없습니다."));
        boolean owner = booking.getMemberId().equals(member.getId());
        if (!owner && !manager) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "내 예약만 취소할 수 있습니다.");
        bookings.delete(booking);
        if (!owner) {
            members.findById(booking.getMemberId()).ifPresent(m -> notifications.notifyBooking(m.getStudentId(),
                    "운영진이 예약을 취소했습니다: " + booking.getStartAt().toLocalDate() + " " + booking.getStartAt().toLocalTime()));
        }
    }

    public BookingDto.Block block(String studentId, BookingDto.BlockRequest request) {
        Member manager = requireMember(studentId);
        LocalDateTime start = request.startAt();
        LocalDateTime end = request.endAt();
        if (start == null || end == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "막을 시간을 정해 주세요.");
        checkStep(start);
        checkStep(end);
        if (!end.isAfter(start)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "끝나는 시각이 시작보다 늦어야 합니다.");
        if (Duration.between(start, end).toDays() > 31) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "한 번에 31일까지 막을 수 있습니다.");
        String reason = request.reason() == null ? "" : request.reason().trim();
        if (reason.length() > 100) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "사유는 100자 이하로 적어 주세요.");
        lockGate();
        int clash = bookings.findOverlapping(start, end).size();
        if (clash > 0) throw new ResponseStatusException(HttpStatus.CONFLICT, "겹치는 예약이 " + clash + "건 있습니다. 먼저 취소해 주세요.");
        RoomBlock saved = blocks.save(new RoomBlock(start, end, reason, manager.getName() == null ? "" : manager.getName(), LocalDateTime.now(clock)));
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

    private void validateSlot(LocalDateTime start, LocalDateTime end) {
        if (start == null || end == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "시작과 끝 시각을 정해 주세요.");
        checkStep(start);
        checkStep(end);
        if (!end.isAfter(start)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "끝나는 시각이 시작보다 늦어야 합니다.");
        if (Duration.between(start, end).compareTo(MAX_LENGTH) > 0) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "한 번에 최대 3시간까지 예약할 수 있습니다.");
        LocalDateTime now = LocalDateTime.now(clock);
        // The current half hour is still bookable; anything that already ended is not.
        LocalDateTime currentSlot = now.withMinute(now.getMinute() < STEP_MINUTES ? 0 : STEP_MINUTES).withSecond(0).withNano(0);
        if (start.isBefore(currentSlot)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "지난 시간은 예약할 수 없습니다.");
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
