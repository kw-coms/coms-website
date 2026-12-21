package com.coms.backend.controller;

import com.coms.backend.domain.ClubActivity;
import com.coms.backend.domain.Member;
import com.coms.backend.repository.ClubActivityRepository;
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
    @Autowired ClubActivityRepository activities;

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

    @Autowired com.coms.backend.service.CohortListCache listCache;

    // Tests roll back, so the after-commit eviction never fires; start each one from an empty cache.
    @org.junit.jupiter.api.BeforeEach
    void emptyListCache() {
        listCache.clear();
    }

    private void activity(String title, boolean onTimeline) {
        ClubActivity activity = new ClubActivity();
        activity.setTitle(title);
        activity.setEventDate(java.time.LocalDate.of(2026, 4, 1));
        activity.setShowOnTimeline(onTimeline);
        activity.setCreatedBy("2099300012");
        activity.setCreatedByName("운영진");
        activities.saveAndFlush(activity);
    }

    @Test
    void aVisitorNeverSeesAHiddenActivityOrAPendingAward() throws Exception {
        Member regular = member("2099300011", Member.Role.USER, "95");
        Member staff = member("2099300012", Member.Role.OFFICER, null);
        mvc.perform(put("/api/cohorts/95").header("Origin", ORIGIN).cookie(login(staff))
                .contentType(MediaType.APPLICATION_JSON).content("{\"summary\":\"\",\"year\":2026}")).andExpect(status().isOk());
        activity("공개 세미나", true);
        activity("비공개 운영 회의", false);
        String body = "{\"title\":\"미승인 대회\",\"category\":\"ALGORITHM\",\"awardedOn\":\"2026-05-01\",\"award\":\"대상\","
                + "\"members\":[{\"studentId\":\"2099300011\"}]}";
        mvc.perform(post("/api/records/submissions").header("Origin", ORIGIN).cookie(login(regular))
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isOk());

        String visitor = mvc.perform(get("/api/cohorts/95")).andExpect(status().isOk())
                .andExpect(jsonPath("$.card.events").value(1))
                .andExpect(jsonPath("$.card.awards").value(0))
                .andExpect(jsonPath("$.awards.length()").value(0))
                .andReturn().getResponse().getContentAsString();
        org.assertj.core.api.Assertions.assertThat(visitor).contains("공개 세미나").doesNotContain("비공개 운영 회의").doesNotContain("미승인 대회");
        mvc.perform(get("/api/cohorts")).andExpect(jsonPath("$[0].events").value(1)).andExpect(jsonPath("$[0].awards").value(0));
        mvc.perform(get("/api/cohorts").cookie(login(regular))).andExpect(jsonPath("$[0].events").value(2)).andExpect(jsonPath("$[0].awards").value(0));
    }

    @Test
    void aRegularMemberCannotUploadACoverAndHiddenGroupsAreNeverCounted() throws Exception {
        Member regular = member("2099300021", Member.Role.USER, "94");
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(64, 48, java.awt.image.BufferedImage.TYPE_INT_RGB), "jpg", out);
        var file = new org.springframework.mock.web.MockMultipartFile("file", "c.jpg", "image/jpeg", out.toByteArray());
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart("/api/cohorts/94/cover").file(file)
                .header("Origin", ORIGIN).cookie(login(regular)).with(r -> {
                    r.setContent(new byte[1024]);
                    return r;
                })).andExpect(status().isForbidden());
        mvc.perform(get("/api/cohorts/94/cover")).andExpect(status().isNotFound());
    }

    @Test
    void detailSourceDataIsCachedPerAudienceAndClearedByAWrite() throws Exception {
        Member regular = member("2099300031", Member.Role.USER, "93");
        Member staff = member("2099300032", Member.Role.OFFICER, null);
        String year = "{\"summary\":\"\",\"year\":2026}";
        mvc.perform(put("/api/cohorts/93").header("Origin", ORIGIN).cookie(login(staff))
                .contentType(MediaType.APPLICATION_JSON).content(year)).andExpect(status().isOk());
        activity("공개 행사", true);
        activity("운영진 전용 행사", false);

        // A member loads first: the visitor must still not get the hidden event the member's cached data has.
        mvc.perform(get("/api/cohorts/93").cookie(login(regular))).andExpect(jsonPath("$.card.events").value(2));
        String visitor = mvc.perform(get("/api/cohorts/93")).andExpect(jsonPath("$.card.events").value(1))
                .andReturn().getResponse().getContentAsString();
        org.assertj.core.api.Assertions.assertThat(visitor).contains("공개 행사").doesNotContain("운영진 전용 행사");

        activity("새 행사", true);
        mvc.perform(get("/api/cohorts/93")).andExpect(jsonPath("$.card.events").value(1));
        // Tests roll back, so run the after-commit eviction a real commit would.
        mvc.perform(put("/api/cohorts/93").header("Origin", ORIGIN).cookie(login(staff))
                .contentType(MediaType.APPLICATION_JSON).content(year)).andExpect(status().isOk());
        org.springframework.transaction.support.TransactionSynchronizationUtils.triggerAfterCommit();
        mvc.perform(get("/api/cohorts/93")).andExpect(jsonPath("$.card.events").value(2));
    }
}
