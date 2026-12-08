package com.coms.backend.service;

import com.coms.backend.domain.RecruitAlertSubscriber;
import com.coms.backend.repository.RecruitAlertSubscriberRepository;
import jakarta.mail.SendFailedException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.mail.MailException;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayDeque;
import java.util.Base64;
import java.util.Deque;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.List;
import java.util.Locale;

/**
 * 모집 알림 신청(방문자, 로그인 없음). 이중 확인: 신청하면 확인 메일을 보내고, 확인 링크를 눌러야 알림 대상이 된다.
 * 모집이 열려 있고 메일이 켜져 있으면 확인된 신청자에게 한 번 알리고 그 행을 지운다.
 * 이메일은 개인정보라 로그에는 가려서만 남기고, 알림을 보낸 뒤(안 보냈어도 신청 1년, 확인 안 한 신청은 3일 뒤) 지운다.
 */
@Service
public class RecruitAlertService {
    private static final Logger log = LoggerFactory.getLogger(RecruitAlertService.class);
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final String SENDER_NAME = "KW COM's";
    private static final Duration CONFIRM_RESEND_GAP = Duration.ofMinutes(10);
    /** 확인 링크가 살아 있는 기간. 지나면 확인 시점에 거절한다(정리 작업이 아직 안 돌았어도). */
    static final Duration CONFIRM_TOKEN_TTL = Duration.ofDays(3);
    /** 확인 메일 전체 상한(시간당). 넘으면 다음 시간대까지 기다린다. API 응답은 달라지지 않는다. */
    static final int CONFIRM_MAILS_PER_HOUR = 60;
    static final int CONFIRM_MAX_ATTEMPTS = 5;
    private static final int BATCH = 100;

    @io.swagger.v3.oas.annotations.media.Schema(name = "RecruitAlertRow")
    public record Row(Long id, String email, String name, boolean confirmed,
                      LocalDateTime createdAt, LocalDateTime confirmedAt, LocalDateTime notifiedAt) {}

    @io.swagger.v3.oas.annotations.media.Schema(name = "RecruitAlertListing")
    public record Listing(long count, long confirmedCount, List<Row> items) {}

    private final RecruitAlertSubscriberRepository repository;
    private final SiteSettingsService siteSettings;
    private final JavaMailSender mailSender;
    private final Clock clock;
    private final boolean mailEnabled;
    private final String from;
    private final String siteUrl;
    private final boolean retentionEnabled;
    private final int retentionDays;
    // 시간당 상한은 행이 아니라 실제 발송 수로 센다(재발송·삭제된 행도 포함). 인스턴스 하나라고 가정한다.
    private final Deque<LocalDateTime> sentWindow = new ArrayDeque<>();
    /** 한 번 도는 최대 시간. 테스트에서 줄인다. */
    private Duration runBudget = Duration.ofSeconds(20);

    void setRunBudget(Duration budget) { this.runBudget = budget; }

    public RecruitAlertService(RecruitAlertSubscriberRepository repository, SiteSettingsService siteSettings,
                               JavaMailSender mailSender, Clock clock,
                               @Value("${mail.enabled:false}") boolean mailEnabled,
                               @Value("${mail.from:no-reply@coms.kw.ac.kr}") String from,
                               @Value("${site.url:https://coms.kw.ac.kr}") String siteUrl,
                               @Value("${coms.retention.enabled:true}") boolean retentionEnabled,
                               @Value("${coms.retention.recruit-alert-days:365}") int retentionDays) {
        this.repository = repository;
        this.siteSettings = siteSettings;
        this.mailSender = mailSender;
        this.clock = clock;
        this.mailEnabled = mailEnabled;
        this.from = from;
        this.siteUrl = siteUrl.endsWith("/") ? siteUrl.substring(0, siteUrl.length() - 1) : siteUrl;
        this.retentionEnabled = retentionEnabled;
        if (retentionDays < 1) throw new IllegalArgumentException("coms.retention.recruit-alert-days must be positive");
        this.retentionDays = retentionDays;
    }

