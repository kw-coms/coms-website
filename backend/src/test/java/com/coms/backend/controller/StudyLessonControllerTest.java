package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:study-lessons-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/study-lessons"
})
@AutoConfigureMockMvc
@Transactional
class StudyLessonControllerTest {
    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired JwtTokenProvider tokens;

    private Cookie member(String id, Member.Role role) {
        Member member = new Member();
        member.setStudentId(id);
        member.setName("회원 " + id);
        member.setEmail(id + "@example.invalid");
        member.setPassword("unused");
        member.setRole(role);
        member.setEmailVerified(true);
        members.save(member);
        return new Cookie("token", tokens.generateToken(id, 0));
    }

    @Test
    void guestCannotReadLessonAndMemberCanReadAllCourseMaterialsPrivately() throws Exception {
        mvc.perform(get("/api/study-lessons/sql"))
                .andExpect(status().isUnauthorized());

        Cookie associate = member("2099000018", Member.Role.ASSOCIATE);
        for (String id : new String[]{"web", "arduino", "c", "java", "python", "sql", "app", "git", "prompt", "security", "web-hacking", "app-hacking", "system-hacking", "pwnable", "reversing", "log-analysis", "forensics", "misc", "cs-basics", "linux-basics", "web-intermediate", "c-intermediate", "python-intermediate", "sql-intermediate", "crypto",
                "java-intermediate", "git-intermediate", "app-intermediate", "network", "secure-coding", "android",
                "cpp", "crypto-math", "algo-basics", "algo-intermediate", "algo-math", "python-advanced",
                "java-advanced", "web-advanced", "sql-advanced", "algo-advanced", "cpp-modern", "linux-systems"}) {
            mvc.perform(get("/api/study-lessons/{id}", id).cookie(associate))
                    .andExpect(status().isOk())
                    .andExpect(header().string("Cache-Control", containsString("no-store")))
                    .andExpect(header().string("Cache-Control", containsString("private")))
                    .andExpect(jsonPath("$.html", containsString("<nav class=\"toc\"")));
        }
        mvc.perform(get("/api/study-lessons/unknown").cookie(associate))
                .andExpect(status().isNotFound());
    }
}
