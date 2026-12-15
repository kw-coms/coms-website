package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.dto.CommunityPostRequest;
import com.coms.backend.repository.CommunityCommentRepository;
import com.coms.backend.repository.CommunityPollVoteRepository;
import com.coms.backend.repository.CommunityPostBookmarkRepository;
import com.coms.backend.repository.CommunityPostFileRepository;
import com.coms.backend.repository.CommunityPostImageRepository;
import com.coms.backend.repository.CommunityPostRepository;
import com.coms.backend.repository.CommunityPostVideoRepository;
import com.coms.backend.repository.CommunityPostVoteRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.CommunityService;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * End-to-end coverage for the main community controller, exercising the refactored service seam
 * (posts, votes, comments) through HTTP with the production JWT-cookie authentication and same-origin
 * write protection. Previously this controller had no dedicated test.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:community-controller-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=build/test-uploads/community-controller"
})
@AutoConfigureMockMvc
@Transactional
class CommunityControllerTest {

    private static final String AUTHOR = "2025123456";
    private static final String ORIGIN = "https://coms.kw.ac.kr";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private CommunityService communityService;

    @Autowired
    private JwtTokenProvider jwtTokenProvider;

    @Autowired
    private MemberRepository memberRepository;

    @Autowired
    private CommunityPostRepository communityPostRepository;

    @Autowired
    private CommunityPostVoteRepository voteRepository;

    @Autowired
    private CommunityPollVoteRepository pollVoteRepository;

    @Autowired
    private CommunityCommentRepository commentRepository;

    @Autowired
    private CommunityPostImageRepository imageRepository;

    @Autowired
    private CommunityPostFileRepository fileRepository;

    @Autowired
    private CommunityPostVideoRepository videoRepository;

    @Autowired
    private CommunityPostBookmarkRepository bookmarkRepository;

    private Cookie authCookie;

    @BeforeEach
    void setUp() {
        bookmarkRepository.deleteAll();
        fileRepository.deleteAll();
        videoRepository.deleteAll();
        imageRepository.deleteAll();
        commentRepository.deleteAll();
        pollVoteRepository.deleteAll();
        voteRepository.deleteAll();
        communityPostRepository.deleteAll();
        memberRepository.deleteAll();
        memberRepository.save(member(AUTHOR, "작성자", Member.Role.USER));
        authCookie = new Cookie("token", jwtTokenProvider.generateToken(AUTHOR, 0));
    }

