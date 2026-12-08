package com.coms.backend.service;

import com.coms.backend.domain.NotificationEmail.Category;
import com.coms.backend.dto.WeeklyDigestItem;
import com.coms.backend.dto.WeeklyDigestResponse;
import com.coms.backend.dto.WeeklyDigestSection;
import com.coms.backend.repository.NotificationEmailRepository;
import com.coms.backend.repository.NotificationPreferenceRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** The weekly summary shown on /weekly and mailed on Monday 08:00 KST to members who opted in. */
@Service
public class WeeklyDigestService {

    private static final Logger log = LoggerFactory.getLogger(WeeklyDigestService.class);
    static final LocalTime SEND_TIME = LocalTime.of(8, 0);
    static final int MAIL_BODY_MAX = 1000;
    private static final int MAIL_TITLE_MAX = 40;
    /** Room kept for a later section: its heading plus one line ("- 이번 주는 없음" or "- 외 N건"). */
    private static final int SECTION_RESERVE = 24;
    private static final DateTimeFormatter RANGE = DateTimeFormatter.ofPattern("M월 d일", Locale.KOREAN);

    private final List<WeeklyDigestSource> sources;
    private final NotificationEmailService mail;
    private final NotificationPreferenceRepository preferences;
    private final NotificationEmailRepository outbox;
    private final Clock clock;

    public WeeklyDigestService(ObjectProvider<WeeklyDigestSource> sources, NotificationEmailService mail,
                               NotificationPreferenceRepository preferences, NotificationEmailRepository outbox,
                               Clock clock) {
        this.sources = sources.orderedStream().toList();
        this.mail = mail;
        this.preferences = preferences;
        this.outbox = outbox;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public WeeklyDigestResponse digestFor(String studentId) {
        return digestFor(studentId, LocalDateTime.now(clock));
    }

    @Transactional(readOnly = true)
    public WeeklyDigestResponse digestFor(String studentId, LocalDateTime now) {
        return build(studentId, now, new IdentityHashMap<>());
    }

    private WeeklyDigestResponse build(String studentId, LocalDateTime now, Map<WeeklyDigestSource, WeeklyDigestSection> shared) {
        WeeklyDigestSource.Week week = WeeklyDigestSource.Week.containing(now.toLocalDate());
        List<WeeklyDigestSection> sections = new ArrayList<>();
        for (WeeklyDigestSource source : sources) {
            if (source instanceof WeeklyDigestSource.Shared) {
                sections.add(shared.computeIfAbsent(source,
                        s -> s.load(new WeeklyDigestSource.Context(null, now, week))));
            } else {
                sections.add(source.load(new WeeklyDigestSource.Context(studentId, now, week)));
            }
        }
        return new WeeklyDigestResponse(week.start(), week.end(), sections);
    }

    /**
     * Hourly and at startup: if this week's mail time (Monday 08:00 KST) has passed and Tuesday
     * 08:00 has not, queue whatever is still missing. A backend that was down at 08:00, or died
     * halfway through the members, catches up here; the per-member key keeps it idempotent.
     */
    @Scheduled(cron = "${notification.email.weekly-digest-cron:0 0 * * * *}", zone = "Asia/Seoul")
    public void enqueueWeeklyMailIfDue() {
        runIfDue(LocalDateTime.now(clock));
    }

    @EventListener(ApplicationReadyEvent.class)
    public void catchUpAtStartup() {
        try {
            runIfDue(LocalDateTime.now(clock));
        } catch (RuntimeException e) {
            // Never block startup; the next hourly run tries again.
            log.warn("Weekly digest catch-up at startup failed", e);
        }
    }

    void runIfDue(LocalDateTime now) {
        LocalDate monday = WeeklyDigestSource.Week.containing(now.toLocalDate()).start();
        if (!now.isBefore(monday.atTime(SEND_TIME)) && now.isBefore(expiryOf(monday))) {
            enqueueWeeklyMail(now);
        }
    }

    /** After this, nothing new is queued for the week starting {@code monday}. */
    static LocalDateTime expiryOf(LocalDate monday) {
        return monday.plusDays(1).atTime(SEND_TIME);
    }

    /**
     * After this, a queued mail of that week is dropped unsent. Later than {@link #expiryOf}: a
     * mail queued late Monday night waits out the quiet hours (until Tuesday 08:00) and must
     * still go out then.
     */
    static LocalDateTime staleAt(LocalDate monday) {
        return monday.plusDays(1).atTime(12, 0);
    }

    /**
     * Queues this week's mail for every member who turned it on and has none yet. The key (week +
     * member) is unique in the outbox, so a second run, or a second backend instance, adds nothing.
     * Banned and withdrawn members are dropped by the outbox's own recipient checks.
     */
    public void enqueueWeeklyMail(LocalDateTime now) {
        if (!mail.isEnabled()) {
            return;
        }
        String weekKey = WeeklyDigestSource.Week.containing(now.toLocalDate()).start().toString();
        Map<WeeklyDigestSource, WeeklyDigestSection> shared = new IdentityHashMap<>();
        for (String studentId : preferences.findStudentIdsWithWeeklyDigestOn()) {
            String key = "weekly:" + weekKey + ":" + studentId;
            if (outbox.existsByDedupeKey(key)) {
                continue;
            }
            try {
                WeeklyDigestResponse digest = build(studentId, now, shared);
                mail.enqueueOnce(studentId, Category.WEEKLY_DIGEST,
                        "이번 주 소식 (" + RANGE.format(digest.weekStart()) + " ~ " + RANGE.format(digest.weekEnd()) + ")",
                        mailBody(digest), "/weekly", key);
            } catch (RuntimeException e) {
                log.warn("Weekly digest for one member failed (skipped)", e);
            }
        }
    }

    /**
     * Titles and dates only (no study topics: the mail is stored before it is sent and cannot
     * follow later permission changes). Fits {@value #MAIL_BODY_MAX} characters by dropping items
     * into "외 N건" while every section keeps its heading.
     */
    static String mailBody(WeeklyDigestResponse digest) {
        StringBuilder text = new StringBuilder();
        List<WeeklyDigestSection> sections = digest.sections();
        for (int i = 0; i < sections.size(); i++) {
            WeeklyDigestSection section = sections.get(i);
            text.append('[').append(section.title()).append("]\n");
            int later = 0;
            for (int j = i + 1; j < sections.size(); j++) later += sections.get(j).title().length() + 3 + SECTION_RESERVE;
            List<WeeklyDigestItem> items = section.items();
            if (items.isEmpty()) {
                text.append("- 이번 주는 없음\n");
            }
            int shown = 0;
            for (WeeklyDigestItem item : items) {
                String line = "- " + clip(item.title().replaceAll("\\s+", " "))
                        + (item.when() == null ? "" : " · " + item.when()) + "\n";
                boolean last = shown == items.size() - 1;
                int moreRoom = last ? 0 : SECTION_RESERVE;
                if (text.length() + line.length() + moreRoom + later > MAIL_BODY_MAX) break;
                text.append(line);
                shown++;
            }
            if (!items.isEmpty() && shown < items.size()) {
                text.append("- 외 ").append(items.size() - shown).append("건\n");
            }
            text.append('\n');
        }
        return text.toString().strip();
    }

    private static String clip(String value) {
        return value.length() <= MAIL_TITLE_MAX ? value : value.substring(0, MAIL_TITLE_MAX - 1) + "…";
    }
}
