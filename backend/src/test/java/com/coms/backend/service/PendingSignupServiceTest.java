package com.coms.backend.service;

import com.coms.backend.domain.EligibleMember;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Notification;
import com.coms.backend.domain.PendingSignup;
import com.coms.backend.dto.SignupStartResponse;
import com.coms.backend.dto.SignupRequest;
import com.coms.backend.repository.AuditLogRepository;
import com.coms.backend.repository.BannedStudentRepository;
import com.coms.backend.repository.EligibleMemberRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NotificationRepository;
import com.coms.backend.repository.PendingSignupRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Year;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:pending-signup-service-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "mail.enabled=false",
        "mail.log-verification-codes=true"
})
class PendingSignupServiceTest {

    private static final java.util.concurrent.atomic.AtomicInteger NEXT_CLIENT = new java.util.concurrent.atomic.AtomicInteger();

    // The service is shared across tests and limits confirm calls per client, so each test confirms
    // from its own address.
    private final String clientIp = "203.0.113." + NEXT_CLIENT.incrementAndGet() % 250;

    // The attempt token the last successful start returned, as the browser that started it keeps it.
    private String token;

    @Autowired
    private PendingSignupService service;

    @Autowired
    private MemberRepository memberRepository;

    @Autowired
    private PendingSignupRepository pendingRepository;

    @Autowired
    private EligibleMemberService eligibleMemberService;

    @Autowired
    private EligibleMemberRepository eligibleMemberRepository;

    @Autowired
    private BannedStudentService bannedStudentService;

    @Autowired
    private BannedStudentRepository bannedStudentRepository;

    @Autowired
    private AuditLogRepository auditLogRepository;

    @Autowired
    private NotificationRepository notificationRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private AuditLogService auditLogService;

    @Autowired
    private PendingSignupCleanup cleanup;

    @Autowired
    private NotificationService notificationService;

    @Autowired
    private PlatformTransactionManager transactionManager;

    @Autowired
    private TransactionTemplate transactionTemplate;

    @Autowired
    private Clock clock;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @PersistenceContext
    private EntityManager entityManager;

    @MockitoBean
    private EmailVerificationSender emailVerificationSender;

    @BeforeEach
    void setUp() {
        reset(emailVerificationSender);
        auditLogRepository.deleteAll();
        pendingRepository.deleteAll();
        memberRepository.deleteAll();
        bannedStudentRepository.deleteAll();
        eligibleMemberRepository.deleteAll();
    }

    @Test
    @DisplayName("signup start creates only pending data and confirm creates exactly one verified member")
    void startDoesNotCreateMemberAndConfirmCreatesExactlyOneVerifiedMember() {
        saveEligibleWithEmail("2026123456", "new@example.com");

        SignupStartResponse started = start(currentStudentRequest("2026123456", "new@example.com"), "198.51.100.8");

        assertThat(started.attemptToken()).hasSizeGreaterThanOrEqualTo(22);
        assertThat(started.studentId()).isEqualTo("2026123456");
        assertThat(memberRepository.findByStudentId(started.studentId())).isEmpty();
        PendingSignup pending = pendingRepository.findByStudentId(started.studentId()).orElseThrow();
        // Only a hash of the attempt token is stored.
        assertThat(pending.getAttemptTokenHash()).hasSize(64).isNotEqualTo(started.attemptToken());
        assertThat(passwordEncoder.matches("Password1!", pending.getPasswordHash())).isTrue();

        assertThat(service.confirm(started.studentId(), sentCode(), token, clientIp)).isTrue();

        Member member = memberRepository.findByStudentId(started.studentId()).orElseThrow();
        assertThat(member.isEmailVerified()).isTrue();
        assertThat(passwordEncoder.matches("Password1!", member.getPassword())).isTrue();
        assertThat(member.getEmailVerificationCodeHash()).isNull();
        assertThat(pendingRepository.findByStudentId(started.studentId())).isEmpty();
        assertThat(auditLogRepository.findAll())
                .anySatisfy(log -> assertThat(log.getAction()).isEqualTo("SIGNUP_EMAIL_VERIFIED_MEMBER_CREATE"));
    }

    @Test
    @DisplayName("signup phone need not match the roster phone for a current student")
    void currentStudentSignupSucceedsWithPhoneDifferentFromRoster() {
        saveEligible("2026123459", "홍길동", "60", "01011111111", Member.Role.USER);

        SignupStartResponse started = start(
                currentStudentRequest("2026123459", "phone-b@example.com", "홍길동", "01022223333"), "198.51.100.20");

        assertThat(started.studentId()).isEqualTo("2026123459");
    }

