package com.coms.backend.controller;

import com.coms.backend.dto.BookingDto;
import com.coms.backend.service.EquipmentService;
import com.coms.backend.service.RoomBookingService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;

/**
 * Equipment loans and club-room bookings. Every route needs a signed-in member (the security
 * configuration ends in authenticated()), so a visitor gets 401 and no data. Asking to borrow and
 * booking need a full member (checked in the service); registering equipment, deciding loans,
 * blocking times and cancelling other people's bookings need the officer role or above.
 */
@RestController
@RequestMapping("/api")
public class BookingController {
    private final EquipmentService equipment;
    private final RoomBookingService rooms;

    public BookingController(EquipmentService equipment, RoomBookingService rooms) {
        this.equipment = equipment;
        this.rooms = rooms;
    }

    /** Booking and loan management is for officers and above (not the activity-writing grant). */
    private static boolean isManager(Authentication authentication) {
        return authentication.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("ROLE_OFFICER")
                || a.getAuthority().equals("ROLE_VICE_PRESIDENT") || a.getAuthority().equals("ROLE_ADMIN"));
    }

    @GetMapping("/equipment")
    public List<BookingDto.EquipmentItem> listEquipment() {
        return equipment.list();
    }

    @PreAuthorize("hasRole('OFFICER')")
    @PostMapping("/equipment")
    public ResponseEntity<BookingDto.EquipmentItem> createEquipment(@RequestBody BookingDto.EquipmentRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(equipment.create(request));
    }

    @PreAuthorize("hasRole('OFFICER')")
    @PutMapping("/equipment/{id}")
    public BookingDto.EquipmentItem updateEquipment(@PathVariable Long id, @RequestBody BookingDto.EquipmentRequest request) {
        return equipment.update(id, request);
    }

    @PreAuthorize("hasRole('OFFICER')")
    @DeleteMapping("/equipment/{id}")
    public ResponseEntity<Void> deleteEquipment(@PathVariable Long id) {
        equipment.delete(id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/equipment/loans")
    public ResponseEntity<BookingDto.Loan> requestLoan(@RequestBody BookingDto.LoanRequest request, Authentication authentication) {
        return ResponseEntity.status(HttpStatus.CREATED).body(equipment.request(authentication.getName(), request));
    }

    @GetMapping("/equipment/loans/mine")
    public List<BookingDto.Loan> myLoans(Authentication authentication) {
        return equipment.mine(authentication.getName());
    }

    @PostMapping("/equipment/loans/{id}/cancel")
    public BookingDto.Loan cancelLoan(@PathVariable Long id, Authentication authentication) {
        return equipment.cancel(authentication.getName(), id);
    }

    @PreAuthorize("hasRole('OFFICER')")
    @GetMapping("/equipment/loans")
    public List<BookingDto.Loan> allLoans(Authentication authentication) {
        return equipment.all(authentication.getName());
    }

    @PreAuthorize("hasRole('OFFICER')")
    @PostMapping("/equipment/loans/{id}/approve")
    public BookingDto.Loan approve(@PathVariable Long id, Authentication authentication) {
        return equipment.approve(authentication.getName(), id);
    }

    @PreAuthorize("hasRole('OFFICER')")
    @PostMapping("/equipment/loans/{id}/reject")
    public BookingDto.Loan reject(@PathVariable Long id, Authentication authentication) {
        return equipment.reject(authentication.getName(), id);
    }

    @PreAuthorize("hasRole('OFFICER')")
    @PostMapping("/equipment/loans/{id}/return")
    public BookingDto.Loan markReturned(@PathVariable Long id, Authentication authentication) {
        return equipment.markReturned(authentication.getName(), id);
    }

    @GetMapping("/room-bookings")
    public BookingDto.Schedule schedule(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                        @RequestParam(defaultValue = "7") int days, Authentication authentication) {
        return rooms.schedule(authentication.getName(), from, days, isManager(authentication));
    }

    @PostMapping("/room-bookings")
    public ResponseEntity<BookingDto.Booking> book(@RequestBody BookingDto.BookingRequest request, Authentication authentication) {
        return ResponseEntity.status(HttpStatus.CREATED).body(rooms.book(authentication.getName(), request));
    }

    /** The groups the signed-in member leads (for the booking form's 예약 주체 choice). */
    @GetMapping("/room-bookings/groups")
    public List<BookingDto.LedGroup> ledGroups(Authentication authentication) {
        return rooms.ledGroups(authentication.getName());
    }

    /** Members of the group only (404 for everyone else, officers included). */
    @GetMapping("/study-groups/{id}/room-bookings")
    public List<BookingDto.Booking> groupBookings(@PathVariable Long id, Authentication authentication) {
        return rooms.groupBookings(id, authentication.getName());
    }

    @PreAuthorize("hasRole('OFFICER')")
    @GetMapping("/room-bookings/pending")
    public List<BookingDto.Booking> pendingBookings() {
        return rooms.pending();
    }

    @PreAuthorize("hasRole('OFFICER')")
    @PostMapping("/room-bookings/{id}/approve")
    public BookingDto.Booking approveBooking(@PathVariable Long id, Authentication authentication) {
        return rooms.approve(authentication.getName(), id);
    }

    @PreAuthorize("hasRole('OFFICER')")
    @PostMapping("/room-bookings/{id}/reject")
    public BookingDto.Booking rejectBooking(@PathVariable Long id, @RequestBody(required = false) BookingDto.RejectRequest request, Authentication authentication) {
        return rooms.reject(authentication.getName(), id, request);
    }

    @DeleteMapping("/room-bookings/{id}")
    public ResponseEntity<Void> cancelBooking(@PathVariable Long id, Authentication authentication) {
        rooms.cancel(authentication.getName(), id, isManager(authentication));
        return ResponseEntity.noContent().build();
    }

    @PreAuthorize("hasRole('OFFICER')")
    @PostMapping("/room-blocks")
    public ResponseEntity<BookingDto.Block> block(@RequestBody BookingDto.BlockRequest request, Authentication authentication) {
        return ResponseEntity.status(HttpStatus.CREATED).body(rooms.block(authentication.getName(), request));
    }

    @PreAuthorize("hasRole('OFFICER')")
    @DeleteMapping("/room-blocks/{id}")
    public ResponseEntity<Void> unblock(@PathVariable Long id) {
        rooms.unblock(id);
        return ResponseEntity.noContent().build();
    }
}
