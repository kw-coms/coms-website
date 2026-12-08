package com.coms.backend.controller;

import com.coms.backend.security.ClientIpResolver;
import com.coms.backend.security.SlidingWindowRateLimiter;
import com.coms.backend.service.AuditLogService;
import com.coms.backend.service.RecruitAlertService;
import com.coms.backend.service.RecruitFaqService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** 모집 알림 신청(방문자용, 로그인 없음)과 모집 FAQ. 관리자용 목록·내보내기·삭제는 /api/admin 아래(ADMIN). */
@RestController
public class RecruitAlertController {
    static final int IP_LIMIT_PER_HOUR = 10;
    static final int EMAIL_LIMIT_PER_HOUR = 3;

    @io.swagger.v3.oas.annotations.media.Schema(name = "RecruitAlertSubscribeRequest")
    public record SubscribeRequest(@NotBlank @Size(max = 254) String email, @Size(max = 60) String name, boolean consent) {}

    @io.swagger.v3.oas.annotations.media.Schema(name = "RecruitFaqRequest")
    public record FaqRequest(@NotEmpty @Size(max = 20) List<@NotNull @Valid FaqEntry> items) {}

    @io.swagger.v3.oas.annotations.media.Schema(name = "RecruitAlertTokenRequest")
    public record TokenRequest(@NotBlank @Size(max = 100) String token) {}

    @io.swagger.v3.oas.annotations.media.Schema(name = "RecruitFaqEntry")
    public record FaqEntry(@NotBlank @Size(max = 200) String question, @NotBlank @Size(max = 1000) String answer) {}

    private final RecruitAlertService alerts;
    private final RecruitFaqService faq;
    private final AuditLogService audit;
    private final ClientIpResolver clientIpResolver;
    private final SlidingWindowRateLimiter perIp;
    private final SlidingWindowRateLimiter perEmail;
    private final SlidingWindowRateLimiter perIpTokens;

    public RecruitAlertController(RecruitAlertService alerts, RecruitFaqService faq, AuditLogService audit,
                                  ClientIpResolver clientIpResolver, Clock clock) {
        this.alerts = alerts;
        this.faq = faq;
        this.audit = audit;
        this.clientIpResolver = clientIpResolver;
        this.perIp = new SlidingWindowRateLimiter(IP_LIMIT_PER_HOUR, Duration.ofHours(1), clock);
        this.perEmail = new SlidingWindowRateLimiter(EMAIL_LIMIT_PER_HOUR, Duration.ofHours(1), clock);
        this.perIpTokens = new SlidingWindowRateLimiter(60, Duration.ofMinutes(1), clock);
    }

    @PostMapping("/api/recruit-alerts")
    public ResponseEntity<Map<String, String>> subscribe(@Valid @RequestBody SubscribeRequest request, HttpServletRequest http) {
        if (!perIp.tryAcquire(ClientIpResolver.bucket(clientIpResolver.resolve(http)))
                || !perEmail.tryAcquire(request.email().strip().toLowerCase(Locale.ROOT))) {
            throw tooMany();
        }
        alerts.subscribe(request.email(), request.name(), request.consent());
        return ResponseEntity.accepted().body(Map.of("message", "확인 메일을 보냈습니다. 몇 분 안에 도착합니다."));
    }

    /** 토큰은 주소의 #조각에서 페이지가 읽어 본문으로 보낸다(URL 에 두지 않는다). 버튼을 눌렀을 때만 온다. */
    @PostMapping("/api/recruit-alerts/confirm")
    public ResponseEntity<Map<String, String>> confirm(@Valid @RequestBody TokenRequest request, HttpServletRequest http) {
        limitTokens(http);
        alerts.confirm(request.token());
        return ResponseEntity.ok(Map.of("message", "모집 알림 신청이 확인되었습니다."));
    }

    /** 멱등: 이미 지워졌어도 성공이다. */
    @PostMapping("/api/recruit-alerts/unsubscribe")
    public ResponseEntity<Map<String, String>> unsubscribe(@Valid @RequestBody TokenRequest request, HttpServletRequest http) {
        limitTokens(http);
        alerts.unsubscribe(request.token());
        return ResponseEntity.ok(Map.of("message", "모집 알림 신청을 삭제했습니다."));
    }

    @GetMapping("/api/recruit/faq")
    public ResponseEntity<List<RecruitFaqService.Item>> faq() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(faq.list());
    }

    @PutMapping("/api/admin/recruit-faq")
    @PreAuthorize("@perm.has(authentication,'SITE_SETTINGS_EDIT')")
    public ResponseEntity<List<RecruitFaqService.Item>> replaceFaq(@Valid @RequestBody FaqRequest request, Authentication authentication) {
        List<RecruitFaqService.Item> saved = faq.replace(request.items().stream()
                .map(e -> new RecruitFaqService.Item(e.question(), e.answer())).toList());
        audit.record(authentication == null ? null : authentication.getName(), "ADMIN_RECRUIT_FAQ_UPDATE", "RECRUIT_FAQ", "1",
                "items=" + saved.size(), null);
        return ResponseEntity.ok(saved);
    }

    @GetMapping("/api/admin/recruit-alerts")
    public ResponseEntity<RecruitAlertService.Listing> list() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(alerts.list());
    }

    @GetMapping(value = "/api/admin/recruit-alerts/export.csv")
    public ResponseEntity<byte[]> export(Authentication authentication) {
        audit.record(authentication == null ? null : authentication.getName(), "ADMIN_RECRUIT_ALERT_EXPORT", "RECRUIT_ALERT", "all", null, null);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                .header("Content-Disposition", "attachment; filename=\"recruit-alerts.csv\"")
                .body(alerts.csv().getBytes(StandardCharsets.UTF_8));
    }

    @DeleteMapping("/api/admin/recruit-alerts/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id, Authentication authentication) {
        if (!alerts.delete(id)) return ResponseEntity.notFound().build();
        audit.record(authentication == null ? null : authentication.getName(), "ADMIN_RECRUIT_ALERT_DELETE", "RECRUIT_ALERT", String.valueOf(id), null, null);
        return ResponseEntity.noContent().build();
    }

    private void limitTokens(HttpServletRequest http) {
        if (!perIpTokens.tryAcquire(ClientIpResolver.bucket(clientIpResolver.resolve(http)))) throw tooMany();
    }

    private static ResponseStatusException tooMany() {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.");
    }
}
