package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.dto.CommunityPostRequest;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.service.CommunityService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Community attachments are capped per member: total bytes (413) and uploads per day (429), like the archive. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:community-media-quota-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=build/test-uploads/community-media-quota",
        "coms.community.member-storage-max-bytes=100",
        "coms.community.uploads-per-day=2"
})
@Transactional
class CommunityMediaQuotaTest {
    @Autowired CommunityService community;
    @Autowired MemberRepository members;
    @Autowired com.coms.backend.service.CommunityDeletionArchiveService archive;
    @Autowired com.coms.backend.repository.DeletedCommunityPostRepository deletedPosts;
    @Autowired com.coms.backend.repository.CommunityPostImageRepository imageRepository;

    private static MockMultipartFile zip(int size) {
        byte[] bytes = new byte[size];
        bytes[0] = 0x50; bytes[1] = 0x4B; bytes[2] = 0x05; bytes[3] = 0x06;
        return new MockMultipartFile("file", "a.zip", "application/zip", bytes);
    }

    private Long postBy(String studentId, Member.Role role) {
        Member m = new Member();
        m.setStudentId(studentId);
        m.setName(studentId);
        m.setEmail(studentId + "@kw.ac.kr");
        m.setPassword("encoded");
        m.setRole(role);
        m.setEmailVerified(true);
        members.save(m);
        return community.create(studentId, new CommunityPostRequest("첨부 글", "본문", "GENERAL", false), null).id();
    }

    private static int status(Throwable e) { return ((ResponseStatusException) e).getStatusCode().value(); }

    @Test
    void totalBytesPerMemberAreCapped() {
        Long post = postBy("2026121601", Member.Role.USER);
        community.addFile("2026121601", post, zip(22));
        community.addFile("2026121601", post, zip(60));
        assertThatThrownBy(() -> community.addFile("2026121601", post, zip(22)))
                .isInstanceOf(ResponseStatusException.class).satisfies(e -> assertThat(status(e)).isEqualTo(413));
    }

    @Test
    void uploadsPerDayAreCapped() {
        Long post = postBy("2026121602", Member.Role.USER);
        community.addFile("2026121602", post, zip(22));
        community.addFile("2026121602", post, zip(22));
        assertThatThrownBy(() -> community.addFile("2026121602", post, zip(22)))
                .isInstanceOf(ResponseStatusException.class).satisfies(e -> assertThat(status(e)).isEqualTo(429));
    }

    @Test
    void adminsAreExempt() {
        Long post = postBy("2026121603", Member.Role.ADMIN);
        for (int i = 0; i < 3; i++) community.addFile("2026121603", post, zip(60));
    }

    @Test
    void deletingAPostDoesNotGiveBackTheBytesTheArchiveStillHolds() {
        Long first = postBy("2026121604", Member.Role.USER);
        community.addFile("2026121604", first, zip(60));
        community.delete("2026121604", first);
        Long second = community.create("2026121604", new CommunityPostRequest("두 번째", "본문", "GENERAL", false), null).id();
        assertThatThrownBy(() -> community.addFile("2026121604", second, zip(60)))
                .isInstanceOf(ResponseStatusException.class).satisfies(e -> assertThat(status(e)).isEqualTo(413));
    }

    /** A real 1x1 PNG (the upload validator decodes the header). */
    private static MockMultipartFile png(String field) {
        try {
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(1, 1, java.awt.image.BufferedImage.TYPE_INT_RGB), "png", out);
            return new MockMultipartFile(field, "a.png", "image/png", out.toByteArray());
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private Long postWithCover(String studentId, Member.Role role) {
        postBy(studentId, role);
        return community.create(studentId, new CommunityPostRequest("표지 글", "본문", "GENERAL", false), png("image")).id();
    }

    @Test
    void coverBytesCountTowardTheMemberCap() {
        Long post = postWithCover("2026121607", Member.Role.USER);
        int cover = (int) png("image").getSize();
        assertThatThrownBy(() -> community.addFile("2026121607", post, zip(100 - cover + 1)))
                .isInstanceOf(ResponseStatusException.class).satisfies(e -> assertThat(status(e)).isEqualTo(413));
        community.addFile("2026121607", post, zip(100 - cover));
    }

    @Test
    void deleteThenRestoreCountsTheCoverOnce() {
        Long post = postWithCover("2026121608", Member.Role.USER);
        int cover = (int) png("image").getSize();
        Long other = community.create("2026121608", new CommunityPostRequest("다른 글", "본문", "GENERAL", false), null).id();
        community.delete("2026121608", post);
        // while the post sits in the archive its cover still counts
        assertThatThrownBy(() -> community.addFile("2026121608", other, zip(100 - cover + 1)))
                .isInstanceOf(ResponseStatusException.class).satisfies(e -> assertThat(status(e)).isEqualTo(413));
        Member admin = new Member();
        admin.setStudentId("2026121699");
        admin.setName("admin");
        admin.setEmail("2026121699@kw.ac.kr");
        admin.setPassword("encoded");
        admin.setRole(Member.Role.ADMIN);
        admin.setEmailVerified(true);
        members.save(admin);
        archive.restore(deletedPosts.findAll().get(0).getId(), "2026121699");
        // after the restore it counts once, from the live post
        assertThatThrownBy(() -> community.addFile("2026121608", other, zip(100 - cover + 1)))
                .isInstanceOf(ResponseStatusException.class).satisfies(e -> assertThat(status(e)).isEqualTo(413));
        community.addFile("2026121608", other, zip(100 - cover));
    }
}
