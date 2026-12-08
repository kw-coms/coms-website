package com.coms.backend.controller;

import com.coms.backend.domain.ClubRecord;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Notification;
import com.coms.backend.repository.NotificationRepository;
import com.coms.backend.repository.ClubRecordMemberRepository;
import com.coms.backend.repository.ClubRecordRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.AdminService;
import com.coms.backend.service.StorageService;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Not transactional: files are removed and notifications sent only once the surrounding transaction has committed. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:club-records-commit-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/records-commit"
})
@AutoConfigureMockMvc
class ClubRecordCommitIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String BODY = "{\"title\":\"UCPC\",\"category\":\"ALGORITHM\",\"awardedOn\":\"2026-08-20\",\"award\":\"은상\","
            + "\"members\":[{\"studentId\":\"%s\"}]}";

    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired ClubRecordRepository records;
    @Autowired ClubRecordMemberRepository recordMembers;
    @Autowired JwtTokenProvider tokens;
    @Autowired AdminService admin;
    @Autowired StorageService storage;
    @Autowired NotificationRepository notifications;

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

    private long submit(Member member) throws Exception {
        String json = mvc.perform(post("/api/records/submissions").header("Origin", ORIGIN).cookie(login(member))
                .contentType(MediaType.APPLICATION_JSON).content(BODY.formatted(member.getStudentId())))
                .andReturn().getResponse().getContentAsString();
        return Long.parseLong(json.replaceAll("^\\{\"id\":(\\d+).*", "$1"));
    }

    @AfterEach
    void clean() {
        recordMembers.deleteAll();
        records.deleteAll();
        notifications.deleteAll();
        members.deleteAll();
    }

    @Test
    void withdrawalDeletesAPendingSubmissionWithItsPhotoFilesAndClearsTheSubmitterOfAnApprovedOne() throws Exception {
        Member leaving = member("2099400001", Member.Role.USER);
        Member staff = member("2099400002", Member.Role.OFFICER);
        long pending = submit(leaving);
        long approved = submit(leaving);
        mvc.perform(post("/api/records/" + approved + "/approve").header("Origin", ORIGIN).cookie(login(staff))).andExpect(status().isOk());
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        javax.imageio.ImageIO.write(new BufferedImage(64, 48, BufferedImage.TYPE_INT_RGB), "jpg", out);
        mvc.perform(multipart("/api/records/" + pending + "/photo").file(new MockMultipartFile("file", "t.jpg", "image/jpeg", out.toByteArray()))
                .header("Origin", ORIGIN).cookie(login(leaving)).with(r -> {
                    r.setContent(new byte[1024]);
                    return r;
                })).andExpect(status().isOk());
        ClubRecord withPhoto = records.findById(pending).orElseThrow();
        assertThat(storage.load(withPhoto.getPhotoName()).exists()).isTrue();

        admin.deleteByStudentId(leaving.getStudentId());

        assertThat(records.findById(pending)).isEmpty();
        assertThat(storage.listOlderThan("record-", java.time.Duration.ZERO)).doesNotContain(withPhoto.getPhotoName(), withPhoto.getThumbName());
        ClubRecord kept = records.findById(approved).orElseThrow();
        assertThat(kept.getSubmittedByMemberId()).isNull();
        assertThat(recordMembers.findByRecordIdOrderByPositionAscIdAsc(approved)).extracting("displayName").containsExactly("탈퇴한 회원");
    }

    @Test
    void theSubmitterIsToldAfterTheDecisionCommits() throws Exception {
        Member author = member("2099400011", Member.Role.USER);
        Member staff = member("2099400012", Member.Role.OFFICER);
        long approved = submit(author);
        long rejected = submit(author);
        mvc.perform(post("/api/records/" + approved + "/approve").header("Origin", ORIGIN).cookie(login(staff))).andExpect(status().isOk());
        mvc.perform(post("/api/records/" + rejected + "/reject").header("Origin", ORIGIN).cookie(login(staff))
                .contentType(MediaType.APPLICATION_JSON).content("{\"reason\":\"중복\"}")).andExpect(status().isOk());

        assertThat(notifications.findByRecipientStudentIdAndReadAtIsNull(author.getStudentId()))
                .anyMatch(n -> n.getType() == Notification.Type.STUDY_ACTIVITY && n.getMessage().contains("승인"))
                .anyMatch(n -> n.getMessage().contains("반려") && n.getMessage().contains("중복"));
    }
}
