package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:content-rating-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/content-rating"
})
@AutoConfigureMockMvc
@Transactional
class ContentRatingIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String A = "2026121001";
    private static final String B = "2026121002";
    private static final String ALL = "{\"completed\":true}";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider tokens;
    @Autowired MemberRepository accounts;

    @BeforeEach void setUp() { save(A); save(B); }

    @Test void guestsReadAveragesButCannotWrite() throws Exception {
        mvc.perform(get("/api/ratings/UNIT/sql")).andExpect(status().isOk())
                .andExpect(jsonPath("$.average").doesNotExist()).andExpect(jsonPath("$.count").value(0)).andExpect(jsonPath("$.mine").doesNotExist());
        mvc.perform(put("/api/ratings/UNIT/sql").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content("{\"score\":8}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/ratings/UNIT")).andExpect(status().isOk()).andExpect(jsonPath("$").isEmpty());
    }

    @Test void memberUpsertsAfterHalfTheChaptersAndAveragesAcrossMembers() throws Exception {
        done(A, "sql", "start", "read", "join"); // 3 of 6 chapters = 50%
        rate(A, "sql", 8).andExpect(status().isOk()).andExpect(jsonPath("$.average").value(8.0)).andExpect(jsonPath("$.mine").value(8));
        rate(A, "sql", 9).andExpect(status().isOk()).andExpect(jsonPath("$.count").value(1)).andExpect(jsonPath("$.mine").value(9));
        done(B, "sql", "start", "read", "join", "practice");
        rate(B, "sql", 6).andExpect(status().isOk()).andExpect(jsonPath("$.count").value(2)).andExpect(jsonPath("$.average").value(7.5));
        mvc.perform(get("/api/ratings/UNIT/sql").cookie(cookie(A))).andExpect(jsonPath("$.mine").value(9));
        mvc.perform(get("/api/ratings/UNIT/sql")).andExpect(jsonPath("$.mine").doesNotExist()).andExpect(jsonPath("$.average").value(7.5));
        mvc.perform(get("/api/ratings/UNIT")).andExpect(jsonPath("$[0].id").value("sql")).andExpect(jsonPath("$[0].count").value(2));
    }

    @Test void belowHalfIsRefusedWithAKoreanMessage() throws Exception {
        done(A, "sql", "start", "read"); // 2 of 6
        rate(A, "sql", 8).andExpect(status().isConflict()).andExpect(jsonPath("$.message").value("강의를 절반 이상 학습하면 평점을 남길 수 있어요."));
        mvc.perform(get("/api/ratings/UNIT/sql")).andExpect(jsonPath("$.count").value(0));
    }

    @Test void badScoreKindOrTargetIsRejected() throws Exception {
        done(A, "sql", "start", "read", "join");
        rate(A, "sql", 0).andExpect(status().isBadRequest());
        rate(A, "sql", 11).andExpect(status().isBadRequest());
        mvc.perform(put("/api/ratings/UNIT/sql").cookie(cookie(A)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/ratings/BOGUS/sql")).andExpect(status().isNotFound());
        mvc.perform(get("/api/ratings/BOGUS")).andExpect(status().isNotFound());
        mvc.perform(get("/api/ratings/UNIT/not-a-course")).andExpect(status().isNotFound());
        rate(A, "not-a-course", 5).andExpect(status().isNotFound());
    }

    @Test void deleteRemovesOnlyMyRating() throws Exception {
        done(A, "sql", "start", "read", "join");
        done(B, "sql", "start", "read", "join");
        rate(A, "sql", 10);
        rate(B, "sql", 4);
        mvc.perform(delete("/api/ratings/UNIT/sql").cookie(cookie(A)).header("Origin", ORIGIN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.count").value(1)).andExpect(jsonPath("$.average").value(4.0)).andExpect(jsonPath("$.mine").doesNotExist());
        mvc.perform(delete("/api/ratings/UNIT/sql").header("Origin", ORIGIN)).andExpect(status().isUnauthorized());
    }

    private org.springframework.test.web.servlet.ResultActions rate(String id, String unit, int score) throws Exception {
        return mvc.perform(put("/api/ratings/UNIT/" + unit).cookie(cookie(id)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"score\":" + score + "}"));
    }

    private void done(String id, String course, String... chapters) throws Exception {
        for (String chapter : chapters)
            mvc.perform(put("/api/study-progress/" + course + "/chapters/" + chapter).cookie(cookie(id)).header("Origin", ORIGIN)
                    .contentType(MediaType.APPLICATION_JSON).content(ALL)).andExpect(status().isOk());
    }

    private void save(String studentId) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName(studentId);
        member.setEmail(studentId + "@example.com");
        member.setPassword("test");
        member.setRole(Member.Role.USER);
        accounts.saveAndFlush(member);
    }

    private Cookie cookie(String studentId) { return new Cookie("token", tokens.generateToken(studentId, 0)); }
}
