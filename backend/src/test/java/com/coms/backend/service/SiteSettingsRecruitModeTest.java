package com.coms.backend.service;

import com.coms.backend.dto.SiteSettingsRequest;
import com.coms.backend.repository.SiteSettingsRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:site-settings-recruit-mode;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@Transactional
class SiteSettingsRecruitModeTest {
    @Autowired SiteSettingsService service;
    @Autowired SiteSettingsRepository repository;

    @BeforeEach
    void clean() {
        repository.deleteAll();
    }

    private SiteSettingsRequest request(String mode, LocalDateTime start, LocalDateTime end, String applyUrl) {
        return new SiteSettingsRequest("학기", "상태", "기간", "COM's", "소개",
                List.of(new SiteSettingsRequest.ContactLinkRequest("Mail", "mailto:a@example.com")), null,
                null, null, null, null, mode, start, end, applyUrl);
    }

    @Test
    void defaultsToAlwaysOpenSoNothingChangesForExistingData() {
        var current = service.current();
        assertThat(current.recruitMode()).isEqualTo("ALWAYS_OPEN");
        assertThat(current.recruitApplyUrl()).isEmpty();
        assertThat(service.recruitingNow(LocalDateTime.of(2026, 12, 9, 12, 0))).isTrue();
    }

    @Test
    void periodNeedsStartBeforeEndAndDecidesRecruitingNowInKst() {
        LocalDateTime start = LocalDateTime.of(2026, 12, 20, 9, 0);
        LocalDateTime end = LocalDateTime.of(2026, 12, 27, 18, 0);
        assertThatThrownBy(() -> service.publish(request("PERIOD", null, null, null))).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> service.publish(request("PERIOD", end, start, null))).isInstanceOf(ResponseStatusException.class);

        var saved = service.publish(request("PERIOD", start, end, "https://forms.example.com/apply"));
        assertThat(saved.recruitMode()).isEqualTo("PERIOD");
        assertThat(saved.recruitStartAt()).isEqualTo(start);
        assertThat(saved.recruitApplyUrl()).isEqualTo("https://forms.example.com/apply");
        assertThat(service.recruitingNow(start.minusMinutes(1))).isFalse();
        assertThat(service.recruitingNow(start)).isTrue();
        assertThat(service.recruitingNow(end.minusMinutes(1))).isTrue();
        assertThat(service.recruitingNow(end)).isFalse();

        service.publish(request("CLOSED", null, null, null));
        assertThat(service.recruitingNow(start.plusHours(1))).isFalse();
        assertThat(service.current().recruitMode()).isEqualTo("CLOSED");
        // 모드를 보내지 않으면 지금 값을 유지한다.
        service.publish(request(null, null, null, null));
        assertThat(service.current().recruitMode()).isEqualTo("CLOSED");
    }

    @Test
    void applyLinkMustBeHttp() {
        assertThatThrownBy(() -> service.publish(request("ALWAYS_OPEN", null, null, "javascript:alert(1)")))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> service.publish(request("ALWAYS_OPEN", null, null, "mailto:a@example.com")))
                .isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void applicationsAreAcceptedOnlyAlwaysOrInsideThePeriodStartInclusiveEndExclusive() {
        LocalDateTime start = LocalDateTime.of(2026, 12, 20, 9, 0);
        LocalDateTime end = LocalDateTime.of(2026, 12, 27, 18, 0);
        // 설정 행이 없으면 기존 동작대로 받는다.
        assertThat(service.acceptingApplications(start)).isTrue();

        service.publish(request("ALWAYS_OPEN", null, null, null));
        assertThat(service.acceptingApplications(start.minusYears(1))).isTrue();

        service.publish(request("PERIOD", start, end, null));
        assertThat(service.acceptingApplications(start.minusSeconds(1))).isFalse();
        assertThat(service.acceptingApplications(start)).isTrue();
        assertThat(service.acceptingApplications(end.minusSeconds(1))).isTrue();
        assertThat(service.acceptingApplications(end)).isFalse();

        service.publish(request("CLOSED", null, null, null));
        assertThat(service.acceptingApplications(start.plusDays(1))).isFalse();
    }

    @Test
    void recruitPeriodsMustBeWholeMinutesAndAMissingRowCountsAsOpenInOnePlace() {
        LocalDateTime start = LocalDateTime.of(2026, 12, 20, 9, 0);
        LocalDateTime end = LocalDateTime.of(2026, 12, 27, 18, 0);
        // 설정 행이 없으면 알림 발송과 지원서 접수가 같은 답(열림)을 한다.
        assertThat(repository.count()).isZero();
        assertThat(service.recruitingNow(start)).isTrue();
        assertThat(service.acceptingApplications(start)).isEqualTo(service.recruitingNow(start));
        assertThatThrownBy(() -> service.publish(request("PERIOD", start.withSecond(30), end, null)))
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> assertThat(e.getStatusCode().value()).isEqualTo(400));
        assertThatThrownBy(() -> service.publish(request("PERIOD", start, end.withNano(1), null))).isInstanceOf(ResponseStatusException.class);

    }
}
