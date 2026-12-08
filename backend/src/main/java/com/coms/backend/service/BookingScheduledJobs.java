package com.coms.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/** Daily work for equipment loans and room bookings: overdue notes, old-record cleanup, and the booking lock row. */
@Service
public class BookingScheduledJobs {
    private static final Logger log = LoggerFactory.getLogger(BookingScheduledJobs.class);

    private final EquipmentService equipment;
    private final RoomBookingService rooms;
    private final boolean enabled;

    public BookingScheduledJobs(EquipmentService equipment, RoomBookingService rooms, @Value("${coms.retention.enabled:true}") boolean enabled) {
        this.equipment = equipment;
        this.rooms = rooms;
        this.enabled = enabled;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void ensureGate() {
        rooms.ensureGate();
    }

    @Scheduled(cron = "${coms.booking.overdue-cron:0 0 9 * * *}", zone = "Asia/Seoul")
    public void notifyOverdue() {
        int count = equipment.notifyOverdue();
        if (count > 0) log.info("Sent {} equipment overdue notes.", count);
    }

    @Scheduled(cron = "${coms.booking.expire-cron:0 */5 * * * *}", zone = "Asia/Seoul")
    public void expireRequests() {
        int count = rooms.expirePending();
        if (count > 0) log.info("Expired {} undecided room requests.", count);
    }

    @Scheduled(cron = "${coms.retention.booking-cron:0 10 4 * * *}", zone = "Asia/Seoul")
    public void purgeOld() {
        if (!enabled) return;
        int removed = equipment.purgeOld() + rooms.purgeOld();
        if (removed > 0) log.info("Removed {} equipment and booking records past retention.", removed);
    }
}
