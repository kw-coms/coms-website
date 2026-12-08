package com.coms.backend.controller;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "mail.enabled=false",
        "spring.datasource.url=jdbc:h2:mem:recruit-alert-mail-off;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
class RecruitAlertMailDisabledIntegrationTest {
    @Autowired MockMvc mvc;

    /** 설정 문제라 주소와 상관없이 모두 같은 503 이다. */
    @Test
    void everyoneGets503WhenMailIsOff() throws Exception {
        for (String email : new String[] {"a@example.com", "b@example.com"}) {
            mvc.perform(post("/api/recruit-alerts").header("Origin", "https://coms.kw.ac.kr").contentType(MediaType.APPLICATION_JSON)
                    .content("{\"email\":\"" + email + "\",\"consent\":true}")).andExpect(status().isServiceUnavailable());
        }
    }
}
