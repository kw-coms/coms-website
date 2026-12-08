package com.coms.backend.controller;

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
import org.springframework.transaction.annotation.Transactional;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:club-cohorts-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/records"
})
@AutoConfigureMockMvc
@Transactional
class ClubCohortIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";

    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired JwtTokenProvider tokens;

    private Member member(String studentId, Member.Role role, String generation) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("회원" + studentId.substring(7));
        member.setEmail(studentId + "@example.invalid");
        member.setPassword("unused");
        member.setRole(role);
        member.setGeneration(generation);
        member.setEmailVerified(true);
        return members.saveAndFlush(member);
    }

    private Cookie login(Member member) {
        return new Cookie("token", tokens.generateToken(member.getStudentId(), 0));
    }

    @Test
    void cardsCountMembersAndAwardsPerGenerationAndOnlyStaffEditTheSummary() throws Exception {
        Member a = member("2099300001", Member.Role.USER, "97");
        member("2099300002", Member.Role.USER, "097");
        member("2099300003", Member.Role.USER, "96");
        Member staff = member("2099300004", Member.Role.OFFICER, null);
        String record = "{\"title\":\"UCPC\",\"category\":\"ALGORITHM\",\"awardedOn\":\"2026-08-20\",\"award\":\"대상\",\"medal\":\"GOLD\","
                + "\"members\":[{\"studentId\":\"2099300001\"}]}";
        mvc.perform(post("/api/records").header("Origin", ORIGIN).cookie(login(staff))
                .contentType(MediaType.APPLICATION_JSON).content(record)).andExpect(status().isOk());

        mvc.perform(get("/api/cohorts"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].generation").value("97"))
                .andExpect(jsonPath("$[0].members").value(2))
                .andExpect(jsonPath("$[0].awards").value(1))
                .andExpect(jsonPath("$[0].events").doesNotExist())
                .andExpect(jsonPath("$[1].generation").value("96"))
                .andExpect(jsonPath("$[1].awards").value(0));

        String summary = "{\"summary\":\"처음 대회에 나간 해\",\"year\":2026}";
        mvc.perform(put("/api/cohorts/97").header("Origin", ORIGIN).cookie(login(a))
                .contentType(MediaType.APPLICATION_JSON).content(summary)).andExpect(status().isForbidden());
        mvc.perform(put("/api/cohorts/97").header("Origin", ORIGIN).cookie(login(staff))
                .contentType(MediaType.APPLICATION_JSON).content(summary))
                .andExpect(status().isOk()).andExpect(jsonPath("$.events").value(0));
        mvc.perform(get("/api/cohorts/97"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.card.summary").value("처음 대회에 나간 해"))
                .andExpect(jsonPath("$.awards.length()").value(1));
        mvc.perform(get("/api/cohorts/12")).andExpect(status().isNotFound());
    }
}
