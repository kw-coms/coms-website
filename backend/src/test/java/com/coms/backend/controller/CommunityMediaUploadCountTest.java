package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.dto.CommunityPostRequest;
import com.coms.backend.repository.CommunityPostImageRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.service.CommunityService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The daily upload count with a roomy byte cap: covers count, and a refused batch burns nothing. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:community-media-count-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=build/test-uploads/community-media-count",
        "coms.community.uploads-per-day=2"
})
@Transactional
class CommunityMediaUploadCountTest {
    @Autowired CommunityService community;
    @Autowired MemberRepository members;
    @Autowired CommunityPostImageRepository imageRepository;

    private Long postBy(String studentId) {
        Member m = new Member();
        m.setStudentId(studentId);
        m.setName(studentId);
        m.setEmail(studentId + "@kw.ac.kr");
        m.setPassword("encoded");
        m.setRole(Member.Role.USER);
        m.setEmailVerified(true);
        members.save(m);
        return community.create(studentId, new CommunityPostRequest("첨부 글", "본문", "GENERAL", false), null).id();
    }

    private static int status(Throwable e) { return ((ResponseStatusException) e).getStatusCode().value(); }

    /** A real 1x1 PNG: the stored copy is decoded, so header bytes alone would not pass. */
    static MockMultipartFile png(String field) {
        try {
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(1, 1, java.awt.image.BufferedImage.TYPE_INT_RGB), "png", out);
            return new MockMultipartFile(field, "a.png", "image/png", out.toByteArray());
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private static MockMultipartFile notAnImage() {
        return new MockMultipartFile("images", "bad.png", "image/png", new byte[] {1, 2, 3});
    }

    @Test
    void coverUploadsCountTowardTheDailyLimit() {
        postBy("2026121606");
        community.create("2026121606", new CommunityPostRequest("표지 1", "본문", "GENERAL", false), png("image"));
        community.create("2026121606", new CommunityPostRequest("표지 2", "본문", "GENERAL", false), png("image"));
        assertThatThrownBy(() -> community.create("2026121606", new CommunityPostRequest("표지 3", "본문", "GENERAL", false), png("image")))
                .isInstanceOf(ResponseStatusException.class).satisfies(e -> assertThat(status(e)).isEqualTo(429));
    }

    @Test
    void aBatchThatWouldCrossTheDailyCountIsRejectedWholeAndTakesNoTokens() {
        Long post = postBy("2026121605");
        assertThatThrownBy(() -> community.addImages("2026121605", post, new ArrayList<>(List.of(png("images"), png("images"), png("images")))))
                .isInstanceOf(ResponseStatusException.class).satisfies(e -> assertThat(status(e)).isEqualTo(429));
        // The refusal now comes after the store loop (spec change: the count is spent last), so the request's
        // transaction rolls the rows and files back; this test's own transaction cannot observe that.
        // the refused batch took no tokens: both of the day's two uploads are still available
        assertThat(community.addImages("2026121605", post, new ArrayList<>(List.of(png("images"), png("images"))))).hasSize(2);
    }

    @Test
    void aBatchWithOneBadImageIsRejectedAndLeavesTheDailyCountUntouched() {
        Long post = postBy("2026121609");
        assertThatThrownBy(() -> community.addImages("2026121609", post, new ArrayList<>(List.of(png("images"), png("images"), notAnImage()))))
                .isInstanceOf(ResponseStatusException.class).satisfies(e -> assertThat(status(e)).isEqualTo(400));
        assertThat(imageRepository.findByPostIdOrderByPositionAsc(post)).isEmpty();
        // both of the day's uploads are still there
        assertThat(community.addImages("2026121609", post, new ArrayList<>(List.of(png("images"), png("images"))))).hasSize(2);
    }

    @Test
    void aValidHeaderWithACorruptBodyIs400AndDoesNotSpendTheDailyCount() {
        Long post = postBy("2026121610");
        byte[] header = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A};
        byte[] corrupt = java.util.Arrays.copyOf(header, 64);
        MockMultipartFile bad = new MockMultipartFile("images", "bad.png", "image/png", corrupt);
        assertThatThrownBy(() -> community.addImages("2026121610", post, new ArrayList<>(List.of(bad))))
                .isInstanceOf(ResponseStatusException.class).satisfies(e -> assertThat(status(e)).isEqualTo(400));
        assertThatThrownBy(() -> community.create("2026121610", new CommunityPostRequest("깨진 표지", "본문", "GENERAL", false),
                new MockMultipartFile("image", "bad.png", "image/png", corrupt)))
                .isInstanceOf(ResponseStatusException.class).satisfies(e -> assertThat(status(e)).isEqualTo(400));
        // both of the day's uploads are still there
        assertThat(community.addImages("2026121610", post, new ArrayList<>(List.of(png("images"), png("images"))))).hasSize(2);
    }

    private static long storedFiles() throws java.io.IOException {
        java.nio.file.Path dir = java.nio.file.Path.of("build/test-uploads/community-media-count").toAbsolutePath();
        if (!java.nio.file.Files.exists(dir)) return 0;
        try (var entries = java.nio.file.Files.list(dir)) {
            return entries.filter(java.nio.file.Files::isRegularFile).count();
        }
    }

    @Test
    void aMemberOverTheDailyCountIsRefusedBeforeAnyFileIsWritten() throws Exception {
        Long post = postBy("2026121611");
        community.addImages("2026121611", post, new ArrayList<>(List.of(png("images"), png("images"))));
        long before = storedFiles();
        assertThatThrownBy(() -> community.addImages("2026121611", post, new ArrayList<>(List.of(png("images")))))
                .isInstanceOf(ResponseStatusException.class).satisfies(e -> assertThat(status(e)).isEqualTo(429));
        assertThatThrownBy(() -> community.create("2026121611", new CommunityPostRequest("표지", "본문", "GENERAL", false), png("image")))
                .isInstanceOf(ResponseStatusException.class).satisfies(e -> assertThat(status(e)).isEqualTo(429));
        assertThat(storedFiles()).isEqualTo(before);
    }
}