    @Test
    void createsAndListsPost() throws Exception {
        mockMvc.perform(write(post("/api/community/posts"))
                        .content("{\"title\":\"컨트롤러 글\",\"content\":\"본문 내용\",\"category\":\"GENERAL\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.title").value("컨트롤러 글"))
                .andExpect(jsonPath("$.authorDisplayName").value("59기 작성자"));

        mockMvc.perform(get("/api/community/posts").cookie(authCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].title").value("컨트롤러 글"));
    }

    @Test
    void votesAndComments() throws Exception {
        Long postId = communityService.create(AUTHOR,
                new CommunityPostRequest("투표 대상", "본문", "GENERAL", false), null).id();

        mockMvc.perform(write(post("/api/community/posts/{id}/vote", postId))
                        .content("{\"value\":1}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.upvotes").value(1))
                .andExpect(jsonPath("$.myVote").value(1));

        mockMvc.perform(write(post("/api/community/posts/{id}/comments", postId))
                        .content("{\"content\":\"첫 댓글\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.content").value("첫 댓글"))
                .andExpect(jsonPath("$.authorName").value("59기 작성자"));

        mockMvc.perform(get("/api/community/posts/{id}/comments", postId).cookie(authCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].content").value("첫 댓글"));
    }

    @Test
    void getIncrementsViewCountAndReturnsFullContent() throws Exception {
        Long postId = communityService.create(AUTHOR,
                new CommunityPostRequest("상세 글", "상세 본문", "GENERAL", false), null).id();

        mockMvc.perform(get("/api/community/posts/{id}", postId).cookie(authCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content").value("상세 본문"))
                .andExpect(jsonPath("$.viewCount").value(1));
    }

    @Test
    void searchReturnsMatchingPostsWithTotalCountHeader() throws Exception {
        communityService.create(AUTHOR, new CommunityPostRequest("리액트 질문", "훅 사용법", "GENERAL", false), null);
        communityService.create(AUTHOR, new CommunityPostRequest("자바 잡담", "점심 뭐먹지", "GENERAL", false), null);

        mockMvc.perform(get("/api/community/posts/search").param("q", "리액트").cookie(authCookie))
                .andExpect(status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.header().string("X-Total-Count", "1"))
                .andExpect(jsonPath("$[0].title").value("리액트 질문"));
    }

    @Test
    void rejectsUnsafePostContent() throws Exception {
        mockMvc.perform(write(post("/api/community/posts"))
                        .content("{\"title\":\"제목\",\"content\":\"<script>alert(1)</script>\",\"category\":\"GENERAL\"}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void servesUploadedPostImagesAsImmutableAndPrivatelyCacheable() throws Exception {
        Long postId = communityService.create(AUTHOR,
                new CommunityPostRequest("사진 글", "본문", "GENERAL", false), null).id();
        Long imageId = communityService.addImages(AUTHOR, postId,
                java.util.List.of(new org.springframework.mock.web.MockMultipartFile(
                        "images", "shot.png", "image/png", onePixelPng()))).get(0);

        // Without an explicit Cache-Control, Spring Security's default header writer
        // stamps no-store on this response and the browser re-downloads the blob on
        // every view. The image row id is stable and its bytes never change, so it is
        // safe to keep — but only in the member's own browser, never a shared cache.
        String etag = mockMvc.perform(get("/api/community/posts/{id}/images/{imageId}", postId, imageId).cookie(authCookie))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-cache, private"))
                .andExpect(header().exists("ETag"))
                .andReturn().getResponse().getHeader("ETag");

        // Revalidation happens after the permission check: a reader gets 304, nobody else gets past it.
        mockMvc.perform(get("/api/community/posts/{id}/images/{imageId}", postId, imageId).cookie(authCookie)
                        .header("If-None-Match", etag))
                .andExpect(status().isNotModified())
                .andExpect(header().string("Cache-Control", "no-cache, private"));
        int withoutValidator = mockMvc.perform(get("/api/community/posts/{id}/images/{imageId}", postId, imageId))
                .andReturn().getResponse().getStatus();
        mockMvc.perform(get("/api/community/posts/{id}/images/{imageId}", postId, imageId)
                        .header("If-None-Match", etag))
                .andExpect(status().is(withoutValidator));
        org.junit.jupiter.api.Assertions.assertEquals(401, withoutValidator);
    }

    @Test
    void listResponsesCarryAPreviewNotTheWholeBodyWhileDetailKeepsIt() throws Exception {
        String body = "가".repeat(5000);
        Long postId = communityService.create(AUTHOR,
                new CommunityPostRequest("긴 글", body, "GENERAL", false), null).id();
        mockMvc.perform(get("/api/community/posts").cookie(authCookie))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].content").value(body.substring(0, 160)));
        mockMvc.perform(get("/api/community/posts?page=0&size=20").cookie(authCookie))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].content").value(body.substring(0, 160)));
        mockMvc.perform(get("/api/community/posts/{id}", postId).cookie(authCookie))
                .andExpect(status().isOk()).andExpect(jsonPath("$.content").value(body));
    }

    @Test
    void attachmentWithKoreanNameGetsAnAsciiEtagThatRevalidates() throws Exception {
        Long postId = communityService.create(AUTHOR,
                new CommunityPostRequest("첨부 글", "본문", "GENERAL", false), null).id();
        Long fileId = communityService.addFile(AUTHOR, postId, new org.springframework.mock.web.MockMultipartFile(
                "file", "과제 자료 '최종'.zip", "application/zip", new byte[] {0x50, 0x4B, 0x05, 0x06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}));

        String etag = mockMvc.perform(get("/api/community/posts/{id}/files/{fileId}/download", postId, fileId).cookie(authCookie))
                .andExpect(status().isOk())
                .andReturn().getResponse().getHeader("ETag");
        // The stored name ends in the original filename; only a hex digest of it may reach the header.
        org.junit.jupiter.api.Assertions.assertTrue(etag != null && etag.matches("\"[0-9a-f]{64}\""), etag);
        mockMvc.perform(get("/api/community/posts/{id}/files/{fileId}/download", postId, fileId).cookie(authCookie)
                        .header("If-None-Match", etag))
                .andExpect(status().isNotModified())
                .andExpect(header().string("ETag", etag));
    }

    @Test
    void memberWithoutAccessGetsTheSameRefusalWithAMatchingEtag() throws Exception {
        Long postId = communityService.create(AUTHOR,
                new CommunityPostRequest("익명 사진", "본문", "ANONYMOUS", false), null).id();
        Long imageId = communityService.addImages(AUTHOR, postId,
                java.util.List.of(new org.springframework.mock.web.MockMultipartFile(
                        "images", "shot.png", "image/png", onePixelPng()))).get(0);
        String etag = mockMvc.perform(get("/api/community/posts/{id}/images/{imageId}", postId, imageId).cookie(authCookie))
                .andExpect(status().isOk())
                .andReturn().getResponse().getHeader("ETag");

        // An associate member cannot read the anonymous board, so knowing the ETag must not turn the refusal into a 304.
        memberRepository.save(member("2026000099", "준회원", Member.Role.ASSOCIATE));
        Cookie associate = new Cookie("token", jwtTokenProvider.generateToken("2026000099", 0));
        int refused = mockMvc.perform(get("/api/community/posts/{id}/images/{imageId}", postId, imageId).cookie(associate))
                .andReturn().getResponse().getStatus();
        org.junit.jupiter.api.Assertions.assertTrue(refused == 403 || refused == 404, "refused with " + refused);
        mockMvc.perform(get("/api/community/posts/{id}/images/{imageId}", postId, imageId).cookie(associate)
                        .header("If-None-Match", etag))
                .andExpect(status().is(refused));
    }

    /** The upload path sniffs the bytes, so a real PNG is required. */
    private static byte[] onePixelPng() throws java.io.IOException {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(
                new java.awt.image.BufferedImage(1, 1, java.awt.image.BufferedImage.TYPE_INT_RGB), "png", out);
        return out.toByteArray();
    }

    /** Attaches the auth cookie, a trusted Origin (for the same-origin write filter) and JSON content type. */
    private MockHttpServletRequestBuilder write(MockHttpServletRequestBuilder builder) {
        return builder.cookie(authCookie).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON);
    }

    private static Member member(String studentId, String name, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName(name);
        member.setEmail(studentId + "@kw.ac.kr");
        member.setPassword("encoded");
        member.setRole(role);
        member.setEmailVerified(true);
        return member;
    }
}
