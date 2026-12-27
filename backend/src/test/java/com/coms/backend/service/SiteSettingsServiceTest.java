package com.coms.backend.service;

import com.coms.backend.dto.SiteSettingsRequest;
import com.coms.backend.repository.SiteSettingsRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:site-settings-service-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@Transactional
class SiteSettingsServiceTest {

    @Autowired
    private SiteSettingsService siteSettingsService;

    @Autowired
    private SiteSettingsRepository siteSettingsRepository;

    @BeforeEach
    void setUp() {
        siteSettingsRepository.deleteAll();
    }

    @Test
    void currentCreatesSingletonWithRealDefaultCopy() {
        var current = siteSettingsService.current();

        assertThat(current.semesterLabel()).isEqualTo("2026 Semester Ready");
        assertThat(current.homeHeroCopy()).contains("광운대학교 컴퓨터 학술동아리");
        assertThat(current.recruitmentPeriod()).contains("공식 채널");
        assertThat(current.recruitCohort()).isEqualTo("60기");
        assertThat(current.recruitFee()).isEqualTo("2만원");
        assertThat(current.recruitRoom()).isEqualTo("복지관 403호");
        assertThat(current.recruitHeadline()).isEqualTo("지금 60기 상시 모집 중");
        assertThat(current.contactLinks()).extracting("label")
                .contains("Mail");
        assertThat(siteSettingsRepository.count()).isEqualTo(1);
    }

    @Test
    void publishUpdatesSingletonAndNormalizesContactLinks() {
        var updated = siteSettingsService.publish(new SiteSettingsRequest(
                "  2026-2 운영 중  ",
                "모집 예정",
                "9월 초 별도 공지",
                "새 학기 COM's",
                "함께 공부하고 만드는 운영 공지입니다.",
                List.of(new SiteSettingsRequest.ContactLinkRequest("  문의 메일  ", "  mailto:test@example.com  ")),
                "  inbox@example.com  ",
                "  61기  ", "  3만원  ", "  복지관 405호  ", "  지금 61기 모집 중  "
        ));

        assertThat(updated.semesterLabel()).isEqualTo("2026-2 운영 중");
        assertThat(updated.recruitmentStatus()).isEqualTo("모집 예정");
        assertThat(updated.recruitCohort()).isEqualTo("61기");
        assertThat(updated.recruitFee()).isEqualTo("3만원");
        assertThat(updated.recruitRoom()).isEqualTo("복지관 405호");
        assertThat(updated.recruitHeadline()).isEqualTo("지금 61기 모집 중");
        assertThat(siteSettingsService.current().recruitFee()).isEqualTo("3만원");
        assertThat(updated.contactLinks()).hasSize(1);
        assertThat(updated.contactLinks().get(0).label()).isEqualTo("문의 메일");
        assertThat(updated.contactLinks().get(0).href()).isEqualTo("mailto:test@example.com");
        assertThat(updated.askInboxEmail()).isEqualTo("inbox@example.com");
        assertThat(siteSettingsRepository.count()).isEqualTo(1);

        siteSettingsService.publish(new SiteSettingsRequest(
                "2026-2 운영 중", "모집 예정", "9월 초 별도 공지", "COM's", "함께 공부합니다.",
                List.of(new SiteSettingsRequest.ContactLinkRequest("문의", "mailto:test@example.com")), ""));
        assertThat(siteSettingsService.current().recruitCohort()).isEqualTo("61기");
        assertThat(siteSettingsService.current().recruitFee()).isEqualTo("3만원");
    }

