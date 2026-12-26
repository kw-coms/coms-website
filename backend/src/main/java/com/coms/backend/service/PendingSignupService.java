package com.coms.backend.service;

import com.coms.backend.domain.EligibleMember;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.PendingSignup;
import com.coms.backend.dto.SignupStartResponse;
import com.coms.backend.dto.PendingSignupApprovalResponse;
import com.coms.backend.dto.SignupRequest;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.PendingSignupRepository;
import com.coms.backend.repository.BannedStudentRepository;
import com.coms.backend.security.ClientIpResolver;
import com.coms.backend.security.SlidingWindowRateLimiter;
import jakarta.persistence.EntityManager;
import org.hibernate.exception.ConstraintViolationException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.Year;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class PendingSignupService {

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final int EMAIL_VERIFICATION_EXPIRES_MINUTES = 10;
    private static final int EMAIL_VERIFICATION_RESEND_COOLDOWN_MINUTES = 1;
    private static final int MAX_EMAIL_VERIFICATION_ATTEMPTS = 5;
    // A code used up by wrong guesses blocks the next one this long, and one signup gets this many
    // codes in all; after that it has to expire and be started again. With the five tries per code
    // that is at most 25 guesses at a six-digit code per signup.
    private static final int CODE_LOCK_MINUTES = 15;
    private static final int MAX_CODES_PER_SIGNUP = 5;
    // Counted from the first submission and never extended by a resubmission, so someone who only
    // knows a 학번 cannot keep a signup alive to block the real member.
    static final java.time.Duration SIGNUP_LIFETIME = java.time.Duration.ofHours(1);
    // Codes mailed per inbox per day, whoever asks. A roster row's own email gets ten (a signup to it
    // may replace the one before); any other address five, keyed by the lower-cased address, so a
    // roster row without an email cannot be used to fill a stranger's inbox.
    private static final int MAX_CODES_PER_ROSTER_INBOX_PER_DAY = 10;
    private static final int MAX_CODES_PER_RECIPIENT_PER_DAY = 5;
    // Confirm calls per client network. Only the browser holding the attempt token reaches a
    // signup's code, so this is the one limit on requests without it.
    private static final int MAX_CONFIRMS_PER_CLIENT = 30;
    private static final java.time.Duration CONFIRM_CLIENT_WINDOW = java.time.Duration.ofMinutes(10);
    // How long a verified signup waits for the 회장 before the daily purge drops it.
    private static final int APPROVAL_WAIT_DAYS = 30;
    // Verified applicants that may wait side by side for one roster row without an email, so a
    // squatter cannot shut the real member out but cannot flood the 회장's list either.
    static final int MAX_WAITING_PER_ROSTER_ROW = 3;
    private static final int MAX_SIGNUPS_PER_WINDOW = 30;
    private static final java.time.Duration SIGNUP_WINDOW = java.time.Duration.ofHours(1);
    private static final int MAX_SIGNUP_EMAIL_REQUESTS_PER_WINDOW = 20;
    private static final java.time.Duration SIGNUP_EMAIL_REQUEST_WINDOW = java.time.Duration.ofMinutes(10);
    private static final int PENDING_EMAIL_LOCK_STRIPES = 64;
    private static final String PENDING_EMAIL_UNIQUE_CONSTRAINT = "uq_pending_signups_email_ci";
    static final String SIGNUP_IN_PROGRESS_MESSAGE =
            "이 학번으로 진행 중인 가입 신청이 있습니다. 직접 신청했다면 신청한 창에서 메일로 받은 인증코드를 입력해 주세요. "
                    + "직접 신청한 적이 없다면 운영진에게 알려 주세요. 운영진이 그 신청을 지우거나 명부에 이메일을 넣어 주면 "
                    + "바로 가입할 수 있습니다. 그대로 두어도 처음 신청한 때부터 1시간이 지나면 다시 신청할 수 있습니다.";
    // Answered with 410 so the page can tell it apart from other conflicts, drop its token and go back
    // to the form, where submitting again starts a new signup or replaces the old one.
    static final String ATTEMPT_INVALID_MESSAGE =
            "이 화면의 가입 신청은 다시 신청되었거나 만료되어 더 이상 이어갈 수 없습니다. 가입 정보를 확인하고 다시 제출해 주세요.";
    static final String INBOX_FULL_MESSAGE =
            "오늘 이 이메일 주소로 보낼 수 있는 인증코드를 모두 보냈습니다. 내일 다시 시도해 주세요.";
    static final String WAITING_FULL_MESSAGE =
            "이 학번으로 운영진 확인을 기다리는 가입 신청이 이미 " + MAX_WAITING_PER_ROSTER_ROW + "건 있어 더 받을 수 없습니다. "
                    + "운영진에게 알려 주세요. 운영진이 본인이 아닌 신청을 지우거나 명부에 이메일을 넣어 주면 바로 가입할 수 있습니다.";
    // Followed by the minutes left, e.g. " 12분 뒤 다시 시도해 주세요."
    static final String CODE_LOCKED_MESSAGE = "인증코드를 여러 번 틀려 잠시 새 코드를 보낼 수 없습니다.";
    static final String CODES_USED_UP_MESSAGE =
            "이 가입 신청으로 보낼 수 있는 인증코드를 모두 보냈습니다. 처음 신청한 때부터 1시간이 지나면 다시 신청해 주세요.";

    private final PendingSignupRepository pendingSignupRepository;
    private final MemberRepository memberRepository;
    private final EligibleMemberService eligibleMemberService;
    private final PasswordEncoder passwordEncoder;
    private final EmailVerificationSender emailVerificationSender;
    @Value("${app.public-base-url:}")
    private String publicBaseUrl;
    private final BannedStudentService bannedStudentService;
    private final BannedStudentRepository bannedStudentRepository;
    private final AuditLogService auditLogService;
    private final PendingSignupCleanup cleanup;
    private final NotificationService notificationService;
    private final TransactionTemplate transactionTemplate;
    private final EntityManager entityManager;
    private final Clock clock;

    private final Map<String, java.util.Deque<LocalDateTime>> signupAttemptsByClient = new ConcurrentHashMap<>();
    private final Map<String, java.util.Deque<LocalDateTime>> signupEmailAttemptsByClient = new ConcurrentHashMap<>();
    private final Object[] pendingEmailLocks = createPendingEmailLocks();
    private final SlidingWindowRateLimiter codesByRosterInbox;
    private final SlidingWindowRateLimiter codesByRecipient;
    private final SlidingWindowRateLimiter confirmsByClient;

    public PendingSignupService(PendingSignupRepository pendingSignupRepository,
                                MemberRepository memberRepository,
                                EligibleMemberService eligibleMemberService,
                                PasswordEncoder passwordEncoder,
                                EmailVerificationSender emailVerificationSender,
                                BannedStudentService bannedStudentService,
                                BannedStudentRepository bannedStudentRepository,
                                AuditLogService auditLogService,
                                PendingSignupCleanup cleanup,
                                NotificationService notificationService,
                                org.springframework.transaction.PlatformTransactionManager transactionManager,
                                EntityManager entityManager,
                                Clock clock) {
        this.pendingSignupRepository = pendingSignupRepository;
        this.memberRepository = memberRepository;
        this.eligibleMemberService = eligibleMemberService;
        this.passwordEncoder = passwordEncoder;
        this.emailVerificationSender = emailVerificationSender;
        this.bannedStudentService = bannedStudentService;
        this.bannedStudentRepository = bannedStudentRepository;
        this.auditLogService = auditLogService;
        this.cleanup = cleanup;
        this.notificationService = notificationService;
        this.transactionTemplate = new TransactionTemplate(transactionManager);
        this.transactionTemplate.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.entityManager = entityManager;
        this.clock = clock;
        this.codesByRosterInbox = new SlidingWindowRateLimiter(
                MAX_CODES_PER_ROSTER_INBOX_PER_DAY, java.time.Duration.ofDays(1), clock);
        this.codesByRecipient = new SlidingWindowRateLimiter(
                MAX_CODES_PER_RECIPIENT_PER_DAY, java.time.Duration.ofDays(1), clock);
        this.confirmsByClient = new SlidingWindowRateLimiter(MAX_CONFIRMS_PER_CLIENT, CONFIRM_CLIENT_WINDOW, clock);
    }

    /**
     * Starts a signup, or edits the live one for this 학번 when the request carries its attempt token.
     * The returned attempt token is what confirm, resend and later edits must present.
     */
    public SignupStartResponse start(SignupRequest request, String clientIp) {
        enforceIpRateLimit(signupAttemptsByClient, "signup", clientIp, MAX_SIGNUPS_PER_WINDOW, SIGNUP_WINDOW);
        String normalizedEmail = normalizeRequired(request.email());

        PendingSend pendingSend;
        synchronized (pendingEmailLock(normalizedEmail)) {
            try {
                pendingSend = transactionTemplate.execute(status -> {
                    String signupType = resolveSignupType(request);
                    validateSignupType(request, signupType);
                    // Order matters. Checks that depend only on the form come first, and an account
                    // that already exists is answered 409 before its roster email is compared: the
                    // other way round, 403 against 400/409 told a caller whether a guessed email was
                    // a registered member's private roster email.
                    validateCurrentProfile(request, signupType);
                    EligibleMemberService.PreparedSignup prepared = eligibleMemberService.prepareSignup(request);
                    bannedStudentService.ensureNotBanned(prepared.studentId());
                    requireMemberStudentIdAvailable(prepared.studentId());
                    boolean toRosterEmail = eligibleMemberService.requireRosterEmailForSignup(
                            prepared.eligibleMemberId(), request.email());
                    deleteExpiredPendingEmailConflicts(normalizedEmail, prepared.studentId());
                    requireEmailAvailableForStart(normalizedEmail, prepared.studentId());
                    if (!toRosterEmail && pendingSignupRepository.countWaitingFor(prepared.eligibleMemberId(), now())
                            >= MAX_WAITING_PER_ROSTER_ROW) {
                        throw new ResponseStatusException(HttpStatus.CONFLICT, WAITING_FULL_MESSAGE);
                    }

                    // Only the email-code step is one per 학번; verified applicants waiting for the
                    // 회장 do not block a new signup.
                    PendingSignup pending = pendingSignupRepository.findByStudentIdForUpdate(prepared.studentId())
                            .orElseGet(PendingSignup::new);
                    boolean fresh = pending.getId() == null || pending.getExpiresAt().isBefore(now());
                    // A live signup is edited only by the browser that started it (its attempt token).
                    // Name and 학번 are not secret, so anyone else is refused, except on a roster row
                    // with an email: every signup for it mails that inbox, so a new one may replace the
                    // old. It gets a new token, which kills the old browser's, and only someone holding
                    // both that token and the code from the roster inbox can finish. Expiry, code count
                    // and lock carry on either way.
                    String attemptToken = request.attemptToken();
                    if (fresh || !attemptTokenMatches(pending, attemptToken)) {
                        if (!fresh && !toRosterEmail) {
                            throw new ResponseStatusException(HttpStatus.CONFLICT, SIGNUP_IN_PROGRESS_MESSAGE);
                        }
                        attemptToken = newAttemptToken();
                    }
                    if (!fresh) {
                        requireNewCodeAllowed(pending);
                    }
                    takeMailSlot(toRosterEmail, prepared.eligibleMemberId(), normalizedEmail);
                    String code = newSixDigitCode();
                    applyPending(pending, request, prepared, normalizedEmail, code, signupType, fresh);
                    pending.setAttemptTokenHash(hashAttemptToken(attemptToken));
                    PendingSignup saved = pendingSignupRepository.saveAndFlush(pending);
                    return new PendingSend(saved.getId(), saved.getVerificationCodeHash(), saved.getEmail(), code,
                            saved.getStudentId(), saved.getName(), attemptToken);
                });
            } catch (DataIntegrityViolationException ex) {
                if (isPendingEmailUniqueViolation(ex)) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 사용 중인 이메일입니다.", ex);
                }
                throw ex;
            }
        }

        if (pendingSend == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "회원가입 신청을 처리할 수 없습니다.");
        }

        try {
            emailVerificationSender.sendVerificationCode(pendingSend.email(), pendingSend.code());
        } catch (RuntimeException ex) {
            cleanup.deleteIfVersionMatches(pendingSend.id(), pendingSend.verificationCodeHash());
            throw ex;
        }
        return new SignupStartResponse(pendingSend.studentId(), pendingSend.name(), "회원가입 신청이 완료되었습니다.",
                pendingSend.attemptToken());
    }

    /**
     * Mails a new code to the browser holding the attempt token, or tells it why not (locked, codes used
     * up, expired). Without a valid token the answer is always the same and nothing changes.
     */
    public boolean resend(String studentId, String attemptToken, String clientIp) {
        enforceIpRateLimit(signupEmailAttemptsByClient, "signup-email", clientIp,
                MAX_SIGNUP_EMAIL_REQUESTS_PER_WINDOW, SIGNUP_EMAIL_REQUEST_WINDOW);

        PendingSend pendingSend = transactionTemplate.execute(status -> {
            PendingSignup pending = pendingSignupRepository.findByStudentIdForUpdate(normalizeRequired(studentId))
                    .orElse(null);
            if (pending == null || !attemptTokenMatches(pending, attemptToken)) {
                return null;
            }
            if (pending.getExpiresAt().isBefore(now())) {
                throw new ResponseStatusException(HttpStatus.GONE, ATTEMPT_INVALID_MESSAGE);
            }
            requireNewCodeAllowed(pending);
            enforceResendCooldown(pending);
            String rosterEmail = pending.getEligibleMember().getEmail();
            takeMailSlot(rosterEmail != null && !rosterEmail.isBlank(), pending.getEligibleMember().getId(), pending.getEmail());
            ensureNotBannedWithoutMarkingConfirmRollbackOnly(pending.getStudentId());
            String code = newSixDigitCode();
            pending.setVerificationCodeHash(passwordEncoder.encode(code));
            pending.setCodeExpiresAt(now().plusMinutes(EMAIL_VERIFICATION_EXPIRES_MINUTES));
            pending.setVerificationAttempts(0);
            pending.setCodesSent(pending.getCodesSent() + 1);
            PendingSignup saved = pendingSignupRepository.saveAndFlush(pending);
            return new PendingSend(saved.getId(), saved.getVerificationCodeHash(), saved.getEmail(), code,
                    saved.getStudentId(), saved.getName(), attemptToken);
        });
        if (pendingSend == null) {
            return false;
        }
        try {
            emailVerificationSender.sendVerificationCode(pendingSend.email(), pendingSend.code());
        } catch (RuntimeException ex) {
            cleanup.clearCodeIfVersionMatches(pendingSend.id(), pendingSend.verificationCodeHash());
            throw ex;
        }
        return false;
    }

    /**
     * @return true when the account was created; false when the email is verified but the roster row
     *         has no email, so the signup now waits for the 회장 ({@link #approve} / {@link #reject}).
     */
    @Transactional(noRollbackFor = ResponseStatusException.class)
    public boolean confirm(String studentId, String code, String attemptToken, String clientIp) {
        if (!confirmsByClient.tryAcquire(ClientIpResolver.bucket(clientIp))) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "잠시 후 다시 시도해주세요.");
        }
        // Without this browser's attempt token nothing is read or counted: someone who only knows the
        // 학번 cannot use up the five tries, lock the code or learn whether a signup exists.
        PendingSignup pending = pendingSignupRepository.findByStudentIdForUpdate(normalizeRequired(studentId))
                .filter(live -> !live.getExpiresAt().isBefore(now()) && attemptTokenMatches(live, attemptToken))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.GONE, ATTEMPT_INVALID_MESSAGE));
        // A used-up or expired code is answered like a wrong one; "코드 재전송" mails a fresh one.
        if (pending.getCodeExpiresAt().isBefore(now())) {
            throw invalidCode();
        }
        if (!passwordEncoder.matches(code, pending.getVerificationCodeHash())) {
            pending.setVerificationAttempts(pending.getVerificationAttempts() + 1);
            if (pending.getVerificationAttempts() >= MAX_EMAIL_VERIFICATION_ATTEMPTS) {
                pending.setCodeExpiresAt(now().minusSeconds(1));
                pending.setCodeLockedUntil(now().plusMinutes(CODE_LOCK_MINUTES));
            }
            pendingSignupRepository.save(pending);
            throw invalidCode();
        }

        ensureNotBannedWithoutMarkingConfirmRollbackOnly(pending.getStudentId());
        requireMemberStudentIdAvailable(pending.getStudentId());
        requireMemberEmailAvailable(pending.getEmail());
        // The roster has no email to compare with, so a verified inbox proves nothing about who this
        // is: name and 학번 are known to classmates. No account until the 회장 approves.
        // Several verified applicants may wait for one such row; the 회장 sees them side by side.
        // rosterEmailMissing locks the roster row, so the cap holds against concurrent confirms.
        if (eligibleMemberService.rosterEmailMissing(pending.getEligibleMember().getId(), pending.getEmail())) {
            if (pendingSignupRepository.countWaitingFor(pending.getEligibleMember().getId(), now())
                    >= MAX_WAITING_PER_ROSTER_ROW) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, WAITING_FULL_MESSAGE);
            }
            LocalDateTime now = now();
            pending.setApprovalRequestedAt(now);
            pending.setCodeExpiresAt(now.minusSeconds(1));
            pending.setVerificationAttempts(0);
            pending.setExpiresAt(now.plusDays(APPROVAL_WAIT_DAYS));
            pendingSignupRepository.save(pending);
            auditLogService.record(pending.getStudentId(), "SIGNUP_AWAITING_APPROVAL",
                    "PENDING_SIGNUP", pending.getStudentId(), null, null);
            notificationService.notifySignupWithoutRosterEmail(
                    pending.getName(), pending.getStudentId(), pending.getEmail());
            return false;
        }
        createMember(pending);
        return true;
    }

    /**
     * 회장 화면: 살아 있는 가입 신청 전부. 명부에 이메일이 없어 확인을 기다리는 신청과, 아직 이메일
     * 인증 중인 신청(학번만 아는 사람이 막고 있을 때 지울 수 있게)이 함께 온다.
     */
    @Transactional(readOnly = true)
    public List<PendingSignupApprovalResponse> listLive() {
        return pendingSignupRepository.findLive(now()).stream()
                .map(pending -> new PendingSignupApprovalResponse(
                        pending.getId(), pending.getStudentId(), pending.getName(), pending.getEmail(),
                        pending.getPhone(), pending.getDepartment(), pending.getGeneration(), pending.getSignupType(),
                        pending.getApprovalRequestedAt() != null ? pending.getApprovalRequestedAt() : pending.getCreatedAt(),
                        pending.getEligibleMember().getPhone(), pending.getApprovalRequestedAt() != null,
                        pending.getExpiresAt()))
                .toList();
    }

    /**
     * 회장이 본인임을 확인했다: 계정을 만들고 신청자에게 알린다. 같은 명부 자리의 다른 신청은 거절된다.
     * 만든 계정의 학번을 돌려준다.
     */
    public String approve(UUID id) {
        List<PendingSignup> decided = transactionTemplate.execute(status -> {
            // The roster row first, then the signup. Approving one signup deletes the others for the
            // same roster row, so two approvals that each held their own signup first would wait on
            // each other (a deadlock, then a 500). On the roster row the second waits for the first
            // and then finds its signup gone.
            pendingSignupRepository.findById(id)
                    .ifPresent(found -> eligibleMemberService.lockRosterRow(found.getEligibleMember().getId()));
            PendingSignup pending = awaitingApprovalForUpdate(id);
            createMember(pending);
            List<PendingSignup> others = pendingSignupRepository.findAllForRosterRow(pending.getEligibleMember().getId())
                    .stream().filter(other -> !other.getId().equals(pending.getId())).toList();
            pendingSignupRepository.deleteAll(others);
            List<PendingSignup> result = new java.util.ArrayList<>(others);
            result.addFirst(pending);
            return result;
        });
        PendingSignup approved = decided.getFirst();
        emailVerificationSender.sendExternalInvite(approved.getEmail(), "[COM's] 가입이 확인되었습니다",
                approved.getName() + "님, 운영진이 명부를 확인해 가입을 승인했습니다.\n\n"
                        + "이제 가입할 때 쓴 학번이나 이메일과 비밀번호로 로그인할 수 있습니다.\n\n"
                        + channelsHint());
        decided.stream().skip(1).forEach(this::mailRejection);
        return approved.getStudentId();
    }

    /** Where the chat links are. The links themselves never go into a mail: only signed-in members see them. */
    private String channelsHint() {
        String base = publicBaseUrl == null ? "" : publicBaseUrl.trim().replaceAll("/+$", "");
        return "로그인하면 동아리 채널에서 카카오톡 방과 디스코드에 들어올 수 있어요."
                + (base.isEmpty() ? "" : "\n" + base + "/channels");
    }

    /**
     * 회장이 거절하거나 지웠다: 신청을 지워 그 명부 자리로 다시 가입할 수 있게 한다. 지운 신청의 학번을
     * 돌려준다. 아직 이메일 인증 전인 신청은 그 이메일이 신청자 것인지 모르므로 메일을 보내지 않는다.
     */
    public String reject(UUID id) {
        PendingSignup rejected = transactionTemplate.execute(status -> {
            PendingSignup pending = pendingSignupRepository.findByIdForUpdate(id)
                    .filter(live -> !live.getExpiresAt().isBefore(now()))
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "지울 가입 신청이 없습니다."));
            pendingSignupRepository.delete(pending);
            return pending;
        });
        mailRejection(rejected);
        return rejected.getStudentId();
    }

    /** 이메일 인증 전인 신청은 그 이메일이 신청자 것인지 모르므로 보내지 않는다. */
    private void mailRejection(PendingSignup rejected) {
        if (rejected.getApprovalRequestedAt() == null) {
            return;
        }
        emailVerificationSender.sendExternalInvite(rejected.getEmail(), "[COM's] 가입 신청을 받지 않았습니다",
                rejected.getName() + "님, 운영진이 명부와 가입 정보를 맞춰 보았지만 본인임을 확인하지 못해 "
                        + "이번 가입 신청을 받지 않았습니다.\n\n본인이 맞다면 운영진에게 연락해 주세요.");
    }

    /**
     * 로그인: 아직 계정이 없고 확인을 기다리는 신청들의 비밀번호 해시. 학번 하나에 여러 신청이
     * 기다릴 수 있다(최대 {@link #MAX_WAITING_PER_ROSTER_ROW}).
     */
    @Transactional(readOnly = true)
    public List<String> awaitingApprovalPasswordHashes(String identifier) {
        if (identifier == null || identifier.isBlank()) {
            return List.of();
        }
        return pendingSignupRepository.findAwaitingApprovalPasswordHashes(identifier, now());
    }

    private PendingSignup awaitingApprovalForUpdate(UUID id) {
        return pendingSignupRepository.findByIdForUpdate(id)
                .filter(pending -> pending.getApprovalRequestedAt() != null && !pending.getExpiresAt().isBefore(now()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "확인을 기다리는 가입 신청이 없습니다."));
    }

    private void createMember(PendingSignup pending) {
        ensureNotBannedWithoutMarkingConfirmRollbackOnly(pending.getStudentId());
        requireMemberStudentIdAvailable(pending.getStudentId());
        requireMemberEmailAvailable(pending.getEmail());
        EligibleMember eligibleMember = eligibleMemberService.claimPreparedSignup(
                pending.getEligibleMember().getId(), pending.getStudentId(), pending.getEmail());

        Member member = new Member();
        member.setStudentId(pending.getStudentId());
        member.setName(pending.getName());
        member.setEmail(pending.getEmail());
        member.setPassword(pending.getPasswordHash());
        member.setEmailVerified(true);
        // The roster row as it is now (locked by claimPreparedSignup), not as it was when the person
        // applied: the 회장 may have changed it while the signup waited.
        member.setRole(EligibleMemberService.allowedInitialRole(eligibleMember.getInitialRole()));
        member.setDepartment(pending.getDepartment());
        member.setGeneration(pending.getGeneration() == null ? eligibleMember.getGeneration() : pending.getGeneration());
        member.setPhone(pending.getPhone());
        member.setAspiration("CURRENT".equals(pending.getSignupType()) ? pending.getAspiration() : null);
        member.setInterests("CURRENT".equals(pending.getSignupType()) ? pending.getInterests() : null);
        memberRepository.saveAndFlush(member);
        pendingSignupRepository.delete(pending);
        auditLogService.record(pending.getStudentId(), "SIGNUP_EMAIL_VERIFIED_MEMBER_CREATE",
                "MEMBER", pending.getStudentId(), null, null);
    }

    @Transactional
    public int deleteExpired(Instant cutoff) {
        LocalDateTime localCutoff = LocalDateTime.ofInstant(cutoff, clock.getZone());
        return entityManager.createQuery("delete from PendingSignup pending where pending.expiresAt < :cutoff")
                .setParameter("cutoff", localCutoff)
                .executeUpdate();
    }

    private void applyPending(PendingSignup pending, SignupRequest request,
                              EligibleMemberService.PreparedSignup prepared, String normalizedEmail,
                              String code, String signupType, boolean fresh) {
        pending.setEligibleMember(entityManager.getReference(EligibleMember.class, prepared.eligibleMemberId()));
        pending.setStudentId(prepared.studentId());
        pending.setName(normalizeRequired(request.name()));
        pending.setEmail(normalizedEmail);
        pending.setPasswordHash(passwordEncoder.encode(request.password()));
        pending.setVerificationCodeHash(passwordEncoder.encode(code));
        pending.setCodeExpiresAt(now().plusMinutes(EMAIL_VERIFICATION_EXPIRES_MINUTES));
        pending.setVerificationAttempts(0);
        pending.setDepartment(normalizeNullable(request.department()));
        // 기수는 요청값을 받지 않는다. 명부에 등록된 기수가 정답이고, 없으면 가입 연도로 부여된다
        // (EligibleMemberService.preparedSignup). 예전에는 가입 폼 입력이 명부 값을 덮어써서
        // 같은 사람의 기수가 명부와 회원 목록에서 어긋났다.
        pending.setGeneration(prepared.generation());
        pending.setPhone(normalizeNullable(request.phone()));
        pending.setAspiration(signupType.equals("CURRENT") ? normalizeNullable(request.aspiration()) : null);
        pending.setInterests(signupType.equals("CURRENT") ? normalizeNullable(request.interests()) : null);
        pending.setSignupType(signupType);
        pending.setInitialRole(prepared.initialRole());
        pending.setApprovalRequestedAt(null);
        if (!fresh) {
            // Resubmitting the same signup: its expiry and code count carry on.
            pending.setCodesSent(pending.getCodesSent() + 1);
            return;
        }
        LocalDateTime now = now();
        pending.setCreatedAt(now);
        pending.setExpiresAt(now.plus(SIGNUP_LIFETIME));
        pending.setCodesSent(1);
        pending.setCodeLockedUntil(null);
    }

    private void requireEmailAvailableForStart(String email, String studentId) {
        requireMemberEmailAvailable(email);
        Long otherPending = entityManager.createQuery("""
                        select count(pending) from PendingSignup pending
                        where lower(pending.email) = lower(:email)
                          and (pending.studentId <> :studentId or pending.approvalRequestedAt is not null)
                        """, Long.class)
                .setParameter("email", email)
                .setParameter("studentId", studentId)
                .getSingleResult();
        if (otherPending > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 사용 중인 이메일입니다.");
        }
    }

    private void deleteExpiredPendingEmailConflicts(String email, String studentId) {
        entityManager.createQuery("""
                        delete from PendingSignup pending
                        where lower(pending.email) = lower(:email)
                          and (pending.studentId <> :studentId or pending.approvalRequestedAt is not null)
                          and pending.expiresAt < :now
                        """)
                .setParameter("email", email)
                .setParameter("studentId", studentId)
                .setParameter("now", now())
                .executeUpdate();
    }

    private Object pendingEmailLock(String normalizedEmail) {
        String key = normalizedEmail.toLowerCase(Locale.ROOT);
        return pendingEmailLocks[Math.floorMod(key.hashCode(), pendingEmailLocks.length)];
    }

    private boolean isPendingEmailUniqueViolation(DataIntegrityViolationException exception) {
        Throwable cause = exception;
        while (cause != null) {
            if (cause instanceof ConstraintViolationException constraintViolation
                    && matchesConstraintName(constraintViolation.getConstraintName(), PENDING_EMAIL_UNIQUE_CONSTRAINT)) {
                return true;
            }
            cause = cause.getCause();
        }
        return false;
    }

    private boolean matchesConstraintName(String actualName, String expectedName) {
        if (actualName == null) {
            return false;
        }
        for (String part : actualName.split("[^A-Za-z0-9_]+")) {
            if (part.equalsIgnoreCase(expectedName)) {
                return true;
            }
        }
        return false;
    }

    private static Object[] createPendingEmailLocks() {
        Object[] locks = new Object[PENDING_EMAIL_LOCK_STRIPES];
        for (int index = 0; index < locks.length; index++) {
            locks[index] = new Object();
        }
        return locks;
    }

    private void validateCurrentProfile(SignupRequest request, String signupType) {
        if (!signupType.equals("CURRENT")) {
            return;
        }
        if (normalizeNullable(request.interests()) == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "재학생은 관심 분야를 입력해주세요.");
        }
        if (normalizeNullable(request.aspiration()) == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "재학생은 포부를 입력해주세요.");
        }
    }

    private void requireMemberEmailAvailable(String email) {
        if (memberRepository.findByEmailIgnoreCase(email).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 사용 중인 이메일입니다.");
        }
    }

    private void requireMemberStudentIdAvailable(String studentId) {
        if (memberRepository.existsByStudentId(studentId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 가입된 계정입니다.");
        }
    }

    private void ensureNotBannedWithoutMarkingConfirmRollbackOnly(String studentId) {
        if (bannedStudentRepository.findByStudentId(studentId)
                .filter(entry -> entry.getExpiresAt() == null || entry.getExpiresAt().isAfter(now()))
                .isPresent()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "차단된 계정입니다.");
        }
    }

    private void enforceResendCooldown(PendingSignup pending) {
        LocalDateTime expiresAt = pending.getCodeExpiresAt();
        if (pending.getVerificationCodeHash() == null || expiresAt == null) {
            return;
        }
        LocalDateTime cooldownBoundary = now()
                .plusMinutes(EMAIL_VERIFICATION_EXPIRES_MINUTES - EMAIL_VERIFICATION_RESEND_COOLDOWN_MINUTES);
        if (expiresAt.isAfter(cooldownBoundary)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "이메일 인증코드는 1분 후 다시 요청할 수 있습니다.");
        }
    }

    private void takeMailSlot(boolean toRosterEmail, long eligibleMemberId, String email) {
        boolean allowed = toRosterEmail
                ? codesByRosterInbox.tryAcquire("roster:" + eligibleMemberId)
                : codesByRecipient.tryAcquire(email.trim().toLowerCase(Locale.ROOT));
        if (!allowed) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, INBOX_FULL_MESSAGE);
        }
    }

    private ResponseStatusException invalidCode() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "이메일 인증코드가 올바르지 않습니다.");
    }

    private static String newAttemptToken() {
        byte[] bytes = new byte[32];
        SECURE_RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    // The token is 256 random bits, so a plain SHA-256 is enough to keep it out of the database.
    private static String hashAttemptToken(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static boolean attemptTokenMatches(PendingSignup pending, String token) {
        if (token == null || token.isBlank() || pending.getAttemptTokenHash() == null) {
            return false;
        }
        return MessageDigest.isEqual(hashAttemptToken(token).getBytes(StandardCharsets.US_ASCII),
                pending.getAttemptTokenHash().getBytes(StandardCharsets.US_ASCII));
    }

    /** A new code is mailed only after a used-up code's lock passes, and only so many per signup. */
    private void requireNewCodeAllowed(PendingSignup pending) {
        if (pending.getCodeLockedUntil() != null && pending.getCodeLockedUntil().isAfter(now())) {
            long minutesLeft = Math.max(1, (java.time.Duration.between(now(), pending.getCodeLockedUntil()).toSeconds() + 59) / 60);
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    CODE_LOCKED_MESSAGE + " " + minutesLeft + "분 뒤 다시 시도해 주세요.");
        }
        if (pending.getCodesSent() >= MAX_CODES_PER_SIGNUP) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, CODES_USED_UP_MESSAGE);
        }
    }

    private LocalDateTime now() {
        return LocalDateTime.now(clock);
    }

    private String newSixDigitCode() {
        return String.format("%06d", SECURE_RANDOM.nextInt(1_000_000));
    }

    private String resolveSignupType(SignupRequest request) {
        String normalized = normalizeNullable(request.signupType());
        if (normalized == null) {
            return hasGraduateVerification(request) ? "GRADUATE" : "CURRENT";
        }
        return switch (normalized.toUpperCase(Locale.ROOT)) {
            case "CURRENT", "STUDENT" -> "CURRENT";
            case "GRADUATE", "ALUMNI" -> "GRADUATE";
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "가입 구분이 올바르지 않습니다.");
        };
    }

    private boolean hasGraduateVerification(SignupRequest request) {
        return normalizeNullable(request.graduateVerificationType()) != null
                || normalizeNullable(request.graduateVerificationValue()) != null;
    }

    private void validateSignupType(SignupRequest request, String signupType) {
        String studentId = request.studentId() == null ? "" : request.studentId().trim();
        if (!studentId.matches("\\d{10}")) {
            return;
        }
        boolean graduateStudentId = isGraduateStudentId(studentId);
        if (signupType.equals("GRADUATE") && !graduateStudentId) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "졸업생 가입은 졸업생 학번으로만 신청할 수 있습니다.");
        }
        if (signupType.equals("CURRENT") && graduateStudentId) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "졸업생은 졸업생 회원가입을 선택해주세요.");
        }
    }

    private boolean isGraduateStudentId(String studentId) {
        int admissionYear = Integer.parseInt(studentId.substring(0, 4));
        return admissionYear <= Year.now(clock).getValue() - 7;
    }

    private String normalizeRequired(String value) {
        String normalized = normalizeNullable(value);
        if (normalized == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "필수 입력값을 확인해주세요.");
        }
        return normalized;
    }

    private String normalizeNullable(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private void enforceIpRateLimit(Map<String, java.util.Deque<LocalDateTime>> attemptsByClient,
                                    String limiterName,
                                    String clientIp,
                                    int maxPerWindow,
                                    java.time.Duration window) {
        // Per /64 for IPv6, like every other limiter: one subscriber can rotate the rest of the address.
        String key = clientIp == null || clientIp.isBlank() ? "unknown" : ClientIpResolver.bucket(clientIp);
        LocalDateTime now = now();
        LocalDateTime cutoff = now.minus(window);
        java.util.Deque<LocalDateTime> attempts = attemptsByClient.computeIfAbsent(key, ignored -> new java.util.ArrayDeque<>());
        synchronized (attempts) {
            while (!attempts.isEmpty() && attempts.peekFirst().isBefore(cutoff)) {
                attempts.removeFirst();
            }
            if (attempts.size() >= maxPerWindow) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "잠시 후 다시 시도해주세요.");
            }
            attempts.addLast(now);
        }
        attemptsByClient.entrySet().removeIf(entry -> {
            java.util.Deque<LocalDateTime> q = entry.getValue();
            synchronized (q) {
                return q.isEmpty() || q.peekLast().isBefore(cutoff);
            }
        });
    }

    private record PendingSend(UUID id, String verificationCodeHash, String email, String code, String studentId, String name,
                               String attemptToken) {}
}

@Service
class PendingSignupCleanup {
    private final EntityManager entityManager;

    PendingSignupCleanup(EntityManager entityManager) {
        this.entityManager = entityManager;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void deleteIfVersionMatches(UUID id, String verificationCodeHash) {
        entityManager.createQuery("""
                        delete from PendingSignup pending
                        where pending.id = :id and pending.verificationCodeHash = :verificationCodeHash
                        """)
                .setParameter("id", id)
                .setParameter("verificationCodeHash", verificationCodeHash)
                .executeUpdate();
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void clearCodeIfVersionMatches(UUID id, String verificationCodeHash) {
        entityManager.createQuery("""
                        update PendingSignup pending
                        set pending.codeExpiresAt = pending.createdAt,
                            pending.verificationAttempts = 0
                        where pending.id = :id and pending.verificationCodeHash = :verificationCodeHash
                        """)
                .setParameter("id", id)
                .setParameter("verificationCodeHash", verificationCodeHash)
                .executeUpdate();
    }
}