    @Test
    @DisplayName("graduate signup by 기수 matches the stored 기수, not the admission-year formula")
    void graduateSignupByGenerationUsesStoredGeneration() {
        eligibleMemberService.addGraduateSingle("박늦깎", "05", "40", "01011112222");

        SignupStartResponse started = start(graduateRequest("박늦깎", "GENERATION", "40", "grad-ok@example.com", "01099998888"),
                "198.51.100.21");
        assertThat(started.studentId()).isNotBlank();

        assertThatThrownBy(() -> start(
                graduateRequest("박늦깎", "GENERATION", "39", "grad-bad@example.com", "01099998888"), "198.51.100.22"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
    }

    @Test
    @DisplayName("concurrent confirmation creates only one member for one pending signup")
    void concurrentConfirmationCreatesOneMember() throws Exception {
        saveEligibleWithEmail("2026123457", "race@example.com");
        start(currentStudentRequest("2026123457", "race@example.com"), "198.51.100.9");
        String code = sentCode();

        try (var executor = Executors.newFixedThreadPool(2)) {
            Callable<Boolean> confirm = () -> {
                try {
                    return service.confirm("2026123457", code, token, clientIp);
                } catch (ResponseStatusException ex) {
                    return false;
                }
            };
            List<Future<Boolean>> results = executor.invokeAll(List.of(confirm, confirm));

            assertThat(results.stream().filter(this::completedSuccessfully).count()).isEqualTo(1);
        }
        assertThat(memberRepository.findAll().stream()
                .filter(member -> "2026123457".equals(member.getStudentId()))
                .count()).isEqualTo(1);
    }

    @Test
    @DisplayName("five wrong signup codes use up the code but keep the signup; a code resent after the lock still works")
    void wrongCodeFiveTimesClearsPendingVerificationCode() {
        saveEligibleWithEmail("2026123458", "wrong-code@example.com");
        start(currentStudentRequest("2026123458", "wrong-code@example.com"), "198.51.100.10");
        String correctCode = sentCode();

        for (int i = 0; i < 5; i++) {
            assertThatThrownBy(() -> service.confirm("2026123458", "000000", token, clientIp))
                    .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                            assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
        }
        assertThatThrownBy(() -> service.confirm("2026123458", correctCode, token, clientIp))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
        assertThat(memberRepository.existsByStudentId("2026123458")).isFalse();
        // Anyone who knows the 학번 can send wrong codes; that must not throw the signup away.
        assertThat(pendingRepository.findByStudentId("2026123458")).isPresent();

        // A resend straight away mails nothing: the code is locked for a while, and this browser is
        // told so with the minutes left. Without the token the answer stays silent.
        assertThatThrownBy(() -> service.resend("2026123458", token, "198.51.100.10"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                    assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
                    assertThat(ex.getReason()).isEqualTo(PendingSignupService.CODE_LOCKED_MESSAGE + " 15분 뒤 다시 시도해 주세요.");
                });
        assertThat(service.resend("2026123458", null, "198.51.100.10")).isFalse();
        verify(emailVerificationSender, org.mockito.Mockito.times(1)).sendVerificationCode(anyString(), anyString());

        PendingSignup locked = pendingRepository.findByStudentId("2026123458").orElseThrow();
        assertThat(locked.getCodeLockedUntil()).isAfter(LocalDateTime.now(clock).plusMinutes(14));
        locked.setCodeLockedUntil(LocalDateTime.now(clock).minusSeconds(1));
        pendingRepository.save(locked);
        service.resend("2026123458", token, "198.51.100.10");
        assertThat(service.confirm("2026123458", sentCode(), token, clientIp)).isTrue();
        assertThat(memberRepository.existsByStudentId("2026123458")).isTrue();
    }

    @Test
    @DisplayName("the five-try cap cannot be reset by asking for new codes, and one signup gets five codes in all")
    void codeAttemptCapCannotBeBypassedByNewCodes() {
        saveEligibleWithEmail("2026123495", "cap@example.com");
        SignupRequest form = currentStudentRequest("2026123495", "cap@example.com");
        start(form, "198.51.100.95");
        for (int i = 0; i < 5; i++) {
            assertThatThrownBy(() -> service.confirm("2026123495", "000000", token, clientIp))
                    .isInstanceOf(ResponseStatusException.class);
        }

        // Neither "코드 재전송" nor resubmitting the form mails a new code during the lock; both say why.
        assertThatThrownBy(() -> service.resend("2026123495", token, "198.51.100.95"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getReason()).startsWith(PendingSignupService.CODE_LOCKED_MESSAGE));
        assertThatThrownBy(() -> start(withToken(form, token), "198.51.100.95"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                    assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
                    assertThat(ex.getReason()).startsWith(PendingSignupService.CODE_LOCKED_MESSAGE).endsWith("분 뒤 다시 시도해 주세요.");
                });
        verify(emailVerificationSender, org.mockito.Mockito.times(1)).sendVerificationCode(anyString(), anyString());

        // After the lock, codes two to five can be had; a sixth cannot, by either route.
        PendingSignup pending = pendingRepository.findByStudentId("2026123495").orElseThrow();
        pending.setCodeLockedUntil(LocalDateTime.now(clock).minusSeconds(1));
        pendingRepository.save(pending);
        for (int i = 0; i < 4; i++) {
            start(withToken(form, token), "198.51.100.95");
        }
        verify(emailVerificationSender, org.mockito.Mockito.times(5)).sendVerificationCode(anyString(), anyString());
        assertThatThrownBy(() -> start(withToken(form, token), "198.51.100.95"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getReason()).isEqualTo(PendingSignupService.CODES_USED_UP_MESSAGE));
        PendingSignup usedUp = pendingRepository.findByStudentId("2026123495").orElseThrow();
        usedUp.setCodeExpiresAt(LocalDateTime.now().minusMinutes(1));
        pendingRepository.save(usedUp);
        assertThatThrownBy(() -> service.resend("2026123495", token, "198.51.100.95"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getReason()).isEqualTo(PendingSignupService.CODES_USED_UP_MESSAGE));
        assertThat(service.resend("2026123495", null, "198.51.100.95")).isFalse();
        verify(emailVerificationSender, org.mockito.Mockito.times(5)).sendVerificationCode(anyString(), anyString());

        // Once it expires it can be started again from scratch.
        usedUp = pendingRepository.findByStudentId("2026123495").orElseThrow();
        usedUp.setExpiresAt(LocalDateTime.now().minusSeconds(1));
        pendingRepository.save(usedUp);
        start(form, "198.51.100.95");
        assertThat(pendingRepository.findByStudentId("2026123495").orElseThrow().getCodesSent()).isEqualTo(1);
    }

    @Test
    @DisplayName("codes posted without this browser's attempt token never touch the signup, and confirms are capped per client")
    void codesWithoutTheAttemptTokenNeverTouchTheOwnersCode() {
        saveEligibleWithEmail("2026123496", "limit@example.com");
        start(currentStudentRequest("2026123496", "limit@example.com"), "198.51.100.96");
        String ownersCode = sentCode();
        // Someone who knows the 학번 posts wrong codes, and even the right one, without the token.
        for (int i = 0; i < 12; i++) {
            String guess = i == 0 ? ownersCode : String.format("%06d", i);
            String forgedToken = i % 2 == 0 ? null : "forged-" + i;
            String address = "198.51.100." + (110 + i);
            assertThatThrownBy(() -> service.confirm("2026123496", guess, forgedToken, address))
                    .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.GONE);
                        assertThat(ex.getReason()).isEqualTo(PendingSignupService.ATTEMPT_INVALID_MESSAGE);
                    });
        }
        PendingSignup untouched = pendingRepository.findByStudentId("2026123496").orElseThrow();
        assertThat(untouched.getVerificationAttempts()).isZero();
        assertThat(untouched.getCodeLockedUntil()).isNull();
        assertThat(service.confirm("2026123496", ownersCode, token, clientIp)).isTrue();

