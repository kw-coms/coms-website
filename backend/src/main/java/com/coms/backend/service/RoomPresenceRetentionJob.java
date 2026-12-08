package com.coms.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/** Deletes room check-in records past the 30-day retention window. */
@Service
public class RoomPresenceRetentionJob {
    private static final Logger log = LoggerFactory.getLogger(RoomPresenceRetentionJob.class);

    private final RoomPresenceService service;
    private final boolean enabled;

    public RoomPresenceRetentionJob(RoomPresenceService service, @Value("${coms.retention.enabled:true}") boolean enabled) {
        this.service = service;
        this.enabled = enabled;
    }

    @Scheduled(cron = "${coms.retention.room-presence-cron:0 20 4 * * *}", zone = "Asia/Seoul")
    public void purge() {
        if (!enabled) return;
        int removed = service.purgeOld();
        if (removed > 0) log.info("Removed {} room check-in records past retention.", removed);
    }
}
