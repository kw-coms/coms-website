package com.coms.backend.controller;

import com.coms.backend.domain.Permission;
import com.coms.backend.dto.BookingDto;
import com.coms.backend.service.EquipmentService;
import com.coms.backend.service.PermissionService;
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
 * blocking times and cancelling other people's bookings need the right to write club activities.
 */
@RestController
@RequestMapping("/api")
public class BookingController {
    private final EquipmentService equipment;
    private final RoomBookingService rooms;
    private final PermissionService permissions;

    public BookingController(EquipmentService equipment, RoomBookingService rooms, PermissionService permissions) {
        this.equipment = equipment;
        this.rooms = rooms;
        this.permissions = permissions;
    }

    @GetMapping("/equipment")
    public List<BookingDto.EquipmentItem> listEquipment() {
        return equipment.list();
    }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @PostMapping("/equipment")
    public ResponseEntity<BookingDto.EquipmentItem> createEquipment(@RequestBody BookingDto.EquipmentRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(equipment.create(request));
    }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @PutMapping("/equipment/{id}")
    public BookingDto.EquipmentItem updateEquipment(@PathVariable Long id, @RequestBody BookingDto.EquipmentRequest request) {
        return equipment.update(id, request);
    }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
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

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @GetMapping("/equipment/loans")
    public List<BookingDto.Loan> allLoans(Authentication authentication) {
        return equipment.all(authentication.getName());
    }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @PostMapping("/equipment/loans/{id}/approve")
    public BookingDto.Loan approve(@PathVariable Long id, Authentication authentication) {
        return equipment.approve(authentication.getName(), id);
    }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @PostMapping("/equipment/loans/{id}/reject")
    public BookingDto.Loan reject(@PathVariable Long id, Authentication authentication) {
        return equipment.reject(authentication.getName(), id);
    }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @PostMapping("/equipment/loans/{id}/return")
    public BookingDto.Loan markReturned(@PathVariable Long id, Authentication authentication) {
        return equipment.markReturned(authentication.getName(), id);
    }

    @GetMapping("/room-bookings")
    public BookingDto.Schedule schedule(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                        @RequestParam(defaultValue = "7") int days, Authentication authentication) {
        return rooms.schedule(authentication.getName(), from, days);
    }

    @PostMapping("/room-bookings")
    public ResponseEntity<BookingDto.Booking> book(@RequestBody BookingDto.BookingRequest request, Authentication authentication) {
        return ResponseEntity.status(HttpStatus.CREATED).body(rooms.book(authentication.getName(), request));
    }

    @DeleteMapping("/room-bookings/{id}")
    public ResponseEntity<Void> cancelBooking(@PathVariable Long id, Authentication authentication) {
        rooms.cancel(authentication.getName(), id, permissions.has(authentication, Permission.ACTIVITY_WRITE));
        return ResponseEntity.noContent().build();
    }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @PostMapping("/room-blocks")
    public ResponseEntity<BookingDto.Block> block(@RequestBody BookingDto.BlockRequest request, Authentication authentication) {
        return ResponseEntity.status(HttpStatus.CREATED).body(rooms.block(authentication.getName(), request));
    }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @DeleteMapping("/room-blocks/{id}")
    public ResponseEntity<Void> unblock(@PathVariable Long id) {
        rooms.unblock(id);
        return ResponseEntity.noContent().build();
    }
}
