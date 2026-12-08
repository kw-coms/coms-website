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
        "mail.enabled=true",
        "coms.recruit-alerts.confirm-mail-cron=-",
        "spring.datasource.url=jdbc:h2:mem:recruit-alert-it;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
@Transactional
class RecruitAlertIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";

    private static int nextClient = 1;
    private final String client = "10.9." + (nextClient / 250) + "." + (nextClient++ % 250 + 1);

    @Autowired MockMvc mvc;
    @Autowired RecruitAlertSubscriberRepository repository;
    @Autowired RecruitFaqService faq;

    // 컨트롤러의 IP 제한은 인스턴스 하나를 모든 테스트가 쓰므로, 테스트마다 다른 접속 주소로 보낸다.
    private org.springframework.test.web.servlet.request.RequestPostProcessor fromClient() {
        return request -> { request.setRemoteAddr(client); return request; };
    }

    private org.springframework.test.web.servlet.ResultActions subscribe(String body) throws Exception {
        return mvc.perform(post("/api/recruit-alerts").with(fromClient()).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content(body));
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
    void theResponseIsIdenticalForNewExistingAndConfirmedAddresses() throws Exception {
        String body = "{\"email\":\"same@example.com\",\"consent\":true}";
        String fresh = subscribe(body).andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        String existing = subscribe(body).andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        var row = repository.findByEmail("same@example.com").orElseThrow();
        mvc.perform(post("/api/recruit-alerts/confirm").with(fromClient()).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"token\":\"" + row.getConfirmToken() + "\"}")).andExpect(status().isOk());
        String confirmed = subscribe(body).andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        assertThat(existing).isEqualTo(fresh);
        assertThat(confirmed).isEqualTo(fresh).contains("몇 분 안에 도착합니다");
        assertThat(repository.count()).isEqualTo(1);
    }

    @Test
    void confirmAndUnsubscribeTakeTheTokenInTheBodyWithoutLogin() throws Exception {
        subscribe("{\"email\":\"v@example.com\",\"consent\":true}").andExpect(status().isAccepted());
        var row = repository.findByEmail("v@example.com").orElseThrow();
        String confirm = "/api/recruit-alerts/confirm";
        String unsub = "/api/recruit-alerts/unsubscribe";

        postToken(confirm, "wrong").andExpect(status().isNotFound());
        postToken(confirm, row.getConfirmToken()).andExpect(status().isOk());
        // 이미 확인된 링크를 다시 눌러도 성공이다.
        postToken(confirm, row.getConfirmToken()).andExpect(status().isOk());
        // 쿼리스트링 토큰은 받지 않는다.
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(confirm).header("Origin", ORIGIN).param("token", row.getConfirmToken()))
                .andExpect(status().isBadRequest());
        mvc.perform(get(unsub).param("token", row.getUnsubscribeToken())).andExpect(status().is4xxClientError());

        assertThat(repository.count()).isEqualTo(1);
        postToken(unsub, row.getUnsubscribeToken()).andExpect(status().isOk());
        assertThat(repository.count()).isZero();
        postToken(unsub, row.getUnsubscribeToken()).andExpect(status().isOk());
    }

    private org.springframework.test.web.servlet.ResultActions postToken(String path, String token) throws Exception {
        return mvc.perform(post(path).with(fromClient()).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content("{\"token\":\"" + token + "\"}"));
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
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/api/admin/recruit-faq")
                .header("Origin", ORIGIN).with(user("admin").roles("ADMIN")).contentType(MediaType.APPLICATION_JSON).content("{\"items\":[null]}"))
                .andExpect(status().isBadRequest());
    }
}
