package com.coms.backend.service;

import com.coms.backend.domain.LoginFailure;
import com.coms.backend.domain.Member;
import com.coms.backend.dto.LoginRequest;
import com.coms.backend.repository.LoginFailureRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.security.LoginDeviceTokens;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AuthServiceLoginThrottleTest {

    private static final Clock SEOUL_BOUNDARY = Clock.fixed(
            Instant.parse("2026-11-30T15:30:00Z"), ZoneId.of("Asia/Seoul"));

    private final MemberRepository memberRepository = mock(MemberRepository.class);
    private final LoginFailureRepository loginFailureRepository = mock(LoginFailureRepository.class);
    private final PasswordEncoder passwordEncoder = mock(PasswordEncoder.class);
    private final RefreshSessionService refreshSessionService = mock(RefreshSessionService.class);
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
            refreshSessionService,
            mock(PendingSignupService.class),
            SEOUL_BOUNDARY
    );
    private final LoginDeviceTokens deviceTokens =
            new LoginDeviceTokens("login-throttle-test-secret-with-32-chars", SEOUL_BOUNDARY);

    {
        authService.setLoginDeviceTokens(deviceTokens);
    }

    @Test
    void deviceCookieOfTheOwnerLiftsOnlyTheAccountWideLock() {
        // Twenty failures spread over other addresses lock the account; the owner's browser that
        // signed in before still reaches the password check, and its wrong password still counts.
        Member owner = member("2026123483", "owner83@example.com");
        when(memberRepository.findById(7L)).thenReturn(Optional.of(owner));
        when(memberRepository.findByStudentId("2026123483")).thenReturn(Optional.of(owner));
        when(loginFailureRepository.countByStudentIdAndAttemptedAtAfter(eq("2026123483"), any(LocalDateTime.class)))
                .thenReturn(20L);
        String device = deviceTokens.issue(7L, owner.getTokenVersion());

        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123483", "wrong", false), "203.0.113.40"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123483", "wrong", false), "203.0.113.40", device))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));
        // The same cookie works with the account's e-mail as the identifier.
        when(memberRepository.findByStudentId("owner83@example.com")).thenReturn(Optional.empty());
        when(memberRepository.findByEmailIgnoreCase("owner83@example.com")).thenReturn(Optional.of(owner));
        when(loginFailureRepository.countByStudentIdAndAttemptedAtAfter(eq("owner83@example.com"), any(LocalDateTime.class)))
                .thenReturn(20L);
        assertThatThrownBy(() -> authService.login(new LoginRequest("OWNER83@example.com", "wrong", false), "203.0.113.40", device))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));
        verify(loginFailureRepository, org.mockito.Mockito.times(2)).save(any(LoginFailure.class));

        // The per-address limits still hold for that browser.
        when(loginFailureRepository.countByStudentIdAndIpAndAttemptedAtAfter(eq("2026123483"), eq("203.0.113.41"), any(LocalDateTime.class)))
                .thenReturn(5L);
        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123483", "wrong", false), "203.0.113.41", device))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        when(loginFailureRepository.countByIpAndAttemptedAtAfter(eq("203.0.113.42"), any(LocalDateTime.class)))
                .thenReturn(30L);
        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123483", "wrong", false), "203.0.113.42", device))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    @Test
    void aCopiedDeviceCookieUsesUpItsOwnWrongPasswordsAndThenCountsAsNoCookie() {
        // A cookie copied off a shared computer, used to guess from a fresh /64 each time.
        Member owner = member("2026123489", "owner89@example.com");
        org.springframework.test.util.ReflectionTestUtils.setField(owner, "id", 13L);
        when(memberRepository.findById(13L)).thenReturn(Optional.of(owner));
        when(memberRepository.findByStudentId("2026123489")).thenReturn(Optional.of(owner));
        when(loginFailureRepository.countByStudentIdAndAttemptedAtAfter(eq("2026123489"), any(LocalDateTime.class)))
                .thenReturn(20L);
        when(refreshSessionService.openSession(any(), org.mockito.ArgumentMatchers.anyBoolean()))
                .thenReturn(new RefreshSessionService.Result(RefreshSessionService.Outcome.ROTATED, "jti", "family"));
        String copied = deviceTokens.issue(13L, owner.getTokenVersion());
        String ownersOtherBrowser = deviceTokens.issue(13L, owner.getTokenVersion());

        for (int i = 1; i <= 5; i++) {
            String address = "2001:db8:" + i + "::1";
            assertThatThrownBy(() -> authService.login(new LoginRequest("2026123489", "wrong", false), address, copied))
                    .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                            assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));
        }
        when(passwordEncoder.matches("Password1!", "encoded")).thenReturn(true);

        // Even the right password is now held by the account lock for that cookie...
        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123489", "Password1!", false), "2001:db8:6::1", copied))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        // ...while the owner's other browser still gets in.
        assertThat(authService.login(new LoginRequest("2026123489", "Password1!", false), "2001:db8:6::1",
                ownersOtherBrowser).deviceToken()).isNotBlank();
    }

    @Test
    void parallelGuessesWithOneDeviceCookieGetNoMoreThanItsFiveSlots() throws Exception {
        Member owner = member("2026123490", "owner90@example.com");
        when(memberRepository.findById(14L)).thenReturn(Optional.of(owner));
        when(memberRepository.findByStudentId("2026123490")).thenReturn(Optional.of(owner));
        when(loginFailureRepository.countByStudentIdAndAttemptedAtAfter(eq("2026123490"), any(LocalDateTime.class)))
                .thenReturn(20L);
        String copied = deviceTokens.issue(14L, owner.getTokenVersion());
        int threads = 10;
        // Every request that gets past the lock waits here, so with a check-then-count limiter all
        // ten would be inside the password check at once.
        java.util.concurrent.CountDownLatch insidePasswordCheck = new java.util.concurrent.CountDownLatch(threads);
        when(passwordEncoder.matches(eq("wrong"), any())).thenAnswer(invocation -> {
            insidePasswordCheck.countDown();
            insidePasswordCheck.await(500, java.util.concurrent.TimeUnit.MILLISECONDS);
            return false;
        });
        java.util.concurrent.CountDownLatch start = new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(threads);
        try {
            java.util.List<java.util.concurrent.Future<HttpStatus>> results = new java.util.ArrayList<>();
            for (int i = 0; i < threads; i++) {
                String address = "2001:db8:9:" + (i + 1) + "::1";
                results.add(pool.submit(() -> {
                    start.await();
                    try {
                        authService.login(new LoginRequest("2026123490", "wrong", false), address, copied);
                        return HttpStatus.OK;
                    } catch (ResponseStatusException ex) {
                        return HttpStatus.valueOf(ex.getStatusCode().value());
                    }
                }));
            }
            start.countDown();
            long recognized = 0;
            for (java.util.concurrent.Future<HttpStatus> result : results) {
                if (result.get(10, java.util.concurrent.TimeUnit.SECONDS) == HttpStatus.UNAUTHORIZED) {
                    recognized++;
                }
            }
            // Recognized requests reach the password check (401); the rest meet the account lock (429).
            assertThat(recognized).isEqualTo(5);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void aSuccessfulLoginNeverGivesACookiesSlotsBack() {
        Member victim = member("2026123493", "victim93@example.com");
        org.springframework.test.util.ReflectionTestUtils.setField(victim, "id", 17L);
        Member attacker = member("2026123494", "attacker94@example.com");
        org.springframework.test.util.ReflectionTestUtils.setField(attacker, "id", 18L);
        when(memberRepository.findById(17L)).thenReturn(Optional.of(victim));
        when(memberRepository.findByStudentId("2026123493")).thenReturn(Optional.of(victim));
        when(memberRepository.findByStudentId("2026123494")).thenReturn(Optional.of(attacker));
        when(loginFailureRepository.countByStudentIdAndAttemptedAtAfter(eq("2026123493"), any(LocalDateTime.class)))
                .thenReturn(20L);
        // Both accounts carry the hash "encoded"; each raw password below stands for one owner's.
        when(passwordEncoder.matches("VictimPassword1!", "encoded")).thenReturn(true);
        when(passwordEncoder.matches("AttackerPassword1!", "encoded")).thenReturn(true);
        when(refreshSessionService.openSession(any(), org.mockito.ArgumentMatchers.anyBoolean()))
                .thenReturn(new RefreshSessionService.Result(RefreshSessionService.Outcome.ROTATED, "jti", "family"));

        // A thief guesses four times with a copy of the owner's cookie; the owner then signs in from
        // the browser holding the original. That login takes the last slot and gives none back
        // (the owner's browser gets a new cookie), so the copy is used up.
        String shared = deviceTokens.issue(17L, victim.getTokenVersion());
        for (int i = 0; i < 4; i++) {
            String address = "2001:db8:b:" + (i + 1) + "::1";
            assertThatThrownBy(() -> authService.login(new LoginRequest("2026123493", "wrong", false), address, shared))
                    .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                            assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));
        }
        assertThat(authService.login(new LoginRequest("2026123493", "VictimPassword1!", false), "203.0.113.48", shared)
                .deviceToken()).isNotBlank();
        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123493", "wrong", false), "2001:db8:b:5::1", shared))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));

        // A thief holding a copy signs in to their own account between guesses: the slot stays spent.
        String copied = deviceTokens.issue(17L, victim.getTokenVersion());
        for (int i = 0; i < 4; i++) {
            String address = "2001:db8:a:" + (i + 1) + "::1";
            assertThatThrownBy(() -> authService.login(new LoginRequest("2026123493", "wrong", false), address, copied))
                    .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                            assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));
        }
        authService.login(new LoginRequest("2026123494", "AttackerPassword1!", false), "2001:db8:a:5::1", copied);
        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123493", "wrong", false), "2001:db8:a:6::1", copied))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123493", "VictimPassword1!", false), "2001:db8:a:7::1", copied))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    @Test
    void requestsRefusedByAnAddressLimitSpendNoneOfTheCookiesSlots() {
        // Someone on the owner's campus NAT has tripped the address limit; the owner retries there.
        Member owner = member("2026123499", "owner99@example.com");
        org.springframework.test.util.ReflectionTestUtils.setField(owner, "id", 21L);
        when(memberRepository.findById(21L)).thenReturn(Optional.of(owner));
        when(memberRepository.findByStudentId("2026123499")).thenReturn(Optional.of(owner));
        when(loginFailureRepository.countByStudentIdAndAttemptedAtAfter(eq("2026123499"), any(LocalDateTime.class)))
                .thenReturn(20L);
        when(loginFailureRepository.countByIpAndAttemptedAtAfter(eq("203.0.113.60"), any(LocalDateTime.class)))
                .thenReturn(30L);
        when(passwordEncoder.matches("Password1!", "encoded")).thenReturn(true);
        when(refreshSessionService.openSession(any(), org.mockito.ArgumentMatchers.anyBoolean()))
                .thenReturn(new RefreshSessionService.Result(RefreshSessionService.Outcome.ROTATED, "jti", "family"));
        String cookie = deviceTokens.issue(21L, owner.getTokenVersion());

        for (int i = 0; i < 5; i++) {
            assertThatThrownBy(() -> authService.login(new LoginRequest("2026123499", "Password1!", false), "203.0.113.60", cookie))
                    .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                            assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        }
        verify(passwordEncoder, never()).matches(any(), any());

        // From another address the same cookie still lifts the account lock.
        assertThat(authService.login(new LoginRequest("2026123499", "Password1!", false), "203.0.113.61", cookie)
                .deviceToken()).isNotBlank();
    }

    @Test
    void revokedForgedOrSomeoneElsesDeviceCookieLeavesTheAccountLocked() {
        Member owner = member("2026123484", "owner84@example.com");
        Member other = member("2026123485", "other85@example.com");
        when(memberRepository.findById(8L)).thenReturn(Optional.of(owner));
        when(memberRepository.findById(9L)).thenReturn(Optional.of(other));
        when(loginFailureRepository.countByStudentIdAndAttemptedAtAfter(eq("2026123484"), any(LocalDateTime.class)))
                .thenReturn(20L);
        String revoked = deviceTokens.issue(8L, owner.getTokenVersion());
        owner.incrementTokenVersion();
        String forged = revoked.substring(0, revoked.indexOf('.') + 1) + "AAAAAAAAAAAAAAAAAAAAAA";
        String expired = new LoginDeviceTokens("login-throttle-test-secret-with-32-chars",
                Clock.offset(SEOUL_BOUNDARY, LoginDeviceTokens.TTL.negated())).issue(8L, owner.getTokenVersion());
        String someoneElses = deviceTokens.issue(9L, other.getTokenVersion());

        for (String cookie : new String[] {revoked, forged, expired, someoneElses, null}) {
            assertThatThrownBy(() -> authService.login(new LoginRequest("2026123484", "Password1!", false), "203.0.113.43", cookie))
                    .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                            assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        }
        verify(passwordEncoder, never()).matches(any(), any());
    }

    @Test
    void withoutAClientAddressTheAccountLockHoldsEvenForADeviceCookie() {
        Member owner = member("2026123486", "owner86@example.com");
        when(memberRepository.findById(10L)).thenReturn(Optional.of(owner));
        when(loginFailureRepository.countByStudentIdAndAttemptedAtAfter(eq("2026123486"), any(LocalDateTime.class)))
                .thenReturn(5L);

        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123486", "Password1!", false), null,
                deviceTokens.issue(10L, owner.getTokenVersion())))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    @Test
    void successfulLoginsAreCappedPerAccount() {
        Member member = member("2026123487", "member87@example.com");
        org.springframework.test.util.ReflectionTestUtils.setField(member, "id", 11L);
        Member other = member("2026123488", "member88@example.com");
        org.springframework.test.util.ReflectionTestUtils.setField(other, "id", 12L);
        when(memberRepository.findByStudentId("2026123487")).thenReturn(Optional.of(member));
        when(memberRepository.findByStudentId("2026123488")).thenReturn(Optional.of(other));
        when(passwordEncoder.matches("Password1!", "encoded")).thenReturn(true);
        when(refreshSessionService.openSession(any(), org.mockito.ArgumentMatchers.anyBoolean()))
                .thenReturn(new RefreshSessionService.Result(RefreshSessionService.Outcome.ROTATED, "jti", "family"));

        for (int i = 0; i < 10; i++) {
            assertThat(authService.login(new LoginRequest("2026123487", "Password1!", false), "203.0.113.44").deviceToken())
                    .isNotBlank();
        }
        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123487", "Password1!", false), "203.0.113.45"))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                    assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
                    assertThat(ex.getReason()).isEqualTo("로그인 요청이 너무 많습니다. 잠시 후 다시 시도해주세요.");
                });
        verify(refreshSessionService, org.mockito.Mockito.times(10)).openSession(eq("2026123487"), eq(false));
        // Another account is unaffected.
        authService.login(new LoginRequest("2026123488", "Password1!", false), "203.0.113.44");
    }

    @Test
    void aDeviceCookieDoesNotLiftTheSuccessCapAndBothIdentifiersShareIt() {
        Member member = member("2026123491", "member91@example.com");
        org.springframework.test.util.ReflectionTestUtils.setField(member, "id", 15L);
        when(memberRepository.findById(15L)).thenReturn(Optional.of(member));
        when(memberRepository.findByStudentId("2026123491")).thenReturn(Optional.of(member));
        when(memberRepository.findByStudentId("member91@example.com")).thenReturn(Optional.empty());
        when(memberRepository.findByEmailIgnoreCase("member91@example.com")).thenReturn(Optional.of(member));
        when(passwordEncoder.matches("Password1!", "encoded")).thenReturn(true);
        when(refreshSessionService.openSession(any(), org.mockito.ArgumentMatchers.anyBoolean()))
                .thenReturn(new RefreshSessionService.Result(RefreshSessionService.Outcome.ROTATED, "jti", "family"));
        String device = deviceTokens.issue(15L, member.getTokenVersion());

        for (int i = 0; i < 10; i++) {
            String identifier = i % 2 == 0 ? "2026123491" : "member91@example.com";
            authService.login(new LoginRequest(identifier, "Password1!", false), "203.0.113.46", device);
        }
        for (String identifier : new String[] {"2026123491", "member91@example.com"}) {
            assertThatThrownBy(() -> authService.login(new LoginRequest(identifier, "Password1!", false), "203.0.113.46", device))
                    .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
                        assertThat(ex.getReason()).isEqualTo("로그인 요청이 너무 많습니다. 잠시 후 다시 시도해주세요.");
                    });
        }
    }

    @Test
    void deviceCookieIsNotLookedUpWhenAnAddressLimitAlreadyRefuses() {
        when(loginFailureRepository.countByStudentIdAndAttemptedAtAfter(eq("2026123492"), any(LocalDateTime.class)))
                .thenReturn(20L);
        when(loginFailureRepository.countByIpAndAttemptedAtAfter(eq("203.0.113.47"), any(LocalDateTime.class)))
                .thenReturn(30L);

        assertThatThrownBy(() -> authService.login(new LoginRequest("2026123492", "Password1!", false), "203.0.113.47",
                deviceTokens.issue(16L, 0)))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        verify(memberRepository, never()).findById(any());
    }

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

    @Test
    void everyPasswordResetRequestSpendsOneBcryptWhetherOrNotACodeGoesOut() {
        Member cooling = member("2026123495", "cooling95@example.com");
        cooling.setPasswordResetCodeHash("pending");
        cooling.setPasswordResetExpiresAt(LocalDateTime.now(SEOUL_BOUNDARY).plusMinutes(10));
        Member banned = member("2026123496", "banned96@example.com");
        Member sent = member("2026123497", "sent97@example.com");
        when(memberRepository.findWithLockByEmailIgnoreCase("cooling95@example.com")).thenReturn(Optional.of(cooling));
        when(memberRepository.findWithLockByEmailIgnoreCase("banned96@example.com")).thenReturn(Optional.of(banned));
        when(memberRepository.findWithLockByEmailIgnoreCase("sent97@example.com")).thenReturn(Optional.of(sent));
        when(bannedStudentService.isBanned("2026123496")).thenReturn(true);

        // No account, a cooldown, a ban and a code that goes out all cost the caller the same hash.
        for (String email : List.of("nobody95@example.com", "cooling95@example.com", "banned96@example.com", "sent97@example.com")) {
            clearInvocations(passwordEncoder);
            authService.requestPasswordReset(null, email, "198.51.100.80");
            verify(passwordEncoder, times(1)).encode(any());
        }
        verify(memberRepository).save(sent);
        verify(memberRepository, never()).save(cooling);
        verify(memberRepository, never()).save(banned);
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
