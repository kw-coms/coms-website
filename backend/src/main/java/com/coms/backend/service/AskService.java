package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.dto.AskRequest;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.ClientIpResolver;
import com.coms.backend.security.SlidingWindowRateLimiter;
import org.springframework.beans.factory.annotation.Autowired;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import com.coms.backend.security.ClientIpResolver;
import java.net.URI;
import java.net.URISyntaxException;
import java.time.Clock;
import java.time.Duration;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.HexFormat;
import java.util.regex.Pattern;

@Service
public class AskService {
    private static final Logger log = LoggerFactory.getLogger(AskService.class);
    private static final String RATE_MESSAGE = "질문 요청이 많습니다. 잠시 후 다시 시도해주세요.";
    private static final String LINK_MESSAGE = "스팸을 막기 위해 로그인하지 않으면 링크를 보낼 수 없습니다. 링크를 빼고 다시 보내주세요.";
    // Advertising bots fill in every visible field and leave the honeypot alone, but their message is always a link.
    private static final Pattern LINK = Pattern.compile("https?://|\\bwww\\.|\\[url", Pattern.CASE_INSENSITIVE);
    // A link to a page of this site is a normal part of a question. The lookahead keeps look-alikes such as
    // coms.kw.ac.kr.example.com and coms.kw.ac.kr@example.com out.
    private static final Pattern OWN_LINK = Pattern.compile("https?://coms\\.kw\\.ac\\.kr(?![A-Za-z0-9@:-]|\\.\\S)",
            Pattern.CASE_INSENSITIVE);
    private static final DateTimeFormatter KST_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm '(KST)'")
            .withZone(ZoneId.of("Asia/Seoul"));

    private final SiteSettingsService siteSettingsService;
    private final MemberRepository memberRepository;
    private final JavaMailSender mailSender;
    private final Clock clock;
    private final boolean mailEnabled;
    private final String from;
    private final SlidingWindowRateLimiter shortLimit;
    private final SlidingWindowRateLimiter dailyLimit;
    private final SlidingWindowRateLimiter globalLimit;
    private final SlidingWindowRateLimiter globalDailyLimit;

    @Autowired
    public AskService(SiteSettingsService siteSettingsService, MemberRepository memberRepository,
                      JavaMailSender mailSender, Clock clock,
                      @Value("${mail.enabled:false}") boolean mailEnabled,
                      @Value("${mail.from:}") String from,
                      @Value("${ask.global-daily-limit:60}") int globalDailyLimit) {
        this.siteSettingsService = siteSettingsService;
        this.memberRepository = memberRepository;
        this.mailSender = mailSender;
        this.clock = clock;
        this.mailEnabled = mailEnabled;
        this.from = from;
        shortLimit = new SlidingWindowRateLimiter(3, Duration.ofMinutes(10), clock);
        dailyLimit = new SlidingWindowRateLimiter(10, Duration.ofDays(1), clock);
        globalLimit = new SlidingWindowRateLimiter(30, Duration.ofHours(1), clock);
        this.globalDailyLimit = new SlidingWindowRateLimiter(globalDailyLimit, Duration.ofDays(1), clock);
    }

    AskService(SiteSettingsService siteSettingsService, MemberRepository memberRepository,
               JavaMailSender mailSender, Clock clock, boolean mailEnabled, String from) {
        this(siteSettingsService, memberRepository, mailSender, clock, mailEnabled, from, 60);
    }

