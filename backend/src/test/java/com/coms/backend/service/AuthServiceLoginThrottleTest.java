package com.coms.backend.service;

import com.coms.backend.domain.LoginFailure;
import com.coms.backend.domain.Member;
import com.coms.backend.dto.LoginRequest;
import com.coms.backend.repository.LoginFailureRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AuthServiceLoginThrottleTest {

    private static final Clock SEOUL_BOUNDARY = Clock.fixed(
            Instant.parse("2026-11-30T15:30:00Z"), ZoneId.of("Asia/Seoul"));

    private final MemberRepository memberRepository = mock(MemberRepository.class);
    private final LoginFailureRepository loginFailureRepository = mock(LoginFailureRepository.class);
    private final PasswordEncoder passwordEncoder = mock(PasswordEncoder.class);
    private final BannedStudentService bannedStudentService = mock(BannedStudentService.class);
    private final AuditLogService auditLogService = mock(AuditLogService.class);
    private final AuthService authService = new AuthService(
            memberRepository,
            loginFailureRepository,
            mock(EligibleMemberService.class),
            passwordEncoder,
            mock(JwtTokenProvider.class),
            mock(EmailVerificationSender.class),
            mock(FontService.class),
            bannedStudentService,
            auditLogService,
            mock(RefreshSessionService.class),
            mock(PendingSignupService.class),
            SEOUL_BOUNDARY
    );

    @Test
    void unknownIdentifierStillSpendsPasswordHashWork() {
        // Otherwise an unknown identifier answers measurably faster than a known one with a wrong
        // password, and the login endpoint doubles as an account-existence oracle.
        when(memberRepository.findByStudentId("2026999999")).thenReturn(java.util.Optional.empty());
        when(memberRepository.findByEmailIgnoreCase("2026999999")).thenReturn(java.util.Optional.empty());

        assertThatThrownBy(() -> authService.login(new LoginRequest("2026999999", "Password1!", false), "203.0.113.10"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));

        verify(passwordEncoder).matches(eq("Password1!"), any());
    }

    @Test
    void targetedLockoutUsesNormalizedEmailIdentifierBeforePasswordCheck() {
        when(loginFailureRepository.countByStudentIdAndIpAndAttemptedAtAfter(
                eq("member@example.com"), eq("203.0.113.10"), any(LocalDateTime.class)))
                .thenReturn(5L);

        assertThatThrownBy(() -> authService.login(new LoginRequest("  MEMBER@Example.com  ", "Password1!", false), "203.0.113.10"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));

        verify(memberRepository, never()).findByEmailIgnoreCase(any());
        verify(passwordEncoder, never()).matches(any(), any());
    }

    @Test
    void someoneElsesFailuresDoNotLockTheOwnerOutFromAnotherAddress() {
        // Five wrong passwords typed for this account from elsewhere: the owner, on their own
        // network, can still sign in.
        when(loginFailureRepository.countByStudentIdAndAttemptedAtAfter(eq("2026123478"), any(LocalDateTime.class)))
                .thenReturn(5L);
        when(memberRepository.findByStudentId("2026123478")).thenReturn(Optional.empty());

        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123478", "Password1!", false), "203.0.113.30"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));
        verify(memberRepository).findByStudentId("2026123478");
    }

    @Test
    void distributedGuessingAgainstOneAccountIsStillLocked() {
        when(loginFailureRepository.countByStudentIdAndAttemptedAtAfter(eq("2026123479"), any(LocalDateTime.class)))
                .thenReturn(20L);

        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123479", "Password1!", false), "203.0.113.31"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        verify(memberRepository, never()).findByStudentId(any());
    }

    @Test
    void passwordSprayingLockoutUsesClientIpBeforeAccountLookup() {
        when(loginFailureRepository.countByIpAndAttemptedAtAfter(eq("198.51.100.20"), any(LocalDateTime.class)))
                .thenReturn(30L);

        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123477", "Password1!", false), "198.51.100.20"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));

        verify(memberRepository, never()).findByStudentId(any());
        verify(passwordEncoder, never()).matches(any(), any());
    }

    @Test
    void aSharedCampusAddressIsNotLockedByAFewMembersTypos() {
        // Five failures from one campus NAT address, spread over other accounts.
        when(loginFailureRepository.countByIpAndAttemptedAtAfter(eq("198.51.100.21"), any(LocalDateTime.class)))
                .thenReturn(5L);
        when(memberRepository.findByStudentId("2026123480")).thenReturn(Optional.empty());

        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123480", "Password1!", false), "198.51.100.21"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));
        verify(memberRepository).findByStudentId("2026123480");
    }

    @Test
    void failedEmailLoginRecordsNormalizedIdentifierForFutureLockouts() {
        Member member = member("2026123476", "member@example.com");
        when(memberRepository.findByStudentId("member@example.com")).thenReturn(Optional.empty());
        when(memberRepository.findByEmailIgnoreCase("member@example.com")).thenReturn(Optional.of(member));
        when(passwordEncoder.matches("wrong", "encoded")).thenReturn(false);

        assertThatThrownBy(() -> authService.login(new LoginRequest("  MEMBER@Example.com  ", "wrong", false), "203.0.113.11"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));

        ArgumentCaptor<LoginFailure> failure = ArgumentCaptor.forClass(LoginFailure.class);
        verify(loginFailureRepository).save(failure.capture());
        assertThat(failure.getValue().getStudentId()).isEqualTo("member@example.com");
        assertThat(failure.getValue().getIp()).isEqualTo("203.0.113.11");
        assertThat(failure.getValue().getAttemptedAt()).isEqualTo(LocalDateTime.of(2026, 12, 1, 0, 30));
    }

    @Test
    void ipv6AddressesInOneSlash64ShareTheLoginLockout() {
        // Thirty failures recorded from one /64: a new address inside it is still locked out.
        when(loginFailureRepository.countByIpAndAttemptedAtAfter(eq("20010db800010002/64"), any(LocalDateTime.class)))
                .thenReturn(30L);

        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123481", "Password1!", false), "2001:db8:1:2::beef"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        verify(passwordEncoder, never()).matches(any(), any());
    }

    @Test
    void ipv6LoginFailureIsRecordedUnderItsSlash64() {
        when(memberRepository.findByStudentId("2026123482")).thenReturn(Optional.empty());

        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123482", "wrong", false), "2001:db8:1:2::1"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));

        ArgumentCaptor<LoginFailure> failure = ArgumentCaptor.forClass(LoginFailure.class);
        verify(loginFailureRepository).save(failure.capture());
        assertThat(failure.getValue().getIp()).isEqualTo("20010db800010002/64");
    }

    @Test
    void passwordResetLimitsCountIpv6ClientsPerSlash64() {
        for (int i = 1; i <= 20; i++) {
            authService.requestPasswordReset(null, null, "2001:db8:1:3::" + Integer.toHexString(i));
        }
        assertThatThrownBy(() -> authService.requestPasswordReset(null, null, "2001:db8:1:3::ffff"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        authService.requestPasswordReset(null, null, "2001:db8:1:4::1");

        for (int i = 1; i <= 30; i++) {
            String address = "2001:db8:1:5::" + Integer.toHexString(i);
            assertThatThrownBy(() -> authService.confirmPasswordReset(null, null, "000000", "Password1!", address))
                    .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                            assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
        }
        assertThatThrownBy(() -> authService.confirmPasswordReset(null, null, "000000", "Password1!", "2001:db8:1:5::ffff"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    private static Member member(String studentId, String email) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setEmail(email);
        member.setName("회원");
        member.setPassword("encoded");
        member.setEmailVerified(true);
        return member;
    }
}
