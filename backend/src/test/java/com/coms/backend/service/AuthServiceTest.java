package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.EligibleMember;
import com.coms.backend.dto.SignupRequest;
import com.coms.backend.dto.UpdateProfileRequest;
import com.coms.backend.repository.BannedStudentRepository;
import com.coms.backend.repository.LoginFailureRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.EligibleMemberRepository;
import com.coms.backend.repository.PendingSignupRepository;
import com.coms.backend.security.JwtTokenProvider;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.task.SyncTaskExecutor;
import org.springframework.core.task.TaskExecutor;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.test.context.bean.override.convention.TestBean;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.time.Clock;
import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:auth-service-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "mail.enabled=false",
        "mail.log-verification-codes=true"
})
class AuthServiceTest {

    @Autowired
    private AuthService authService;

    @Autowired
    private Clock clock;

    @Autowired
    private MemberRepository memberRepository;

    @Autowired
    private BannedStudentService bannedStudentService;

    @Autowired
    private BannedStudentRepository bannedStudentRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private EligibleMemberRepository eligibleMemberRepository;

    @Autowired
    private EligibleMemberService eligibleMemberService;

    @Autowired
    private PendingSignupRepository pendingSignupRepository;

    @MockitoBean
    private EmailVerificationSender emailVerificationSender;

    // Code mails go out after commit on the mail executor; run them on the caller so the sends
    // have happened by the time a request returns.
    @TestBean(name = "mailExecutor")
    private TaskExecutor mailExecutor;

    static TaskExecutor mailExecutor() {
        return new SyncTaskExecutor();
    }

    @BeforeEach
    void setUp() {
        reset(emailVerificationSender);
        bannedStudentRepository.deleteAll();
        pendingSignupRepository.deleteAll();
        memberRepository.deleteAll();
        eligibleMemberRepository.deleteAll();
    }

    @Test
    void updateProfilePersistsEditableMemberFields() {
        saveMember("2026123456", false);

        var response = authService.updateProfile(
                "2026123456",
                UpdateProfileRequest.of(" 01012345678 ", " 프로젝트를 만들고 싶습니다. ", " 웹, AI ", null, null)
        );

        assertThat(response.phone()).isEqualTo("01012345678");
        assertThat(response.aspiration()).isEqualTo("프로젝트를 만들고 싶습니다.");
        assertThat(response.interests()).isEqualTo("웹, AI");

        Member saved = memberRepository.findByStudentId("2026123456").orElseThrow();
        assertThat(saved.getPhone()).isEqualTo("01012345678");
        assertThat(saved.getAspiration()).isEqualTo("프로젝트를 만들고 싶습니다.");
        assertThat(saved.getInterests()).isEqualTo("웹, AI");
    }

    @Test
    void updateProfilePersistsBuiltInFontPreference() {
        saveMember("2026123464", false);

        var response = authService.updateProfile(
                "2026123464",
                UpdateProfileRequest.of(null, null, null, null, "b:pretendard")
        );

        assertThat(response.selectedFontId()).isNull();
        assertThat(response.selectedBuiltinFontKey()).isEqualTo("b:pretendard");

        Member saved = memberRepository.findByStudentId("2026123464").orElseThrow();
        assertThat(saved.getSelectedFontId()).isNull();
        assertThat(saved.getSelectedBuiltinFontKey()).isEqualTo("b:pretendard");
    }

