package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.AuditLogRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:club-channels-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
@Transactional
class ClubChannelsIntegrationTest {
    private static final String READ = "/api/club-channels";
    private static final String WRITE = "/api/admin/club-channels";
    private static final String ORIGIN = "http://localhost:5173";
    // Made-up addresses only: the repository is public.
    private static final String URL = "https://open.kakao.com/o/example";

    @Autowired MockMvc mockMvc;
    @Autowired MemberRepository members;
    @Autowired AuditLogRepository auditLogs;
    @Autowired JwtTokenProvider tokens;

    @Test
    void membersReadAndOnlySettingsEditorsWrite() throws Exception {
        // A visitor, and an applicant still waiting for approval (no account, so no session), get nothing.
        mockMvc.perform(get(READ)).andExpect(status().isUnauthorized());
        save(null, 0, channel(URL)).andExpect(status().isUnauthorized());
        int n = 0;
        for (Member.Role role : List.of(Member.Role.ASSOCIATE, Member.Role.USER)) {
            Cookie cookie = account("202699300" + n++, role);
            mockMvc.perform(get(READ).cookie(cookie)).andExpect(status().isOk()).andExpect(jsonPath("$.revision").value(0));
            save(cookie, 0, channel(URL)).andExpect(status().isForbidden());
        }
        int revision = 0;
        for (Member.Role role : List.of(Member.Role.OFFICER, Member.Role.VICE_PRESIDENT, Member.Role.ADMIN)) {
            Cookie cookie = account("202699300" + n++, role);
            save(cookie, revision, channel(URL)).andExpect(status().isOk()).andExpect(jsonPath("$.revision").value(++revision));
            mockMvc.perform(get(READ).cookie(cookie)).andExpect(jsonPath("$.channels[0].url").value(URL));
        }
    }

    @Test
    void addressesStayOutOfPublicSettingsAndAuditAndSurviveOtherSaves() throws Exception {
        Cookie admin = account("2026993010", Member.Role.ADMIN);
        save(admin, 0, channel(URL)).andExpect(status().isOk());
        String settings = "{\"semesterLabel\":\"a\",\"recruitmentStatus\":\"b\",\"recruitmentPeriod\":\"c\",\"homeHeroTitle\":\"d\","
                + "\"homeHeroCopy\":\"e\",\"contactLinks\":[{\"label\":\"Mail\",\"href\":\"mailto:test@example.com\"}]}";
        mockMvc.perform(put("/api/admin/site-settings").cookie(admin).header("Origin", ORIGIN).contentType("application/json")
                .content(settings)).andExpect(status().isOk()).andExpect(content().string(not(containsString(URL))));
        mockMvc.perform(get("/api/site-settings")).andExpect(content().string(not(containsString(URL))));
        mockMvc.perform(get(READ).cookie(admin)).andExpect(jsonPath("$.channels[0].url").value(URL));
        // And the other way round: saving channels leaves the other settings alone.
        save(admin, 1, channel(URL)).andExpect(status().isOk());
        mockMvc.perform(get("/api/site-settings")).andExpect(jsonPath("$.semesterLabel").value("a"));
        assertThat(auditLogs.findAll()).anySatisfy(log -> assertThat(log.getAction()).isEqualTo("ADMIN_CLUB_CHANNELS_UPDATE"))
                .allSatisfy(log -> assertThat(String.valueOf(log.getDetail())).doesNotContain("kakao"));
    }

    @Test
    void aSecondSaveFromAnOldCopyIsRefusedAndBadInputIsRejected() throws Exception {
        Cookie admin = account("2026993020", Member.Role.ADMIN);
        String first = save(admin, 0, channel(URL)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        save(admin, 0, "").andExpect(status().isConflict());
        String id = first.replaceAll(".*\"id\":\"([^\"]+)\".*", "$1");
        // The id stays while the address does, and changes with it.
        save(admin, 1, channel(id, "방", URL, "", "OTHER")).andExpect(jsonPath("$.channels[0].id").value(id));
        save(admin, 2, channel(id, "방", URL + "2", "", "OTHER"))
                .andExpect(jsonPath("$.channels[0].id").value(org.hamcrest.Matchers.not(id)));

        for (String url : List.of("javascript:alert(1)", "http://example.com", "https://", "//example.com", "https://a@example.com",
                "https://example.com/a b", "https://example.com/\\n", "https://example.com/" + "a".repeat(481))) {
            save(admin, 3, channel(url)).andExpect(status().isBadRequest());
        }
        save(admin, 3, channel(null, "", URL, "", "MUST")).andExpect(status().isBadRequest());
        save(admin, 3, channel(null, "가".repeat(31), URL, "", "MUST")).andExpect(status().isBadRequest());
        save(admin, 3, channel(null, "방", URL, "가".repeat(81), "MUST")).andExpect(status().isBadRequest());
        save(admin, 3, channel(null, "방\\u0007", URL, "", "MUST")).andExpect(status().isBadRequest());
        save(admin, 3, channel(null, "방", URL, "", "NONE")).andExpect(status().isBadRequest());
        save(admin, 3, String.join(",", java.util.Collections.nCopies(21, channel(URL)))).andExpect(status().isBadRequest());
        save(admin, 3, String.join(",", java.util.Collections.nCopies(20, channel(URL)))).andExpect(status().isOk());
    }

    private ResultActions save(Cookie cookie, int revision, String channels) throws Exception {
        var request = put(WRITE).header("Origin", ORIGIN).contentType("application/json")
                .content("{\"expectedRevision\":" + revision + ",\"channels\":[" + channels + "]}");
        return mockMvc.perform(cookie == null ? request : request.cookie(cookie));
    }

    private static String channel(String url) {
        return channel(null, "공지방", url, "소식이 올라와요", "MUST");
    }

    private static String channel(String id, String name, String url, String description, String group) {
        return "{\"id\":" + (id == null ? "null" : "\"" + id + "\"") + ",\"name\":\"" + name + "\",\"url\":\"" + url
                + "\",\"description\":\"" + description + "\",\"group\":\"" + group + "\"}";
    }

    private Cookie account(String studentId, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("계정");
        member.setEmail(studentId + "@example.com");
        member.setPassword("unused");
        member.setEmailVerified(true);
        member.setRole(role);
        members.saveAndFlush(member);
        return new Cookie("token", tokens.generateToken(studentId, member.getTokenVersion()));
    }
}
