package com.coms.backend.service;

import com.coms.backend.domain.LoginFailure;
import com.coms.backend.domain.Member;
import com.coms.backend.dto.AuthResponse;
import com.coms.backend.dto.LoginRequest;
import com.coms.backend.dto.MemberResponse;
import com.coms.backend.dto.SignupRequest;
import com.coms.backend.dto.SignupStartResponse;
import com.coms.backend.dto.UpdateProfileRequest;
import com.coms.backend.repository.LoginFailureRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.ClientIpResolver;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.security.LoginDeviceTokens;
import com.coms.backend.security.SlidingWindowRateLimiter;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import java.util.OptionalInt;
import java.util.UUID;
import java.util.concurrent.Executor;

@Service
@Transactional
public class AuthService implements UserDetailsService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final int EMAIL_VERIFICATION_EXPIRES_MINUTES = 10;
    private static final int EMAIL_VERIFICATION_RESEND_COOLDOWN_MINUTES = 1;
    private static final int PASSWORD_RESET_EXPIRES_MINUTES = 10;
    private static final int PASSWORD_RESET_RESEND_COOLDOWN_MINUTES = 1;
    private static final int MAX_PASSWORD_RESET_ATTEMPTS = 5;
    private static final int MAX_EMAIL_VERIFICATION_ATTEMPTS = 5;
    // Login lockout, all over the same 15-minute window. Campus Wi-Fi puts many members behind one
    // address, so a lock keyed on the address alone at five failures shut everyone there out after
    // one person's typos, and a lock keyed on the account alone let anyone lock a member out by
    // typing five wrong passwords for them. The tight limit is therefore per account *and* address;
    // the account-only and address-only limits are wide enough for shared networks while still
    // stopping distributed guessing against one account and spraying many accounts from one place.
    private static final int MAX_FAILURES_PER_ID_AND_IP = 5;
    private static final int MAX_FAILURES_PER_ID = 20;
    private static final int MAX_FAILURES_PER_IP = 30;
    private static final int LOCKOUT_WINDOW_MINUTES = 15;
    // Attempts sent with one device cookie past the address limits, over the same window. A cookie
    // copied off a shared or lab computer would otherwise lift the account-wide lock for guesses
    // from any number of addresses; once it has used these up it counts as no cookie at all. A
    // successful login gives none back: the browser gets a new cookie (a new key) then, and giving
    // them back would refill a thief's copy whenever the owner signs in from the original.
    private static final int MAX_ATTEMPTS_PER_DEVICE = 5;
    // Successful logins per account. Each one opens a refresh session and writes audit rows, so
    // someone holding the password could otherwise do that without limit.
    private static final int MAX_SUCCESSFUL_LOGINS_PER_ACCOUNT = 10;
    private static final Duration SUCCESSFUL_LOGIN_WINDOW = Duration.ofMinutes(1);
    static final String SIGNUP_AWAITING_APPROVAL_MESSAGE =
            "가입 신청이 운영진 확인을 기다리고 있습니다. 명부에 이메일이 없어 운영진이 본인인지 확인한 뒤 로그인할 수 있고, "
                    + "확인되면 가입한 이메일로 알려 드립니다. 그동안 동아리 소개와 활동 같은 공개 페이지는 로그인 없이 볼 수 있습니다.";
    // Password-reset abuse limits. The per-IP numbers follow the signup-mail limit (a campus NAT
    // puts many members behind one address); the per-account cap is what actually bounds mail
    // bombing and code guessing: five codes an hour at five guesses each.
    private static final int MAX_PASSWORD_RESET_REQUESTS_PER_IP = 20;
    private static final Duration PASSWORD_RESET_REQUEST_IP_WINDOW = Duration.ofMinutes(10);
    private static final int MAX_PASSWORD_RESET_CODES_PER_ACCOUNT = 5;
    private static final Duration PASSWORD_RESET_ACCOUNT_WINDOW = Duration.ofHours(1);
    private static final int MAX_PASSWORD_RESET_CONFIRMS_PER_IP = 30;
    private static final Duration PASSWORD_RESET_CONFIRM_IP_WINDOW = Duration.ofMinutes(10);
    static final String PASSWORD_RESET_REJECTED_MESSAGE =
            "이메일 또는 인증코드가 올바르지 않거나 만료되었습니다. 다시 확인하거나 인증코드를 다시 받아주세요.";
    private static final int MAX_CURRENT_PASSWORD_FAILURES = 10;
    private static final Duration CURRENT_PASSWORD_FAILURE_WINDOW = Duration.ofMinutes(15);

    private final MemberRepository memberRepository;
    private final LoginFailureRepository loginFailureRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenProvider jwtTokenProvider;
    private final EmailVerificationSender emailVerificationSender;
    private final FontService fontService;
    private final BannedStudentService bannedStudentService;
    private final AuditLogService auditLogService;
    private final RefreshSessionService refreshSessionService;
    private final PendingSignupService pendingSignupService;
    private final Clock clock;
    private final SlidingWindowRateLimiter passwordResetRequestsByIp;
    private final SlidingWindowRateLimiter passwordResetCodesByAccount;
    private final SlidingWindowRateLimiter passwordResetConfirmsByIp;
    private final SlidingWindowRateLimiter currentPasswordFailuresByAccount;
    private final SlidingWindowRateLimiter successfulLoginsByAccount;
    private final SlidingWindowRateLimiter attemptsByDevice;
    /** A real BCrypt hash nobody knows the password to; see {@link #login}. */
    private final String timingEqualizerHash;
    // Setter injection keeps the constructor stable for services built by hand in tests, where null
    // means no device cookies: none is issued and the account-wide lock holds for everyone. Spring
    // must always inject it, so a wiring mistake fails startup instead of silently dropping cookies.
    private LoginDeviceTokens loginDeviceTokens;

    @Autowired
    public void setLoginDeviceTokens(LoginDeviceTokens loginDeviceTokens) {
        this.loginDeviceTokens = loginDeviceTokens;
    }

    // Same setter injection; a service built by hand sends its code mails on the calling thread.
    private Executor mailExecutor = Runnable::run;

    @Autowired
    public void setMailExecutor(@Qualifier("mailExecutor") Executor mailExecutor) {
        this.mailExecutor = mailExecutor;
    }

    public AuthService(MemberRepository memberRepository,
                       LoginFailureRepository loginFailureRepository,
                       EligibleMemberService eligibleMemberService,
                       PasswordEncoder passwordEncoder,
                       JwtTokenProvider jwtTokenProvider,
                       EmailVerificationSender emailVerificationSender,
                       FontService fontService,
                       BannedStudentService bannedStudentService,
                       AuditLogService auditLogService,
                       RefreshSessionService refreshSessionService,
                       PendingSignupService pendingSignupService,
                       Clock clock) {
        this.memberRepository = memberRepository;
        this.loginFailureRepository = loginFailureRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtTokenProvider = jwtTokenProvider;
        this.emailVerificationSender = emailVerificationSender;
        this.fontService = fontService;
        this.bannedStudentService = bannedStudentService;
        this.auditLogService = auditLogService;
        this.refreshSessionService = refreshSessionService;
        this.pendingSignupService = pendingSignupService;
        this.clock = clock;
        this.passwordResetRequestsByIp = new SlidingWindowRateLimiter(
                MAX_PASSWORD_RESET_REQUESTS_PER_IP, PASSWORD_RESET_REQUEST_IP_WINDOW, clock);
        this.passwordResetCodesByAccount = new SlidingWindowRateLimiter(
                MAX_PASSWORD_RESET_CODES_PER_ACCOUNT, PASSWORD_RESET_ACCOUNT_WINDOW, clock);
        this.passwordResetConfirmsByIp = new SlidingWindowRateLimiter(
                MAX_PASSWORD_RESET_CONFIRMS_PER_IP, PASSWORD_RESET_CONFIRM_IP_WINDOW, clock);
        this.currentPasswordFailuresByAccount = new SlidingWindowRateLimiter(
                MAX_CURRENT_PASSWORD_FAILURES, CURRENT_PASSWORD_FAILURE_WINDOW, clock);
        this.successfulLoginsByAccount = new SlidingWindowRateLimiter(
                MAX_SUCCESSFUL_LOGINS_PER_ACCOUNT, SUCCESSFUL_LOGIN_WINDOW, clock);
        this.attemptsByDevice = new SlidingWindowRateLimiter(
                MAX_ATTEMPTS_PER_DEVICE, Duration.ofMinutes(LOCKOUT_WINDOW_MINUTES), clock);
        this.timingEqualizerHash = passwordEncoder.encode(UUID.randomUUID().toString());
    }

    public SignupStartResponse signup(SignupRequest request, String clientIp) {
        return pendingSignupService.start(request, clientIp);
    }

    // A rejected login still needs to commit its failure row for the lockout window.
    @Transactional(noRollbackFor = ResponseStatusException.class)
    public AuthResponse login(LoginRequest request, String clientIp) {
        return login(request, clientIp, null);
    }

    /**
     * @param deviceToken the browser's device cookie ({@link LoginDeviceTokens}), or null. A valid
     *                    one for this account lifts only the account-wide failure lock.
     */
    @Transactional(noRollbackFor = ResponseStatusException.class)
    public AuthResponse login(LoginRequest request, String clientIp, String deviceToken) {
        return login(request, clientIp, deviceToken, null);
    }

    /** @param userAgent the request's User-Agent header, or null; kept on the login audit row only. */
    @Transactional(noRollbackFor = ResponseStatusException.class)
    public AuthResponse login(LoginRequest request, String clientIp, String deviceToken, String userAgent) {
        String normalizedIdentifier = normalizeLoginIdentifier(request.identifier());
        // The lockout counts an IPv6 client per /64, like every other limiter: one subscriber can
        // rotate the rest of the address freely. The audit log and last-login keep the full address.
        String ipKey = ClientIpResolver.bucket(clientIp);
        LoginDeviceTokens.Claims device = loginDeviceTokens == null ? null : loginDeviceTokens.verify(deviceToken);
        LoginDeviceTokens.Claims deviceWithSlot = checkLoginLockout(normalizedIdentifier, ipKey, device);

        Member member = findMemberByIdentifier(normalizedIdentifier)
                .orElseGet(() -> {
                    // Spend the same BCrypt work as a real check. Without it an unknown identifier
                    // answered roughly a hundred milliseconds sooner than a known one, which told
                    // anyone timing the endpoint which 학번 and e-mail addresses have accounts.
                    // A signup waiting for the 회장 is checked against its own password, and only that
                    // password learns that it is waiting.
                    // Several applicants may wait for one 학번, each checked against its own password.
                    List<String> awaitingHashes = pendingSignupService.awaitingApprovalPasswordHashes(normalizedIdentifier);
                    if (awaitingHashes.isEmpty()) {
                        passwordEncoder.matches(request.password(), timingEqualizerHash);
                    } else if (awaitingHashes.stream().anyMatch(hash -> passwordEncoder.matches(request.password(), hash))) {
                        throw new ResponseStatusException(HttpStatus.FORBIDDEN, SIGNUP_AWAITING_APPROVAL_MESSAGE);
                    }
                    recordLoginFailure(normalizedIdentifier, ipKey);
                    auditLogService.record(null, "LOGIN_FAILURE", "AUTH", null, "identifier=" + maskIdentifier(normalizedIdentifier), clientIp, userAgent);
                    throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "아이디 또는 비밀번호가 올바르지 않습니다.");
                });

        if (!passwordEncoder.matches(request.password(), member.getPassword())) {
            recordLoginFailure(normalizedIdentifier, ipKey);
            auditLogService.record(member.getStudentId(), "LOGIN_FAILURE", "AUTH", null, "bad_credentials", clientIp, userAgent);
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "아이디 또는 비밀번호가 올바르지 않습니다.");
        }

        // After the password check: ban status is a moderation decision, so only disclose it to
        // someone who proved they own the account — otherwise a known 학번 is an unthrottled
        // ban-status oracle (the ban branch never records a login failure).
        bannedStudentService.ensureNotBanned(member.getStudentId());

        if (requiresEmailVerification(member)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "이메일 인증이 완료되지 않았습니다. 가입 시 받은 인증 이메일을 확인해주세요.");
        }

        if (!successfulLoginsByAccount.tryAcquire(member.getStudentId())) {
            log.warn("Rate limit rejected: limiter=login-success-account key={}", maskAccountKey(member.getStudentId()));
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "로그인 요청이 너무 많습니다. 잠시 후 다시 시도해주세요.");
        }

        try {
            memberRepository.updateLastLogin(member.getId(), LocalDateTime.now(clock), clientIp);
        } catch (Exception ignored) {
            // audit write failure must not block login
        }
        auditLogService.record(member.getStudentId(), member.getRole() == Member.Role.ADMIN ? "ADMIN_LOGIN_SUCCESS" : "LOGIN_SUCCESS",
                "AUTH", null, null, clientIp, userAgent);

        // Each login opens its own refresh-session family, so logging out on one device (or
        // detecting a stolen token there) leaves the member's other devices signed in.
        RefreshSessionService.Result session =
                refreshSessionService.openSession(member.getStudentId(), request.rememberMe());
        String token = jwtTokenProvider.generateToken(member.getStudentId(), member.getTokenVersion(), session.family());
        String refreshToken = jwtTokenProvider.generateRefreshToken(
                member.getStudentId(), request.rememberMe(), member.getTokenVersion(), session.jti(), session.family());
        String newDeviceToken = loginDeviceTokens == null ? null
                : loginDeviceTokens.issue(member.getId(), member.getTokenVersion());
        return new AuthResponse(token, member.getStudentId(), member.getName(), "로그인 성공", refreshToken, newDeviceToken);
    }

    /**
     * Throws 429 while the identifier, the address or both are locked out. Returns the device cookie
     * when it holds one of its slots for this attempt, else null.
     */
    private LoginDeviceTokens.Claims checkLoginLockout(String identifier, String clientIp, LoginDeviceTokens.Claims device) {
        LocalDateTime windowStart = LocalDateTime.now(clock).minusMinutes(LOCKOUT_WINDOW_MINUTES);
        boolean hasIp = normalizeNullable(clientIp) != null;
        long pairFailures = identifier == null || !hasIp ? 0
                : loginFailureRepository.countByStudentIdAndIpAndAttemptedAtAfter(identifier, clientIp, windowStart);
        long identifierFailures = identifier == null ? 0 : loginFailureRepository.countByStudentIdAndAttemptedAtAfter(identifier, windowStart);
        long ipFailures = !hasIp ? 0 : loginFailureRepository.countByIpAndAttemptedAtAfter(clientIp, windowStart);

        // The address limits come first and hold for every browser. A request they refuse spends
        // none of the cookie's slots, so someone tripping the limit on a shared network (a campus
        // NAT) cannot use up the owner's cookie while the owner retries there.
        boolean pairLocked = pairFailures >= MAX_FAILURES_PER_ID_AND_IP;
        boolean ipLocked = ipFailures >= MAX_FAILURES_PER_IP;
        if (pairLocked || ipLocked) {
            if (pairLocked) {
                log.warn("Rate limit rejected: limiter=login-lockout-identifier-ip key={} ip={}",
                        maskAccountKey(identifier), maskIp(clientIp));
            }
            if (ipLocked) {
                log.warn("Rate limit rejected: limiter=login-lockout-ip key={}", maskIp(clientIp));
            }
            throw loginLockedOut();
        }

        // A valid device cookie then takes one of its slots, in one atomic step before the BCrypt:
        // checking first and counting after it let parallel guesses with one cookie all pass the
        // check. A slot is never given back (see MAX_ATTEMPTS_PER_DEVICE).
        LoginDeviceTokens.Claims deviceWithSlot =
                device != null && attemptsByDevice.tryAcquire(device.id()) ? device : null;

        // Without a client address the account-only count is the only signal, so it keeps the
        // tight limit.
        boolean accountLocked = hasIp ? identifierFailures >= MAX_FAILURES_PER_ID
                : identifierFailures >= MAX_FAILURES_PER_ID_AND_IP;
        // Anyone can reach the account-wide count with a few addresses, and the lock is checked
        // before the password, so it also shut out the real owner (the 회장 included) for as long
        // as the attacker kept going. A browser the owner has signed in from before is not held by
        // it; that browser still has the per-address limits above and its wrong passwords still
        // count. Without an address the account count is the only limit there is, so it holds for
        // everyone.
        if (accountLocked && hasIp && isRecognizedDevice(deviceWithSlot, identifier)) {
            accountLocked = false;
        }
        if (accountLocked) {
            log.warn("Rate limit rejected: limiter=login-lockout-identifier key={}", maskAccountKey(identifier));
            throw loginLockedOut();
        }
        return deviceWithSlot;
    }

    private static ResponseStatusException loginLockedOut() {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                "로그인 시도 횟수가 초과되었습니다. " + LOCKOUT_WINDOW_MINUTES + "분 후 다시 시도해주세요.");
    }

    /**
     * True when the device cookie (verified, with a slot for this attempt; null otherwise) is of
     * the member's current token version and for this identifier.
     */
    private boolean isRecognizedDevice(LoginDeviceTokens.Claims claims, String identifier) {
        if (claims == null || identifier == null) {
            return false;
        }
        return memberRepository.findById(claims.memberId())
                .filter(member -> member.getTokenVersion() == claims.tokenVersion())
                .filter(member -> identifier.equals(member.getStudentId()) || identifier.equalsIgnoreCase(member.getEmail()))
                .isPresent();
    }

    private void recordLoginFailure(String identifier, String clientIp) {
        loginFailureRepository.save(new LoginFailure(identifier, clientIp, LocalDateTime.now(clock)));
    }

    private java.util.Optional<Member> findMemberByIdentifier(String identifier) {
        String normalized = normalizeNullable(identifier);
        if (normalized == null) {
            return java.util.Optional.empty();
        }
        return memberRepository.findByStudentId(normalized)
                .or(() -> memberRepository.findByEmailIgnoreCase(normalized));
    }

    private String normalizeLoginIdentifier(String identifier) {
        String normalized = normalizeNullable(identifier);
        if (normalized == null) {
            return null;
        }
        return normalized.contains("@") ? normalized.toLowerCase(Locale.ROOT) : normalized;
    }

    private String maskIdentifier(String identifier) {
        String normalized = normalizeNullable(identifier);
        if (normalized == null) {
            return "blank";
        }
        if (normalized.length() <= 3) {
            return "***";
        }
        return normalized.substring(0, 3) + "***";
    }

    public MemberResponse getMe(String studentId) {
        bannedStudentService.ensureNotBanned(studentId);
        Member member = memberRepository.findByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        return new MemberResponse(
                member.getId(),
                member.getStudentId(),
                member.getName(),
                member.getEmail(),
                member.isEmailVerified(),
                member.getDepartment(),
                member.getGeneration(),
                member.getPhone(),
                member.getRole().name(),
                member.getAspiration(),
                member.getInterests(),
                member.getSelectedFontId(),
                member.getSelectedBuiltinFontKey(),
                member.getProfileId(),
                member.getCreatedAt()
        );
    }

    public void changePassword(String studentId, String currentPassword, String newPassword) {
        bannedStudentService.ensureNotBanned(studentId);
        Member member = verifyCurrentPassword(studentId, currentPassword);
        member.setPassword(passwordEncoder.encode(newPassword));
        member.incrementTokenVersion();
        memberRepository.save(member);
        refreshSessionService.revokeAllForStudent(member.getStudentId());
    }

    /**
     * Checks the member's current password with the same lockout as a password change. Shared by
     * every action that must be confirmed by the account owner, not just by a live session.
     */
    public Member verifyCurrentPassword(String studentId, String currentPassword) {
        Member member = memberRepository.findByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        // The login lockout does not cover this endpoint, so a hijacked session could otherwise
        // guess the current password at BCrypt speed with no ceiling.
        if (currentPasswordFailuresByAccount.isExhausted(member.getStudentId())) {
            log.warn("Rate limit rejected: limiter=current-password key={}", maskAccountKey(member.getStudentId()));
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "현재 비밀번호를 여러 번 잘못 입력했습니다. "
                            + CURRENT_PASSWORD_FAILURE_WINDOW.toMinutes() + "분 후 다시 시도해주세요.");
        }
        if (!passwordEncoder.matches(currentPassword, member.getPassword())) {
            currentPasswordFailuresByAccount.record(member.getStudentId());
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "현재 비밀번호가 올바르지 않습니다.");
        }
        currentPasswordFailuresByAccount.reset(member.getStudentId());
        return member;
    }

    public void requestPasswordReset(String studentId, String email, String clientIp) {
        // Checked before anything account-specific so the 429 says nothing about the account.
        if (!passwordResetRequestsByIp.tryAcquire(ClientIpResolver.bucket(clientIp))) {
            log.warn("Rate limit rejected: limiter=password-reset-request-ip key={}", maskIp(clientIp));
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "잠시 후 다시 시도해주세요.");
        }
        String normalizedEmail = normalizeNullable(email);
        if (normalizedEmail == null) {
            return;
        }

        // Hashed on every path, before the lookup: an unknown, banned, cooling-down or capped
        // account used to skip the BCrypt and answer that much sooner than one that got a code,
        // which told anyone timing the endpoint which addresses have accounts.
        String code = newSixDigitCode();
        String codeHash = passwordEncoder.encode(code);

        // Locked: a second request for the same account waits here, then sees the first one's
        // cooldown and returns quietly. Unlocked, both sent a mail and the later commit failed on
        // the version column with a 409 that only an existing account could produce.
        lockPasswordResetMember(studentId, normalizedEmail)
                .filter(member -> !bannedStudentService.isBanned(member.getStudentId()))
                .ifPresent(member -> {
                    if (isPasswordResetResendOnCooldown(member)) {
                        return;
                    }
                    // Silent, like the cooldown above: the caller always gets the same answer. The
                    // one-minute cooldown alone still let anyone mail a member 1,440 times a day
                    // and take five guesses at a fresh code every minute, indefinitely.
                    if (passwordResetCodesByAccount.isExhausted(member.getStudentId())) {
                        log.warn("Rate limit rejected: limiter=password-reset-account key={}",
                                maskAccountKey(member.getStudentId()));
                        return;
                    }
                    member.setPasswordResetCodeHash(codeHash);
                    member.setPasswordResetExpiresAt(LocalDateTime.now(clock).plusMinutes(PASSWORD_RESET_EXPIRES_MINUTES));
                    member.resetPasswordResetAttempts();
                    memberRepository.save(member);
                    Long memberId = member.getId();
                    String accountKey = member.getStudentId();
                    String to = member.getEmail();
                    mailCodeAfterCommit(
                            () -> emailVerificationSender.sendPasswordResetCode(to, code),
                            // Counted only once the mail has gone out. When a failed send was
                            // counted too, a few retries during a mail outage used up the hour and
                            // every later request was answered "sent" without sending anything.
                            () -> passwordResetCodesByAccount.record(accountKey),
                            () -> memberRepository.clearPasswordResetCodeIfUnchanged(memberId, codeHash));
                });
    }

    // Invalid-code attempts and expiry cleanup must survive the 400 response.
    @Transactional(noRollbackFor = ResponseStatusException.class)
    public void confirmPasswordReset(String studentId, String email, String code, String newPassword, String clientIp) {
        if (!passwordResetConfirmsByIp.tryAcquire(ClientIpResolver.bucket(clientIp))) {
            log.warn("Rate limit rejected: limiter=password-reset-confirm-ip key={}", maskIp(clientIp));
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "잠시 후 다시 시도해주세요.");
        }
        String normalizedEmail = normalizeNullable(email);
        if (normalizedEmail == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, PASSWORD_RESET_REJECTED_MESSAGE);
        }

        // Until a code checks out, no account, a banned one, no code, an expired code and a wrong
        // code all get the same answer after the same BCrypt work. "Request a code first" for a
        // registered address told anyone, without a mail, which addresses have accounts.
        // The BCrypt runs before any row lock: with the lock held, two confirms for a registered
        // address queued behind each other and took twice as long, an unknown one did not. The code
        // is read as plain columns so no unlocked Member copy is left behind (see lockPasswordResetMember).
        MemberRepository.PasswordResetCode pending = findPasswordResetCode(studentId, normalizedEmail).orElse(null);
        String codeHash = pending == null ? null : pending.getCodeHash();
        boolean codeMatches = passwordEncoder.matches(code, codeHash == null ? timingEqualizerHash : codeHash);
        if (codeHash == null || pending.getExpiresAt() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, PASSWORD_RESET_REJECTED_MESSAGE);
        }
        Member member = memberRepository.findWithLockById(pending.getId()).orElse(null);
        if (member == null || member.getPasswordResetCodeHash() == null || member.getPasswordResetExpiresAt() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, PASSWORD_RESET_REJECTED_MESSAGE);
        }
        if (!codeHash.equals(member.getPasswordResetCodeHash()) || !pending.getExpiresAt().equals(member.getPasswordResetExpiresAt())) {
            // A new code was sent while this one was being checked: the guess was against the old one.
            codeMatches = false;
        }
        if (member.getPasswordResetExpiresAt().isBefore(LocalDateTime.now(clock))) {
            clearPasswordResetCode(member);
            memberRepository.save(member);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, PASSWORD_RESET_REJECTED_MESSAGE);
        }
        if (!codeMatches) {
            if (member.incrementPasswordResetAttempts() >= MAX_PASSWORD_RESET_ATTEMPTS) {
                clearPasswordResetCode(member);
            }
            memberRepository.save(member);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, PASSWORD_RESET_REJECTED_MESSAGE);
        }
        // Past the code, the caller has the mailbox: telling them the account is banned is fine.
        bannedStudentService.ensureNotBanned(member.getStudentId());

        member.setPassword(passwordEncoder.encode(newPassword));
        member.incrementTokenVersion();
        member.resetPasswordResetAttempts();
        clearPasswordResetCode(member);
        memberRepository.save(member);
        refreshSessionService.revokeAllForStudent(member.getStudentId());
    }

    public MemberResponse updateProfile(String studentId, UpdateProfileRequest request) {
        bannedStudentService.ensureNotBanned(studentId);
        // Locked so two profile saves (font in one tab, phone in another) see each other's values.
        Member member = memberRepository.findWithLockByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        // Only what the client sent is changed (see UpdateProfileRequest): a screen that saves
        // just the font must not erase the phone number, and the other way round.
        String phone = request.hasPhone() ? normalizeNullable(request.getPhone()) : member.getPhone();
        String aspiration = request.hasAspiration() ? normalizeNullable(request.getAspiration()) : member.getAspiration();
        String interests = request.hasInterests() ? normalizeNullable(request.getInterests()) : member.getInterests();
        Long selectedFontId = member.getSelectedFontId();
        String selectedBuiltinFontKey = member.getSelectedBuiltinFontKey();
        if (request.hasFontChoice()) {
            if (request.getSelectedFontId() != null && request.getSelectedBuiltinFontKey() != null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose only one font preference.");
            }
            if (!fontService.isSelectable(request.getSelectedFontId())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Selected font is not available.");
            }
            if (!fontService.isSelectableBuiltIn(request.getSelectedBuiltinFontKey())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Built-in font is not available.");
            }
            selectedFontId = request.getSelectedFontId();
            selectedBuiltinFontKey = request.getSelectedBuiltinFontKey();
        }
        // Only the profile columns. Saving the whole entity wrote back the role, password and
        // token version this request read, undoing an admin demotion or password reset that
        // committed in between.
        memberRepository.updateProfileColumns(member.getId(), phone, aspiration, interests,
                selectedFontId, selectedBuiltinFontKey);
        return new MemberResponse(
                member.getId(),
                member.getStudentId(),
                member.getName(),
                member.getEmail(),
                member.isEmailVerified(),
                member.getDepartment(),
                member.getGeneration(),
                phone,
                member.getRole().name(),
                aspiration,
                interests,
                selectedFontId,
                selectedBuiltinFontKey,
                member.getProfileId(),
                member.getCreatedAt()
        );
    }

    public boolean requestSignupEmailVerification(String studentId, String attemptToken, String clientIp) {
        return pendingSignupService.resend(studentId, attemptToken, clientIp);
    }

    public boolean confirmSignupEmailVerification(String studentId, String code, String attemptToken, String clientIp) {
        return pendingSignupService.confirm(studentId, code, attemptToken, clientIp);
    }

    public boolean requestEmailVerification(String studentId) {
        bannedStudentService.ensureNotBanned(studentId);
        Member member = memberRepository.findWithLockByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (member.isEmailVerified()) {
            return true;
        }

        enforceEmailVerificationResendCooldown(member);
        String code = newSixDigitCode();
        String codeHash = passwordEncoder.encode(code);
        member.setEmailVerificationCodeHash(codeHash);
        member.setEmailVerificationExpiresAt(LocalDateTime.now(clock).plusMinutes(EMAIL_VERIFICATION_EXPIRES_MINUTES));
        member.resetEmailVerificationAttempts();
        memberRepository.save(member);
        Long memberId = member.getId();
        String to = member.getEmail();
        mailCodeAfterCommit(
                () -> emailVerificationSender.sendVerificationCode(to, code),
                () -> { },
                () -> memberRepository.clearEmailVerificationCodeIfUnchanged(memberId, codeHash));
        return false;
    }

    /**
     * Sends a code mail once this transaction has committed, off the request thread. Sent inline,
     * a slow SMTP server held the request's database connection and the member's row lock for up
     * to its timeouts, and a failing one answered 503 only for addresses that have an account. A
     * rolled-back request sends nothing. A mail that fails, or cannot even be queued, has its code
     * withdrawn: that also ends the resend cooldown, so the member can ask again at once instead
     * of waiting out a code that never arrived.
     */
    private void mailCodeAfterCommit(Runnable send, Runnable onSent, Runnable withdrawCode) {
        Runnable task = () -> {
            try {
                send.run();
            } catch (RuntimeException e) {
                withdrawUnsentCode(withdrawCode);
                return;
            }
            onSent.run();
        };
        AfterCommit.run(() -> {
            try {
                mailExecutor.execute(task);
            } catch (RuntimeException e) {
                log.warn("Code mail could not be queued", e);
                withdrawUnsentCode(withdrawCode);
            }
        });
    }

    private static void withdrawUnsentCode(Runnable withdrawCode) {
        try {
            withdrawCode.run();
            log.warn("Code mail was not sent; its code was withdrawn so a new one can be requested");
        } catch (RuntimeException e) {
            log.warn("Code mail was not sent, and its code could not be withdrawn", e);
        }
    }

    // Invalid-code attempts and expiry cleanup must survive the 400 response.
    @Transactional(noRollbackFor = ResponseStatusException.class)
    public boolean confirmEmailVerification(String studentId, String code) {
        Member member = lockMemberByIdentifier(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        bannedStudentService.ensureNotBanned(member.getStudentId());

        if (member.isEmailVerified()) {
            return true;
        }
        if (member.getEmailVerificationCodeHash() == null || member.getEmailVerificationExpiresAt() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "먼저 이메일 인증코드를 요청해주세요.");
        }
        if (member.getEmailVerificationExpiresAt().isBefore(LocalDateTime.now(clock))) {
            clearEmailVerificationCode(member);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이메일 인증코드가 만료되었습니다.");
        }
        if (!passwordEncoder.matches(code, member.getEmailVerificationCodeHash())) {
            if (member.incrementEmailVerificationAttempts() >= MAX_EMAIL_VERIFICATION_ATTEMPTS) {
                clearEmailVerificationCode(member);
            }
            memberRepository.save(member);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이메일 인증코드가 올바르지 않습니다.");
        }

        member.setEmailVerified(true);
        member.resetEmailVerificationAttempts();
        clearEmailVerificationCode(member);
        memberRepository.save(member);
        return true;
    }

    private void clearEmailVerificationCode(Member member) {
        member.setEmailVerificationCodeHash(null);
        member.setEmailVerificationExpiresAt(null);
    }

    private void clearPasswordResetCode(Member member) {
        member.setPasswordResetCodeHash(null);
        member.setPasswordResetExpiresAt(null);
    }

    private boolean requiresEmailVerification(Member member) {
        return member.getRole() != Member.Role.ADMIN && !member.isEmailVerified();
    }

    public void ensureAccountNotBanned(String studentId) {
        bannedStudentService.ensureNotBanned(studentId);
    }

    /**
     * Revokes every session of the member on every device by bumping the token version (which
     * invalidates already-issued access tokens too) and revoking their refresh-session rows.
     * Per-device logout uses {@link RefreshSessionService#revokeFamily(String)} instead.
     */
    public void revokeAllSessions(String studentId) {
        memberRepository.findByStudentId(studentId).ifPresent(member -> {
            member.incrementTokenVersion();
            memberRepository.save(member);
        });
        refreshSessionService.revokeAllForStudent(studentId);
    }

    /**
     * Current token version of the member, or empty when no such member exists. Callers must
     * treat empty as "reject": a deleted account defaulting to version 0 matched every token the
     * account had been issued before its first password change.
     */
    @Transactional(readOnly = true)
    public OptionalInt findTokenVersion(String studentId) {
        return memberRepository.findByStudentId(studentId)
                .map(member -> OptionalInt.of(member.getTokenVersion()))
                .orElseGet(OptionalInt::empty);
    }

    private void enforceEmailVerificationResendCooldown(Member member) {
        LocalDateTime expiresAt = member.getEmailVerificationExpiresAt();
        if (member.getEmailVerificationCodeHash() == null || expiresAt == null) {
            return;
        }

        LocalDateTime cooldownBoundary = LocalDateTime.now(clock)
                .plusMinutes(EMAIL_VERIFICATION_EXPIRES_MINUTES - EMAIL_VERIFICATION_RESEND_COOLDOWN_MINUTES);
        if (expiresAt.isAfter(cooldownBoundary)) {
            log.warn("Rate limit rejected: limiter=email-verification-cooldown key={}",
                    maskAccountKey(member.getStudentId()));
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "이메일 인증코드는 1분 후 다시 요청할 수 있습니다.");
        }
    }

    private boolean isPasswordResetResendOnCooldown(Member member) {
        LocalDateTime expiresAt = member.getPasswordResetExpiresAt();
        if (member.getPasswordResetCodeHash() == null || expiresAt == null) {
            return false;
        }

        LocalDateTime cooldownBoundary = LocalDateTime.now(clock)
                .plusMinutes(PASSWORD_RESET_EXPIRES_MINUTES - PASSWORD_RESET_RESEND_COOLDOWN_MINUTES);
        return expiresAt.isAfter(cooldownBoundary);
    }

    private boolean emailMatches(Member member, String email) {
        return member.getEmail() != null && member.getEmail().equalsIgnoreCase(email);
    }

    // Code requests lock the member on the first read. Reading it unlocked first and
    // locking it by id afterwards kept the unlocked copy in the persistence context: a confirm
    // that waited on another one went on with the old attempt count, and with the version column
    // it failed with a 409 instead. Confirms read only the code columns before they lock (see
    // findPasswordResetCode), which leaves no such copy.
    private java.util.Optional<Member> lockPasswordResetMember(String studentId, String email) {
        String normalizedStudentId = normalizeNullable(studentId);
        if (normalizedStudentId != null) {
            return memberRepository.findWithLockByStudentId(normalizedStudentId)
                    .filter(member -> emailMatches(member, email));
        }
        return memberRepository.findWithLockByEmailIgnoreCase(email);
    }

    /** The same lookup as {@link #lockPasswordResetMember}, without the lock and without loading a Member. */
    private java.util.Optional<MemberRepository.PasswordResetCode> findPasswordResetCode(String studentId, String email) {
        String normalizedStudentId = normalizeNullable(studentId);
        if (normalizedStudentId != null) {
            return memberRepository.findPasswordResetCodeByStudentId(normalizedStudentId)
                    .filter(code -> code.getEmail() != null && code.getEmail().equalsIgnoreCase(email));
        }
        return memberRepository.findPasswordResetCodeByEmail(email);
    }

    private java.util.Optional<Member> lockMemberByIdentifier(String identifier) {
        String normalized = normalizeNullable(identifier);
        if (normalized == null) {
            return java.util.Optional.empty();
        }
        return memberRepository.findWithLockByStudentId(normalized)
                .or(() -> memberRepository.findWithLockByEmailIgnoreCase(normalized));
    }

    private String newSixDigitCode() {
        return String.format("%06d", SECURE_RANDOM.nextInt(1_000_000));
    }

    /** Masks an IPv4 client key for rate-limit logs (e.g. 203.0.x.x); never logs raw IPv6/unknown values. */
    private static String maskIp(String ip) {
        if (ip == null || ip.isBlank()) {
            return "unknown";
        }
        String[] octets = ip.split("\\.");
        if (octets.length == 4) {
            return octets[0] + "." + octets[1] + ".x.x";
        }
        return "masked";
    }

    /** Masks a studentId/identifier client key for rate-limit logs (e.g. 2026***). */
    private static String maskAccountKey(String key) {
        if (key == null || key.isBlank()) {
            return "unknown";
        }
        String trimmed = key.trim();
        return trimmed.substring(0, Math.min(4, trimmed.length())) + "***";
    }

    private String normalizeNullable(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    @Override
    public UserDetails loadUserByUsername(String studentId) throws UsernameNotFoundException {
        Member member = memberRepository.findByStudentId(studentId)
                .orElseThrow(() -> new UsernameNotFoundException("사용자를 찾을 수 없습니다: " + studentId));
        return loadUser(member);
    }

    /**
     * {@link #loadUserByUsername} for a member the caller has just read in this request: the ban is
     * checked against the database every time, the member row is not read a second time.
     */
    public UserDetails loadUser(Member member) throws UsernameNotFoundException {
        if (bannedStudentService.isBanned(member.getStudentId())) {
            throw new UsernameNotFoundException("차단된 계정입니다: " + member.getStudentId());
        }
        return User.builder()
                .username(member.getStudentId())
                .password(member.getPassword())
                .roles(member.getRole().name())
                .build();
    }
}
