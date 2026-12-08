package com.coms.backend.service;

import com.coms.backend.domain.NotificationEmail.Category;
import com.coms.backend.dto.WeeklyDigestResponse;
import com.coms.backend.dto.WeeklyDigestResponse.Item;
import com.coms.backend.dto.WeeklyDigestResponse.Section;
import com.coms.backend.repository.NotificationPreferenceRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;

/** The weekly summary shown on /weekly and mailed on Monday 08:00 KST to members who opted in. */
@Service
public class WeeklyDigestService {

    private static final Logger log = LoggerFactory.getLogger(WeeklyDigestService.class);
    private static final int MAIL_ITEMS_PER_SECTION = 5;
    private static final int MAIL_TITLE_MAX = 40;
    private static final DateTimeFormatter RANGE = DateTimeFormatter.ofPattern("M월 d일", Locale.KOREAN);

    private final List<WeeklyDigestSource> sources;
    private final NotificationEmailService mail;
    private final NotificationPreferenceRepository preferences;
    private final Clock clock;

    public WeeklyDigestService(ObjectProvider<WeeklyDigestSource> sources, NotificationEmailService mail,
                               NotificationPreferenceRepository preferences, Clock clock) {
        this.sources = sources.orderedStream().toList();
        this.mail = mail;
        this.preferences = preferences;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public WeeklyDigestResponse digestFor(String studentId) {
        return digestFor(studentId, LocalDate.now(clock));
    }

    @Transactional(readOnly = true)
    public WeeklyDigestResponse digestFor(String studentId, LocalDate today) {
        WeeklyDigestSource.Week week = WeeklyDigestSource.Week.containing(today);
        WeeklyDigestSource.Context context = new WeeklyDigestSource.Context(studentId, today, week);
        return new WeeklyDigestResponse(week.start(), week.end(), sources.stream().map(s -> s.load(context)).toList());
    }

    @Scheduled(cron = "${notification.email.weekly-digest-cron:0 0 8 * * MON}", zone = "Asia/Seoul")
    public void enqueueWeeklyMail() {
        enqueueWeeklyMail(LocalDate.now(clock));
    }

    /**
     * Queues this week's mail for every member who turned it on. The key (week + member) is unique
     * in the outbox, so a second run, or a second backend instance, queues nothing more. Banned and
     * withdrawn members are dropped by the outbox's own recipient checks.
     */
    public void enqueueWeeklyMail(LocalDate today) {
        if (!mail.isEnabled()) {
            return;
        }
        String weekKey = WeeklyDigestSource.Week.containing(today).start().toString();
        for (String studentId : preferences.findStudentIdsWithWeeklyDigestOn()) {
            try {
                WeeklyDigestResponse digest = digestFor(studentId, today);
                mail.enqueueOnce(studentId, Category.WEEKLY_DIGEST,
                        "이번 주 소식 (" + RANGE.format(digest.weekStart()) + " ~ " + RANGE.format(digest.weekEnd()) + ")",
                        mailBody(digest), "/weekly", "weekly:" + weekKey + ":" + studentId);
            } catch (RuntimeException e) {
                log.warn("Weekly digest for one member failed (skipped)", e);
            }
        }
    }

    static String mailBody(WeeklyDigestResponse digest) {
        StringBuilder text = new StringBuilder();
        for (Section section : digest.sections()) {
            text.append('[').append(section.title()).append("]\n");
            if (section.items().isEmpty()) {
                text.append("- 이번 주는 없음\n");
            }
            List<Item> shown = section.items().stream().limit(MAIL_ITEMS_PER_SECTION).toList();
            for (Item item : shown) {
                text.append("- ");
                if (item.when() != null) text.append(item.when()).append(' ');
                text.append(clip(item.title().replaceAll("\\s+", " "))).append('\n');
            }
            if (section.items().size() > shown.size()) {
                text.append("- 외 ").append(section.items().size() - shown.size()).append("건\n");
            }
            text.append('\n');
        }
        return text.toString().strip();
    }

    private static String clip(String value) {
        return value.length() <= MAIL_TITLE_MAX ? value : value.substring(0, MAIL_TITLE_MAX - 1) + "…";
    }
}
