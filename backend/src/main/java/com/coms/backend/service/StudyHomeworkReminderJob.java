package com.coms.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/** Every evening, reminds study members of homework due by the end of tomorrow that they have not marked done. */
@Service
public class StudyHomeworkReminderJob {
    private static final Logger log = LoggerFactory.getLogger(StudyHomeworkReminderJob.class);
    private final StudyHomeworkService homework;

    public StudyHomeworkReminderJob(StudyHomeworkService homework) { this.homework = homework; }

    @Scheduled(cron = "${coms.study.homework-reminder-cron:0 0 18 * * *}", zone = "Asia/Seoul")
    public void run() {
        for (Long id : homework.dueSoon()) {
            try {
                int sent = homework.remind(id);
                if (sent > 0) log.info("Study round {}: sent {} homework reminders.", id, sent);
            } catch (RuntimeException e) {
                log.warn("Homework reminder failed for study round {}", id, e); // one round never blocks the rest
            }
        }
    }
}