    @Test
    void updateProfileRejectsUnknownBuiltInFontPreference() {
        saveMember("2026123465", false);

        assertThatThrownBy(() -> authService.updateProfile(
                "2026123465",
                UpdateProfileRequest.of(null, null, null, null, "b:unknown")
        )).isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
            assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
            assertThat(ex.getReason()).contains("Built-in font");
        });
    }

    @Test
    void updateProfileRejectsMultipleFontPreferences() {
        saveMember("2026123466", false);

        assertThatThrownBy(() -> authService.updateProfile(
                "2026123466",
                UpdateProfileRequest.of(null, null, null, 1L, "b:pretendard")
        )).isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
            assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
            assertThat(ex.getReason()).contains("one font preference");
        });
    }

    @Test
    void requestEmailVerificationStoresHashedCodeAndExpiry() {
        saveMember("2026123457", false);

        boolean alreadyVerified = authService.requestEmailVerification("2026123457");

        Member saved = memberRepository.findByStudentId("2026123457").orElseThrow();
        assertThat(alreadyVerified).isFalse();
        assertThat(saved.getEmailVerificationCodeHash()).isNotBlank();
        assertThat(saved.getEmailVerificationExpiresAt()).isAfter(LocalDateTime.now(clock));
        assertThat(saved.isEmailVerified()).isFalse();
    }

    @Test
    void requestEmailVerificationRejectsImmediateResend() {
        Member member = saveMember("2026123463", false);
        member.setEmailVerificationCodeHash(passwordEncoder.encode("123456"));
        member.setEmailVerificationExpiresAt(LocalDateTime.now(clock).plusMinutes(10));
        memberRepository.save(member);

        assertThatThrownBy(() -> authService.requestEmailVerification("2026123463"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                    assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
                    assertThat(ex.getReason()).contains("1분 후");
                });
    }

    @Test
    void requestEmailVerificationAllowsResendAfterCooldown() {
        Member member = saveMember("2026123464", false);
        member.setEmailVerificationCodeHash(passwordEncoder.encode("123456"));
        member.setEmailVerificationExpiresAt(LocalDateTime.now(clock).plusMinutes(8));
        memberRepository.save(member);

        boolean alreadyVerified = authService.requestEmailVerification("2026123464");

        Member saved = memberRepository.findByStudentId("2026123464").orElseThrow();
        assertThat(alreadyVerified).isFalse();
        assertThat(saved.getEmailVerificationExpiresAt()).isAfter(LocalDateTime.now(clock).plusMinutes(9));
    }

    @Test
    void aVerificationMailThatFailsWithdrawsItsCodeSoTheMemberCanAskAgainAtOnce() {
        Member member = saveMember("2026123467", false);
        doThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "메일 서버 오류"))
                .when(emailVerificationSender).sendVerificationCode(eq(member.getEmail()), anyString());

        assertThat(authService.requestEmailVerification("2026123467")).isFalse();
        assertThat(memberRepository.findByStudentId("2026123467").orElseThrow().getEmailVerificationCodeHash()).isNull();

        // Not the one-minute "1분 후" refusal: the failed code no longer counts.
        org.mockito.Mockito.doNothing().when(emailVerificationSender).sendVerificationCode(eq(member.getEmail()), anyString());
        assertThat(authService.requestEmailVerification("2026123467")).isFalse();
        verify(emailVerificationSender, times(2)).sendVerificationCode(eq(member.getEmail()), anyString());
        assertThat(memberRepository.findByStudentId("2026123467").orElseThrow().getEmailVerificationCodeHash()).isNotNull();
    }

    @Test
    void confirmEmailVerificationRejectsWrongCode() {
        Member member = saveMember("2026123458", false);
        member.setEmailVerificationCodeHash(passwordEncoder.encode("123456"));
        member.setEmailVerificationExpiresAt(LocalDateTime.now(clock).plusMinutes(10));
        memberRepository.save(member);

        assertThatThrownBy(() -> authService.confirmEmailVerification("2026123458", "654321"))
                .isInstanceOf(ResponseStatusException.class);

        assertThat(memberRepository.findByStudentId("2026123458").orElseThrow().isEmailVerified()).isFalse();
    }

    @Test
    void confirmEmailVerificationMarksEmailVerifiedAndClearsCode() {
        Member member = saveMember("2026123459", false);
        member.setEmailVerificationCodeHash(passwordEncoder.encode("123456"));
        member.setEmailVerificationExpiresAt(LocalDateTime.now(clock).plusMinutes(10));
        memberRepository.save(member);

        boolean verified = authService.confirmEmailVerification("2026123459", "123456");

        Member saved = memberRepository.findByStudentId("2026123459").orElseThrow();
        assertThat(verified).isTrue();
        assertThat(saved.isEmailVerified()).isTrue();
        assertThat(saved.getEmailVerificationCodeHash()).isNull();
        assertThat(saved.getEmailVerificationExpiresAt()).isNull();
    }

    @Test
    void requestPasswordResetStoresHashedCodeAndSendsEmail() {
        Member member = saveMember("2026123472", true);

        authService.requestPasswordReset(null, member.getEmail(), "198.51.100.7");

        Member saved = memberRepository.findByStudentId("2026123472").orElseThrow();
        assertThat(saved.getPasswordResetCodeHash()).isNotBlank();
        assertThat(saved.getPasswordResetExpiresAt()).isAfter(LocalDateTime.now(clock));
        verify(emailVerificationSender).sendPasswordResetCode(eq(member.getEmail()), anyString());
    }

    @Test
    void requestPasswordResetDoesNotRevealUnknownAccount() {
        authService.requestPasswordReset("2026123473", "missing@example.com", "198.51.100.7");

        verify(emailVerificationSender, never()).sendPasswordResetCode(anyString(), anyString());
    }

    @Test
    void confirmPasswordResetChangesPasswordAndClearsCode() {
        Member member = saveMember("2026123474", true);
        member.setPasswordResetCodeHash(passwordEncoder.encode("123456"));
        member.setPasswordResetExpiresAt(LocalDateTime.now(clock).plusMinutes(10));
        memberRepository.save(member);

        authService.confirmPasswordReset(null, member.getEmail(), "123456", "NewPassword1!", "198.51.100.7");

        Member saved = memberRepository.findByStudentId("2026123474").orElseThrow();
        assertThat(passwordEncoder.matches("NewPassword1!", saved.getPassword())).isTrue();
        assertThat(saved.getPasswordResetCodeHash()).isNull();
        assertThat(saved.getPasswordResetExpiresAt()).isNull();
    }

    @Test
    void loginRejectsUnverifiedEmailWithUnauthorizedStatus() {
        saveMember("2026123460", false);

        assertThatThrownBy(() -> authService.login(new com.coms.backend.dto.LoginRequest("2026123460", "Password1!", false), "127.0.0.1"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                    assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
                    assertThat(ex.getReason()).contains("이메일 인증");
                });
    }

    @Test
    void loginSucceedsAfterEmailIsVerified() {
        saveMember("2026123461", true);

        var response = authService.login(new com.coms.backend.dto.LoginRequest("2026123461", "Password1!", false), "127.0.0.1");

        assertThat(response.token()).isNotBlank();
        assertThat(response.studentId()).isEqualTo("2026123461");
    }

    @Test
    void loginTreatsMissingRememberMeAsFalse() {
        saveMember("2026123476", true);

        var response = authService.login(new com.coms.backend.dto.LoginRequest("2026123476", "Password1!", null), "127.0.0.1");

        assertThat(response.token()).isNotBlank();
        assertThat(response.studentId()).isEqualTo("2026123476");
    }

    @Test
    void loginSucceedsWithEmailIdentifier() {
        Member member = saveMember("2026123475", true);

        var response = authService.login(new com.coms.backend.dto.LoginRequest(member.getEmail(), "Password1!", false), "127.0.0.1");

        assertThat(response.token()).isNotBlank();
        assertThat(response.studentId()).isEqualTo("2026123475");
    }

    @Test
    void loginAllowsUnverifiedAdminAccount() {
        saveMember("admin", false, Member.Role.ADMIN);

        var response = authService.login(new com.coms.backend.dto.LoginRequest("admin", "Password1!", false), "127.0.0.1");

        assertThat(response.token()).isNotBlank();
        assertThat(response.studentId()).isEqualTo("admin");
    }

    @Test
    void loginRejectsTemporarilyBannedMember() {
        saveMember("2026123465", true);
        bannedStudentService.ban("2026123465", "6H");

        assertThatThrownBy(() -> authService.login(new com.coms.backend.dto.LoginRequest("2026123465", "Password1!", false), "127.0.0.1"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                    assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
                    assertThat(ex.getReason()).contains("차단");
                });
    }

    @Test
    void bannedMemberWithWrongPasswordGetsGenericUnauthorized() {
        // Ban status must not be disclosed to someone who hasn't proven account ownership,
        // otherwise a known 학번 is an unthrottled ban-status oracle.
        saveMember("2026123467", true);
        bannedStudentService.ban("2026123467", "6H");

        assertThatThrownBy(() -> authService.login(new com.coms.backend.dto.LoginRequest("2026123467", "WrongPassword1!", false), "127.0.0.1"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                    assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
                    assertThat(ex.getReason()).doesNotContain("차단");
                });
    }

    @Test
    void loadUserByUsernameRejectsBannedMemberToStopExistingJwtSessions() {
        saveMember("2026123466", true);
        bannedStudentService.ban("2026123466", "6H");

        assertThatThrownBy(() -> authService.loadUserByUsername("2026123466"))
                .isInstanceOf(UsernameNotFoundException.class)
                .hasMessageContaining("차단");
    }

    @Test
    @DisplayName("signup fails instead of creating a stuck unverified account when email sending is unavailable")
    void signupPropagatesEmailSendFailure() {
        MemberRepository repo = mock(MemberRepository.class);
        LoginFailureRepository loginFailures = mock(LoginFailureRepository.class);
        JwtTokenProvider jwt = mock(JwtTokenProvider.class);
        EmailVerificationSender sender = mock(EmailVerificationSender.class);
        FontService fontService = mock(FontService.class);
        when(fontService.isSelectable(null)).thenReturn(true);
        BannedStudentService banned = mock(BannedStudentService.class);
        AuditLogService auditLogService = mock(AuditLogService.class);
        PendingSignupService pendingSignupService = mock(PendingSignupService.class);
        AuthService service = new AuthService(repo, loginFailures, mock(EligibleMemberService.class), passwordEncoder, jwt, sender, fontService, banned, auditLogService,
                mock(RefreshSessionService.class), pendingSignupService, Clock.systemDefaultZone());

        doThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "이메일 발송에 실패했습니다."))
                .when(pendingSignupService).start(any(SignupRequest.class), anyString());

        assertThatThrownBy(() -> service.signup(new SignupRequest(
                "2026123462",
                "홍길동",
                null,
                null,
                "new@example.com",
                "Password1!",
                "컴퓨터공학과",
                null,
                "01012345678",
                "동아리에서 프로젝트를 만들고 싶습니다.",
                "웹",
                "CURRENT"
        ), "203.0.113.1"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE));
    }

    @Test
    void signupFailureRollsBackGraduateRosterClaim() {
        EligibleMember eligible = new EligibleMember();
        eligible.setName("홍길동");
        eligible.setGeneration("53");
        eligible.setAdmissionYear(2019);
        eligible.setVerificationKey("홍길동|2019");
        eligibleMemberRepository.save(eligible);
        doThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "이메일 발송 실패"))
                .when(emailVerificationSender).sendVerificationCode(anyString(), anyString());

        assertThatThrownBy(() -> authService.signup(new SignupRequest(
                null,
                "홍길동",
                "GENERATION",
                "53",
                "graduate@example.com",
                "Password1!",
                null,
                null,
                null,
                null,
                null,
                "GRADUATE"
        ), "203.0.113.2")).isInstanceOf(ResponseStatusException.class);

        EligibleMember rolledBack = eligibleMemberRepository.findByVerificationKey("홍길동|2019").orElseThrow();
        assertThat(rolledBack.getStudentId()).isNull();
    }

    @Test
    void currentSignupRequiresInterestsAndAspiration() {
        eligibleMemberService.addSingle("2026123463", "홍길동", null, null);

        assertThatThrownBy(() -> authService.signup(new SignupRequest(
                "2026123463",
                "홍길동",
                null,
                null,
                "current-missing-profile@example.com",
                "Password1!",
                null,
                null,
                null,
                null,
                null,
                "CURRENT"
        ), "203.0.113.3")).isInstanceOf(ResponseStatusException.class);

        assertThat(memberRepository.existsByStudentId("2026123463")).isFalse();
    }

    @Test
    void currentSignupPersistsInterestsAndAspiration() {
        eligibleMemberService.addSingle("2026123467", "홍길동", null, null);

        var response = authService.signup(new SignupRequest(
                "2026123467",
                "홍길동",
                null,
                null,
                "current-profile@example.com",
                "Password1!",
                "컴퓨터공학과",
                null,
                "01012345678",
                "신입 부원으로 열심히 활동하겠습니다.",
                "보안,웹",
                "CURRENT"
        ), "203.0.113.4");

        assertThat(response.studentId()).isEqualTo("2026123467");
        assertThat(memberRepository.findByStudentId("2026123467")).isEmpty();
        var pending = pendingSignupRepository.findByStudentId("2026123467").orElseThrow();
        assertThat(pending.getAspiration()).isEqualTo("신입 부원으로 열심히 활동하겠습니다.");
        assertThat(pending.getInterests()).isEqualTo("보안,웹");
    }

    @Test
    void graduateAddedByTwoDigitYearCanSignup() {
        eligibleMemberService.addGraduateSingle("홍길동", "19", null);

        var response = authService.signup(new SignupRequest(
                null,
                "홍길동",
                "YEAR",
                "19",
                "graduate-year@example.com",
                "Password1!",
                null,
                null,
                null,
                "이 값은 졸업생 가입에서 저장되지 않아야 합니다.",
                "웹",
                "GRADUATE"
        ), "203.0.113.5");

        assertThat(response.studentId()).startsWith("G2019-");
        assertThat(memberRepository.findByStudentId(response.studentId())).isEmpty();
        assertThat(pendingSignupRepository.findByStudentId(response.studentId()).orElseThrow().getAspiration()).isNull();
        EligibleMember unclaimed = eligibleMemberRepository.findByVerificationKey("홍길동|2019").orElseThrow();
        assertThat(unclaimed.getStudentId()).isNull();
    }

    @Test
    void graduateAddedByGenerationCanSignup() {
        eligibleMemberService.addGraduateSingle("김철수", null, "53기");

        var response = authService.signup(new SignupRequest(
                null,
                "김철수",
                "GENERATION",
                "53",
                "graduate-generation@example.com",
                "Password1!",
                null,
                null,
                null,
                null,
                null,
                "GRADUATE"
        ), "203.0.113.6");

        assertThat(response.studentId()).startsWith("G2019-");
        assertThat(memberRepository.findByStudentId(response.studentId())).isEmpty();
        assertThat(pendingSignupRepository.findByStudentId(response.studentId()).orElseThrow().getGeneration()).isEqualTo("53");
    }

    @Test
    @DisplayName("signup is rate-limited per client IP so one host cannot mass-create accounts")
    void signupDelegatesToPendingSignupService() {
        MemberRepository repo = mock(MemberRepository.class);
        FontService fontService = mock(FontService.class);
        when(fontService.isSelectable(null)).thenReturn(true);
        PendingSignupService pendingSignupService = mock(PendingSignupService.class);
        AuthService service = new AuthService(repo, mock(LoginFailureRepository.class),
                mock(EligibleMemberService.class), passwordEncoder, mock(JwtTokenProvider.class),
                mock(EmailVerificationSender.class), fontService, mock(BannedStudentService.class),
                mock(AuditLogService.class), mock(RefreshSessionService.class), pendingSignupService, Clock.systemDefaultZone());

        when(pendingSignupService.start(any(SignupRequest.class), anyString()))
                .thenReturn(new com.coms.backend.dto.SignupStartResponse("2026123999", "홍길동", "회원가입 신청이 완료되었습니다.", "attempt-token"));

        var response = service.signup(signupRequest("taken@example.com"), "198.51.100.7");

        assertThat(response.studentId()).isEqualTo("2026123999");
        verify(pendingSignupService).start(any(SignupRequest.class), org.mockito.ArgumentMatchers.eq("198.51.100.7"));
    }

    @Test
    @DisplayName("signup email verification tolerates a campus NAT: 20 requests per client IP per 10 min")
    void requestSignupEmailVerificationDelegatesToPendingSignupService() {
        MemberRepository repo = mock(MemberRepository.class);
        when(repo.findByStudentId(anyString())).thenReturn(java.util.Optional.empty());
        when(repo.findByEmailIgnoreCase(anyString())).thenReturn(java.util.Optional.empty());
        PendingSignupService pendingSignupService = mock(PendingSignupService.class);
        AuthService service = new AuthService(repo, mock(LoginFailureRepository.class),
                mock(EligibleMemberService.class), passwordEncoder, mock(JwtTokenProvider.class),
                mock(EmailVerificationSender.class), mock(FontService.class), mock(BannedStudentService.class),
                mock(AuditLogService.class), mock(RefreshSessionService.class), pendingSignupService, Clock.systemDefaultZone());

        assertThat(service.requestSignupEmailVerification("0000000000", null, "198.51.100.20")).isFalse();
        verify(pendingSignupService).resend("0000000000", null, "198.51.100.20");
    }

    private static SignupRequest signupRequest(String email) {
        return new SignupRequest(
                "2026123999",
                "홍길동",
                null,
                null,
                email,
                "Password1!",
                "컴퓨터공학과",
                null,
                "01012345678",
                "동아리에서 프로젝트를 만들고 싶습니다.",
                "웹",
                "CURRENT"
        );
    }

    @Test
    @DisplayName("리크루팅 합격으로 이관된 명부 행으로 가입하면 준회원(ASSOCIATE)이 된다")
    void signupFromAnAcceptedApplicantRosterRowCreatesAnAssociateMember() {
        eligibleMemberService.addSingle("2026123470", "홍길동", "60", null, Member.Role.ASSOCIATE);

        authService.signup(new SignupRequest(
                "2026123470",
                "홍길동",
                null,
                null,
                "associate-signup@example.com",
                "Password1!",
                "컴퓨터공학과",
                null,
                "01012345678",
                "열심히 하겠습니다.",
                "웹",
                "CURRENT"
        ), "203.0.113.60");

        assertThat(pendingSignupRepository.findByStudentId("2026123470").orElseThrow().getInitialRole())
                .isEqualTo(Member.Role.ASSOCIATE);
    }

    @Test
    @DisplayName("관리자가 직접 등록한 명부 행으로 가입하면 기존대로 회원(USER)이 된다")
    void signupFromAManuallyAddedRosterRowStillCreatesARegularMember() {
        eligibleMemberService.addSingle("2026123471", "홍길동", "60", null);

        authService.signup(new SignupRequest(
                "2026123471",
                "홍길동",
                null,
                null,
                "manual-roster-signup@example.com",
                "Password1!",
                "컴퓨터공학과",
                null,
                "01012345678",
                "열심히 하겠습니다.",
                "웹",
                "CURRENT"
        ), "203.0.113.61");

        assertThat(pendingSignupRepository.findByStudentId("2026123471").orElseThrow().getInitialRole())
                .isEqualTo(Member.Role.USER);
    }

    @Test
    void passwordResetStopsIssuingCodesOncePerAccountHourlyCapIsReached() {
        Member member = saveMember("2026123490", true);

        for (int request = 0; request < 5; request++) {
            authService.requestPasswordReset(null, member.getEmail(), "198.51.100.30");
            endPasswordResetCooldown("2026123490");
        }
        verify(emailVerificationSender, times(5)).sendPasswordResetCode(eq(member.getEmail()), anyString());

        // The sixth request in the hour is dropped silently: same answer, no mail, no new code.
        String codeBefore = memberRepository.findByStudentId("2026123490").orElseThrow().getPasswordResetCodeHash();
        authService.requestPasswordReset(null, member.getEmail(), "198.51.100.30");
        verify(emailVerificationSender, times(5)).sendPasswordResetCode(eq(member.getEmail()), anyString());
        assertThat(memberRepository.findByStudentId("2026123490").orElseThrow().getPasswordResetCodeHash())
                .isEqualTo(codeBefore);
    }

    @Test
    void aResetMailThatFailsDoesNotUseUpTheAccountsHourlyAllowance() {
        Member member = saveMember("2026123491", true);
        org.mockito.Mockito.doThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "메일 서버 오류"))
                .when(emailVerificationSender).sendPasswordResetCode(eq(member.getEmail()), anyString());
        // A mail outage: each request still gets the usual answer (an error only an existing account
        // could produce told anyone which addresses are registered), and the code whose mail failed
        // is withdrawn, so the member's retries, more than the hourly cap, are not held by a cooldown.
        for (int request = 0; request < 6; request++) {
            authService.requestPasswordReset(null, member.getEmail(), "198.51.100.40");
        }
        verify(emailVerificationSender, times(6)).sendPasswordResetCode(eq(member.getEmail()), anyString());
        assertThat(memberRepository.findByStudentId("2026123491").orElseThrow().getPasswordResetCodeHash()).isNull();

        // Mail is back. The request used to be answered "sent" for the rest of the hour while
        // sending nothing, because every failed attempt had been counted.
        org.mockito.Mockito.doNothing().when(emailVerificationSender).sendPasswordResetCode(eq(member.getEmail()), anyString());
        authService.requestPasswordReset(null, member.getEmail(), "198.51.100.40");

        verify(emailVerificationSender, times(7)).sendPasswordResetCode(eq(member.getEmail()), anyString());
        assertThat(memberRepository.findByStudentId("2026123491").orElseThrow().getPasswordResetCodeHash()).isNotNull();
    }

    @Test
    void passwordResetRequestsAreRateLimitedPerClientAddress() {
        for (int request = 0; request < 20; request++) {
            authService.requestPasswordReset(null, "nobody" + request + "@example.com", "198.51.100.31");
        }

        assertThatThrownBy(() -> authService.requestPasswordReset(null, "nobody@example.com", "198.51.100.31"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        // A different address is not affected.
        authService.requestPasswordReset(null, "nobody@example.com", "198.51.100.32");
    }

    @Test
    void changePasswordLocksAfterRepeatedWrongCurrentPassword() {
        saveMember("2026123491", true);

        for (int attempt = 0; attempt < 10; attempt++) {
            assertThatThrownBy(() -> authService.changePassword("2026123491", "WrongPassword1!", "NewPassword1!"))
                    .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                            assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));
        }

        // Locked: not even the right password is evaluated until the window passes.
        assertThatThrownBy(() -> authService.changePassword("2026123491", "Password1!", "NewPassword1!"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        assertThat(passwordEncoder.matches("Password1!",
                memberRepository.findByStudentId("2026123491").orElseThrow().getPassword())).isTrue();
    }

    @Test
    void passwordLongerThanBcryptLimitIsBadRequestNotServerError() {
        saveMember("2026123492", true);
        String seventyFourBytes = "Aa1!" + "x".repeat(70);

        assertThatThrownBy(() -> authService.changePassword("2026123492", "Password1!", seventyFourBytes))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));

        // Exactly at the limit still works.
        authService.changePassword("2026123492", "Password1!", "Aa1!" + "x".repeat(68));
    }

    /** Moves the stored expiry out of the one-minute resend cooldown without waiting. */
    private void endPasswordResetCooldown(String studentId) {
        Member member = memberRepository.findByStudentId(studentId).orElseThrow();
        member.setPasswordResetExpiresAt(LocalDateTime.now(clock).plusMinutes(5));
        memberRepository.save(member);
    }

    private Member saveMember(String studentId, boolean emailVerified) {
        return saveMember(studentId, emailVerified, Member.Role.USER);
    }

    private Member saveMember(String studentId, boolean emailVerified, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("홍길동");
        member.setEmail(studentId + "@example.com");
        member.setEmailVerified(emailVerified);
        member.setPassword(passwordEncoder.encode("Password1!"));
        member.setRole(role);
        return memberRepository.save(member);
    }
}
