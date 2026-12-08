package com.coms.backend.service;

import com.coms.backend.domain.ClubEvent;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.NotificationEmail;
import com.coms.backend.domain.NotificationEmail.Category;
import com.coms.backend.domain.NotificationEmail.Status;
import com.coms.backend.domain.NotificationPreference;
import com.coms.backend.dto.EmailUnsubscribeResponse;
import com.coms.backend.repository.ClubEventRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NotificationEmailRepository;
import com.coms.backend.repository.NotificationPreferenceRepository;
import com.coms.backend.security.EmailUnsubscribeTokens;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collection;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Email channel for notifications. Rows reach the outbox only after the caller's transaction
 * commits; {@link #drain()} sends them later.
 *
 * <p>Sending is a no-op unless both {@code mail.enabled} and {@code notification.email.enabled}
 * are on; with either off nothing is enqueued, and {@link #purge()} still clears old rows.
 * Delivery rules: verified addresses of members not currently banned, a global daily cap, no mail during quiet hours
 * (23:00–08:00 KST), up to {@value #MAX_ATTEMPTS} attempts with backoff, and comment/reply mail
 * bundled into one digest per member per day.
 *
 * <p>ponytail: assumes one backend instance. Two would drain the same rows twice; add a row lock
 * ({@code FOR UPDATE SKIP LOCKED}) or a claim column when the backend scales out.
 */
@Service
public class NotificationEmailService {

    private static final Logger log = LoggerFactory.getLogger(NotificationEmailService.class);
    static final int MAX_ATTEMPTS = 3;
    private static final Duration CLAIM_LEASE = Duration.ofMinutes(10);
    private static final Duration RETRY_BASE = Duration.ofMinutes(5);
    private static final Duration RETENTION = Duration.ofDays(7);
    private static final int QUIET_START_HOUR = 23;
    private static final int QUIET_END_HOUR = 8;
    private static final LocalTime DIGEST_TIME = LocalTime.of(19, 0);
    private static final String SENDER_NAME = "KW COM's";
    private static final String EVENT_PATH = "/activity-events/";
    private static final Set<Category> DIGEST_CATEGORIES =
            EnumSet.of(Category.COMMENT_ON_POST, Category.REPLY_ON_COMMENT);
    private static final DateTimeFormatter EVENT_TIME = DateTimeFormatter.ofPattern("M월 d일 (E) HH:mm", Locale.KOREAN);
    /** Defaults for members who never saved preferences. */
    private static final NotificationPreference DEFAULTS = new NotificationPreference();

    private final NotificationEmailRepository outbox;
    private final NotificationPreferenceRepository preferences;
    private final MemberRepository members;
    private final ClubEventRepository clubEvents;
    private final BannedStudentService bannedStudents;
    private final JavaMailSender mailSender;
    private final EmailUnsubscribeTokens tokens;
    private final TransactionTemplate newTransaction;
    private final Clock clock;
    private final boolean enabled;
    private final int dailyCap;
    private final String from;
    private final String siteUrl;

    public NotificationEmailService(NotificationEmailRepository outbox,
                                    NotificationPreferenceRepository preferences,
                                    MemberRepository members,
                                    ClubEventRepository clubEvents,
                                    BannedStudentService bannedStudents,
                                    JavaMailSender mailSender,
                                    EmailUnsubscribeTokens tokens,
                                    PlatformTransactionManager transactionManager,
                                    Clock clock,
                                    @Value("${mail.enabled:false}") boolean mailEnabled,
                                    @Value("${notification.email.enabled:false}") boolean channelEnabled,
                                    @Value("${notification.email.daily-cap:300}") int dailyCap,
                                    @Value("${mail.from:no-reply@coms.kw.ac.kr}") String from,
                                    @Value("${site.url:https://coms.kw.ac.kr}") String siteUrl) {
        this.outbox = outbox;
        this.preferences = preferences;
        this.members = members;
        this.clubEvents = clubEvents;
        this.bannedStudents = bannedStudents;
        this.mailSender = mailSender;
        this.tokens = tokens;
        this.newTransaction = new TransactionTemplate(transactionManager);
        this.newTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.clock = clock;
        this.enabled = mailEnabled && channelEnabled;
        this.dailyCap = dailyCap;
        this.from = from;
        this.siteUrl = siteUrl.endsWith("/") ? siteUrl.substring(0, siteUrl.length() - 1) : siteUrl;
    }

    /**
     * Queues one mail per recipient who has a verified email and this category turned on. Like
     * push, email is a side effect: inside a transaction the rows are written after it commits,
     * in a short transaction of their own, so a rolled-back action sends no mail and an outbox
     * error can neither roll the action back nor reach the caller (it is logged).
     *
     * @param subject plain text; the {@code [KW COM's]} prefix is added here
     * @param linkPath site-relative path of the page the mail points to, or null
     */
    public void enqueue(Collection<String> recipients, Category category, String subject, String body, String linkPath) {
        enqueue(recipients, category, subject, body, linkPath, null);
    }

    /** True when mail is switched on at all (mail.enabled and notification.email.enabled). */
    public boolean isEnabled() {
        return enabled;
    }

    /**
     * Like {@link #enqueue} for one recipient, but queues nothing if a row with the same
     * {@code dedupeKey} already exists. The unique index on the key settles a race between two
     * backend instances: the loser's insert fails and is logged, never sent twice.
     */
    public void enqueueOnce(String recipient, Category category, String subject, String body, String linkPath,
                            String dedupeKey) {
        enqueue(List.of(recipient), category, subject, body, linkPath, dedupeKey);
    }

    private void enqueue(Collection<String> recipients, Category category, String subject, String body,
                         String linkPath, String dedupeKey) {
        if (!enabled || recipients == null || recipients.isEmpty()) {
            return;
        }
        Set<String> ids = recipients.stream().filter(Objects::nonNull).collect(Collectors.toSet());
        if (ids.isEmpty()) {
            return;
        }
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    write(ids, category, subject, body, linkPath, dedupeKey);
                }
            });
            return;
        }
        write(ids, category, subject, body, linkPath, dedupeKey);
    }

    private void write(Set<String> ids, Category category, String subject, String body, String linkPath,
                       String dedupeKey) {
        if (dedupeKey != null && outbox.existsByDedupeKey(dedupeKey)) {
            return;
        }
        try {
            newTransaction.executeWithoutResult(status -> {
                Map<String, NotificationPreference> saved = preferences.findByMemberStudentIdIn(ids).stream()
                        .collect(Collectors.toMap(NotificationPreference::getMemberStudentId, Function.identity()));
                LocalDateTime now = LocalDateTime.now(clock);
                LocalDateTime due = category.digest() ? nextDigestAt(now) : now;
                String fullSubject = clip(oneLine("[" + SENDER_NAME + "] " + subject), 200);
                String fullBody = clip(body, 1000);
                List<NotificationEmail> rows = members.findStudentIdsWithVerifiedEmailIn(ids, now).stream()
                        .filter(id -> saved.getOrDefault(id, DEFAULTS).isEmailEnabled(category))
                        .map(id -> new NotificationEmail(id, category, fullSubject, fullBody, linkPath, now, due))
                        .peek(row -> row.setDedupeKey(dedupeKey))
                        .toList();
                outbox.saveAll(rows);
            });
        } catch (DataIntegrityViolationException e) {
            // Normal when two instances queue the same keyed mail: the other one won.
            log.info("Notification email {} already queued ({})", category, dedupeKey);
        } catch (RuntimeException e) {
            log.warn("Notification email enqueue for {} failed (ignored)", category, e);
        }
    }

    public void enqueueClubEvent(ClubEvent event) {
        if (!enabled) {
            return;
        }
        enqueue(members.findAllStudentIds(), Category.CLUB_EVENT, "새 일정: " + event.getTitle(),
                "새 일정이 잡혔습니다.\n\n" + event.getTitle() + "\n일시: " + EVENT_TIME.format(event.getStartsAt()),
                EVENT_PATH + event.getId());
    }

    /** The event is gone: its queued "새 일정" and reminder mail would point at a missing page. */
    public void cancelClubEvent(Long eventId) {
        cancelPending(EVENT_PATH + eventId);
    }

    /** Drops mail still queued for the page at {@code linkPath}, say after that page was deleted. */
    public void cancelPending(String linkPath) {
        outbox.skipPendingByLinkPath(linkPath);
    }

    /** Evening before: tells every opted-in member about tomorrow's club events. */
    @Scheduled(cron = "${notification.email.reminder-cron:0 0 18 * * *}", zone = "Asia/Seoul")
    public void enqueueEventReminders() {
        if (!enabled) {
            return;
        }
        LocalDate tomorrow = LocalDate.now(clock).plusDays(1);
        List<ClubEvent> events = clubEvents.findByStartsAtGreaterThanEqualAndStartsAtLessThan(
                tomorrow.atStartOfDay(), tomorrow.plusDays(1).atStartOfDay());
        if (events.isEmpty()) {
            return;
        }
        List<String> everyone = members.findAllStudentIds();
        for (ClubEvent event : events) {
            enqueue(everyone, Category.EVENT_REMINDER, "내일 일정: " + event.getTitle(),
                    "내일 일정이 있습니다.\n\n" + event.getTitle() + "\n일시: " + EVENT_TIME.format(event.getStartsAt()),
                    EVENT_PATH + event.getId());
        }
    }

    /** Sends due mail, oldest first, within the daily cap and outside quiet hours. */
    @Scheduled(fixedDelayString = "${notification.email.drain-delay-ms:60000}",
            initialDelayString = "${notification.email.drain-delay-ms:60000}")
    public void drain() {
        if (!enabled) {
            return;
        }
        LocalDateTime start = LocalDateTime.now(clock);
        if (isQuietHours(start)) {
            return;
        }
        outbox.releaseExpiredClaims(start);
        long budget = dailyCap - outbox.countByStatusAndSentAtGreaterThanEqual(Status.SENT, start.toLocalDate().atStartOfDay());
        Set<Long> handled = new HashSet<>();
        for (NotificationEmail row : outbox.findTop50ByStatusAndNextAttemptAtLessThanEqualOrderByIdAsc(Status.PENDING, start)) {
            // Each send can take seconds, so a round can run into quiet hours: look at the clock
            // again for every mail. Quiet hours start before midnight, so the cap's day holds too.
            LocalDateTime now = LocalDateTime.now(clock);
            if (budget <= 0 || isQuietHours(now)) {
                return;
            }
            if (!handled.add(row.getId())) {
                continue;
            }
            List<NotificationEmail> batch = row.getCategory().digest()
                    ? outbox.findByRecipientStudentIdAndStatusAndCategoryInAndNextAttemptAtLessThanEqualOrderByIdAsc(
                            row.getRecipientStudentId(), Status.PENDING, DIGEST_CATEGORIES, now)
                    : List.of(row);
            batch.forEach(item -> handled.add(item.getId()));
            // Only the instance whose UPDATE flips PENDING to SENDING may send a row.
            batch = batch.stream().filter(item -> outbox.claim(item.getId(), now.plus(CLAIM_LEASE)) == 1).toList();
            if (batch.isEmpty()) {
                continue;
            }
            switch (deliver(batch, now)) {
                case SENT -> budget--;
                // SMTP trouble: end this round rather than wait out a timeout for every queued row
                // while holding one of the two scheduler threads. The next round retries.
                case FAILED -> {
                    return;
                }
                case SKIPPED -> { }
            }
        }
    }

    /** Outbox rows are delivery bookkeeping only; a week covers retries and the admin 24h counts. */
    @Scheduled(cron = "${notification.email.purge-cron:0 20 5 * * *}", zone = "Asia/Seoul")
    public void purge() {
        int deleted = outbox.deleteCreatedBefore(LocalDateTime.now(clock).minus(RETENTION));
        if (deleted > 0) {
            log.info("Purged {} notification email outbox rows", deleted);
        }
    }

    public EmailUnsubscribeResponse describeUnsubscribe(String token) {
        return toResponse(requireValid(token));
    }

    /** Idempotent: turning off an already-off category, or a deleted member's, just succeeds. */
    public EmailUnsubscribeResponse unsubscribe(String token) {
        EmailUnsubscribeTokens.Claims claims = requireValid(token);
        try {
            newTransaction.executeWithoutResult(status -> turnOff(claims));
        } catch (DataIntegrityViolationException e) {
            // The provider's one-click POST and a click on the page can race to create a missing
            // preference row, and the loser hits the unique key. PostgreSQL aborts the transaction
            // that hit it, so re-read and apply in a fresh transaction, not inside the failed one.
            newTransaction.executeWithoutResult(status -> turnOff(claims));
        }
        return toResponse(claims);
    }

    private void turnOff(EmailUnsubscribeTokens.Claims claims) {
        String studentId = members.findById(claims.memberId()).map(Member::getStudentId).orElse(null);
        if (studentId == null) {
            return;
        }
        NotificationPreference preference = preferences.findByMemberStudentId(studentId)
                .orElseGet(() -> new NotificationPreference(studentId));
        claims.categories().forEach(category -> preference.setEmailEnabled(category, false));
        preference.touch();
        preferences.saveAndFlush(preference);
    }

    private EmailUnsubscribeTokens.Claims requireValid(String token) {
        EmailUnsubscribeTokens.Claims claims = tokens.verify(token);
        if (claims == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "잘못된 수신 거부 링크입니다.");
        }
        if (claims.expired()) {
            throw new ResponseStatusException(HttpStatus.GONE,
                    "수신 거부 링크가 만료되었습니다. 설정에서 알림 메일을 꺼 주세요.");
        }
        return claims;
    }

    private static EmailUnsubscribeResponse toResponse(EmailUnsubscribeTokens.Claims claims) {
        return new EmailUnsubscribeResponse(claims.categories().stream().map(Category::label).toList(), claims.all());
    }

    private enum Delivery { SENT, SKIPPED, FAILED }

    /** Only {@link Delivery#SENT} counts against the daily cap. */
    private Delivery deliver(List<NotificationEmail> batch, LocalDateTime now) {
        String studentId = batch.getFirst().getRecipientStudentId();
        NotificationPreference preference = preferences.findByMemberStudentId(studentId).orElse(DEFAULTS);
        // Re-checked at send time: the member may have unsubscribed, changed address or been
        // banned since.
        Member recipient = members.findByStudentId(studentId)
                .filter(Member::isEmailVerified)
                .filter(member -> member.getEmail() != null && !member.getEmail().isBlank())
                .filter(member -> !bannedStudents.isBanned(studentId))
                .orElse(null);
        List<NotificationEmail> sendable = new ArrayList<>();
        for (NotificationEmail item : batch) {
            if (recipient != null && preference.isEmailEnabled(item.getCategory()) && !reminderIsLate(item, now)
                    && !weeklyDigestIsStale(item, now)) {
                sendable.add(item);
            } else {
                item.setStatus(Status.SKIPPED);
            }
        }
        if (sendable.isEmpty()) {
            store(batch);
            return Delivery.SKIPPED;
        }
        try {
            mailSender.send(compose(recipient, sendable));
        } catch (Exception e) {
            LocalDateTime failedAt = LocalDateTime.now(clock);
            for (NotificationEmail item : sendable) {
                int attempts = item.getAttempts() + 1;
                item.setAttempts(attempts);
                if (attempts >= MAX_ATTEMPTS) {
                    item.setStatus(Status.FAILED);
                } else {
                    item.setStatus(Status.PENDING);
                    item.setNextAttemptAt(failedAt.plus(RETRY_BASE.multipliedBy(1L << (attempts - 1))));
                }
            }
            store(batch);
            log.warn("Notification email to {} failed (attempt {} of {})",
                    studentId, sendable.getFirst().getAttempts(), MAX_ATTEMPTS, e);
            return Delivery.FAILED;
        }
        // At-least-once: the mail is already out. If marking it fails (database error, shutdown
        // in between), the row stays PENDING and is sent again; it must not count as a failed send.
        LocalDateTime sentAt = LocalDateTime.now(clock);
        try {
            for (NotificationEmail item : sendable) {
                item.setStatus(item == sendable.getFirst() ? Status.SENT : Status.MERGED);
                item.setSentAt(sentAt);
                item.setAttempts(item.getAttempts() + 1);
            }
            store(batch);
        } catch (RuntimeException e) {
            log.warn("Notification email to {} was sent but not marked sent; it may go out again", studentId, e);
        }
        return Delivery.SENT;
    }

    private void store(List<NotificationEmail> rows) {
        for (NotificationEmail row : rows) {
            outbox.updateDelivery(row.getId(), row.getStatus(), row.getAttempts(), row.getNextAttemptAt(), row.getSentAt());
        }
    }

    /**
     * A reminder held back by quiet hours or the daily cap can come due after its event began
     * (or after the event was deleted); "내일 일정" mail would then be wrong, so it is dropped.
     */
    private boolean reminderIsLate(NotificationEmail item, LocalDateTime now) {
        if (item.getCategory() != Category.EVENT_REMINDER || item.getLinkPath() == null
                || !item.getLinkPath().startsWith(EVENT_PATH)) {
            return false;
        }
        try {
            long eventId = Long.parseLong(item.getLinkPath().substring(EVENT_PATH.length()));
            return clubEvents.findById(eventId).map(event -> !event.getStartsAt().isAfter(now)).orElse(true);
        } catch (NumberFormatException e) {
            return false;
        }
    }

    /** This week's digest is no longer news once Tuesday 08:00 KST of its week has passed. */
    private static boolean weeklyDigestIsStale(NotificationEmail item, LocalDateTime now) {
        if (item.getCategory() != Category.WEEKLY_DIGEST) {
            return false;
        }
        LocalDate monday = item.getCreatedAt().toLocalDate().minusDays(item.getCreatedAt().getDayOfWeek().getValue() - 1L);
        return !now.isBefore(WeeklyDigestService.expiryOf(monday));
    }

    private MimeMessage compose(Member recipient, List<NotificationEmail> items) throws Exception {
        Set<Category> categories = items.stream().map(NotificationEmail::getCategory)
                .collect(Collectors.toCollection(() -> EnumSet.noneOf(Category.class)));
        String categoryToken = tokens.issue(recipient.getId(), categories);
        StringBuilder text = new StringBuilder();
        String subject;
        if (items.getFirst().getCategory().digest()) {
            subject = "[" + SENDER_NAME + "] 새 댓글·답글 " + items.size() + "건";
            text.append("오늘 받은 댓글·답글 알림입니다.\n\n");
            for (NotificationEmail item : items) {
                text.append("- ").append(item.getBody()).append('\n');
                if (item.getLinkPath() != null) {
                    text.append("  ").append(siteUrl).append(item.getLinkPath()).append('\n');
                }
            }
        } else {
            NotificationEmail item = items.getFirst();
            subject = item.getSubject();
            text.append(item.getBody()).append('\n');
            if (item.getLinkPath() != null) {
                text.append("\n바로 가기: ").append(siteUrl).append(item.getLinkPath()).append('\n');
            }
        }
        text.append("\n--\n")
                .append("알림 설정 바꾸기: ").append(siteUrl).append("/settings\n")
                .append(categories.stream().map(Category::label).collect(Collectors.joining("·")))
                .append(" 메일 끄기: ").append(unsubscribePage(categoryToken)).append('\n')
                .append("모든 이메일 알림 끄기: ").append(unsubscribePage(tokens.issue(recipient.getId(), Set.of()))).append('\n');

        MimeMessage message = mailSender.createMimeMessage();
        MimeMessageHelper helper = new MimeMessageHelper(message, false, "UTF-8");
        helper.setFrom(new InternetAddress(from, SENDER_NAME, "UTF-8"));
        helper.setTo(recipient.getEmail());
        helper.setSubject(subject);
        helper.setText(text.toString(), false);
        // RFC 8058 one-click: mail providers POST to this URL with no cookies and no Origin.
        message.setHeader("List-Unsubscribe", "<" + siteUrl + "/api/notifications/email/unsubscribe?token=" + categoryToken + ">");
        message.setHeader("List-Unsubscribe-Post", "List-Unsubscribe=One-Click");
        return message;
    }

    private String unsubscribePage(String token) {
        return siteUrl + "/notifications/unsubscribe?token=" + token;
    }

    static boolean isQuietHours(LocalDateTime kst) {
        int hour = kst.getHour();
        return hour >= QUIET_START_HOUR || hour < QUIET_END_HOUR;
    }

    static LocalDateTime nextDigestAt(LocalDateTime now) {
        LocalDateTime today = now.toLocalDate().atTime(DIGEST_TIME);
        return now.isBefore(today) ? today : today.plusDays(1);
    }

    private static String oneLine(String value) {
        return value.replaceAll("[\\r\\n\\t]+", " ").trim();
    }

    private static String clip(String value, int max) {
        return value.length() <= max ? value : value.substring(0, max - 1) + "…";
    }
}
