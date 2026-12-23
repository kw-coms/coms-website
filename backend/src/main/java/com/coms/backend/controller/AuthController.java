package com.coms.backend.controller;

import com.coms.backend.dto.AuthResponse;
import com.coms.backend.dto.ChangePasswordRequest;
import com.coms.backend.dto.ConfirmEmailVerificationRequest;
import com.coms.backend.dto.ConfirmPasswordResetRequest;
import com.coms.backend.dto.ConfirmSignupEmailRequest;
import com.coms.backend.dto.EmailVerificationStatusResponse;
import com.coms.backend.dto.LoginRequest;
import com.coms.backend.dto.MemberResponse;
import com.coms.backend.dto.PasswordResetStatusResponse;
import com.coms.backend.dto.RequestPasswordResetRequest;
import com.coms.backend.dto.RequestSignupEmailRequest;
import com.coms.backend.dto.SignupRequest;
import com.coms.backend.dto.SignupStartResponse;
import com.coms.backend.dto.UpdateProfileRequest;
import com.coms.backend.dto.WithdrawAccountRequest;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.security.ClientIpResolver;
import com.coms.backend.security.LoginDeviceTokens;
import com.coms.backend.service.AuthService;
import com.coms.backend.service.CommunityDisplayNames;
import com.coms.backend.service.PendingSignupService;
import com.coms.backend.service.RefreshSessionService;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private static final Duration REMEMBERED_REFRESH_COOKIE_AGE = Duration.ofDays(30);
    private static final String DEVICE_COOKIE = "comsDevice";

    private static final java.util.Set<String> VALID_SAME_SITE = java.util.Set.of("Lax", "Strict", "None");

    private final AuthService authService;
    private final PendingSignupService pendingSignupService;
    private final JwtTokenProvider jwtTokenProvider;
    private final com.coms.backend.service.AdminService adminService;
    private final RefreshSessionService refreshSessionService;
    private final ClientIpResolver clientIpResolver;
    private final boolean cookieSecure;
    private final String cookieSameSite;

    public AuthController(AuthService authService,
                          PendingSignupService pendingSignupService,
                          JwtTokenProvider jwtTokenProvider,
                          com.coms.backend.service.AdminService adminService,
                          RefreshSessionService refreshSessionService,
                          ClientIpResolver clientIpResolver,
                          @Value("${cookie.secure:false}") boolean cookieSecure,
                          @Value("${cookie.same-site:Lax}") String cookieSameSite) {
        this.authService = authService;
        this.pendingSignupService = pendingSignupService;
        this.jwtTokenProvider = jwtTokenProvider;
        this.adminService = adminService;
        this.refreshSessionService = refreshSessionService;
        this.clientIpResolver = clientIpResolver;
        this.cookieSecure = cookieSecure;
        String requested = cookieSameSite == null ? "Lax" : cookieSameSite.trim();
        // SameSite=None requires Secure=true per RFC; if the deployer mis-paired the flags, log and fall back to Lax.
        if ("None".equalsIgnoreCase(requested) && !cookieSecure) {
            org.slf4j.LoggerFactory.getLogger(AuthController.class)
                    .warn("cookie.same-site=None requires cookie.secure=true; falling back to Lax");
            this.cookieSameSite = "Lax";
        } else if (!VALID_SAME_SITE.contains(requested)) {
            org.slf4j.LoggerFactory.getLogger(AuthController.class)
                    .warn("cookie.same-site={} is not one of Lax/Strict/None; falling back to Lax", requested);
            this.cookieSameSite = "Lax";
        } else {
            this.cookieSameSite = requested.substring(0, 1).toUpperCase() + requested.substring(1).toLowerCase();
        }
    }

    @PostMapping("/signup")
    public ResponseEntity<SignupStartResponse> signup(@Valid @RequestBody SignupRequest request,
                                               HttpServletRequest servletRequest) {
        return ResponseEntity.status(HttpStatus.ACCEPTED)
                .body(pendingSignupService.start(request, clientIpResolver.resolve(servletRequest)));
    }

    @PostMapping("/login")
    public ResponseEntity<AuthResponse> login(@Valid @RequestBody LoginRequest request,
                                              HttpServletRequest servletRequest,
                                              HttpServletResponse response) {
        String clientIp = clientIpResolver.resolve(servletRequest);
        AuthResponse auth = authService.login(request, clientIp, readCookie(servletRequest, DEVICE_COOKIE),
                servletRequest.getHeader(HttpHeaders.USER_AGENT));

        response.addHeader(HttpHeaders.SET_COOKIE, accessCookie(auth.token()).toString());
        response.addHeader(HttpHeaders.SET_COOKIE, refreshCookie(auth.refreshToken(), request.rememberMe()).toString());
        response.addHeader(HttpHeaders.SET_COOKIE, sessionHintCookie(request.rememberMe()).toString());
        if (auth.deviceToken() != null) {
            // Kept across logouts on purpose: it only tells the login lockout that this browser has
            // signed in to the account before (see LoginDeviceTokens), and is sent to login alone.
            response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from(DEVICE_COOKIE, auth.deviceToken())
                    .httpOnly(true).secure(cookieSecure).sameSite(cookieSameSite)
                    .path("/api/auth/login").maxAge(LoginDeviceTokens.TTL).build().toString());
        }

        return ResponseEntity.ok(new AuthResponse(null, auth.studentId(), auth.name(), auth.message()));
    }

    @PostMapping("/refresh")
    public ResponseEntity<Void> refresh(HttpServletRequest servletRequest, HttpServletResponse response) {
        String refreshToken = readCookie(servletRequest, "refreshToken");
        if (refreshToken == null || !jwtTokenProvider.validateToken(refreshToken) || !jwtTokenProvider.isRefreshToken(refreshToken)) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        String studentId = jwtTokenProvider.getStudentId(refreshToken);
        authService.ensureAccountNotBanned(studentId);

        // Reject refresh tokens of accounts that no longer exist, and revoked ones (stale token version).
        java.util.OptionalInt memberTokenVersion = authService.findTokenVersion(studentId);
        if (memberTokenVersion.isEmpty()
                || jwtTokenProvider.getTokenVersion(refreshToken) != memberTokenVersion.getAsInt()) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        int currentTokenVersion = memberTokenVersion.getAsInt();

        boolean rememberMe = jwtTokenProvider.isRememberedRefreshToken(refreshToken);
        String family = jwtTokenProvider.getFamily(refreshToken);

        // A token without a family is rejected by rotate. Every refresh token issued since refresh
        // sessions arrived (V86, 2026-09-03) carries one and lives at most 30 days, so a family-less
        // token can no longer be genuine; accepting it once used to open a fresh session.
        RefreshSessionService.Result session = refreshSessionService.rotate(
                studentId, jwtTokenProvider.getSessionId(refreshToken), family, rememberMe);
        if (session.outcome() == RefreshSessionService.Outcome.RACE_LOSER) {
            // A parallel refresh from the SAME client already rotated this token and its Set-Cookie
            // landed in the same cookie jar. Answer 204 with no cookies so the loser's retry rides
            // the winner's cookies. A 401 here would make clients without single-flight refresh
            // (member app <= v0.2.x fires one refresh per concurrent 401) treat a cold boot as an
            // expired session and log out. Nothing is issued, so a replay from elsewhere gains nothing.
            return ResponseEntity.noContent().build();
        }
        if (session.outcome() != RefreshSessionService.Outcome.ROTATED) {
            // REUSE_DETECTED already revoked the family; REJECTED has no live session at all.
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }

        String newAccessToken = jwtTokenProvider.generateToken(studentId, currentTokenVersion, session.family());
        String newRefreshToken = jwtTokenProvider.generateRefreshToken(
                studentId, rememberMe, currentTokenVersion, session.jti(), session.family());

        response.addHeader(HttpHeaders.SET_COOKIE, accessCookie(newAccessToken).toString());
        response.addHeader(HttpHeaders.SET_COOKIE, refreshCookie(newRefreshToken, rememberMe).toString());
        response.addHeader(HttpHeaders.SET_COOKIE, sessionHintCookie(rememberMe).toString());

        return ResponseEntity.noContent().build();
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(HttpServletRequest servletRequest, HttpServletResponse response) {
        // Per-device logout: revoke only the refresh-session family this access token belongs to,
        // so the member's other devices stay signed in. The access token itself is not revocable
        // without bumping the shared token version, so it stays usable until it expires (2h).
        // The access cookie ("token", path "/") is the one delivered to this endpoint; the refresh
        // cookie is scoped to /api/auth/refresh and never arrives here. The access cookie outlives
        // its JWT, so an expired but genuinely signed token still names the family to revoke —
        // otherwise logging out after two idle hours left the refresh token alive.
        jwtTokenProvider.parseAccessTokenIgnoringExpiry(readCookie(servletRequest, "token")).ifPresent(claims -> {
            if (claims.family() != null) {
                refreshSessionService.revokeFamily(claims.family());
            } else if (authService.findTokenVersion(claims.studentId()).equals(java.util.OptionalInt.of(claims.tokenVersion()))) {
                // Legacy access token with no family: the old all-devices behavior, and only for a
                // token of the current version, so a token from before a password change ends nothing.
                authService.revokeAllSessions(claims.studentId());
            }
        });

        response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from("token", "")
                .httpOnly(true).secure(cookieSecure).sameSite(cookieSameSite)
                .maxAge(Duration.ZERO).path("/").build().toString());
        response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from("refreshToken", "")
                .httpOnly(true).secure(cookieSecure).sameSite(cookieSameSite)
                .maxAge(Duration.ZERO).path("/api/auth/refresh").build().toString());
        response.addHeader(HttpHeaders.SET_COOKIE, expiredSessionHintCookie().toString());
        // The rolling paper signed this member in through the site (docs/rolling-paper.md): on a shared computer its
        // session must not outlive this one.
        response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from("snowdrop_session", "")
                .httpOnly(true).secure(cookieSecure).sameSite("Strict")
                .maxAge(Duration.ZERO).path("/snowdrop").build().toString());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/me")
    public ResponseEntity<MemberResponse> me(Authentication authentication) {
        // nginx reads the authenticated identity from this subrequest for Circuit Lab and the judge.
        MemberResponse member = authService.getMe(authentication.getName());
        String encodedName = Base64.getUrlEncoder().withoutPadding()
                .encodeToString(member.name().getBytes(StandardCharsets.UTF_8));
        // The 기수 for "60기 홍길동" in the judge's solver lists; an empty value makes nginx send no header at all.
        String generation = CommunityDisplayNames.generationNumber(member.generation(), authentication.getName());
        return ResponseEntity.ok()
                .header("X-Member-Id", authentication.getName())
                .header("X-Member-Role", member.role())
                .header("X-Member-Name", encodedName)
                .header("X-Member-Generation", generation == null ? "" : generation)
                .header("X-Member-Profile-Id", member.profileId())
                .body(member);
    }

    @DeleteMapping("/me")
    public ResponseEntity<Void> withdraw(@Valid @RequestBody WithdrawAccountRequest request,
                                         Authentication authentication, HttpServletResponse response) {
        // An unattended or stolen session must not be enough to erase an account.
        authService.verifyCurrentPassword(authentication.getName(), request.currentPassword());
        adminService.deleteByStudentId(authentication.getName());
        // Best-effort: clear the auth cookies so the freshly deleted account can't continue using its tokens.
        response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from("token", "")
                .httpOnly(true).secure(cookieSecure).sameSite(cookieSameSite)
                .maxAge(Duration.ZERO).path("/").build().toString());
        response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from("refreshToken", "")
                .httpOnly(true).secure(cookieSecure).sameSite(cookieSameSite)
                .maxAge(Duration.ZERO).path("/api/auth/refresh").build().toString());
        response.addHeader(HttpHeaders.SET_COOKIE, expiredSessionHintCookie().toString());
        return ResponseEntity.noContent().build();
    }

    @PatchMapping("/password")
    public ResponseEntity<Void> changePassword(@Valid @RequestBody ChangePasswordRequest request,
                                               Authentication authentication) {
        authService.changePassword(authentication.getName(), request.currentPassword(), request.newPassword());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/password-reset/request")
    public ResponseEntity<PasswordResetStatusResponse> requestPasswordReset(
            @Valid @RequestBody RequestPasswordResetRequest request,
            HttpServletRequest servletRequest) {
        authService.requestPasswordReset(request.studentId(), request.email(), clientIpResolver.resolve(servletRequest));
        return ResponseEntity.ok(new PasswordResetStatusResponse("입력 정보와 일치하는 계정이 있다면 인증코드를 이메일로 보냈습니다."));
    }

    @PostMapping("/password-reset/confirm")
    public ResponseEntity<PasswordResetStatusResponse> confirmPasswordReset(
            @Valid @RequestBody ConfirmPasswordResetRequest request,
            HttpServletRequest servletRequest) {
        authService.confirmPasswordReset(request.studentId(), request.email(), request.code(), request.newPassword(),
                clientIpResolver.resolve(servletRequest));
        return ResponseEntity.ok(new PasswordResetStatusResponse("비밀번호가 재설정되었습니다."));
    }

    @PatchMapping("/profile")
    public ResponseEntity<MemberResponse> updateProfile(@Valid @RequestBody UpdateProfileRequest request,
                                                        Authentication authentication) {
        return ResponseEntity.ok(authService.updateProfile(authentication.getName(), request));
    }

    private static String readCookie(HttpServletRequest request, String name) {
        if (request.getCookies() == null) {
            return null;
        }
        for (Cookie cookie : request.getCookies()) {
            if (name.equals(cookie.getName())) {
                return cookie.getValue();
            }
        }
        return null;
    }

    private ResponseCookie accessCookie(String token) {
        return ResponseCookie.from("token", token)
                .httpOnly(true).secure(cookieSecure).sameSite(cookieSameSite)
                .path("/").build();
    }

    private ResponseCookie refreshCookie(String token, boolean rememberMe) {
        ResponseCookie.ResponseCookieBuilder cookie = ResponseCookie.from("refreshToken", token)
                .httpOnly(true).secure(cookieSecure).sameSite(cookieSameSite)
                .path("/api/auth/refresh");
        if (rememberMe) {
            cookie.maxAge(REMEMBERED_REFRESH_COOKIE_AGE);
        }
        return cookie.build();
    }

    private ResponseCookie sessionHintCookie(boolean rememberMe) {
        // Presence only; credentials remain exclusively in HttpOnly cookies.
        ResponseCookie.ResponseCookieBuilder cookie = ResponseCookie.from("comsSession", "1")
                .secure(cookieSecure).sameSite(cookieSameSite).path("/");
        if (rememberMe) cookie.maxAge(REMEMBERED_REFRESH_COOKIE_AGE);
        return cookie.build();
    }

    private ResponseCookie expiredSessionHintCookie() {
        return ResponseCookie.from("comsSession", "")
                .secure(cookieSecure).sameSite(cookieSameSite)
                .maxAge(Duration.ZERO).path("/").build();
    }

    @PostMapping("/email-verification/request-signup")
    public ResponseEntity<EmailVerificationStatusResponse> requestSignupEmail(
            @Valid @RequestBody RequestSignupEmailRequest request,
            HttpServletRequest servletRequest) {
        // Constant response regardless of whether the identifier resolves — the service masks
        // enumeration and rate-limits by IP internally.
        pendingSignupService.resend(request.studentId(), request.attemptToken(), clientIpResolver.resolve(servletRequest));
        return ResponseEntity.ok(new EmailVerificationStatusResponse("인증코드를 이메일로 보냈습니다.", false));
    }

    @PostMapping("/email-verification/confirm-signup")
    public ResponseEntity<EmailVerificationStatusResponse> confirmSignupEmail(
            @Valid @RequestBody ConfirmSignupEmailRequest request,
            HttpServletRequest servletRequest) {
        if (pendingSignupService.confirm(request.studentId(), request.code(), request.attemptToken(),
                clientIpResolver.resolve(servletRequest))) {
            return ResponseEntity.ok(new EmailVerificationStatusResponse("이메일 인증이 완료되었습니다.", true));
        }
        return ResponseEntity.ok(new EmailVerificationStatusResponse(
                "이메일 인증이 완료되었습니다. 운영진이 명부를 확인하면 로그인할 수 있습니다.", true, true));
    }

    @PostMapping("/email-verification/request")
    public ResponseEntity<EmailVerificationStatusResponse> requestEmailVerification(Authentication authentication) {
        boolean verified = authService.requestEmailVerification(authentication.getName());
        // 발송은 응답 뒤에 일어난다: 실패해도 여기서는 알 수 없으므로 다시 요청하는 길을 같이 알린다.
        String message = verified ? "이미 이메일 인증이 완료되었습니다."
                : "인증코드를 이메일로 보냈습니다. 몇 분 안에 오지 않으면 다시 요청해 주세요.";
        return ResponseEntity.ok(new EmailVerificationStatusResponse(message, verified));
    }

    @PostMapping("/email-verification/confirm")
    public ResponseEntity<EmailVerificationStatusResponse> confirmEmailVerification(
            @Valid @RequestBody ConfirmEmailVerificationRequest request,
            Authentication authentication) {
        boolean verified = authService.confirmEmailVerification(authentication.getName(), request.code());
        return ResponseEntity.ok(new EmailVerificationStatusResponse("이메일 인증이 완료되었습니다.", verified));
    }
}
