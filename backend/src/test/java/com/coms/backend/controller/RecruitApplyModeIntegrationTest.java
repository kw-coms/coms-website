package com.coms.backend.controller;

import com.coms.backend.dto.SiteSettingsRequest;
import com.coms.backend.repository.RecruitApplicationRepository;
import com.coms.backend.service.SiteSettingsService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:recruit-apply-mode;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
@Transactional
class RecruitApplyModeIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String BODY = "{\"name\":\"홍길동\",\"studentId\":\"2026000001\",\"department\":\"컴퓨터정보공학부\","
            + "\"phone\":\"010-0000-0000\",\"email\":\"a@example.com\",\"motive\":\"배우고 싶어요\",\"expectation\":\"성장\"}";

    @Autowired MockMvc mvc;
    @Autowired SiteSettingsService settings;
    @Autowired RecruitApplicationRepository applications;
    @Autowired Clock clock;

    private void mode(String mode, LocalDateTime start, LocalDateTime end) {
        settings.publish(new SiteSettingsRequest("학기", "상태", "기간", "COM's", "소개",
                List.of(new SiteSettingsRequest.ContactLinkRequest("Mail", "mailto:a@example.com")), null,
                null, null, null, null, mode, start, end, null));
    }

    private org.springframework.test.web.servlet.ResultActions apply() throws Exception {
        return mvc.perform(post("/api/recruit/apply").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content(BODY));
    }

    private void rejected() throws Exception {
        long before = applications.count();
        apply().andExpect(status().isConflict()).andExpect(jsonPath("$.message").value("지금은 모집 기간이 아닙니다."));
        assertThat(applications.count()).isEqualTo(before);
    }

    @Test
    void alwaysOpenAcceptsAndClosedRejects() throws Exception {
        mode("ALWAYS_OPEN", null, null);
        apply().andExpect(status().isOk());
        assertThat(applications.count()).isEqualTo(1);

        mode("CLOSED", null, null);
        rejected();
    }

    @Test
    void periodAcceptsOnlyInsideTheWindowInSeoulTime() throws Exception {
        LocalDateTime now = LocalDateTime.now(clock).truncatedTo(java.time.temporal.ChronoUnit.MINUTES);
        mode("PERIOD", now.plusDays(1), now.plusDays(2));
        rejected();

        mode("PERIOD", now.minusDays(2), now.minusDays(1));
        rejected();

        mode("PERIOD", now.minusDays(1), now.plusDays(1));
        apply().andExpect(status().isOk());
        assertThat(applications.count()).isEqualTo(1);
    }
}