    /**
     * 신청을 받는다. 요청 안에서는 행과 "확인 메일 대기" 표시만 쓰고 메일은 보내지 않는다(스케줄러가 보낸다).
     * 그래서 새 주소·이미 있는 주소·확인된 주소·동시에 온 요청 모두 같은 응답과 비슷한 시간이 걸린다.
     * 이미 있는 행의 이름이나 발송 상태는 바꾸지 않는다: 메일 소유를 증명하지 않은 요청이 남의 신청을 건드리면 안 된다.
     * 메일 기능이 꺼져 있으면 누구에게나 같은 503 이다(설정 문제라 어떤 주소의 존재도 드러내지 않는다).
     */
    public void subscribe(String rawEmail, String rawName, boolean consent) {
        if (!mailEnabled) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "지금은 모집 알림을 받을 수 없습니다.");
        if (!consent) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "개인정보 수집·이용에 동의해주세요.");
        String email = normalizeEmail(rawEmail);
        String name = cleanName(rawName);
        LocalDateTime now = LocalDateTime.now(clock);
        RecruitAlertSubscriber row = repository.findByEmail(email).orElse(null);
        if (row == null) {
            try {
                repository.save(new RecruitAlertSubscriber(email, name, newToken(), newToken(), now));
            } catch (DataIntegrityViolationException raced) {
                // 같은 주소가 동시에 들어왔다. 먼저 저장된 쪽이 이긴다.
            }
            return;
        }
        if (row.isConfirmed()) return;
        boolean expired = row.getConfirmTokenIssuedAt() == null || !row.getConfirmTokenIssuedAt().plus(CONFIRM_TOKEN_TTL).isAfter(now);
        boolean resendDue = row.getLastConfirmSentAt() == null || !row.getLastConfirmSentAt().isAfter(now.minus(CONFIRM_RESEND_GAP));
        if (expired) row.reissueConfirmToken(newToken(), now);
        if (!expired && (row.isConfirmMailPending() || !resendDue)) return;
        row.queueConfirmMail(now);
        repository.save(row);
    }

    /**
     * 대기 중인 확인 메일을 보낸다. 시간당 상한(실제 발송 수 기준)을 넘기면 남겨 두고, 행별 실패는 백오프로 다시 시도하다 그만둔다.
     * 한 번 도는 시간은 RUN_BUDGET 으로 묶고, 릴레이 전체 문제(연결·인증·멈춤)면 그 자리에서 멈춘다(공용 스케줄러를 붙잡지 않도록).
     */
    @Scheduled(cron = "${coms.recruit-alerts.confirm-mail-cron:0 * * * * *}", zone = "Asia/Seoul")
    public int sendPendingConfirmations() {
        if (!mailEnabled) return 0;
        long deadline = System.nanoTime() + runBudget.toNanos();
        LocalDateTime now = LocalDateTime.now(clock);
        int room = roomThisHour(now);
        if (room <= 0) return 0;
        int sent = 0;
        for (RecruitAlertSubscriber snapshot : repository.findPendingConfirmations(now, PageRequest.of(0, Math.min(BATCH, room)))) {
            if (System.nanoTime() >= deadline || roomThisHour(LocalDateTime.now(clock)) <= 0) break;
            // 목록을 받은 뒤 지워졌거나 확인된 행은 보내지 않는다(그 사이의 삭제 요청을 지킨다).
            RecruitAlertSubscriber s = repository.findById(snapshot.getId()).orElse(null);
            if (s == null || s.isConfirmed() || !s.isConfirmMailPending()) continue;
            try {
                sendWithin(s, "모집 알림 신청을 확인해주세요", confirmationText(s), deadline);
                recordSend(LocalDateTime.now(clock));
                repository.markConfirmMailSent(s.getId(), LocalDateTime.now(clock));
                sent++;
            } catch (Exception failed) {
                log.warn("Recruit alert confirmation failed for {} ({})", mask(s.getEmail()), failed.getClass().getSimpleName());
                if (relayWide(failed)) break;
                int attempts = s.getConfirmMailAttempts() + 1;
                boolean again = attempts < CONFIRM_MAX_ATTEMPTS;
                repository.markConfirmMailFailed(s.getId(), again, attempts, LocalDateTime.now(clock).plusMinutes(1L << attempts));
            }
        }
        return sent;
    }

    /** 확인한다. 이미 확인된 링크는 성공으로 본다(메일 스캐너가 먼저 열어도 괜찮게). 3일이 지난 링크는 거절한다. */
    @Transactional
    public void confirm(String token) {
        RecruitAlertSubscriber row = token == null || token.isBlank() ? null : repository.findByConfirmToken(token).orElse(null);
        if (row == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "확인 링크가 올바르지 않습니다.");
        if (row.isConfirmed()) return;
        LocalDateTime now = LocalDateTime.now(clock);
        if (row.getConfirmTokenIssuedAt() == null || !row.getConfirmTokenIssuedAt().plus(CONFIRM_TOKEN_TTL).isAfter(now)) {
            throw new ResponseStatusException(HttpStatus.GONE, "확인 링크가 만료되었습니다. 모집 알림을 다시 신청해주세요.");
        }
        row.confirm(now);
    }

    /** 신청 자체를 지운다(개인정보 삭제). 이미 지워졌어도 성공으로 본다. */
    @Transactional
    public void unsubscribe(String unsubscribeToken) {
        if (unsubscribeToken == null || unsubscribeToken.isBlank()) return;
        repository.findByUnsubscribeToken(unsubscribeToken).ifPresent(repository::delete);
    }

    @Transactional(readOnly = true)
    public Listing list() {
        List<Row> rows = repository.findAllByOrderByIdDesc().stream()
                .map(s -> new Row(s.getId(), s.getEmail(), s.getName(), s.isConfirmed(), s.getCreatedAt(), s.getConfirmedAt(), s.getNotifiedAt()))
                .toList();
        return new Listing(rows.size(), rows.stream().filter(Row::confirmed).count(), rows);
    }

    @Transactional
    public boolean delete(Long id) {
        if (!repository.existsById(id)) return false;
        repository.deleteById(id);
        return true;
    }

    /** CSV(UTF-8, 엑셀이 한글을 알아보도록 BOM 을 붙인다. 다른 내보내기와 같다). 셀이 =,+,-,@ 로 시작하면 수식으로 열리지 않게 앞에 ' 를 붙인다. */
    @Transactional(readOnly = true)
    public String csv() {
        StringBuilder out = new StringBuilder("\uFEFF이메일,이름,확인됨,신청일,확인일,알림 발송일\r\n");
        for (Row r : list().items()) {
            out.append(cell(r.email())).append(',').append(cell(r.name())).append(',')
                    .append(r.confirmed() ? "Y" : "N").append(',')
                    .append(cell(r.createdAt())).append(',').append(cell(r.confirmedAt())).append(',')
                    .append(cell(r.notifiedAt())).append("\r\n");
        }
        return out.toString();
    }

    private static String cell(Object value) {
        String text = value == null ? "" : value.toString();
        if (!text.isEmpty() && "=+-@\t\r".indexOf(text.charAt(0)) >= 0) text = "'" + text;
        return "\"" + text.replace("\"", "\"\"") + "\"";
    }

    /** 모집이 열린 상태에서 아직 알리지 않은 확인된 신청자에게 한 번씩 보낸다. 메일이 꺼져 있으면 아무것도 하지 않는다. */
    @Scheduled(cron = "${coms.recruit-alerts.notify-cron:0 * * * * *}", zone = "Asia/Seoul")
    public int notifyIfOpen() {
        LocalDateTime now = LocalDateTime.now(clock);
        if (!mailEnabled || !siteSettings.recruitingNow(now)) return 0;
        long deadline = System.nanoTime() + runBudget.toNanos();
        int sent = 0;
        for (RecruitAlertSubscriber snapshot : repository.findByConfirmedTrueAndNotifiedAtIsNullOrderByIdAsc(PageRequest.of(0, BATCH))) {
            if (System.nanoTime() >= deadline) break;
            RecruitAlertSubscriber s = repository.findById(snapshot.getId()).orElse(null);
            if (s == null || !s.isConfirmed() || s.getNotifiedAt() != null) continue;
            try {
                sendWithin(s, "COM's 모집이 시작되었습니다", openNoticeText(), deadline);
                // 한 번 알리면 목적이 끝났으니 이메일을 바로 지운다(다음 모집은 새로 신청).
                repository.deleteById(s.getId());
                sent++;
            } catch (Exception failed) {
                // 행을 지우지 않아 다음 주기에 다시 시도한다.
                log.warn("Recruit alert mail failed for {} ({})", mask(s.getEmail()), failed.getClass().getSimpleName());
                if (relayWide(failed)) break;
            }
        }
        if (sent > 0) log.info("Recruit alert: notified {} subscribers", sent);
        return sent;
    }

    @Scheduled(cron = "${coms.recruit-alerts.purge-cron:0 30 5 * * *}", zone = "Asia/Seoul")
    @Transactional
    public int purge() {
        if (!retentionEnabled) return 0;
        LocalDateTime now = LocalDateTime.now(clock);
        int removed = repository.purge(now.minusDays(retentionDays), now.minusDays(3));
        if (removed > 0) log.info("Recruit alert retention: deleted {} subscriptions", removed);
        return removed;
    }

    private String confirmationText(RecruitAlertSubscriber s) {
        // 토큰은 주소의 #조각(fragment)에 둔다: 서버·프록시 로그에 남지 않고, 페이지가 읽어 POST 본문으로 보낸다.
        return "COM's 모집 알림을 신청하셨습니다.\n\n아래 링크를 열어 '신청 확인' 버튼을 눌러주세요. 확인하기 전에는 알림 메일을 보내지 않습니다.\n"
                + siteUrl + "/recruit/alerts/confirm#t=" + s.getConfirmToken() + "\n\n"
                + "직접 신청하지 않으셨다면 이 메일을 무시하세요. 3일 안에 신청이 자동으로 지워집니다.\n"
                + "신청을 바로 삭제하려면: " + siteUrl + "/recruit/alerts/unsubscribe#t=" + s.getUnsubscribeToken() + "\n";
    }

    private String openNoticeText() {
        return "COM's 모집이 시작되었습니다.\n\n지원 안내와 지원서: " + siteUrl + "/recruit\n\n--\n"
                + "이 메일은 한 번만 보내며, 보낸 뒤 알림 신청 정보(이메일·이름)는 지웁니다.\n";
    }

    /** 릴레이가 멈추면 SMTP 가 오래 막힐 수 있다. 가상 스레드에서 보내고 남은 시간만큼만 기다린다. */
    private void sendWithin(RecruitAlertSubscriber s, String subject, String text, long deadlineNanos) throws Exception {
        FutureTask<Void> task = new FutureTask<>(() -> { send(s, subject, text); return null; });
        Thread.startVirtualThread(task);
        try {
            task.get(Math.max(1, deadlineNanos - System.nanoTime()), TimeUnit.NANOSECONDS);
        } catch (TimeoutException stalled) {
            task.cancel(true);
            throw new MailSendException("mail relay stalled", stalled);
        } catch (ExecutionException failed) {
            throw failed.getCause() instanceof Exception e ? e : failed;
        }
    }

    /** 연결·인증·멈춤처럼 릴레이 전체에 해당하는 실패(한 주소만의 실패는 아니다). */
    private static boolean relayWide(Exception failed) {
        if (!(failed instanceof MailException)) return false;
        for (Throwable t = failed; t != null; t = t.getCause()) {
            if (t instanceof SendFailedException) return false;
        }
        return true;
    }

    private synchronized int roomThisHour(LocalDateTime now) {
        while (!sentWindow.isEmpty() && !sentWindow.peekFirst().isAfter(now.minusHours(1))) sentWindow.pollFirst();
        return CONFIRM_MAILS_PER_HOUR - sentWindow.size();
    }

    private synchronized void recordSend(LocalDateTime now) {
        sentWindow.addLast(now);
    }

    private void send(RecruitAlertSubscriber s, String subject, String text) throws Exception {
        MimeMessage message = mailSender.createMimeMessage();
        MimeMessageHelper helper = new MimeMessageHelper(message, false, "UTF-8");
        helper.setFrom(new InternetAddress(from, SENDER_NAME, "UTF-8"));
        helper.setTo(s.getEmail());
        helper.setSubject("[" + SENDER_NAME + "] " + subject);
        helper.setText(text, false);
        mailSender.send(message);
    }

    static String normalizeEmail(String raw) {
        String email = raw == null ? "" : raw.strip().toLowerCase(Locale.ROOT);
        if (!AskEmailAddress.isValid(email)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이메일 주소를 확인해주세요.");
        return email;
    }

    private static String cleanName(String raw) {
        String name = raw == null ? "" : raw.strip().replaceAll("\\p{Cntrl}", " ");
        if (name.length() > 60) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이름은 60자 이하로 입력해주세요.");
        return name;
    }

    /** 32바이트 난수(256비트). 예측할 수 없고, 한 가지 용도에만 쓴다. */
    private static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    static String mask(String email) {
        int at = email == null ? -1 : email.indexOf('@');
        return at <= 0 ? "***" : email.substring(0, Math.min(2, at)) + "***" + email.substring(at);
    }
}
