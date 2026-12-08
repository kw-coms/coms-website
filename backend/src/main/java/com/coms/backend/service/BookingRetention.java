package com.coms.backend.service;

/** How long finished loans and bookings (including rejected, cancelled and expired requests, counted from the slot's end) are kept. */
final class BookingRetention {
    static final int DAYS = 180;

    private BookingRetention() {}
}
