package com.coms.backend.controller;

import com.coms.backend.repository.RecruitAlertSubscriberRepository;
import com.coms.backend.service.RecruitFaqService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:recruit-alert-it;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
@Transactional
class RecruitAlertIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";

    @Autowired MockMvc mvc;
    @Autowired RecruitAlertSubscriberRepository repository;
    @Autowired RecruitFaqService faq;

    private org.springframework.test.web.servlet.ResultActions subscribe(String body) throws Exception {
        return mvc.perform(post("/api/recruit-alerts").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    @Test
    void visitorsSubscribeWithoutAnAccountAndValidationRejectsBadInput() throws Exception {
        // 새 주소와 이미 있는 주소는 응답 본문이 같아 가입 여부가 드러나지 않고, 기존 행은 바뀌지 않는다.
        String fresh = subscribe("{\"email\":\"visitor@example.com\",\"name\":\"방문자\",\"consent\":true}").andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        assertThat(repository.findByEmail("visitor@example.com")).isPresent();
        String existing = subscribe("{\"email\":\"Visitor@Example.com\",\"name\":\"남\",\"consent\":true}").andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        assertThat(existing).isEqualTo(fresh).isNotBlank();
        assertThat(repository.count()).isEqualTo(1);
        assertThat(repository.findByEmail("visitor@example.com").orElseThrow().getName()).isEqualTo("방문자");

        subscribe("{\"email\":\"visitor2@example.com\",\"consent\":false}").andExpect(status().isBadRequest());
        subscribe("{\"email\":\"nope\",\"consent\":true}").andExpect(status().isBadRequest());
        subscribe("{\"consent\":true}").andExpect(status().isBadRequest());
        assertThat(repository.count()).isEqualTo(1);
    }

    @Test
    void confirmAndUnsubscribeWorkByTokenWithoutLogin() throws Exception {
        subscribe("{\"email\":\"v@example.com\",\"consent\":true}").andExpect(status().isAccepted());
        var row = repository.findByEmail("v@example.com").orElseThrow();

        String confirmToken = row.getConfirmToken();
        mvc.perform(post("/api/recruit-alerts/confirm").header("Origin", ORIGIN).param("token", "wrong")).andExpect(status().isNotFound());
        mvc.perform(post("/api/recruit-alerts/confirm").header("Origin", ORIGIN).param("token", confirmToken)).andExpect(status().isOk());
        mvc.perform(post("/api/recruit-alerts/confirm").header("Origin", ORIGIN).param("token", confirmToken)).andExpect(status().isNotFound());

        mvc.perform(get("/api/recruit-alerts/unsubscribe").param("token", row.getUnsubscribeToken())).andExpect(status().isOk());
        assertThat(repository.count()).isEqualTo(1);
        // 메일 서비스의 원클릭은 Origin 없이 POST 한다.
        mvc.perform(post("/api/recruit-alerts/unsubscribe").param("token", row.getUnsubscribeToken())).andExpect(status().isOk());
        assertThat(repository.count()).isZero();
        mvc.perform(get("/api/recruit-alerts/unsubscribe").param("token", row.getUnsubscribeToken())).andExpect(status().isNotFound());
    }

    @Test
    void subscribingIsRateLimitedPerAddress() throws Exception {
        for (int i = 0; i < RecruitAlertController.EMAIL_LIMIT_PER_HOUR; i++) {
            subscribe("{\"email\":\"limit@example.com\",\"consent\":true}").andExpect(status().isAccepted());
        }
        subscribe("{\"email\":\"limit@example.com\",\"consent\":true}").andExpect(status().isTooManyRequests());
    }

    @Test
    void subscriberListExportAndDeleteAreAdminOnly() throws Exception {
        subscribe("{\"email\":\"v@example.com\",\"consent\":true}").andExpect(status().isAccepted());
        Long id = repository.findByEmail("v@example.com").orElseThrow().getId();

        mvc.perform(get("/api/admin/recruit-alerts")).andExpect(status().isUnauthorized());
        for (var member : new String[]{"USER", "OFFICER"}) {
            mvc.perform(get("/api/admin/recruit-alerts").with(user("m").roles(member))).andExpect(status().isForbidden());
            mvc.perform(get("/api/admin/recruit-alerts/export.csv").with(user("m").roles(member))).andExpect(status().isForbidden());
            mvc.perform(delete("/api/admin/recruit-alerts/" + id).header("Origin", ORIGIN).with(user("m").roles(member)))
                    .andExpect(status().isForbidden());
        }
        assertThat(repository.count()).isEqualTo(1);

        mvc.perform(get("/api/admin/recruit-alerts").with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.count").value(1)).andExpect(jsonPath("$.items[0].email").value("v@example.com"));
        assertThat(mvc.perform(get("/api/admin/recruit-alerts/export.csv").with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8))
                .contains("v@example.com");
        mvc.perform(delete("/api/admin/recruit-alerts/" + id).header("Origin", ORIGIN).with(user("admin").roles("ADMIN")))
                .andExpect(status().isNoContent());
        assertThat(repository.count()).isZero();
    }

    @Test
    void faqIsPublicToReadAndReplacingItNeedsAMember() throws Exception {
        faq.replace(java.util.List.of(new RecruitFaqService.Item("질문?", "답.")));
        mvc.perform(get("/api/recruit/faq")).andExpect(status().isOk()).andExpect(jsonPath("$[0].question").value("질문?"));
        String body = "{\"items\":[{\"question\":\"새 질문\",\"answer\":\"새 답\"}]}";
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/api/admin/recruit-faq")
                .header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isUnauthorized());
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/api/admin/recruit-faq")
                .header("Origin", ORIGIN).with(user("m").roles("USER")).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isForbidden());
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/api/admin/recruit-faq")
                .header("Origin", ORIGIN).with(user("admin").roles("ADMIN")).contentType(MediaType.APPLICATION_JSON).content("{\"items\":[]}"))
                .andExpect(status().isBadRequest());
    }
}
