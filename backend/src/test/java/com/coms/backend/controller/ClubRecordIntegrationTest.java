package com.coms.backend.controller;

import com.coms.backend.domain.ClubRecord;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Notification;
import com.coms.backend.repository.ClubRecordMemberRepository;
import com.coms.backend.repository.ClubRecordRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NotificationRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.AdminService;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:club-records-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/records"
})
@AutoConfigureMockMvc
@Transactional
class ClubRecordIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String BODY = "{\"title\":\"UCPC 2026\",\"category\":\"ALGORITHM\",\"awardedOn\":\"2026-08-20\","
            + "\"award\":\"은상\",\"medal\":\"SILVER\",\"teamName\":\"비트\",\"members\":[{\"studentId\":\"%s\"},{\"name\":\"외부 참가자\"}]}";

    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired ClubRecordRepository records;
    @Autowired ClubRecordMemberRepository recordMembers;
    @Autowired NotificationRepository notifications;
    @Autowired JwtTokenProvider tokens;
    @Autowired AdminService admin;

    private Member member(String studentId, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("회원" + studentId.substring(7));
        member.setEmail(studentId + "@example.invalid");
        member.setPassword("unused");
        member.setRole(role);
        member.setEmailVerified(true);
        return members.saveAndFlush(member);
    }

    private Cookie login(Member member) {
        return new Cookie("token", tokens.generateToken(member.getStudentId(), 0));
    }

    /** MockMvc does not compute a multipart Content-Length; a real browser always sends one. */
    private static org.springframework.test.web.servlet.request.RequestPostProcessor declaredLength(byte[] body) {
        return r -> {
            r.setContent(body);
            return r;
        };
    }

    private org.springframework.test.web.servlet.RequestBuilder photoUpload(long id, MockMultipartFile file, Cookie cookie) {
        return multipart("/api/records/" + id + "/photo").file(file).header("Origin", ORIGIN).cookie(cookie).with(declaredLength(new byte[1024]));
    }

    private long createdId(String json) {
        return Long.parseLong(json.replaceAll("^\\{\"id\":(\\d+).*", "$1"));
    }

    @Test
    void onlyStaffCanWriteAndVisitorsSeeApprovedRecordsWithoutStudentIds() throws Exception {
        Member regular = member("2099200001", Member.Role.USER);
        Member staff = member("2099200002", Member.Role.OFFICER);
        String body = BODY.formatted(regular.getStudentId());

        mvc.perform(post("/api/records").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/records").header("Origin", ORIGIN).cookie(login(regular))
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isForbidden());
        mvc.perform(post("/api/records").header("Origin", ORIGIN).cookie(login(staff))
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("APPROVED"))
                .andExpect(jsonPath("$.members[0].name").value(regular.getName()))
                .andExpect(jsonPath("$.members[1].studentId").doesNotExist());
        long id = records.findAll().get(0).getId();
        mvc.perform(put("/api/records/" + id).header("Origin", ORIGIN).cookie(login(regular))
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/records/" + id).header("Origin", ORIGIN).cookie(login(regular))).andExpect(status().isForbidden());
        mvc.perform(get("/api/records/manage").cookie(login(regular))).andExpect(status().isForbidden());

        mvc.perform(get("/api/records"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.records.length()").value(1))
                .andExpect(jsonPath("$.records[0].members[0].studentId").doesNotExist())
                .andExpect(jsonPath("$.records[0].members[0].name").value(regular.getName()))
                .andExpect(jsonPath("$.stats.total").value(1))
                .andExpect(jsonPath("$.stats.silver").value(1));
        mvc.perform(get("/api/records").cookie(login(regular)))
                .andExpect(jsonPath("$.records[0].members[0].studentId").value(regular.getStudentId()));
        mvc.perform(get("/api/records/member/" + regular.getStudentId()).cookie(login(regular)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(get("/api/records/member/" + regular.getStudentId())).andExpect(status().isUnauthorized());
    }

    @Test
    void submissionStaysPendingUntilApprovedAndTheSubmitterIsToldTheOutcome() throws Exception {
        Member regular = member("2099200011", Member.Role.USER);
        Member staff = member("2099200012", Member.Role.OFFICER);
        String body = BODY.formatted(regular.getStudentId());

        String created = mvc.perform(post("/api/records/submissions").header("Origin", ORIGIN).cookie(login(regular))
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("PENDING"))
                .andReturn().getResponse().getContentAsString();
        long id = createdId(created);
        mvc.perform(get("/api/records")).andExpect(jsonPath("$.records.length()").value(0));
        mvc.perform(get("/api/records/mine").cookie(login(regular))).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(post("/api/records/" + id + "/approve").header("Origin", ORIGIN).cookie(login(regular)))
                .andExpect(status().isForbidden());

        mvc.perform(post("/api/records/" + id + "/approve").header("Origin", ORIGIN).cookie(login(staff)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("APPROVED"));
        mvc.perform(get("/api/records")).andExpect(jsonPath("$.records.length()").value(1));
        assertThat(notifications.findByRecipientStudentIdAndReadAtIsNull(regular.getStudentId()))
                .anyMatch(n -> n.getType() == Notification.Type.STUDY_ACTIVITY && n.getMessage().contains("승인"));

        String second = mvc.perform(post("/api/records/submissions").header("Origin", ORIGIN).cookie(login(regular))
                        .contentType(MediaType.APPLICATION_JSON).content(body)).andReturn().getResponse().getContentAsString();
        mvc.perform(post("/api/records/" + createdId(second) + "/reject").header("Origin", ORIGIN).cookie(login(staff))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"reason\":\"중복\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("REJECTED"));
        assertThat(notifications.findByRecipientStudentIdAndReadAtIsNull(regular.getStudentId()))
                .anyMatch(n -> n.getMessage().contains("반려") && n.getMessage().contains("중복"));
    }

    @Test
    void photoGoesThroughTheImagePipelineAndAPendingPhotoIsNotPublic() throws Exception {
        Member regular = member("2099200021", Member.Role.USER);
        Member other = member("2099200022", Member.Role.USER);
        String created = mvc.perform(post("/api/records/submissions").header("Origin", ORIGIN).cookie(login(regular))
                        .contentType(MediaType.APPLICATION_JSON).content(BODY.formatted(regular.getStudentId())))
                .andReturn().getResponse().getContentAsString();
        long id = createdId(created);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        javax.imageio.ImageIO.write(new BufferedImage(64, 48, BufferedImage.TYPE_INT_RGB), "jpg", out);
        var file = new MockMultipartFile("file", "team.jpg", "image/jpeg", out.toByteArray());

        mvc.perform(photoUpload(id, file, login(other))).andExpect(status().isForbidden());
        mvc.perform(photoUpload(id, file, login(regular)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.hasPhoto").value(true));
        mvc.perform(get("/api/records/" + id + "/photo")).andExpect(status().isNotFound());
        mvc.perform(get("/api/records/" + id + "/photo").cookie(login(regular))).andExpect(status().isOk());

        var notAnImage = new MockMultipartFile("file", "x.jpg", "image/jpeg", "not an image".getBytes());
        mvc.perform(photoUpload(id, notAnImage, login(regular)))
                .andExpect(status().is4xxClientError());
    }

    @Test
    void withdrawalKeepsTheApprovedTeamRecordButDropsTheLinkAndTheUnapprovedSubmissions() throws Exception {
        Member leaving = member("2099200031", Member.Role.USER);
        Member staff = member("2099200032", Member.Role.OFFICER);
        String created = mvc.perform(post("/api/records").header("Origin", ORIGIN).cookie(login(staff))
                        .contentType(MediaType.APPLICATION_JSON).content(BODY.formatted(leaving.getStudentId())))
                .andReturn().getResponse().getContentAsString();
        long approvedId = createdId(created);
        String pending = mvc.perform(post("/api/records/submissions").header("Origin", ORIGIN).cookie(login(leaving))
                        .contentType(MediaType.APPLICATION_JSON).content(BODY.formatted(leaving.getStudentId())))
                .andReturn().getResponse().getContentAsString();
        long pendingId = createdId(pending);
        Long leavingId = leaving.getId();

        admin.deleteByStudentId(leaving.getStudentId());
        records.flush();

        assertThat(records.findById(pendingId)).isEmpty();
        ClubRecord kept = records.findById(approvedId).orElseThrow();
        assertThat(kept.getStatus()).isEqualTo(ClubRecord.Status.APPROVED);
        assertThat(recordMembers.findByMemberId(leavingId)).isEmpty();
        assertThat(recordMembers.findByRecordIdOrderByPositionAscIdAsc(approvedId))
                .extracting("displayName").doesNotContain(leaving.getName()).contains("탈퇴한 회원", "외부 참가자");
    }
}
