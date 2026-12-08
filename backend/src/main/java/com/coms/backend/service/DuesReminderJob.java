package com.coms.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/** Every morning, reminds the unpaid of periods whose deadline is 3 days and 1 day away (each notice once per period). */
@Service
public class DuesReminderJob {
    private static final Logger log = LoggerFactory.getLogger(DuesReminderJob.class);

    private final DuesService dues;
    private final boolean enabled;

    public DuesReminderJob(DuesService dues, @Value("${coms.dues.reminder-enabled:true}") boolean enabled) {
        this.dues = dues;
        this.enabled = enabled;
    }

    @Scheduled(cron = "${coms.dues.reminder-cron:0 0 9 * * *}", zone = "Asia/Seoul")
    public void run() {
        if (!enabled) return;
        for (Long id : dues.periodsNearDeadline()) {
            try {
                int sent = dues.remindBeforeDeadline(id);
                if (sent > 0) log.info("Dues period {}: sent {} deadline reminders.", id, sent);
            } catch (RuntimeException e) {
                log.warn("Dues deadline reminder failed for period {}", id, e); // one period never blocks the rest; tomorrow retries
            }
        }
    }
}