        // One client gets thirty confirm calls per ten minutes, with or without a token.
        for (int i = 0; i < 30; i++) {
            String studentId = "20261240" + String.format("%02d", i);
            assertThatThrownBy(() -> service.confirm(studentId, "000000", null, "198.51.100.5"))
                    .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                            assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.GONE));
        }
        assertThatThrownBy(() -> service.confirm("2026124099", "000000", null, "198.51.100.5"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    @Test
    @DisplayName("resend without this browser's attempt token mails nothing and uses up nothing")
    void resendWithoutTheAttemptTokenSendsNothing() {
        saveEligibleWithEmail("2026123492", "resend92@example.com");
        start(currentStudentRequest("2026123492", "resend92@example.com"), "198.51.100.120");
        PendingSignup pending = pendingRepository.findByStudentId("2026123492").orElseThrow();
        pending.setCodeExpiresAt(LocalDateTime.now().plusMinutes(8));
        pendingRepository.save(pending);

        assertThat(service.resend("2026123492", null, "198.51.100.121")).isFalse();
        assertThat(service.resend("2026123492", "forged-token", "198.51.100.121")).isFalse();
        verify(emailVerificationSender, org.mockito.Mockito.times(1)).sendVerificationCode(anyString(), anyString());
        assertThat(pendingRepository.findByStudentId("2026123492").orElseThrow().getCodesSent()).isEqualTo(1);

        service.resend("2026123492", token, "198.51.100.120");
        verify(emailVerificationSender, org.mockito.Mockito.times(2)).sendVerificationCode(anyString(), anyString());
    }

    @Test
    @DisplayName("signup mail requests from one IPv6 /64 share one limit, whichever address inside it they use")
    void signupEmailRequestsCountIpv6ClientsPerSlash64() {
        for (int i = 1; i <= 20; i++) {
            assertThat(service.resend("2026124199", null, "2001:db8:5e1d:1::" + Integer.toHexString(i))).isFalse();
        }
        assertThatThrownBy(() -> service.resend("2026124199", null, "2001:db8:5e1d:1:ffff::1"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        // Another /64 is unaffected.
        assertThat(service.resend("2026124199", null, "2001:db8:5e1d:2::1")).isFalse();
    }

    @Test
    @DisplayName("problem A: replacing the owner's signup through the roster email cannot hand the account to the replacer")
    void rosterEmailReplacementCannotHandTheAccountToTheReplacer() {
        saveEligibleWithEmail("2026123491", "owner91@example.com");
        SignupRequest owner = withPassword(currentStudentRequest("2026123491", "owner91@example.com"), "Owner1234!");
        start(owner, "198.51.100.101");
        String ownerToken = token;

        // While the owner is mid-way, someone who knows the roster email submits with their own password.
        start(withPassword(currentStudentRequest("2026123491", "owner91@example.com"), "Attack123!"), "198.51.100.102");
        String attackerToken = token;
        // The new code reaches only the owner's inbox; the owner types it into their own form.
        String codeInOwnersInbox = sentCode();
        assertThatThrownBy(() -> service.confirm("2026123491", codeInOwnersInbox, ownerToken, clientIp))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                    assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.GONE);
                    assertThat(ex.getReason()).isEqualTo(PendingSignupService.ATTEMPT_INVALID_MESSAGE);
                });
        assertThat(memberRepository.existsByStudentId("2026123491")).isFalse();

        // The owner starts again from the same form, which replaces the attacker's signup in turn.
        start(withToken(owner, ownerToken), "198.51.100.101");
        String ownerNewToken = token;
        assertThatThrownBy(() -> service.confirm("2026123491", sentCode(), attackerToken, clientIp))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getReason()).isEqualTo(PendingSignupService.ATTEMPT_INVALID_MESSAGE));
        assertThat(service.confirm("2026123491", sentCode(), ownerNewToken, clientIp)).isTrue();

        Member member = memberRepository.findByStudentId("2026123491").orElseThrow();
        assertThat(passwordEncoder.matches("Owner1234!", member.getPassword())).isTrue();
        assertThat(passwordEncoder.matches("Attack123!", member.getPassword())).isFalse();
    }

    @Test
    @DisplayName("an address that is not a roster email gets at most five codes a day, start and resend together, whatever its case")
    void addressOffTheRosterGetsAtMostFiveCodesADay() {
        saveEligible("2026123479", "홍길동", "60", "01012345678", Member.Role.USER);
        SignupRequest form = currentStudentRequest("2026123479", "Flood@Example.com");
        start(form, "198.51.100.140");
        for (int i = 0; i < 3; i++) {
            start(withToken(form, token), "198.51.100.140");
        }
        PendingSignup pending = pendingRepository.findByStudentId("2026123479").orElseThrow();
        pending.setCodeExpiresAt(LocalDateTime.now().plusMinutes(8));
        pendingRepository.save(pending);
        service.resend("2026123479", token, "198.51.100.140");
        verify(emailVerificationSender, org.mockito.Mockito.times(5)).sendVerificationCode(anyString(), anyString());

        // Another roster row without an email, the same inbox written another way: nothing is mailed or kept.
        pending = pendingRepository.findByStudentId("2026123479").orElseThrow();
        pending.setExpiresAt(LocalDateTime.now().minusSeconds(1));
        pendingRepository.save(pending);
        saveEligible("2026123478", "홍길동", "60", "01012345678", Member.Role.USER);
        assertThatThrownBy(() -> start(currentStudentRequest("2026123478", "flood@example.COM"), "198.51.100.141"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                    assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
                    assertThat(ex.getReason()).isEqualTo(PendingSignupService.INBOX_FULL_MESSAGE);
                });
        verify(emailVerificationSender, org.mockito.Mockito.times(5)).sendVerificationCode(anyString(), anyString());
        assertThat(pendingRepository.findByStudentId("2026123478")).isEmpty();
    }

    @Test
    @DisplayName("approval takes the role the roster row has then, and two approvals for one roster row give one member and a 404")
    void approvalReadsTheRosterRowAndConcurrentApprovalsGiveOneMember() throws Exception {
        EligibleMember row = saveEligible("2026123477", "홍길동", "60", "01012345678", Member.Role.ASSOCIATE);
        for (String email : List.of("first77@example.com", "second77@example.com")) {
            start(currentStudentRequest("2026123477", email), "198.51.100.142");
            assertThat(service.confirm("2026123477", sentCode(), token, clientIp)).isFalse();
        }
        // The 회장 changes the row while the two wait.
        row.setInitialRole(Member.Role.USER);
        eligibleMemberRepository.save(row);
        List<java.util.UUID> waiting = pendingRepository.findAll().stream().map(PendingSignup::getId).toList();
        assertThat(waiting).hasSize(2);

        try (var executor = Executors.newFixedThreadPool(2)) {
            List<Future<Boolean>> results = executor.invokeAll(waiting.stream()
                    .map(id -> (Callable<Boolean>) () -> {
                        try {
                            service.approve(id);
                            return true;
                        } catch (ResponseStatusException ex) {
                            assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
                            return false;
                        }
                    })
                    .toList());
            assertThat(results.stream().filter(this::completedSuccessfully).count()).isEqualTo(1);
            for (Future<Boolean> result : results) {
                result.get(); // an unexpected exception (a deadlock, a 500) fails here
            }
        }
        assertThat(memberRepository.findByStudentId("2026123477").orElseThrow().getRole()).isEqualTo(Member.Role.USER);
        assertThat(pendingRepository.findAll()).isEmpty();
    }

    @Test
    @DisplayName("a roster row's own inbox gets at most ten codes a day, however the signups are restarted")
    void rosterInboxGetsAtMostTenCodesADay() {
        saveEligibleWithEmail("2026123493", "inbox93@example.com");
        SignupRequest form = currentStudentRequest("2026123493", "inbox93@example.com");
        for (int round = 0; round < 2; round++) {
            start(form, "198.51.100.130");
            for (int i = 0; i < 4; i++) {
                start(withToken(form, token), "198.51.100.130");
            }
            PendingSignup pending = pendingRepository.findByStudentId("2026123493").orElseThrow();
            pending.setExpiresAt(LocalDateTime.now().minusSeconds(1));
            pendingRepository.save(pending);
        }
        verify(emailVerificationSender, org.mockito.Mockito.times(10)).sendVerificationCode(anyString(), anyString());
        assertThatThrownBy(() -> start(form, "198.51.100.130"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getReason()).isEqualTo(PendingSignupService.INBOX_FULL_MESSAGE));
    }

    @Test
    @DisplayName("a resubmitted squat keeps its first expiry, and a signup to the roster email replaces it without resetting its limits")
    void squatKeepsItsExpiryAndRosterEmailReplacesIt() {
        saveEligibleWithEmail("2026123497", "real@example.com");
        // Someone who knows the 학번 and the roster email signs up first with their own password.
        SignupRequest squat = withPassword(currentStudentRequest("2026123497", "real@example.com"), "Squat1234!");
        start(squat, "198.51.100.97");
        String squatToken = token;
        PendingSignup first = pendingRepository.findByStudentId("2026123497").orElseThrow();
        assertThat(first.getExpiresAt()).isBefore(LocalDateTime.now(clock).plus(PendingSignupService.SIGNUP_LIFETIME).plusMinutes(1));

        // Fifty minutes later they resubmit to keep it alive: the expiry does not move.
        LocalDateTime firstExpiry = LocalDateTime.now(clock).plusMinutes(10).withNano(0);
        first.setExpiresAt(firstExpiry);
        pendingRepository.save(first);
        start(withToken(squat, squatToken), "198.51.100.97");
        assertThat(pendingRepository.findByStudentId("2026123497").orElseThrow().getExpiresAt()).isEqualTo(firstExpiry);

        // The real member submits with their own password: the code goes to the roster inbox,
        // which only they read, so the new signup replaces the squat.
        reset(emailVerificationSender);
        SignupRequest real = withPassword(currentStudentRequest("2026123497", "real@example.com"), "Real12345!");
        start(real, "198.51.100.98");
        PendingSignup replaced = pendingRepository.findByStudentId("2026123497").orElseThrow();
        assertThat(passwordEncoder.matches("Real12345!", replaced.getPasswordHash())).isTrue();
        assertThat(replaced.getExpiresAt()).isEqualTo(firstExpiry);
        assertThat(replaced.getCodesSent()).isEqualTo(3);
        verify(emailVerificationSender).sendVerificationCode(org.mockito.ArgumentMatchers.eq("real@example.com"), anyString());
        assertThatThrownBy(() -> service.confirm("2026123497", sentCode(), squatToken, clientIp))
                .isInstanceOf(ResponseStatusException.class);
        assertThat(service.confirm("2026123497", sentCode(), token, clientIp)).isTrue();
        assertThat(passwordEncoder.matches("Real12345!",
                memberRepository.findByStudentId("2026123497").orElseThrow().getPassword())).isTrue();
    }

    @Test
    @DisplayName("without a roster email a squat cannot be replaced, but an officer can clear it")
    void officerClearsSquatOnRosterRowWithoutEmail() {
        saveEligible("2026123498", "홍길동", "60", "01012345678", Member.Role.USER);
        SignupRequest squat = withPassword(currentStudentRequest("2026123498", "squat@example.com"), "Squat1234!");
        start(squat, "198.51.100.99");
        SignupRequest real = withPassword(currentStudentRequest("2026123498", "real98@example.com"), "Real12345!");
        assertThatThrownBy(() -> start(real, "198.51.100.100"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.CONFLICT));

        reset(emailVerificationSender);
        assertThat(service.listLive()).singleElement().satisfies(row -> {
            assertThat(row.awaitingApproval()).isFalse();
            assertThat(row.email()).isEqualTo("squat@example.com");
            assertThat(service.reject(row.id())).isEqualTo("2026123498");
        });
        // Its email was never verified, so clearing it mails nobody.
        verify(emailVerificationSender, org.mockito.Mockito.never()).sendExternalInvite(anyString(), anyString(), anyString());

        start(real, "198.51.100.100");
        assertThat(pendingRepository.findByStudentId("2026123498").orElseThrow().getEmail()).isEqualTo("real98@example.com");
    }

    @Test
    @DisplayName("an expired code cannot create a member and does not delete the signup")
    void expiredCodeCannotCreateMember() {
        saveEligible("2026123459", "홍길동", "60", "01012345678", Member.Role.USER);
        start(currentStudentRequest("2026123459", "expired@example.com"), "198.51.100.11");
        String code = sentCode();
        PendingSignup pending = pendingRepository.findByStudentId("2026123459").orElseThrow();
        pending.setCodeExpiresAt(LocalDateTime.now().minusSeconds(1));
        pendingRepository.save(pending);

        assertThatThrownBy(() -> service.confirm("2026123459", code, token, clientIp))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));

        assertThat(memberRepository.existsByStudentId("2026123459")).isFalse();
        assertThat(pendingRepository.findByStudentId("2026123459")).isPresent();
    }

    @Test
    @DisplayName("a live signup is edited only by the browser that started it, not by knowing its password")
    void liveSignupCannotBeOverwrittenWithoutItsAttemptToken() {
        saveEligible("2026123490", "홍길동", "60", "01012345678", Member.Role.USER);
        start(currentStudentRequest("2026123490", "owner@example.com"), "198.51.100.90");
        String ownerToken = token;
        PendingSignup original = pendingRepository.findByStudentId("2026123490").orElseThrow();

        SignupRequest intruder = withPassword(currentStudentRequest("2026123490", "intruder@example.com"), "Other1234!");
        assertThatThrownBy(() -> start(intruder, "198.51.100.91"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                    assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
                    assertThat(ex.getReason()).isEqualTo(PendingSignupService.SIGNUP_IN_PROGRESS_MESSAGE);
                });
        PendingSignup kept = pendingRepository.findByStudentId("2026123490").orElseThrow();
        assertThat(kept.getEmail()).isEqualTo("owner@example.com");
        assertThat(kept.getPasswordHash()).isEqualTo(original.getPasswordHash());

        // The password alone is not enough any more; the owner's browser holds the token.
        assertThatThrownBy(() -> start(currentStudentRequest("2026123490", "owner-fixed@example.com"), "198.51.100.92"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.CONFLICT));
        start(withToken(currentStudentRequest("2026123490", "owner-fixed@example.com"), ownerToken), "198.51.100.92");
        assertThat(pendingRepository.findByStudentId("2026123490").orElseThrow().getEmail())
                .isEqualTo("owner-fixed@example.com");

        // Once the signup has expired, the 학번 is free again for anyone on the roster.
        PendingSignup expiring = pendingRepository.findByStudentId("2026123490").orElseThrow();
        expiring.setExpiresAt(LocalDateTime.now().minusMinutes(1));
        pendingRepository.saveAndFlush(expiring);
        start(intruder, "198.51.100.93");
        assertThat(pendingRepository.findByStudentId("2026123490").orElseThrow().getEmail())
                .isEqualTo("intruder@example.com");
    }

    @Test
    @DisplayName("resend replaces the pending verification code instead of using an unverified member")
    void resendReplacesPendingVerificationCode() {
        saveEligibleWithEmail("2026123460", "resend@example.com");
        start(currentStudentRequest("2026123460", "resend@example.com"), "198.51.100.12");
        String oldCode = sentCode();
        PendingSignup oldPending = pendingRepository.findByStudentId("2026123460").orElseThrow();
        oldPending.setCodeExpiresAt(LocalDateTime.now().plusMinutes(8));
        pendingRepository.save(oldPending);

        assertThat(service.resend("2026123460", token, "198.51.100.12")).isFalse();
        String newCode = sentCode();

        assertThatThrownBy(() -> service.confirm("2026123460", oldCode, token, clientIp))
                .isInstanceOf(ResponseStatusException.class);
        assertThat(service.confirm("2026123460", newCode, token, clientIp)).isTrue();
        assertThat(memberRepository.findByStudentId("2026123460")).isPresent();
    }

    @Test
    @DisplayName("resend sends SMTP after commit and failed cleanup cannot remove a newer pending version")
    void resendSendsAfterCommitAndFailureCleanupCannotTouchNewerVersion() {
        saveEligible("2026123472", "홍길동", "60", "01012345678", Member.Role.USER);
        start(currentStudentRequest("2026123472", "resend-failure@example.com"), "198.51.100.22");
        PendingSignup pending = pendingRepository.findByStudentId("2026123472").orElseThrow();
        pending.setCodeExpiresAt(LocalDateTime.now().plusMinutes(8));
        pendingRepository.save(pending);
        reset(emailVerificationSender);

        doAnswer(invocation -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            transactionTemplate.executeWithoutResult(status -> {
                PendingSignup newer = pendingRepository.findByStudentIdForUpdate("2026123472").orElseThrow();
                newer.setVerificationCodeHash(passwordEncoder.encode("999999"));
                newer.setCodeExpiresAt(LocalDateTime.now().plusMinutes(9));
                pendingRepository.saveAndFlush(newer);
            });
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "이메일 발송에 실패했습니다.");
        }).when(emailVerificationSender).sendVerificationCode(anyString(), anyString());

        assertThatThrownBy(() -> service.resend("2026123472", token, "198.51.100.22"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE));

        PendingSignup preserved = pendingRepository.findByStudentId("2026123472").orElseThrow();
        assertThat(passwordEncoder.matches("999999", preserved.getVerificationCodeHash())).isTrue();
    }

    @Test
    @DisplayName("confirm rechecks bans and duplicate email before member creation")
    void confirmRechecksBansAndDuplicateEmail() {
        saveEligible("2026123461", "홍길동", "60", "01012345678", Member.Role.USER);
        start(currentStudentRequest("2026123461", "recheck@example.com"), "198.51.100.13");
        String bannedCode = sentCode();
        bannedStudentService.ban("2026123461", "6H");

        assertThatThrownBy(() -> service.confirm("2026123461", bannedCode, token, clientIp))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(memberRepository.existsByStudentId("2026123461")).isFalse();

        bannedStudentRepository.deleteAll();
        saveEligible("2026123462", "홍길동", "60", "01012345678", Member.Role.USER);
        start(currentStudentRequest("2026123462", "duplicate-confirm@example.com"), "198.51.100.14");
        String duplicateCode = sentCode();
        saveMember("2026999999", "duplicate-confirm@example.com");

        assertThatThrownBy(() -> service.confirm("2026123462", duplicateCode, token, clientIp))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.CONFLICT));
        assertThat(memberRepository.existsByStudentId("2026123462")).isFalse();
    }

    @Test
    @DisplayName("start rejects emails already used by members or other pending rows")
    void startRejectsDuplicateEmailAcrossMembersAndPendingRows() {
        saveMember("2026000001", "taken@example.com");
        saveEligible("2026123463", "홍길동", "60", "01012345678", Member.Role.USER);
        assertThatThrownBy(() -> start(currentStudentRequest("2026123463", "TAKEN@example.com"), "198.51.100.15"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.CONFLICT));

        saveEligible("2026123464", "김철수", "60", "01012345679", Member.Role.USER);
        start(currentStudentRequest("2026123464", "pending@example.com", "김철수", "01012345679"), "198.51.100.16");
        saveEligible("2026123465", "이영희", "60", "01012345670", Member.Role.USER);

        assertThatThrownBy(() -> start(currentStudentRequest("2026123465", "PENDING@example.com", "이영희", "01012345670"), "198.51.100.17"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.CONFLICT));
    }

    @Test
    @DisplayName("start deletes an expired conflicting pending email so another student can reuse it")
    void startDeletesExpiredConflictingPendingEmailBeforeDuplicateValidation() {
        saveEligible("2026123473", "김철수", "60", "01012345679", Member.Role.USER);
        start(currentStudentRequest("2026123473", "reuse@example.com", "김철수", "01012345679"), "198.51.100.23");
        PendingSignup expired = pendingRepository.findByStudentId("2026123473").orElseThrow();
        expired.setExpiresAt(LocalDateTime.now().minusMinutes(1));
        pendingRepository.saveAndFlush(expired);

        saveEligible("2026123474", "이영희", "60", "01012345670", Member.Role.USER);
        SignupStartResponse started = start(currentStudentRequest("2026123474", "REUSE@example.com", "이영희", "01012345670"), "198.51.100.24");

        assertThat(started.studentId()).isEqualTo("2026123474");
        assertThat(pendingRepository.findByStudentId("2026123473")).isEmpty();
        assertThat(pendingRepository.findByStudentId("2026123474")).isPresent();
        assertThat(pendingRepository.findAll().stream()
                .filter(pending -> "reuse@example.com".equalsIgnoreCase(pending.getEmail()))
                .count()).isEqualTo(1);
    }

    @Test
    @DisplayName("concurrent starts for the same pending email return one success and one conflict")
    void concurrentStartWithSameEmailRemainsDatabaseSafe() throws Exception {
        saveEligible("2026123475", "김철수", "60", "01012345679", Member.Role.USER);
        saveEligible("2026123476", "이영희", "60", "01012345670", Member.Role.USER);
        CountDownLatch commitBarrier = new CountDownLatch(2);
        PendingSignupService delayedCommitService = newService(commitDelayedPasswordEncoder(commitBarrier));

        try (var executor = Executors.newFixedThreadPool(2)) {
            Callable<StartOutcome> firstStart = () -> startReturningOutcome(
                    delayedCommitService, "2026123475", "same-race@example.com", "김철수", "01012345679");
            Callable<StartOutcome> secondStart = () -> startReturningOutcome(
                    delayedCommitService, "2026123476", "SAME-RACE@example.com", "이영희", "01012345670");
            List<Future<StartOutcome>> results = executor.invokeAll(List.of(firstStart, secondStart));

            assertThat(results.stream().map(this::completedStart).toList())
                    .containsExactlyInAnyOrder(StartOutcome.SUCCESS, StartOutcome.CONFLICT);
        }
        assertThat(pendingRepository.findAll().stream()
                .filter(pending -> "same-race@example.com".equalsIgnoreCase(pending.getEmail()))
                .count()).isEqualTo(1);
    }

    @Test
    @DisplayName("database email unique collisions return conflict across service instances")
    void startTranslatesDatabaseEmailUniqueCollisionToConflict() throws Exception {
        createCaseInsensitivePendingEmailIndex();
        try {
            saveEligible("2026123477", "김철수", "60", "01012345679", Member.Role.USER);
            saveEligible("2026123478", "이영희", "60", "01012345670", Member.Role.USER);
            CountDownLatch duplicateCheckBarrier = new CountDownLatch(2);
            PasswordEncoder coordinatedEncoder = duplicateCheckBarrierPasswordEncoder(duplicateCheckBarrier);
            PendingSignupService firstService = newService(coordinatedEncoder);
            PendingSignupService secondService = newService(coordinatedEncoder);

            try (var executor = Executors.newFixedThreadPool(2)) {
                Callable<StartOutcome> firstStart = () -> startReturningOutcome(
                        firstService, "2026123477", "db-race@example.com", "김철수", "01012345679");
                Callable<StartOutcome> secondStart = () -> startReturningOutcome(
                        secondService, "2026123478", "DB-RACE@example.com", "이영희", "01012345670");
                List<Future<StartOutcome>> results = executor.invokeAll(List.of(firstStart, secondStart));

                assertThat(results.stream().map(this::completedStart).toList())
                        .containsExactlyInAnyOrder(StartOutcome.SUCCESS, StartOutcome.CONFLICT);
            }
            assertThat(pendingRepository.findAll().stream()
                    .filter(pending -> "db-race@example.com".equalsIgnoreCase(pending.getEmail()))
                    .count()).isEqualTo(1);
        } finally {
            dropCaseInsensitivePendingEmailIndex();
        }
    }

    @Test
    @DisplayName("unrelated pending signup integrity failures are not translated to email conflicts")
    void startDoesNotMaskUnrelatedIntegrityFailures() {
        jdbcTemplate.execute("CREATE UNIQUE INDEX uq_pending_signups_phone_test ON pending_signups(phone)");
        try {
            saveEligible("2026123479", "김철수", "60", "01012345679", Member.Role.USER);
            start(currentStudentRequest(
                    "2026123479", "phone-one@example.com", "김철수", "01012345679"), "198.51.100.26");
            saveEligible("2026123480", "이영희", "60", "01012345679", Member.Role.USER);

            assertThatThrownBy(() -> start(currentStudentRequest(
                    "2026123480", "phone-two@example.com", "이영희", "01012345679"), "198.51.100.27"))
                    .isInstanceOf(DataIntegrityViolationException.class);
        } finally {
            jdbcTemplate.execute("DROP INDEX IF EXISTS uq_pending_signups_phone_test");
        }
    }

    @Test
    @DisplayName("SMTP failure deletes the exact pending signup created for that send")
    void smtpFailureCleansUpPendingSignup() {
        saveEligible("2026123466", "홍길동", "60", "01012345678", Member.Role.USER);
        doThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "이메일 발송에 실패했습니다."))
                .when(emailVerificationSender).sendVerificationCode(anyString(), anyString());

        assertThatThrownBy(() -> start(currentStudentRequest("2026123466", "smtp-failure@example.com"), "198.51.100.18"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE));

        assertThat(memberRepository.existsByStudentId("2026123466")).isFalse();
        assertThat(pendingRepository.findByStudentId("2026123466")).isEmpty();
    }

    @Test
    @DisplayName("daily retention deletes expired pending signups")
    void deleteExpiredRemovesRowsPastCutoff() {
        saveEligible("2026123467", "홍길동", "60", "01012345678", Member.Role.USER);
        start(currentStudentRequest("2026123467", "old@example.com"), "198.51.100.19");
        saveEligible("2026123468", "김철수", "60", "01012345679", Member.Role.USER);
        start(currentStudentRequest("2026123468", "fresh@example.com", "김철수", "01012345679"), "198.51.100.20");
        PendingSignup old = pendingRepository.findByStudentId("2026123467").orElseThrow();
        old.setExpiresAt(LocalDateTime.now().minusDays(1));
        pendingRepository.save(old);

        int deleted = service.deleteExpired(Instant.now());

        assertThat(deleted).isEqualTo(1);
        assertThat(pendingRepository.findByStudentId("2026123467")).isEmpty();
        assertThat(pendingRepository.findByStudentId("2026123468")).isPresent();
    }

    @Test
    @DisplayName("the daily purge keeps a signup waiting for the 회장 until its thirty days are up")
    void purgeKeepsWaitingSignupUntilItsThirtyDays() {
        saveEligible("2026123469", "홍길동", "60", "01012345678", Member.Role.USER);
        start(currentStudentRequest("2026123469", "waiting69@example.com"), "198.51.100.21");
        assertThat(service.confirm("2026123469", sentCode(), token, clientIp)).isFalse();

        // Two days on, well past the hour an unverified signup lives, it is still waiting.
        assertThat(service.deleteExpired(Instant.now().plus(java.time.Duration.ofDays(2)))).isZero();
        assertThat(pendingRepository.findByStudentId("2026123469")).isPresent();
        assertThat(service.deleteExpired(Instant.now().plus(java.time.Duration.ofDays(31)))).isEqualTo(1);
        assertThat(pendingRepository.findByStudentId("2026123469")).isEmpty();
    }

    private boolean completedSuccessfully(Future<Boolean> future) {
        try {
            return future.get();
        } catch (Exception ex) {
            return false;
        }
    }

    private StartOutcome completedStart(Future<StartOutcome> future) {
        try {
            return future.get();
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new AssertionError("Interrupted while waiting for concurrent signup start", ex);
        } catch (ExecutionException ex) {
            throw new AssertionError("Unexpected concurrent signup start failure", ex.getCause());
        }
    }

    private StartOutcome startReturningOutcome(PendingSignupService targetService,
                                               String studentId,
                                               String email,
                                               String name,
                                               String phone) {
        try {
            targetService.start(currentStudentRequest(studentId, email, name, phone), "198.51.100.25");
            return StartOutcome.SUCCESS;
        } catch (ResponseStatusException ex) {
            if (ex.getStatusCode().equals(HttpStatus.CONFLICT)) {
                return StartOutcome.CONFLICT;
            }
            throw ex;
        }
    }

    private PendingSignupService newService(PasswordEncoder encoder) {
        return new PendingSignupService(
                pendingRepository,
                memberRepository,
                eligibleMemberService,
                encoder,
                emailVerificationSender,
                bannedStudentService,
                bannedStudentRepository,
                auditLogService,
                cleanup,
                notificationService,
                transactionManager,
                entityManager,
                clock
        );
    }

    private PasswordEncoder commitDelayedPasswordEncoder(CountDownLatch commitBarrier) {
        return new PasswordEncoder() {
            @Override
            public String encode(CharSequence rawPassword) {
                String encoded = passwordEncoder.encode(rawPassword);
                if (TransactionSynchronizationManager.isActualTransactionActive()
                        && TransactionSynchronizationManager.getSynchronizations().stream()
                        .noneMatch(CommitBarrierSynchronization.class::isInstance)) {
                    TransactionSynchronizationManager.registerSynchronization(
                            new CommitBarrierSynchronization(commitBarrier));
                }
                return encoded;
            }

            @Override
            public boolean matches(CharSequence rawPassword, String encodedPassword) {
                return passwordEncoder.matches(rawPassword, encodedPassword);
            }

            @Override
            public boolean upgradeEncoding(String encodedPassword) {
                return passwordEncoder.upgradeEncoding(encodedPassword);
            }
        };
    }

    private PasswordEncoder duplicateCheckBarrierPasswordEncoder(CountDownLatch duplicateCheckBarrier) {
        Set<Long> coordinatedThreads = ConcurrentHashMap.newKeySet();
        return new PasswordEncoder() {
            @Override
            public String encode(CharSequence rawPassword) {
                if (TransactionSynchronizationManager.isActualTransactionActive()
                        && coordinatedThreads.add(Thread.currentThread().threadId())) {
                    duplicateCheckBarrier.countDown();
                    try {
                        if (!duplicateCheckBarrier.await(5, TimeUnit.SECONDS)) {
                            throw new IllegalStateException("Timed out coordinating concurrent duplicate checks");
                        }
                    } catch (InterruptedException ex) {
                        Thread.currentThread().interrupt();
                        throw new IllegalStateException("Interrupted while coordinating duplicate checks", ex);
                    }
                }
                return passwordEncoder.encode(rawPassword);
            }

            @Override
            public boolean matches(CharSequence rawPassword, String encodedPassword) {
                return passwordEncoder.matches(rawPassword, encodedPassword);
            }

            @Override
            public boolean upgradeEncoding(String encodedPassword) {
                return passwordEncoder.upgradeEncoding(encodedPassword);
            }
        };
    }

    private void createCaseInsensitivePendingEmailIndex() {
        jdbcTemplate.execute("""
                ALTER TABLE pending_signups
                ADD COLUMN email_ci VARCHAR(255) GENERATED ALWAYS AS (lower(email))
                """);
        jdbcTemplate.execute("""
                CREATE UNIQUE INDEX uq_pending_signups_email_ci
                ON pending_signups(email_ci)
                """);
    }

    private void dropCaseInsensitivePendingEmailIndex() {
        jdbcTemplate.execute("DROP INDEX IF EXISTS uq_pending_signups_email_ci");
        jdbcTemplate.execute("ALTER TABLE pending_signups DROP COLUMN IF EXISTS email_ci");
    }

    private enum StartOutcome {
        SUCCESS,
        CONFLICT
    }

    private static final class CommitBarrierSynchronization implements TransactionSynchronization {
        private final CountDownLatch commitBarrier;

        private CommitBarrierSynchronization(CountDownLatch commitBarrier) {
            this.commitBarrier = commitBarrier;
        }

        @Override
        public void beforeCommit(boolean readOnly) {
            commitBarrier.countDown();
            try {
                commitBarrier.await(1, TimeUnit.SECONDS);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException("Interrupted while coordinating transaction commits", ex);
            }
        }
    }

    private SignupStartResponse start(SignupRequest request, String clientIp) {
        SignupStartResponse started = service.start(request, clientIp);
        token = started.attemptToken();
        return started;
    }

    private SignupRequest withToken(SignupRequest request, String attemptToken) {
        return new SignupRequest(request.studentId(), request.name(), request.graduateVerificationType(),
                request.graduateVerificationValue(), request.email(), request.password(), request.department(),
                request.generation(), request.phone(), request.aspiration(), request.interests(), request.signupType(),
                attemptToken);
    }

    private String sentCode() {
        var captor = org.mockito.ArgumentCaptor.forClass(String.class);
        verify(emailVerificationSender, org.mockito.Mockito.atLeastOnce()).sendVerificationCode(anyString(), captor.capture());
        return captor.getAllValues().getLast();
    }

    @Test
    @DisplayName("signup takes the roster's generation and ignores the one in the request")
    void signupUsesRosterGenerationNotRequestGeneration() {
        // 명부에는 60기로 올라가 있는데 가입 요청은 학번 연도에서 뽑은 58기를 들고 온다.
        EligibleMember eligible = saveEligible("2024707153", "홍길동", "60", "01012345678", Member.Role.USER);
        eligible.setEmail("gen@example.com");
        eligibleMemberRepository.save(eligible);

        SignupStartResponse started = start(
                currentStudentRequest("2024707153", "gen@example.com", "홍길동", "01012345678", "58"),
                "198.51.100.30");
        assertThat(service.confirm(started.studentId(), sentCode(), token, clientIp)).isTrue();

        assertThat(memberRepository.findByStudentId("2024707153").orElseThrow().getGeneration())
                .isEqualTo("60");
    }

    @Test
    @DisplayName("a roster row without a generation gets the signup year's generation")
    void signupFallsBackToCurrentGenerationWhenRosterHasNone() {
        EligibleMember eligible = saveEligible("2026123470", "홍길동", null, "01012345678", Member.Role.USER);
        eligible.setEmail("nogen@example.com");
        eligibleMemberRepository.save(eligible);

        SignupStartResponse started = start(
                currentStudentRequest("2026123470", "nogen@example.com", "홍길동", "01012345678", "58"),
                "198.51.100.31");
        assertThat(service.confirm(started.studentId(), sentCode(), token, clientIp)).isTrue();

        String expected = String.valueOf(Year.now(clock).getValue() - 1966);
        assertThat(eligibleMemberService.currentGeneration()).isEqualTo(expected);
        assertThat(memberRepository.findByStudentId("2026123470").orElseThrow().getGeneration())
                .isEqualTo(expected);
    }

    @Test
    @DisplayName("the approval mail links the channels page when the public address is configured")
    void approvalMailLinksTheChannelsPage() {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "publicBaseUrl", "https://club.example.test/");
        eligibleMemberService.addGraduateSingle("김졸업", null, "50", "01011112222", null, null, "2015123456", null);
        SignupStartResponse started = start(
                graduateRequest("김졸업", "GENERATION", "50", "grad-link@example.com", "01099998888"), "198.51.100.44");
        service.confirm(started.studentId(), sentCode(), token, clientIp);
        service.approve(pendingRepository.findByStudentId("2015123456").orElseThrow().getId());
        verify(emailVerificationSender).sendExternalInvite(org.mockito.ArgumentMatchers.eq("grad-link@example.com"), anyString(),
                org.mockito.ArgumentMatchers.endsWith("\nhttps://club.example.test/channels"));
    }

    @Test
    @DisplayName("graduate row with a real 학번 signs up by 기수 and by 학번+이름, account id is the 학번")
    void graduateWithStudentIdCanSignUpByGenerationAndByStudentId() {
        eligibleMemberService.addGraduateSingle("김졸업", null, "50", "01011112222", null, null, "2015123456", null);

        SignupStartResponse byGeneration = start(
                graduateRequest("김졸업", "GENERATION", "50", "grad-gen@example.com", "01099998888"), "198.51.100.41");
        assertThat(byGeneration.studentId()).isEqualTo("2015123456");
        // The roster row has no email, so the signup waits for the 회장 before the account exists.
        assertThat(service.confirm(byGeneration.studentId(), sentCode(), token, clientIp)).isFalse();
        assertThat(memberRepository.findByStudentId("2015123456")).isEmpty();
        service.approve(pendingRepository.findByStudentId("2015123456").orElseThrow().getId());
        // The approval mail points to the members-only page, never at a chat address.
        // No public base URL is configured here, so the mail has the sentence and no address.
        verify(emailVerificationSender).sendExternalInvite(org.mockito.ArgumentMatchers.eq("grad-gen@example.com"), anyString(),
                org.mockito.ArgumentMatchers.argThat(body -> body.contains("동아리 채널에서 카카오톡 방과 디스코드") && !body.contains("/channels")));
        Member member = memberRepository.findByStudentId("2015123456").orElseThrow();
        assertThat(member.getGeneration()).isEqualTo("50");

        memberRepository.deleteAll();
        pendingRepository.deleteAll();
        SignupStartResponse byYear = start(
                graduateRequest("김졸업", "YEAR", "15", "grad-year@example.com", "01099998888"), "198.51.100.42");
        assertThat(byYear.studentId()).isEqualTo("2015123456");

        memberRepository.deleteAll();
        pendingRepository.deleteAll();
        SignupStartResponse byStudentId = start(
                new SignupRequest("2015123456", "김졸업", null, null, "grad-id@example.com", "Password1!", "컴퓨터공학과",
                        null, "01099998888", null, null, "GRADUATE"), "198.51.100.43");
        assertThat(byStudentId.studentId()).isEqualTo("2015123456");
    }

    @Test
    @DisplayName("a roster row with an email only accepts that email, ignoring case and spaces")
    void rosterEmailMustMatchSignupEmail() {
        EligibleMember eligible = saveEligible("2026123480", "홍길동", "60", "01012345678", Member.Role.USER);
        eligible.setEmail("hong@example.com");
        eligibleMemberRepository.save(eligible);

        assertThatThrownBy(() -> start(currentStudentRequest("2026123480", "attacker@example.com"), "198.51.100.50"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                    assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
                    assertThat(ex.getReason())
                            .isEqualTo("명부에 등록된 이메일로 가입해 주세요. 이메일이 바뀌었다면 운영진에게 알려 주세요.")
                            .doesNotContain("hong");
                });
        assertThat(pendingRepository.findByStudentId("2026123480")).isEmpty();
        verify(emailVerificationSender, org.mockito.Mockito.never()).sendVerificationCode(anyString(), anyString());

        SignupStartResponse started = start(currentStudentRequest("2026123480", "  HONG@Example.com "), "198.51.100.51");
        assertThat(service.confirm(started.studentId(), sentCode(), token, clientIp)).isTrue();
        assertThat(memberRepository.findByStudentId("2026123480").orElseThrow().getEmail()).isEqualTo("HONG@Example.com");
    }

    @Test
    @DisplayName("a look-alike Unicode email cannot pass as the roster email")
    void lookalikeUnicodeEmailCannotTakeTheRosterSeat() {
        EligibleMember eligible = saveEligible("2026123482", "홍길동", "60", "01012345678", Member.Role.USER);
        eligible.setEmail("kim@gmail.com");
        eligibleMemberRepository.save(eligible);

        // U+0131 (dotless i) and U+212A (Kelvin sign) both fold onto ASCII letters under Unicode case rules.
        String[] lookalikes = {"kim@gma\u0131l.com", "\u212Aim@gmail.com", "KIM@GMA\u0130L.COM"};
        for (int i = 0; i < lookalikes.length; i++) {
            String email = lookalikes[i];
            String ip = "198.51.100.6" + i;
            assertThatThrownBy(() -> start(currentStudentRequest("2026123482", email), ip))
                    .as(email)
                    .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
                        assertThat(ex.getReason()).isEqualTo("이메일은 영문, 숫자, 기호로만 입력해 주세요.");
                    });
        }
        assertThat(pendingRepository.findByStudentId("2026123482")).isEmpty();
        verify(emailVerificationSender, org.mockito.Mockito.never()).sendVerificationCode(anyString(), anyString());
    }

    @Test
    @DisplayName("signup start answers a registered member's 학번 the same whatever email is tried")
    void signupStartDoesNotRevealARegisteredMembersRosterEmail() {
        EligibleMember eligible = saveEligible("2026123483", "홍길동", "60", "01012345678", Member.Role.USER);
        eligible.setEmail("hong@example.com");
        eligibleMemberRepository.save(eligible);
        saveMember("2026123483", "hong@example.com");
        SignupRequest valid = currentStudentRequest("2026123483", "hong@example.com");

        int ip = 70;
        for (String email : List.of("hong@example.com", "guess@example.com")) {
            String firstIp = "198.51.100." + ip;
            String secondIp = "198.51.100." + (ip + 1);
            SignupRequest noInterests = new SignupRequest(valid.studentId(), valid.name(), null, null, email,
                    valid.password(), valid.department(), valid.generation(), valid.phone(), valid.aspiration(),
                    "", valid.signupType());
            assertThatThrownBy(() -> start(noInterests, firstIp))
                    .as(email)
                    .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
                        assertThat(ex.getReason()).isEqualTo("재학생은 관심 분야를 입력해주세요.");
                    });
            assertThatThrownBy(() -> start(currentStudentRequest("2026123483", email), secondIp))
                    .as(email)
                    .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
                        assertThat(ex.getReason()).isEqualTo("이미 가입된 계정입니다.");
                    });
            ip += 2;
        }
        verify(emailVerificationSender, org.mockito.Mockito.never()).sendVerificationCode(anyString(), anyString());
    }

    @Test
    @DisplayName("graduate signup also has to use the roster email")
    void graduateSignupMustUseRosterEmail() {
        eligibleMemberService.addGraduateSingle("김졸업", null, "50", "01011112222", null, "grad@example.com", "2015123456", null);

        assertThatThrownBy(() -> start(
                graduateRequest("김졸업", "GENERATION", "50", "other@example.com", "01099998888"), "198.51.100.52"))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        ex -> assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(pendingRepository.findAll()).isEmpty();
    }

    @Test
    @DisplayName("confirm rechecks the roster email in case an officer changed it after the code was sent")
    void confirmRejectsWhenRosterEmailChangedAfterStart() {
        EligibleMember eligible = saveEligible("2026123481", "홍길동", "60", "01012345678", Member.Role.USER);
        eligible.setEmail("old@example.com");
        eligibleMemberRepository.save(eligible);
        SignupStartResponse started = start(currentStudentRequest("2026123481", "old@example.com"), "198.51.100.53");
        String code = sentCode();

        EligibleMember changed = eligibleMemberRepository.findById(eligible.getId()).orElseThrow();
        changed.setEmail("new@example.com");
        eligibleMemberRepository.save(changed);

        assertThatThrownBy(() -> service.confirm(started.studentId(), code, token, clientIp))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        ex -> assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(memberRepository.findByStudentId("2026123481")).isEmpty();
    }

    @Test
    @DisplayName("a verified signup through a roster row without an email creates no account, waits, and alerts every 회장; one with an email does not")
    void signupWithoutRosterEmailAlertsAdmins() {
        notificationRepository.deleteAll();
        Member admin = saveMember("2020000001", "admin@example.com");
        admin.setRole(Member.Role.ADMIN);
        memberRepository.save(admin);
        saveEligible("2026123482", "홍길동", "60", "01012345678", Member.Role.USER);

        SignupStartResponse started = start(currentStudentRequest("2026123482", "noroster@example.com"), "198.51.100.54");
        assertThat(service.confirm(started.studentId(), sentCode(), token, clientIp)).isFalse();

        assertThat(memberRepository.findByStudentId("2026123482")).isEmpty();
        PendingSignup waiting = pendingRepository.findByStudentId("2026123482").orElseThrow();
        assertThat(waiting.getApprovalRequestedAt()).isNotNull();
        assertThat(waiting.getExpiresAt()).isAfter(LocalDateTime.now(clock).plusDays(29));
        // Its code is used up: neither a second confirm nor a resend touches it.
        assertThatThrownBy(() -> service.confirm("2026123482", sentCode(), token, clientIp))
                .isInstanceOf(ResponseStatusException.class);
        reset(emailVerificationSender);
        service.resend("2026123482", token, "198.51.100.54");
        verify(emailVerificationSender, org.mockito.Mockito.never()).sendVerificationCode(anyString(), anyString());
        assertThat(service.listLive()).singleElement().satisfies(row -> {
            assertThat(row.awaitingApproval()).isTrue();
            assertThat(row.studentId()).isEqualTo("2026123482");
            assertThat(row.email()).isEqualTo("noroster@example.com");
            assertThat(row.rosterPhone()).isEqualTo("01012345678");
        });

        List<Notification> alerts = notificationRepository.findAll();
        assertThat(alerts).singleElement().satisfies(alert -> {
            assertThat(alert.getRecipientStudentId()).isEqualTo("2020000001");
            assertThat(alert.getType()).isEqualTo(Notification.Type.SIGNUP_WITHOUT_ROSTER_EMAIL);
            assertThat(alert.getMessage())
                    .isEqualTo("명부에 이메일이 없는 가입 신청이 확인을 기다려요: 홍길동/2026123482/noroster@example.com");
        });

        notificationRepository.deleteAll();
        EligibleMember withEmail = saveEligible("2026123483", "홍길동", "60", "01012345678", Member.Role.USER);
        withEmail.setEmail("roster@example.com");
        eligibleMemberRepository.save(withEmail);
        SignupStartResponse second = start(currentStudentRequest("2026123483", "roster@example.com"), "198.51.100.55");
        assertThat(service.confirm(second.studentId(), sentCode(), token, clientIp)).isTrue();
        assertThat(notificationRepository.findAll()).isEmpty();
    }

    private EligibleMember saveEligible(String studentId, String name, String generation, String phone, Member.Role role) {
        EligibleMember eligible = new EligibleMember();
        eligible.setStudentId(studentId);
        eligible.setName(name);
        eligible.setGeneration(generation);
        eligible.setPhone(phone);
        eligible.setInitialRole(role);
        return eligibleMemberRepository.save(eligible);
    }

    private EligibleMember saveEligibleWithEmail(String studentId, String email) {
        EligibleMember eligible = saveEligible(studentId, "홍길동", "60", "01012345678", Member.Role.USER);
        eligible.setEmail(email);
        return eligibleMemberRepository.save(eligible);
    }

    private SignupRequest withPassword(SignupRequest request, String password) {
        return new SignupRequest(request.studentId(), request.name(), request.graduateVerificationType(),
                request.graduateVerificationValue(), request.email(), password, request.department(),
                request.generation(), request.phone(), request.aspiration(), request.interests(), request.signupType());
    }

    private Member saveMember(String studentId, String email) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("기존회원");
        member.setEmail(email);
        member.setPassword(passwordEncoder.encode("Password1!"));
        member.setEmailVerified(true);
        return memberRepository.save(member);
    }

    private SignupRequest currentStudentRequest(String studentId, String email) {
        return currentStudentRequest(studentId, email, "홍길동", "01012345678");
    }

    private SignupRequest currentStudentRequest(String studentId, String email, String name, String phone) {
        return currentStudentRequest(studentId, email, name, phone, "60");
    }

    private SignupRequest currentStudentRequest(String studentId, String email, String name, String phone,
                                                String generation) {
        return new SignupRequest(
                studentId,
                name,
                null,
                null,
                email,
                "Password1!",
                "컴퓨터공학과",
                generation,
                phone,
                "신입 부원으로 열심히 활동하겠습니다.",
                "보안,웹",
                "CURRENT"
        );
    }

    private SignupRequest graduateRequest(String name, String type, String value, String email, String phone) {
        return new SignupRequest(null, name, type, value, email, "Password1!", "컴퓨터공학과", null, phone,
                null, null, "GRADUATE");
    }
}
