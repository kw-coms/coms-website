package com.coms.backend.service;

import com.coms.backend.domain.EligibleMember;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.PendingSignup;
import com.coms.backend.dto.AuthResponse;
import com.coms.backend.dto.PendingSignupApprovalResponse;
import com.coms.backend.dto.SignupRequest;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.PendingSignupRepository;
import com.coms.backend.repository.BannedStudentRepository;
import jakarta.persistence.EntityManager;
import org.hibernate.exception.ConstraintViolationException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.Year;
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
    // How long a verified signup waits for the 회장 before the daily purge drops it.
    private static final int APPROVAL_WAIT_DAYS = 30;
    private static final int MAX_SIGNUPS_PER_WINDOW = 30;
    private static final java.time.Duration SIGNUP_WINDOW = java.time.Duration.ofHours(1);
    private static final int MAX_SIGNUP_EMAIL_REQUESTS_PER_WINDOW = 20;
    private static final java.time.Duration SIGNUP_EMAIL_REQUEST_WINDOW = java.time.Duration.ofMinutes(10);
    private static final int PENDING_EMAIL_LOCK_STRIPES = 64;
    private static final String PENDING_EMAIL_UNIQUE_CONSTRAINT = "uq_pending_signups_email_ci";
    static final String SIGNUP_IN_PROGRESS_MESSAGE =
            "이 학번으로 진행 중인 가입 신청이 있습니다. 처음 신청할 때 입력한 비밀번호로 다시 제출하거나, "
                    + "메일로 받은 인증코드를 입력해 주세요. 비밀번호가 기억나지 않으면 하루 뒤 다시 신청할 수 있습니다.";

    private final PendingSignupRepository pendingSignupRepository;
    private final MemberRepository memberRepository;
    private final EligibleMemberService eligibleMemberService;
    private final PasswordEncoder passwordEncoder;
    private final EmailVerificationSender emailVerificationSender;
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
    }

    public AuthResponse start(SignupRequest request, String clientIp) {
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
                    eligibleMemberService.requireRosterEmailForSignup(prepared.eligibleMemberId(), request.email());
                    deleteExpiredPendingEmailConflicts(normalizedEmail, prepared.studentId());
                    requireEmailAvailableForStart(normalizedEmail, prepared.studentId());

                    PendingSignup pending = pendingSignupRepository.findByStudentIdForUpdate(prepared.studentId())
                            .orElseGet(PendingSignup::new);
                    // A live signup for this 학번 is replaced only by someone who knows the password it
                    // was started with. Name and 학번 are not secret: without this, anyone could swap
                    // the email (or, with the roster email, the password) of someone else's signup.
                    // The form keeps its values, so the person correcting a typo resubmits the same one.
                    if (pending.getId() != null && !pending.getExpiresAt().isBefore(now())
                            && !passwordEncoder.matches(request.password(), pending.getPasswordHash())) {
                        throw new ResponseStatusException(HttpStatus.CONFLICT, SIGNUP_IN_PROGRESS_MESSAGE);
                    }
                    String code = newSixDigitCode();
                    applyPending(pending, request, prepared, normalizedEmail, code, signupType);
                    PendingSignup saved = pendingSignupRepository.saveAndFlush(pending);
                    return new PendingSend(saved.getId(), saved.getVerificationCodeHash(), saved.getEmail(), code,
                            saved.getStudentId(), saved.getName());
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
        return new AuthResponse(null, pendingSend.studentId(), pendingSend.name(), "회원가입 신청이 완료되었습니다.");
    }

    public boolean resend(String studentId, String clientIp) {
        enforceIpRateLimit(signupEmailAttemptsByClient, "signup-email", clientIp,
                MAX_SIGNUP_EMAIL_REQUESTS_PER_WINDOW, SIGNUP_EMAIL_REQUEST_WINDOW);

        PendingSend pendingSend = transactionTemplate.execute(status -> {
            PendingSignup pending = pendingSignupRepository.findByStudentIdForUpdate(normalizeRequired(studentId))
                    .orElse(null);
            if (pending == null) {
                return null;
            }
            if (pending.getExpiresAt().isBefore(now())) {
                pendingSignupRepository.delete(pending);
                return null;
            }
            // Its email is verified already; a new code would only re-run that step.
            if (pending.getApprovalRequestedAt() != null) {
                return null;
            }
            try {
                enforceResendCooldown(pending);
            } catch (ResponseStatusException ignored) {
                return null;
            }
            ensureNotBannedWithoutMarkingConfirmRollbackOnly(pending.getStudentId());
            String code = newSixDigitCode();
            pending.setVerificationCodeHash(passwordEncoder.encode(code));
            pending.setCodeExpiresAt(now().plusMinutes(EMAIL_VERIFICATION_EXPIRES_MINUTES));
            pending.setVerificationAttempts(0);
            PendingSignup saved = pendingSignupRepository.saveAndFlush(pending);
            return new PendingSend(saved.getId(), saved.getVerificationCodeHash(), saved.getEmail(), code,
                    saved.getStudentId(), saved.getName());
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
    public boolean confirm(String studentId, String code) {
        PendingSignup pending = pendingSignupRepository.findByStudentIdForUpdate(normalizeRequired(studentId))
                .orElseThrow(() -> invalidCode());
        if (pending.getExpiresAt().isBefore(now())) {
            pendingSignupRepository.delete(pending);
            throw invalidCode();
        }
        // This endpoint needs only a 학번, so it never deletes a live signup: a used-up or expired
        // code is answered like a wrong one and "코드 재전송" mails a fresh code to the signup's email.
        if (pending.getCodeExpiresAt().isBefore(now())) {
            throw invalidCode();
        }
        if (!passwordEncoder.matches(code, pending.getVerificationCodeHash())) {
            pending.setVerificationAttempts(pending.getVerificationAttempts() + 1);
            if (pending.getVerificationAttempts() >= MAX_EMAIL_VERIFICATION_ATTEMPTS) {
                pending.setCodeExpiresAt(now().minusSeconds(1));
            }
            pendingSignupRepository.save(pending);
            throw invalidCode();
        }

        ensureNotBannedWithoutMarkingConfirmRollbackOnly(pending.getStudentId());
        requireMemberStudentIdAvailable(pending.getStudentId());
        requireMemberEmailAvailable(pending.getEmail());
        // The roster has no email to compare with, so a verified inbox proves nothing about who this
        // is: name and 학번 are known to classmates. No account until the 회장 approves.
        if (eligibleMemberService.rosterEmailMissing(pending.getEligibleMember().getId(), pending.getEmail())) {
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

    /** 회장 화면: 명부에 이메일이 없어 확인을 기다리는 가입 신청. */
    @Transactional(readOnly = true)
    public List<PendingSignupApprovalResponse> listAwaitingApproval() {
        return pendingSignupRepository.findAwaitingApproval(now()).stream()
                .map(pending -> new PendingSignupApprovalResponse(
                        pending.getId(), pending.getStudentId(), pending.getName(), pending.getEmail(),
                        pending.getPhone(), pending.getDepartment(), pending.getGeneration(), pending.getSignupType(),
                        pending.getApprovalRequestedAt(), pending.getEligibleMember().getPhone()))
                .toList();
    }

    /** 회장이 본인임을 확인했다: 계정을 만들고 신청자에게 알린다. 만든 계정의 학번을 돌려준다. */
    public String approve(UUID id) {
        PendingSignup approved = transactionTemplate.execute(status -> {
            PendingSignup pending = awaitingApprovalForUpdate(id);
            createMember(pending);
            return pending;
        });
        emailVerificationSender.sendExternalInvite(approved.getEmail(), "[COM's] 가입이 확인되었습니다",
                approved.getName() + "님, 운영진이 명부를 확인해 가입을 승인했습니다.\n\n"
                        + "이제 가입할 때 쓴 학번이나 이메일과 비밀번호로 로그인할 수 있습니다.");
        return approved.getStudentId();
    }

    /** 회장이 거절했다: 신청을 지워 그 명부 자리로 다시 가입할 수 있게 한다. 지운 신청의 학번을 돌려준다. */
    public String reject(UUID id) {
        PendingSignup rejected = transactionTemplate.execute(status -> {
            PendingSignup pending = awaitingApprovalForUpdate(id);
            pendingSignupRepository.delete(pending);
            return pending;
        });
        emailVerificationSender.sendExternalInvite(rejected.getEmail(), "[COM's] 가입 신청을 받지 않았습니다",
                rejected.getName() + "님, 운영진이 명부와 가입 정보를 맞춰 보았지만 본인임을 확인하지 못해 "
                        + "이번 가입 신청을 받지 않았습니다.\n\n본인이 맞다면 운영진에게 연락해 주세요.");
        return rejected.getStudentId();
    }

    /** 로그인: 아직 계정이 없고 확인을 기다리는 신청이면 그 신청의 비밀번호 해시. */
    @Transactional(readOnly = true)
    public Optional<String> awaitingApprovalPasswordHash(String identifier) {
        if (identifier == null || identifier.isBlank()) {
            return Optional.empty();
        }
        return pendingSignupRepository.findAwaitingApprovalPasswordHashes(identifier, now())
                .stream().findFirst();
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
        member.setRole(pending.getInitialRole());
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
                              String code, String signupType) {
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
        LocalDateTime now = now();
        if (pending.getCreatedAt() == null) {
            pending.setCreatedAt(now);
        }
        pending.setExpiresAt(now.plusHours(24));
    }

    private void requireEmailAvailableForStart(String email, String studentId) {
        requireMemberEmailAvailable(email);
        Long otherPending = entityManager.createQuery("""
                        select count(pending) from PendingSignup pending
                        where lower(pending.email) = lower(:email) and pending.studentId <> :studentId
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
                          and pending.studentId <> :studentId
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

    private ResponseStatusException invalidCode() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "이메일 인증코드가 올바르지 않습니다.");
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
        String key = clientIp == null || clientIp.isBlank() ? "unknown" : clientIp;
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

    private record PendingSend(UUID id, String verificationCodeHash, String email, String code, String studentId, String name) {}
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
