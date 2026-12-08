package com.coms.backend.service;

import com.coms.backend.domain.RecruitAlertSubscriber;
import com.coms.backend.repository.RecruitAlertSubscriberRepository;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.BeforeEach;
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
        // 두 번째 신청은 10분 안이라 확인 메일을 다시 보내지 않는다(중복 방지).
        verify(mail, times(1)).send(any(MimeMessage.class));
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
        // 확인 토큰은 한 번만 쓸 수 있다.
        assertThatThrownBy(() -> svc.confirm(a.getConfirmToken())).isInstanceOf(ResponseStatusException.class);

        assertThat(svc.exists(a.getUnsubscribeToken())).isTrue();
        svc.unsubscribe(a.getUnsubscribeToken());
        svc.unsubscribe(a.getUnsubscribeToken());
        assertThat(repository.findByEmail("a@example.com")).isEmpty();
    }

    @Test
    void withMailDisabledTheSignupStaysUnconfirmedAndNothingIsSent() {
        service(false, NOW).subscribe("a@example.com", "", true);
        assertThat(repository.findByEmail("a@example.com").orElseThrow().isConfirmed()).isFalse();
        verify(mail, never()).send(any(MimeMessage.class));
    }

    @Test
    void notifiesConfirmedSubscribersOnceWhenRecruitingIsOpen() {
        var svc = service(true, NOW);
        confirmed(svc, "a@example.com");
        confirmed(svc, "b@example.com");
        svc.subscribe("pending@example.com", "", true);

        when(settings.recruitingNow(any())).thenReturn(false);
        assertThat(svc.notifyIfOpen()).isZero();

        when(settings.recruitingNow(any())).thenReturn(true);
        assertThat(svc.notifyIfOpen()).isEqualTo(2);
        assertThat(svc.notifyIfOpen()).isZero();
        assertThat(repository.findByEmail("a@example.com").orElseThrow().getNotifiedAt()).isNotNull();
        assertThat(repository.findByEmail("pending@example.com").orElseThrow().getNotifiedAt()).isNull();
        // 확인 메일 3통 + 모집 알림 2통.
        verify(mail, times(5)).send(any(MimeMessage.class));

    }

    @Test
    void resubmittingAnExistingAddressChangesNothingUntilTheOwnerConfirms() {
        var svc = service(true, NOW);
        svc.subscribe("a@example.com", "본인", true);
        svc.subscribe("a@example.com", "남이 바꿈", true);
        assertThat(repository.findByEmail("a@example.com").orElseThrow().getName()).isEqualTo("본인");

        svc.confirm(repository.findByEmail("a@example.com").orElseThrow().getConfirmToken());
        when(settings.recruitingNow(any())).thenReturn(true);
        svc.notifyIfOpen();
        RecruitAlertSubscriber before = repository.findByEmail("a@example.com").orElseThrow();
        var notified = before.getNotifiedAt();
        assertThat(notified).isNotNull();

        svc.subscribe("a@example.com", "남이 바꿈", true);
        RecruitAlertSubscriber after = repository.findByEmail("a@example.com").orElseThrow();
        assertThat(after.getNotifiedAt()).isEqualTo(notified);
        assertThat(after.getName()).isEqualTo("본인");
        assertThat(svc.notifyIfOpen()).isZero();
    }

    @Test
    void aFailedSendIsRetriedAndMailDisabledSendsNothing() {
        when(settings.recruitingNow(any())).thenReturn(true);
        var svc = service(true, NOW);
        confirmed(svc, "a@example.com");

        doThrow(new org.springframework.mail.MailSendException("down")).when(mail).send(any(MimeMessage.class));
        assertThat(svc.notifyIfOpen()).isZero();
        assertThat(repository.findByEmail("a@example.com").orElseThrow().getNotifiedAt()).isNull();

        org.mockito.Mockito.reset(mail);
        when(mail.createMimeMessage()).thenAnswer(i -> new MimeMessage((Session) null));
        assertThat(service(false, NOW).notifyIfOpen()).isZero();
        assertThat(svc.notifyIfOpen()).isEqualTo(1);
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
    void csvEscapesFormulaCellsAndQuotes() {
        var svc = service(true, NOW);
        svc.subscribe("a@example.com", "=HYPERLINK(\"x\")", true);
        String csv = svc.csv();
        assertThat(csv).startsWith("이메일,이름,확인됨").contains("\"a@example.com\"", "\"'=HYPERLINK(\"\"x\"\")\"");
    }

    private void confirmed(RecruitAlertService svc, String email) {
        svc.subscribe(email, "", true);
        RecruitAlertSubscriber row = repository.findByEmail(email).orElseThrow();
        svc.confirm(row.getConfirmToken());
    }
}
