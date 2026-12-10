package com.coms.backend.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/** Wire shapes of equipment loans and club-room bookings. */
public final class BookingDto {
    private BookingDto() {}

    public record EquipmentRequest(String name, String description, Integer quantity, Boolean available) {}

    /** {@code freeNow}: units not held by an approved loan today. */
    public record EquipmentItem(Long id, String name, String description, int quantity, boolean available, int freeNow) {}

    public record LoanRequest(Long equipmentId, LocalDate startDate, LocalDate dueDate, String note) {}

    /** {@code memberName} is filled for managers only. {@code overdue}: approved, past the due date, not returned. */
    public record Loan(Long id, Long equipmentId, String equipmentName, String memberName, LocalDate startDate, LocalDate dueDate,
                       String note, String status, boolean overdue, LocalDateTime requestedAt, boolean mine,
                       @JsonInclude(JsonInclude.Include.NON_NULL) String memberProfileId,
                       @JsonInclude(JsonInclude.Include.NON_NULL) String memberGeneration) {
        public Loan(Long id, Long equipmentId, String equipmentName, String memberName, LocalDate startDate, LocalDate dueDate,
                    String note, String status, boolean overdue, LocalDateTime requestedAt, boolean mine) {
            this(id, equipmentId, equipmentName, memberName, startDate, dueDate, note, status, overdue, requestedAt, mine, null, null);
        }
    }

    /** {@code groupId}: optional; the group's leader books the room for that group. */
    public record BookingRequest(LocalDateTime startAt, LocalDateTime endAt, String purpose, Long groupId) {
        public BookingRequest(LocalDateTime startAt, LocalDateTime endAt, String purpose) { this(startAt, endAt, purpose, null); }
    }

    public record BlockRequest(LocalDateTime startAt, LocalDateTime endAt, String reason) {}

    public record RejectRequest(String reason) {}

    /**
     * Other members' bookings show a name and the short purpose only. {@code status}: REQUESTED, APPROVED, REJECTED, CANCELLED or
     * EXPIRED; only the viewer's own bookings can be in the last three. {@code rejectReason} is set on a rejected one.
     * {@code groupId} and {@code groupName} are set on a booking made for a group, to whoever may see the name and to the group's members.
     */
    public record Booking(Long id, LocalDateTime startAt, LocalDateTime endAt, String name, String purpose, boolean mine,
                          String status, String rejectReason, LocalDateTime requestedAt, Long groupId, String groupName,
                          @JsonInclude(JsonInclude.Include.NON_NULL) String profileId,
                          @JsonInclude(JsonInclude.Include.NON_NULL) String generation) {
        public Booking(Long id, LocalDateTime startAt, LocalDateTime endAt, String name, String purpose, boolean mine,
                       String status, String rejectReason, LocalDateTime requestedAt, Long groupId, String groupName) {
            this(id, startAt, endAt, name, purpose, mine, status, rejectReason, requestedAt, groupId, groupName, null, null);
        }

        /** The same booking with the booker's profile id and 기수, so the shown name can link and read "60기 홍길동". */
        public Booking linked(String profileId, String generation) {
            return new Booking(id, startAt, endAt, name, purpose, mine, status, rejectReason, requestedAt, groupId, groupName,
                    profileId, generation);
        }
    }

    /** A group the viewer leads and may book the room for. {@code kind}: STUDY or CLUB. */
    public record LedGroup(Long id, String name, String kind) {}

    public record Block(Long id, LocalDateTime startAt, LocalDateTime endAt, String reason) {}

    public record Schedule(List<Booking> bookings, List<Block> blocks, boolean canBook) {}
}
