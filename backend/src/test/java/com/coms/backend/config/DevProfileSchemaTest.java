package com.coms.backend.config;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * A fresh local start with the dev profile: Flyway is off there, Hibernate makes the entity tables and
 * application-dev.properties runs the JDBC-only migrations on top. Profile v2 reads member_profiles.background
 * (V158), so a dev start without it could not show a profile or equip anything.
 */
@SpringBootTest(properties = {
        "spring.profiles.active=dev",
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:dev-profile-schema;MODE=PostgreSQL;DB_CLOSE_DELAY=-1;DEFAULT_NULL_ORDERING=HIGH"
})
@AutoConfigureMockMvc
class DevProfileSchemaTest {
    private static final String ORIGIN = "http://localhost:5173";
    private static final String STUDENT = "2099000071";

    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired JwtTokenProvider tokens;

    @Test void aFreshDevDatabaseShowsAProfileAndEquipsABackground() throws Exception {
        Member member = new Member();
        member.setStudentId(STUDENT);
        member.setName("개발 회원");
        member.setEmail(STUDENT + "@example.invalid");
        member.setPassword("unused");
        member.setRole(Member.Role.USER);
        member.setEmailVerified(true);
        members.saveAndFlush(member);
        Cookie cookie = new Cookie("token", tokens.generateToken(STUDENT, 0));

        mvc.perform(get("/api/members/{id}/profile", members.findByStudentId(STUDENT).orElseThrow().getProfileId()).cookie(cookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.background.id").value("bg:plain"));
        mvc.perform(put("/api/members/me/rewards/equip").cookie(cookie).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"featuredBadges\":[],\"background\":\"bg:dots\"}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/members/{id}/profile", members.findByStudentId(STUDENT).orElseThrow().getProfileId()).cookie(cookie))
                .andExpect(jsonPath("$.background.id").value("bg:dots"));
    }
}