    @Test
    void publishRejectsBlankRequiredCopyAndUnsafeLinks() {
        assertThatThrownBy(() -> siteSettingsService.publish(new SiteSettingsRequest(
                "",
                "모집 예정",
                "9월 초 별도 공지",
                "새 학기 COM's",
                "함께 공부합니다.",
                List.of(new SiteSettingsRequest.ContactLinkRequest("문의", "javascript:alert(1)")),
                ""
        ))).isInstanceOf(ResponseStatusException.class);

        assertThatThrownBy(() -> siteSettingsService.publish(requestWithLink("https://admin@example.com/contact")))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> siteSettingsService.publish(requestWithLink("https://example.com/contact\nspoofed")))
                .isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void existingDiscordLinksStayInAdminSettingsButNeverReachPublicSettings() {
        siteSettingsService.current();
        var settings = siteSettingsRepository.findById(1L).orElseThrow();
        settings.setContactLinksJson("""
                [{"label":"Mail","href":"mailto:test@example.com"},
                 {"label":"Discord","href":"https://discord.gg/coms"},
                 {"label":"Discord subdomain","href":"https://invite.discord.com/coms"},
                 {"label":"Community","href":"https://example.com/community"}]
                """);
        siteSettingsRepository.save(settings);

        assertThat(siteSettingsService.current().contactLinks()).extracting("label")
                .containsExactly("Mail", "Community");
        assertThat(siteSettingsService.adminCurrent().contactLinks()).extracting("label")
                .containsExactly("Mail", "Discord", "Discord subdomain", "Community");
        assertThat(siteSettingsRepository.findById(1L).orElseThrow().getContactLinksJson())
                .contains("https://discord.gg/coms");
        siteSettingsService.publish(new SiteSettingsRequest(
                "Updated term", "모집 예정", "별도 공지", "COM's", "학술 활동을 소개합니다.",
                List.of(
                        new SiteSettingsRequest.ContactLinkRequest("Mail", "mailto:test@example.com"),
                        new SiteSettingsRequest.ContactLinkRequest("Discord", "https://discord.gg/coms"),
                        new SiteSettingsRequest.ContactLinkRequest("Discord subdomain", "https://invite.discord.com/coms"),
                        new SiteSettingsRequest.ContactLinkRequest("Community", "https://example.com/community")), ""));
        assertThat(siteSettingsService.adminCurrent().contactLinks()).hasSize(4);
        assertThat(siteSettingsService.current().contactLinks()).extracting("label")
                .containsExactly("Mail", "Community");
    }

    @Test
    void publicContactLinksRejectDiscordHostsWithoutBlockingLookalikeHosts() {
        for (String href : List.of(
                "https://discord.gg/coms",
                "https://Discord.COM/invite/coms",
                "https://discordapp.com/invite/coms",
                "https://join.discord.gg/invite/coms",
                "https://discord.com./invite/coms")) {
            assertThatThrownBy(() -> siteSettingsService.publish(requestWithLink(href)))
                    .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                        assertThat(ex.getStatusCode().value()).isEqualTo(400);
                        assertThat(ex.getReason()).contains("회원 전용");
                    });
        }
        assertThat(siteSettingsService.publish(requestWithLink("https://discord.com.example.org/info"))
                .contactLinks().get(0).href()).isEqualTo("https://discord.com.example.org/info");
    }

    private SiteSettingsRequest requestWithLink(String href) {
        return new SiteSettingsRequest(
                "2026-2 운영 중",
                "모집 예정",
                "9월 초 별도 공지",
                "새 학기 COM's",
                "함께 공부합니다.",
                List.of(new SiteSettingsRequest.ContactLinkRequest("문의", href)),
                ""
        );
    }

    @Test
    void askInboxCanBeClearedAndRejectsHeaderInjection() {
        siteSettingsService.publish(new SiteSettingsRequest(
                "Semester", "모집 예정", "별도 공지", "COM's", "설명입니다.",
                List.of(new SiteSettingsRequest.ContactLinkRequest("Mail", "mailto:test@example.com")),
                "inbox@example.com"));
        assertThat(siteSettingsService.adminCurrent().askInboxEmail()).isEqualTo("inbox@example.com");
        assertThat(new SiteSettingsService(siteSettingsRepository, true).current().askEnabled()).isTrue();

        assertThatThrownBy(() -> siteSettingsService.publish(new SiteSettingsRequest(
                "Semester", "모집 예정", "별도 공지", "COM's", "설명입니다.",
                List.of(new SiteSettingsRequest.ContactLinkRequest("Mail", "mailto:test@example.com")),
                "inbox@example.com\r\nBcc: attacker@example.com")))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode().value()).isEqualTo(400));
        assertThatThrownBy(() -> siteSettingsService.publish(new SiteSettingsRequest(
                "Semester", "모집 예정", "별도 공지", "COM's", "설명입니다.",
                List.of(new SiteSettingsRequest.ContactLinkRequest("Mail", "mailto:test@example.com")),
                "group:test@example.com,other@example.com;")))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode().value()).isEqualTo(400));

        siteSettingsService.publish(new SiteSettingsRequest(
                "Semester", "모집 예정", "별도 공지", "COM's", "설명입니다.",
                List.of(new SiteSettingsRequest.ContactLinkRequest("Mail", "mailto:test@example.com")),
                ""));
        assertThat(siteSettingsService.adminCurrent().askInboxEmail()).isEmpty();
        assertThat(siteSettingsService.current().askEnabled()).isFalse();
    }
}
