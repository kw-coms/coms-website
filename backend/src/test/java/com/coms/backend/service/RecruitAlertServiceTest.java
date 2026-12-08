package com.coms.backend.service;

import com.coms.backend.domain.RecruitAlertSubscriber;
import com.coms.backend.repository.RecruitAlertSubscriberRepository;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.BeforeEach;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:recruit-alert-service-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@Transactional
class RecruitAlertServiceTest {
    private static final ZoneId KST = ZoneId.of("Asia/Seoul");
    private static final Clock NOW = Clock.fixed(Instant.parse("2026-12-09T03:00:00Z"), KST);

    @Autowired RecruitAlertSubscriberRepository repository;
    JavaMailSender mail = mock(JavaMailSender.class);
    SiteSettingsService settings = mock(SiteSettingsService.class);

    @BeforeEach
    void setUp() {
        repository.deleteAll();
        when(mail.createMimeMessage()).thenAnswer(i -> new MimeMessage((Session) null));
    }

    RecruitAlertService service(boolean mailEnabled, Clock clock) {
        return new RecruitAlertService(repository, settings, mail, clock, mailEnabled, "no-reply@example.com", "https://example.test", true, 365);
    }

    @Test
    void subscribeNeedsConsentAndAValidAddressAndNormalizesCase() {
        var svc = service(true, NOW);
        assertThatThrownBy(() -> svc.subscribe("a@example.com", "", false)).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> svc.subscribe("not-an-email", "", true)).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> svc.subscribe("a@example.com", "x".repeat(61), true)).isInstanceOf(ResponseStatusException.class);

        svc.subscribe("  Hong@Example.COM ", "홍길동", true);
        svc.subscribe("hong@example.com", "홍길동", true);
        assertThat(repository.count()).isEqualTo(1);
        var row = repository.findByEmail("hong@example.com").orElseThrow();
        assertThat(row.isConfirmed()).isFalse();
        // 요청 안에서는 메일을 보내지 않는다: 대기 표시만 남는다.
        assertThat(row.isConfirmMailPending()).isTrue();
        verify(mail, never()).send(any(MimeMessage.class));
        // 스케줄러가 한 번만 보낸다.
        assertThat(svc.sendPendingConfirmations()).isEqualTo(1);
        assertThat(svc.sendPendingConfirmations()).isZero();
        verify(mail, times(1)).send(any(MimeMessage.class));
    }

    @Test
    void theMailCarriesTokensInTheFragmentNotInTheQuery() throws Exception {
        var svc = service(true, NOW);
        svc.subscribe("a@example.com", "", true);
        svc.sendPendingConfirmations();
        var row = repository.findByEmail("a@example.com").orElseThrow();
        ArgumentCaptor<MimeMessage> sent = ArgumentCaptor.forClass(MimeMessage.class);
        verify(mail).send(sent.capture());
        String text = (String) sent.getValue().getContent();
        assertThat(text).contains("https://example.test/recruit/alerts/confirm#t=" + row.getConfirmToken())
                .contains("https://example.test/recruit/alerts/unsubscribe#t=" + row.getUnsubscribeToken())
                .doesNotContain("?token=");
    }

    @Test
    void tokensAreLongRandomAndSinglePurpose() {
        var svc = service(true, NOW);
        svc.subscribe("a@example.com", "", true);
        svc.subscribe("b@example.com", "", true);
        var a = repository.findByEmail("a@example.com").orElseThrow();
        var b = repository.findByEmail("b@example.com").orElseThrow();
        assertThat(a.getConfirmToken()).hasSize(43).matches("[A-Za-z0-9_-]+").isNotEqualTo(b.getConfirmToken());
        assertThat(a.getUnsubscribeToken()).hasSize(43).isNotEqualTo(a.getConfirmToken());

        // 수신 거부 토큰으로는 확인할 수 없고, 확인 토큰으로는 삭제할 수 없다.
        assertThatThrownBy(() -> svc.confirm(a.getUnsubscribeToken())).isInstanceOf(ResponseStatusException.class);
        svc.unsubscribe(a.getConfirmToken());
        assertThat(repository.findByEmail("a@example.com")).isPresent();

        svc.confirm(a.getConfirmToken());
        assertThat(repository.findByEmail("a@example.com").orElseThrow().isConfirmed()).isTrue();

        svc.unsubscribe(a.getUnsubscribeToken());
        svc.unsubscribe(a.getUnsubscribeToken());
        assertThat(repository.findByEmail("a@example.com")).isEmpty();
    }

    @Test
    void confirmingTwiceStillSucceeds() {
        var svc = service(true, NOW);
        svc.subscribe("a@example.com", "", true);
        String token = repository.findByEmail("a@example.com").orElseThrow().getConfirmToken();
        svc.confirm(token);
        svc.confirm(token);
        assertThat(repository.findByEmail("a@example.com").orElseThrow().isConfirmed()).isTrue();
    }

    @Test
    void anExpiredConfirmLinkIsRejectedEvenBeforeThePurgeRuns_andResubmittingIssuesANewOne() {
        var svc = service(true, NOW);
        svc.subscribe("a@example.com", "", true);
        String old = repository.findByEmail("a@example.com").orElseThrow().getConfirmToken();

        var later = service(true, Clock.offset(NOW, Duration.ofDays(3)));
        assertThatThrownBy(() -> later.confirm(old)).isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.GONE));
        assertThat(repository.findByEmail("a@example.com").orElseThrow().isConfirmed()).isFalse();

        later.subscribe("a@example.com", "", true);
        var row = repository.findByEmail("a@example.com").orElseThrow();
        assertThat(row.getConfirmToken()).isNotEqualTo(old);
        assertThat(row.isConfirmMailPending()).isTrue();
        later.confirm(row.getConfirmToken());
        assertThat(repository.findByEmail("a@example.com").orElseThrow().isConfirmed()).isTrue();
    }

    @Test
    void withMailDisabledEveryoneGetsTheSame503AndNothingIsStored() {
        var svc = service(false, NOW);
        for (String email : new String[] {"a@example.com", "b@example.com"}) {
            assertThatThrownBy(() -> svc.subscribe(email, "", true)).isInstanceOfSatisfying(ResponseStatusException.class,
                    e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE));
        }
        assertThat(repository.count()).isZero();
        verify(mail, never()).send(any(MimeMessage.class));
    }

    @Test
    void aRaceOnTheSameAddressIsSwallowedSoTheResponseStaysTheSame() {
        var repo = mock(RecruitAlertSubscriberRepository.class);
        when(repo.findByEmail("a@example.com")).thenReturn(Optional.empty());
        when(repo.save(any())).thenThrow(new DataIntegrityViolationException("duplicate"));
        var svc = new RecruitAlertService(repo, settings, mail, NOW, true, "no-reply@example.com", "https://example.test", true, 365);
        svc.subscribe("a@example.com", "", true);
    }

    @Test
    void confirmationMailsAreCappedPerHourAndTheRestWaitForTheNextWindow() {
        var svc = service(true, NOW);
        for (int i = 0; i < 70; i++) svc.subscribe("u" + i + "@example.com", "", true);
        assertThat(svc.sendPendingConfirmations()).isEqualTo(60);
        assertThat(svc.sendPendingConfirmations()).isZero();
        assertThat(repository.findAll().stream().filter(RecruitAlertSubscriber::isConfirmMailPending).count()).isEqualTo(10);

        var nextHour = service(true, Clock.offset(NOW, Duration.ofMinutes(61)));
        assertThat(nextHour.sendPendingConfirmations()).isEqualTo(10);
    }

    @Test
    void aFailedConfirmationMailIsRetriedWithBackoffAndGivenUpAfterTheLimit() {
        var svc = service(true, NOW);
        svc.subscribe("a@example.com", "", true);
        doThrow(new org.springframework.mail.MailSendException("down")).when(mail).send(any(MimeMessage.class));

        assertThat(svc.sendPendingConfirmations()).isZero();
        var row = repository.findByEmail("a@example.com").orElseThrow();
        assertThat(row.isConfirmMailPending()).isTrue();
        assertThat(row.getConfirmMailAttempts()).isEqualTo(1);
        // 백오프 중에는 같은 시각에 다시 시도하지 않는다.
        assertThat(svc.sendPendingConfirmations()).isZero();
        assertThat(repository.findByEmail("a@example.com").orElseThrow().getConfirmMailAttempts()).isEqualTo(1);

        long minutes = 0;
        for (int attempt = 2; attempt <= RecruitAlertService.CONFIRM_MAX_ATTEMPTS; attempt++) {
            minutes += 60;
            service(true, Clock.offset(NOW, Duration.ofMinutes(minutes))).sendPendingConfirmations();
        }
        assertThat(repository.findByEmail("a@example.com").orElseThrow().isConfirmMailPending()).isFalse();

        // 메일이 복구된 뒤 다시 신청하면 처음부터 다시 대기한다.
        org.mockito.Mockito.reset(mail);
        when(mail.createMimeMessage()).thenAnswer(i -> new MimeMessage((Session) null));
        var recovered = service(true, Clock.offset(NOW, Duration.ofMinutes(minutes + 11)));
        recovered.subscribe("a@example.com", "", true);
        assertThat(recovered.sendPendingConfirmations()).isEqualTo(1);
    }

    @Test
    void notifiesConfirmedSubscribersOnceThenDeletesThemWhenRecruitingIsOpen() {
        var svc = service(true, NOW);
        confirmed(svc, "a@example.com");
        confirmed(svc, "b@example.com");
        svc.subscribe("pending@example.com", "", true);
        svc.sendPendingConfirmations();

        when(settings.recruitingNow(any())).thenReturn(false);
        assertThat(svc.notifyIfOpen()).isZero();

        when(settings.recruitingNow(any())).thenReturn(true);
        assertThat(svc.notifyIfOpen()).isEqualTo(2);
        assertThat(svc.notifyIfOpen()).isZero();
        // 알린 신청은 목적이 끝나 지운다. 확인 안 한 신청은 남는다.
        assertThat(repository.findByEmail("a@example.com")).isEmpty();
        assertThat(repository.findByEmail("b@example.com")).isEmpty();
        assertThat(repository.findByEmail("pending@example.com")).isPresent();
        // 확인 전인 신청에 확인 메일 1통 + 확인된 둘에게 모집 알림 2통(확인한 신청은 확인 메일이 필요 없다).
        verify(mail, times(3)).send(any(MimeMessage.class));
    }

    @Test
    void resubmittingAnExistingAddressChangesNothing() {
        var svc = service(true, NOW);
        svc.subscribe("a@example.com", "본인", true);
        svc.subscribe("a@example.com", "남이 바꿈", true);
        assertThat(repository.findByEmail("a@example.com").orElseThrow().getName()).isEqualTo("본인");

        svc.confirm(repository.findByEmail("a@example.com").orElseThrow().getConfirmToken());
        var before = repository.findByEmail("a@example.com").orElseThrow();
        String token = before.getConfirmToken();

        svc.subscribe("a@example.com", "남이 바꿈", true);
        var after = repository.findByEmail("a@example.com").orElseThrow();
        assertThat(after.getName()).isEqualTo("본인");
        assertThat(after.isConfirmed()).isTrue();
        assertThat(after.isConfirmMailPending()).isFalse();
        assertThat(after.getConfirmToken()).isEqualTo(token);
        assertThat(after.getConfirmedAt()).isEqualTo(before.getConfirmedAt());
    }

    @Test
    void aFailedOpenNoticeKeepsTheRowForTheNextRun() {
        when(settings.recruitingNow(any())).thenReturn(true);
        var svc = service(true, NOW);
        confirmed(svc, "a@example.com");

        doThrow(new org.springframework.mail.MailSendException("down")).when(mail).send(any(MimeMessage.class));
        assertThat(svc.notifyIfOpen()).isZero();
        assertThat(repository.findByEmail("a@example.com")).isPresent();

        org.mockito.Mockito.reset(mail);
        when(mail.createMimeMessage()).thenAnswer(i -> new MimeMessage((Session) null));
        assertThat(service(false, NOW).notifyIfOpen()).isZero();
        assertThat(svc.notifyIfOpen()).isEqualTo(1);
        assertThat(repository.findByEmail("a@example.com")).isEmpty();
    }

    @Test
    void retentionDeletesYearOldAndStaleUnconfirmedSubscriptions() {
        var svc = service(true, NOW);
        confirmed(svc, "fresh@example.com");
        svc.subscribe("unconfirmed@example.com", "", true);

        assertThat(service(true, Clock.offset(NOW, Duration.ofDays(2))).purge()).isZero();
        assertThat(service(true, Clock.offset(NOW, Duration.ofDays(4))).purge()).isEqualTo(1);
        assertThat(repository.findByEmail("unconfirmed@example.com")).isEmpty();
        assertThat(service(true, Clock.offset(NOW, Duration.ofDays(366))).purge()).isEqualTo(1);
        assertThat(repository.count()).isZero();
    }

    @Test
    void csvStartsWithABomAndEscapesFormulaCellsAndQuotes() {
        var svc = service(true, NOW);
        svc.subscribe("a@example.com", "=HYPERLINK(\"x\")", true);
        String csv = svc.csv();
        assertThat(csv).startsWith("\uFEFF이메일,이름,확인됨").contains("\"a@example.com\"", "\"'=HYPERLINK(\"\"x\"\")\"");
    }

    private void confirmed(RecruitAlertService svc, String email) {
        svc.subscribe(email, "", true);
        RecruitAlertSubscriber row = repository.findByEmail(email).orElseThrow();
        svc.confirm(row.getConfirmToken());
    }
}
