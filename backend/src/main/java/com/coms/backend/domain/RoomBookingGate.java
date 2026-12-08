package com.coms.backend.domain;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** One row that booking code locks to run its overlap check one at a time. */
@Entity
@Table(name = "room_booking_gate")
public class RoomBookingGate {
    public static final short ID = 1;

    @Id
    private Short id = ID;

    protected RoomBookingGate() {}

    public static RoomBookingGate create() { return new RoomBookingGate(); }
}