    public void send(AskRequest request, Authentication authentication, String clientIp) {
        if (request != null && request.honeypot() != null && !request.honeypot().isEmpty()) return;
        String inbox = siteSettingsService.askInboxEmail();
        if (!mailEnabled || !AskEmailAddress.isValid(inbox) || !AskEmailAddress.isValid(from)) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "질문 받기가 현재 꺼져 있습니다.");
        }
        if (request == null) {
            throw invalid();
        }
        String question = trimmed(request.question());
        if (question.length() < 5 || question.length() > 2000) throw invalid();
        String name = trimmed(request.name());
        if (name.length() > 60 || hasControl(name)) throw invalid();
        String path = validPath(request.pagePath());

        Member member = null;
        if (authentication != null && authentication.isAuthenticated()
                && !(authentication instanceof AnonymousAuthenticationToken)) {
            member = memberRepository.findByStudentId(authentication.getName())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        }
        String rawReply = request.replyEmail();
        if (rawReply != null && hasControl(rawReply)) throw invalid();
        String reply = trimmed(rawReply);
        if (reply.isEmpty() && member != null) reply = member.getEmail();
        if (!AskEmailAddress.isValid(reply)) throw invalid();
        if (member == null && (hasForeignLink(question) || hasForeignLink(name))) {
            // An error the sender can read, not a silent drop: a person can take the link out and send again.
            log.info("Guest question with a link rejected");
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, LINK_MESSAGE);
        }

        String ipKey = (member == null ? "guest-ip:" : "member-ip:") + ClientIpResolver.bucket(clientIp);
        String memberKey = member == null ? null : "member:" + member.getId();
        String siteKey = member == null ? "guest" : "member";
        synchronized (this) {
            if (shortLimit.isExhausted(ipKey) || dailyLimit.isExhausted(ipKey)
                    || (memberKey != null && (shortLimit.isExhausted(memberKey) || dailyLimit.isExhausted(memberKey)))
                    || globalLimit.isExhausted(siteKey) || globalDailyLimit.isExhausted(siteKey)) throw tooMany();
            shortLimit.record(ipKey);
            dailyLimit.record(ipKey);
            if (memberKey != null) {
                shortLimit.record(memberKey);
                dailyLimit.record(memberKey);
            }
            globalLimit.record(siteKey);
            globalDailyLimit.record(siteKey);
        }

        String topic = request.topic() == AskRequest.Topic.COLLABORATION ? "협업 제안"
                : request.topic() == AskRequest.Topic.PROBLEM_REPORT ? "문제 오류 신고" : "질문";
        String title = question.codePoints()
                .filter(codePoint -> !Character.isISOControl(codePoint))
                .limit(40)
                .collect(StringBuilder::new, StringBuilder::appendCodePoint, StringBuilder::append)
                .toString();
        String body = "답장 주소: " + reply
                + "\n로그인 회원: " + (member == null ? "아니요" : "예")
                + (member == null ? (name.isEmpty() ? "" : "\n이름: " + name)
                : "\n이름: " + member.getName() + "\n학번: " + member.getStudentId())
                + "\n" + topic + " 페이지: " + path + "\n접수 시각: " + KST_TIME.format(clock.instant())
                + "\n\n[" + topic + "]\n" + question + "\n";

        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(inbox);
        message.setReplyTo(reply);
        message.setSubject("[COM's " + topic + "] " + title);
        message.setText(body);
        try {
            mailSender.send(message);
        } catch (RuntimeException ex) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "메일을 보내지 못했습니다. 잠시 후 다시 시도해주세요.");
        }
        log.info("Question sent");
    }

    private static String validPath(String value) {
        if (value == null || value.length() > 200 || !value.startsWith("/")
                || value.startsWith("//") || hasControl(value) || value.indexOf('\\') >= 0) throw invalid();
        try {
            URI uri = new URI(value);
            String decoded = uri.getPath();
            if (uri.getScheme() != null || uri.getRawAuthority() != null || uri.getRawQuery() != null
                    || uri.getRawFragment() != null || decoded == null || decoded.startsWith("//")
                    || decoded.indexOf('\\') >= 0 || decoded.indexOf('%') >= 0
                    || hasControl(decoded)) throw invalid();
            return value;
        } catch (URISyntaxException ex) {
            throw invalid();
        }
    }

    private static String trimmed(String value) {
        return value == null ? "" : value.trim();
    }

    private static boolean hasForeignLink(String value) {
        return LINK.matcher(OWN_LINK.matcher(value).replaceAll(" ")).find();
    }

    private static boolean hasControl(String value) {
        return value.chars().anyMatch(Character::isISOControl);
    }

    private static ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "입력값을 확인해주세요.");
    }

    private static ResponseStatusException tooMany() {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, RATE_MESSAGE);
    }
}
