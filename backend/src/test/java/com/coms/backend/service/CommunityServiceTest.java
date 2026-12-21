package com.coms.backend.service;

import com.coms.backend.domain.CommunityPost;
import com.coms.backend.domain.CommunityPostBookmark;
import com.coms.backend.domain.Member;
import com.coms.backend.dto.CommunityCommentRequest;
import com.coms.backend.dto.CommunityPollVoteRequest;
import com.coms.backend.dto.CommunityPostRequest;
import com.coms.backend.dto.CommunityPostResponse;
import com.coms.backend.repository.CommunityPollVoteRepository;
import com.coms.backend.repository.CommunityPostBookmarkRepository;
import com.coms.backend.repository.CommunityPostRepository;
import com.coms.backend.repository.CommunityPostVoteRepository;
import com.coms.backend.repository.CommunityCommentRepository;
import com.coms.backend.repository.CommunityPostFileRepository;
import com.coms.backend.repository.CommunityPostImageRepository;
import com.coms.backend.repository.CommunityPostVideoRepository;
import com.coms.backend.repository.MemberRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:community-service-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@Transactional
class CommunityServiceTest {

    // 업로드 검증이 매직 바이트를 확인하므로 픽스처도 실제 파일이어야 한다. PNG 는 저장 단계에서
    // 메타데이터 제거를 위해 실제로 디코딩되므로 시그니처만으로는 부족하다.
    private static final byte[] PNG_BYTES = onePixelPng(0x000000);
    private static final byte[] ZIP_BYTES = {0x50, 0x4B, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00};

    /** 색이 다르면 바이트도 달라지므로 "어느 이미지가 선택됐는가"를 내용으로 구분할 수 있다. */
    private static byte[] onePixelPng(int rgb) {
        try {
            var image = new java.awt.image.BufferedImage(1, 1, java.awt.image.BufferedImage.TYPE_INT_RGB);
            image.setRGB(0, 0, rgb);
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            javax.imageio.ImageIO.write(image, "png", out);
            return out.toByteArray();
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }
    @Autowired
    private CommunityService communityService;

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

    @MockitoSpyBean
    private CommunityPostImageRepository imageRepository;

    @MockitoSpyBean
    private CommunityPostFileRepository fileRepository;

    @MockitoSpyBean
    private CommunityPostVideoRepository videoRepository;

    @MockitoSpyBean
    private CommunityPostBookmarkRepository bookmarkRepository;

    @BeforeEach
    void setUp() {
        fileRepository.deleteAll();
        imageRepository.deleteAll();
        commentRepository.deleteAll();
        pollVoteRepository.deleteAll();
        voteRepository.deleteAll();
        bookmarkRepository.deleteAll();
        communityPostRepository.deleteAll();
        memberRepository.deleteAll();
    }

    @Test
    void derivesGenerationDisplayNameFromStudentId() {
        assertThat(CommunityService.generationFromStudentId("2026123456")).isEqualTo("60기");
        assertThat(CommunityService.generationFromStudentId("2025123456")).isEqualTo("59기");
        assertThat(CommunityService.generationFromStudentId("2024123456")).isEqualTo("58기");
        assertThat(CommunityService.displayName("2026123456", "관리자")).isEqualTo("60기 관리자");
        // Graduate synthetic ids (G{admissionYear}-{rosterId}) carry the same 기수.
        assertThat(CommunityService.generationFromStudentId("G2015-42")).isEqualTo("49기");
        assertThat(CommunityService.displayName("G2015-42", "졸업생")).isEqualTo("49기 졸업생");
        assertThat(CommunityService.generationFromStudentId("G15-42")).isEmpty();
    }

    @Test
    void listsAuthorDisplayNameAndAdminMarker() {
        Member admin = member("2026123456", "관리자", Member.Role.ADMIN);
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(admin);
        memberRepository.save(user);

        communityService.create(admin.getStudentId(), new CommunityPostRequest("공지", "관리자 글", "GENERAL", false), null);
        CommunityPost post = new CommunityPost();
        post.setTitle("질문");
        post.setContent("일반 회원 글");
        post.setAuthorStudentId(user.getStudentId());
        post.setAuthorName(user.getName());
        communityPostRepository.save(post);

        var posts = communityService.list(user.getStudentId());

        assertThat(posts)
                .extracting("authorDisplayName")
                .contains("60기 관리자", "59기 회원");
        assertThat(posts)
                .filteredOn(postResponse -> postResponse.authorDisplayName().equals("60기 관리자"))
                .singleElement()
                .satisfies(postResponse -> assertThat(postResponse.authorAdmin()).isTrue());
    }

    @Test
    void detailViewIncrementsViewCount() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var created = communityService.create(user.getStudentId(), new CommunityPostRequest("질문", "내용", "GENERAL", false), null);

        var detail = communityService.get(user.getStudentId(), created.id());

        assertThat(detail.viewCount()).isEqualTo(1);
        assertThat(communityPostRepository.findById(created.id()).orElseThrow().getViewCount()).isEqualTo(1);
        assertThat(communityPostRepository.findById(created.id()).orElseThrow().isEdited()).isFalse();
    }

    @Test
    void voteTogglesAndReplacesCurrentVote() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var created = communityService.create(user.getStudentId(), new CommunityPostRequest("질문", "내용", "GENERAL", false), null);

        var upvoted = communityService.vote(user.getStudentId(), created.id(), 1);
        var downvoted = communityService.vote(user.getStudentId(), created.id(), -1);
        var cleared = communityService.vote(user.getStudentId(), created.id(), -1);

        assertThat(upvoted.upvotes()).isEqualTo(1);
        assertThat(upvoted.downvotes()).isZero();
        assertThat(upvoted.myVote()).isEqualTo(1);
        assertThat(downvoted.upvotes()).isZero();
        assertThat(downvoted.downvotes()).isEqualTo(1);
        assertThat(downvoted.myVote()).isEqualTo(-1);
        assertThat(cleared.upvotes()).isZero();
        assertThat(cleared.downvotes()).isZero();
        assertThat(cleared.myVote()).isZero();
    }

    @Test
    void marksPostAsConceptPostAfterNetUpvotesReachThreshold() {
        Member author = member("2025123456", "작성자", Member.Role.USER);
        memberRepository.save(author);
        var created = communityService.create(author.getStudentId(), new CommunityPostRequest("개념 후보", "내용", "GENERAL", false), null);

        for (int i = 0; i < 5; i++) {
            Member voter = member(String.format("20261234%02d", i), "회원" + i, Member.Role.USER);
            memberRepository.save(voter);
            var voted = communityService.vote(voter.getStudentId(), created.id(), 1);
            assertThat(voted.conceptPost()).isEqualTo(i >= 4);
        }
    }

    @Test
    void updatesTitleAndMarksRealContentEdits() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var created = communityService.create(user.getStudentId(), new CommunityPostRequest("원제목", "내용", "GENERAL", false), null);

        var updated = communityService.update(
                user.getStudentId(),
                created.id(),
                new CommunityPostRequest("바뀐제목", "내용 수정", "INFO", false),
                null
        );

        assertThat(updated.title()).isEqualTo("바뀐제목");
        assertThat(updated.content()).isEqualTo("내용 수정");
        assertThat(updated.edited()).isTrue();
    }

    @Test
    void adminEditingAnotherMembersPostKeepsOriginalAuthor() {
        Member author = member("2025123456", "원작성자", Member.Role.USER);
        Member admin = member("2026129999", "관리자", Member.Role.ADMIN);
        memberRepository.save(author);
        memberRepository.save(admin);
        var created = communityService.create(
                author.getStudentId(),
                new CommunityPostRequest("원제목", "내용", "GENERAL", false),
                null
        );

        var updated = communityService.update(
                admin.getStudentId(),
                created.id(),
                new CommunityPostRequest("관리자가 고친 제목", "관리자가 고친 내용", "GENERAL", false),
                null
        );

        assertThat(updated.authorProfileId()).isEqualTo(author.getProfileId());
        assertThat(updated.authorName()).isEqualTo("원작성자");
        assertThat(updated.authorDisplayName()).isEqualTo("59기 원작성자");
        assertThat(updated.authorAdmin()).isFalse();
        CommunityPost persisted = communityPostRepository.findById(created.id()).orElseThrow();
        assertThat(persisted.getAuthorStudentId()).isEqualTo(author.getStudentId());
        assertThat(persisted.getAuthorName()).isEqualTo("원작성자");
    }

    @Test
    void vicePresidentModeratorCannotEditAnotherMembersPostContentOrMedia() {
        Member author = member("2025123456", "원작성자", Member.Role.USER);
        Member vicePresident = member("2026129998", "부회장", Member.Role.VICE_PRESIDENT);
        memberRepository.save(author);
        memberRepository.save(vicePresident);
        var created = communityService.create(
                author.getStudentId(),
                new CommunityPostRequest("원제목", "내용", "GENERAL", false),
                null
        );

        assertThatThrownBy(() -> communityService.update(
                vicePresident.getStudentId(),
                created.id(),
                new CommunityPostRequest("부회장 수정", "부회장 내용", "GENERAL", false),
                null
        )).isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));

        assertThatThrownBy(() -> communityService.addImages(
                vicePresident.getStudentId(),
                created.id(),
                java.util.List.of(new MockMultipartFile("images", "bypass.png", "image/png", PNG_BYTES))
        )).isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
    }

    @Test
    void editingAnonymousPostKeepsOriginalAnonymousIdentity() {
        Member author = member("2025123456", "작성자", Member.Role.USER);
        Member viewer = member("2026123456", "회원", Member.Role.USER);
        Member admin = member("2026129999", "관리자", Member.Role.ADMIN);
        memberRepository.save(author);
        memberRepository.save(viewer);
        memberRepository.save(admin);
        var created = communityService.create(
                author.getStudentId(),
                new CommunityPostRequest("익명글", "내용", "ANONYMOUS", false, "반고닉"),
                null,
                "118.235.10.20"
        );
        String originalAnonDisplay = communityService.get(viewer.getStudentId(), created.id()).authorName();
        assertThat(originalAnonDisplay).isEqualTo("반고닉(1e83)");

        // Admin edits from a different network and sends no anonymousName — identity must not change.
        communityService.update(
                admin.getStudentId(),
                created.id(),
                new CommunityPostRequest("익명글", "관리자 수정", "ANONYMOUS", false, ""),
                null,
                "203.0.113.99"
        );

        var afterEdit = communityService.get(viewer.getStudentId(), created.id());
        assertThat(afterEdit.authorName()).isEqualTo(originalAnonDisplay);
        assertThat(afterEdit.anonymousName()).isEqualTo("반고닉");
        assertThat(afterEdit.authorProfileId()).isNull();
        CommunityPost persisted = communityPostRepository.findById(created.id()).orElseThrow();
        assertThat(persisted.getAuthorStudentId()).isEqualTo(author.getStudentId());
        assertThat(persisted.getAnonymousName()).isEqualTo("반고닉");
        assertThat(persisted.getIpAddress()).isEqualTo("118.235.10.20");
    }

    @Test
    void adminEditingAnotherMembersCommentKeepsOriginalAuthor() {
        Member author = member("2025123456", "댓글작성자", Member.Role.USER);
        Member admin = member("2026129999", "관리자", Member.Role.ADMIN);
        memberRepository.save(author);
        memberRepository.save(admin);
        var post = communityService.create(author.getStudentId(), new CommunityPostRequest("글", "내용", "GENERAL", false), null);
        var comment = communityService.addComment(post.id(), author.getStudentId(), new CommunityCommentRequest("원문 댓글", null));

        var updated = communityService.updateComment(post.id(), comment.id(), admin.getStudentId(),
                new CommunityCommentRequest("관리자가 고친 댓글", null));

        assertThat(updated.content()).isEqualTo("관리자가 고친 댓글");
        assertThat(updated.authorName()).isEqualTo("59기 댓글작성자");
        assertThat(commentRepository.findById(comment.id()).orElseThrow().getStudentId()).isEqualTo(author.getStudentId());
        assertThat(commentRepository.findById(comment.id()).orElseThrow().getAuthorName()).isEqualTo("댓글작성자");
        assertThat(communityService.listComments(post.id(), author.getStudentId()))
                .singleElement()
                .extracting("authorName")
                .isEqualTo("59기 댓글작성자");
    }

    @Test
    void initialPlaceholderFinalizationDoesNotMarkEdited() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var created = communityService.create(user.getStudentId(), new CommunityPostRequest("원제목", "...", "GENERAL", false), null);

        var updated = communityService.update(
                user.getStudentId(),
                created.id(),
                new CommunityPostRequest("원제목", "업로드 완료 본문", "GENERAL", false),
                null
        );

        assertThat(updated.edited()).isFalse();
    }

    @Test
    void initialUploadFinalizationWithOriginalTextDoesNotMarkEdited() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var created = communityService.create(user.getStudentId(), new CommunityPostRequest("원제목", "처음 내용", "GENERAL", false), null);

        var updated = communityService.update(
                user.getStudentId(),
                created.id(),
                new CommunityPostRequest("원제목", "[{\"type\":\"text\",\"content\":\"처음 내용\"},{\"type\":\"image\",\"mediaId\":1,\"name\":\"image.webp\",\"width\":75,\"align\":\"left\"}]", "GENERAL", false),
                null
        );

        assertThat(updated.edited()).isFalse();
    }

    @Test
    void initialUploadFinalizationWithFormattedOriginalTextDoesNotMarkEdited() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var created = communityService.create(user.getStudentId(), new CommunityPostRequest("원제목", "처음 내용", "GENERAL", false), null);

        var updated = communityService.update(
                user.getStudentId(),
                created.id(),
                new CommunityPostRequest("원제목", "[{\"type\":\"text\",\"content\":\"<b>처음</b> 내용\"},{\"type\":\"image\",\"mediaId\":1,\"name\":\"image.webp\",\"width\":75,\"align\":\"left\"}]", "GENERAL", false),
                null
        );

        assertThat(updated.edited()).isFalse();
    }

    @Test
    void initialUploadFinalizationToleratesHowTheBrowserReadsTheFirstParagraph() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);

        // A line break: the browser's text for "첫 줄<br>둘째 줄" has no newline in it.
        var multiLine = communityService.create(user.getStudentId(), new CommunityPostRequest("줄바꿈", "첫 줄둘째 줄", "GENERAL", false), null);
        var multiLineDone = communityService.update(
                user.getStudentId(),
                multiLine.id(),
                new CommunityPostRequest("줄바꿈", "[{\"type\":\"text\",\"content\":\"첫 줄<br>둘째 줄\"},{\"type\":\"image\",\"mediaId\":1,\"name\":\"image.webp\",\"width\":75,\"align\":\"left\"}]", "GENERAL", false),
                null
        );
        assertThat(multiLineDone.edited()).isFalse();

        // No markup at all: the stand-in is the paragraph still entity-escaped.
        var escaped = communityService.create(user.getStudentId(), new CommunityPostRequest("특수문자", "Q&amp;A 시간: a &lt; b", "GENERAL", false), null);
        var escapedDone = communityService.update(
                user.getStudentId(),
                escaped.id(),
                new CommunityPostRequest("특수문자", "[{\"type\":\"text\",\"content\":\"Q&amp;A 시간: a &lt; b\"},{\"type\":\"image\",\"mediaId\":1,\"name\":\"image.webp\",\"width\":75,\"align\":\"left\"}]", "GENERAL", false),
                null
        );
        assertThat(escapedDone.edited()).isFalse();

        // Tolerating whitespace is not tolerating a rewrite.
        var rewritten = communityService.create(user.getStudentId(), new CommunityPostRequest("다른 글", "첫 줄둘째 줄", "GENERAL", false), null);
        var rewrittenDone = communityService.update(
                user.getStudentId(),
                rewritten.id(),
                new CommunityPostRequest("다른 글", "[{\"type\":\"text\",\"content\":\"첫 줄<br>셋째 줄\"}]", "GENERAL", false),
                null
        );
        assertThat(rewrittenDone.edited()).isTrue();
    }

    @Test
    void listRowsCarryAPlainTextPreviewNotTruncatedMarkup() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        communityService.create(user.getStudentId(), new CommunityPostRequest(
                "블록 글",
                "[{\"type\":\"text\",\"content\":\"<strong>굵은</strong> 첫 문단 Q&amp;A<br>둘째 줄\"},"
                        + "{\"type\":\"poll\",\"pollId\":\"poll-abc-123456\",\"question\":\"점심 메뉴?\",\"options\":[{\"label\":\"A\"},{\"label\":\"B\"}]},"
                        + "{\"type\":\"text\",\"content\":\"" + "가".repeat(400) + "\"}]",
                "GENERAL", false), null);
        communityService.create(user.getStudentId(), new CommunityPostRequest("평문 글", "예전 방식의 평문 본문", "GENERAL", false), null);

        var rows = communityService.list(user.getStudentId());

        assertThat(rows).filteredOn(row -> row.title().equals("블록 글")).singleElement().satisfies(row -> {
            // The words of the post, searchable as written…
            assertThat(row.content()).startsWith("굵은 첫 문단 Q&A 둘째 줄 점심 메뉴? 가가");
            // …with none of the stored format leaking in, and still only a preview.
            assertThat(row.content()).doesNotContain("\"type\"", "{", "<strong>", "&amp;", "pollId");
            assertThat(row.content()).hasSize(160);
        });
        assertThat(rows).filteredOn(row -> row.title().equals("평문 글")).singleElement()
                .satisfies(row -> assertThat(row.content()).isEqualTo("예전 방식의 평문 본문"));
    }

    @Test
    void postCreatedWholeInOneRequestIsNotMarkedEdited() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);

        // The editor now sends the complete block body when there is nothing to upload.
        var created = communityService.create(user.getStudentId(), new CommunityPostRequest(
                "한 번에 등록",
                "[{\"type\":\"text\",\"content\":\"Q&amp;A: a &lt; b<br>둘째 줄\"},{\"type\":\"poll\",\"pollId\":\"poll-abc-123456\",\"question\":\"점심?\",\"options\":[{\"label\":\"A\"},{\"label\":\"B\"}]}]",
                "GENERAL", false), null);

        assertThat(created.edited()).isFalse();
        assertThat(created.content()).contains("Q&amp;A: a &lt; b<br>둘째 줄");
        assertThat(created.pollResults()).singleElement()
                .satisfies(poll -> assertThat(poll.pollId()).isEqualTo("poll-abc-123456"));
    }

    @Test
    void sanitizesForgedFormattedTextBlocksOnCreateAndUpdate() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        String forgedContent = "[{\"type\":\"text\",\"content\":\"<b>굵게</b><img src=x onerror=alert(1)><span style=\\\"color:#123456;background-image:url(javascript:alert(1))\\\">색</span><script>alert(1)</script>\"}]";

        var created = communityService.create(user.getStudentId(), new CommunityPostRequest("원제목", forgedContent, "GENERAL", false), null);

        assertThat(created.content()).contains("<b>굵게</b>");
        assertThat(created.content()).contains("color:#123456");
        assertThat(created.content()).doesNotContain("<img");
        assertThat(created.content()).doesNotContain("onerror");
        assertThat(created.content()).doesNotContain("javascript:");
        assertThat(created.content()).doesNotContain("<script");

        var updated = communityService.update(
                user.getStudentId(),
                created.id(),
                new CommunityPostRequest("원제목", "[{\"type\":\"text\",\"content\":\"<u>밑줄</u><svg/onload=alert(1)>\"}]", "GENERAL", false),
                null
        );

        assertThat(updated.content()).contains("<u>밑줄</u>");
        assertThat(updated.content()).doesNotContain("<svg");
        assertThat(updated.content()).doesNotContain("onload");
    }

    @Test
    void immediateDifferentContentUpdateStillMarksEdited() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var created = communityService.create(user.getStudentId(), new CommunityPostRequest("원제목", "처음 내용", "GENERAL", false), null);

        var updated = communityService.update(
                user.getStudentId(),
                created.id(),
                new CommunityPostRequest("원제목", "[{\"type\":\"text\",\"content\":\"바꾼 내용\"}]", "GENERAL", false),
                null
        );

        assertThat(updated.edited()).isTrue();
    }

    @Test
    void rejectsOversizedOrUnsafePostTextAndComments() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);

        assertThatThrownBy(() -> communityService.create(
                user.getStudentId(),
                new CommunityPostRequest("x".repeat(121), "내용", "GENERAL", false),
                null
        )).isInstanceOf(ResponseStatusException.class);

        assertThatThrownBy(() -> communityService.create(
                user.getStudentId(),
                new CommunityPostRequest("제목", "<script>alert(1)</script>", "GENERAL", false),
                null
        )).isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                assertThat(ex.getReason()).contains("보안"));

        var created = communityService.create(user.getStudentId(), new CommunityPostRequest("댓글", "내용", "GENERAL", false), null);
        assertThatThrownBy(() -> communityService.addComment(
                created.id(),
                user.getStudentId(),
                new com.coms.backend.dto.CommunityCommentRequest("<img src=x onerror=alert(1)>", null)
        )).isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                assertThat(ex.getReason()).contains("보안"));
        assertThatThrownBy(() -> communityService.addComment(
                created.id(),
                user.getStudentId(),
                new com.coms.backend.dto.CommunityCommentRequest("<a href=\"javascript:alert(1)\">클릭</a>", null)
        )).isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                assertThat(ex.getReason()).contains("보안"));
    }

    @Test
    void acceptsProgrammingTalkThatOnlyLooksLikeMarkup() {
        // The board of a computer club: titles, bodies and comments are full of text that the
        // old substring filter mistook for an attack and refused with "보안상 허용되지 않는 내용".
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);

        var created = communityService.create(user.getStudentId(), new CommunityPostRequest(
                "JavaScript: 이벤트 핸들러 정리",
                "[{\"type\":\"text\",\"content\":\"#include &lt;math.h&gt;<br>const onSubmit = () =&gt; {}<br>"
                        + "&lt;script&gt;alert(1)&lt;/script&gt; 는 이렇게 이스케이프됩니다.<br>Regular Expression(정규식)\"}]",
                "GENERAL", false), null);

        assertThat(created.title()).isEqualTo("JavaScript: 이벤트 핸들러 정리");
        assertThat(created.content())
                .contains("#include &lt;math.h&gt;")
                .contains("&lt;script&gt;alert(1)&lt;/script&gt;")
                .doesNotContain("<script");

        for (String comment : new String[]{
                "javascript: 스킴은 왜 위험한가요?",
                "const onClick = () => {} 이렇게 쓰면 됩니다",
                "#include <math.h> 를 빼먹으셨어요",
                "Map<Object,String> 대신 vector<int> 쓰세요",
        }) {
            assertThat(communityService.addComment(created.id(), user.getStudentId(),
                    new com.coms.backend.dto.CommunityCommentRequest(comment, null)).content()).isEqualTo(comment);
        }
    }

    @Test
    void rateLimitsCommunityPostCreationPerUserPerMinute() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);

        for (int i = 0; i < 5; i++) {
            communityService.create(user.getStudentId(), new CommunityPostRequest("제목" + i, "내용", "GENERAL", false), null);
        }

        assertThatThrownBy(() -> communityService.create(
                user.getStudentId(),
                new CommunityPostRequest("제목5", "내용", "GENERAL", false),
                null
        )).isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    @Test
    void supportsDeepCommentRepliesAndCommentCounts() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var post = communityService.create(user.getStudentId(), new CommunityPostRequest("댓글", "내용", "GENERAL", false), null);

        var root = communityService.addComment(post.id(), user.getStudentId(), new CommunityCommentRequest("첫 댓글", null));
        var reply = communityService.addComment(post.id(), user.getStudentId(), new CommunityCommentRequest("답글", root.id()));
        var deepReply = communityService.addComment(post.id(), user.getStudentId(), new CommunityCommentRequest("대대댓글", reply.id()));

        assertThat(root.authorName()).isEqualTo("59기 회원");
        assertThat(deepReply.depth()).isEqualTo(2);
        assertThat(deepReply.parentCommentId()).isEqualTo(reply.id());
        assertThat(communityService.listComments(post.id(), user.getStudentId()))
                .extracting("authorName")
                .containsOnly("59기 회원");
        assertThat(communityService.get(user.getStudentId(), post.id()).commentCount()).isEqualTo(3);
        assertThat(communityService.list(user.getStudentId()))
                .filteredOn(item -> item.id().equals(post.id()))
                .singleElement()
                .satisfies(item -> assertThat(item.commentCount()).isEqualTo(3));
    }

    @Test
    void updatesCommentContentAndMarksEdited() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var post = communityService.create(user.getStudentId(), new CommunityPostRequest("댓글", "내용", "GENERAL", false), null);
        var comment = communityService.addComment(post.id(), user.getStudentId(), new CommunityCommentRequest("원문", null));

        var updated = communityService.updateComment(post.id(), comment.id(), user.getStudentId(),
                new CommunityCommentRequest("수정된 댓글\n두번째 줄", null));

        assertThat(updated.content()).isEqualTo("수정된 댓글\n두번째 줄");
        assertThat(updated.edited()).isTrue();
        assertThat(updated.updatedAt()).isNotNull();
    }

    @Test
    void rejectsImageMutationByNonAuthor() {
        Member author = member("2025123456", "작성자", Member.Role.USER);
        Member other = member("2024123456", "다른회원", Member.Role.USER);
        memberRepository.save(author);
        memberRepository.save(other);
        var created = communityService.create(author.getStudentId(), new CommunityPostRequest("이미지", "내용", "GENERAL", false), null);
        MockMultipartFile image = new MockMultipartFile("images", "ok.png", "image/png", PNG_BYTES);

        assertThatThrownBy(() -> communityService.addImages(other.getStudentId(), created.id(), java.util.List.of(image)))
                .isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void detailIncludesExtraImageUrls() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var created = communityService.create(user.getStudentId(), new CommunityPostRequest("이미지", "내용", "GENERAL", false), null);
        MockMultipartFile image = new MockMultipartFile("images", "ok.png", "image/png", PNG_BYTES);

        communityService.addImages(user.getStudentId(), created.id(), java.util.List.of(image));

        CommunityPostResponse detail = communityService.get(user.getStudentId(), created.id());

        assertThat(detail.imageUrls())
                .singleElement()
                .asString()
                .startsWith("/api/community/posts/" + created.id() + "/images/");
    }

    @Test
    void shareImageUsesFirstImageBlockInVisiblePostOrder() throws Exception {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var created = communityService.create(user.getStudentId(), new CommunityPostRequest("이미지", "내용", "GENERAL", false), null);
        byte[] topBytes = onePixelPng(0xFF0000);
        MockMultipartFile lowerImage = new MockMultipartFile("images", "lower.png", "image/png", onePixelPng(0x0000FF));
        MockMultipartFile topImage = new MockMultipartFile("images", "top.png", "image/png", topBytes);
        java.util.List<Long> imageIds = communityService.addImages(user.getStudentId(), created.id(), java.util.List.of(lowerImage, topImage));

        String content = """
                [{"type":"image","mediaId":%d,"name":"top.png","width":75,"align":"center"},
                 {"type":"text","content":"본문"},
                 {"type":"image","mediaId":%d,"name":"lower.png","width":75,"align":"center"}]
                """.formatted(imageIds.get(1), imageIds.get(0));
        communityService.update(
                user.getStudentId(),
                created.id(),
                new CommunityPostRequest("이미지", content, "GENERAL", false),
                null
        );

        var shareImage = communityService.loadShareImage(created.id());

        assertThat(shareImage.resource().getInputStream().readAllBytes()).isEqualTo(topBytes);
        assertThat(shareImage.originalName()).isEqualTo("top.png");
    }

    @Test
    void acceptsZipAttachmentsAndExposesDownloadUrl() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var created = communityService.create(user.getStudentId(), new CommunityPostRequest("첨부", "내용", "GENERAL", false), null);
        MockMultipartFile zip = new MockMultipartFile("file", "source.zip", "application/zip", ZIP_BYTES);

        Long fileId = communityService.addFile(user.getStudentId(), created.id(), zip);
        CommunityPostResponse detail = communityService.get(user.getStudentId(), created.id());

        assertThat(fileId).isNotNull();
        assertThat(detail.fileInfos())
                .singleElement()
                .satisfies(file -> {
                    assertThat(file.originalName()).isEqualTo("source.zip");
                    assertThat(file.url()).isEqualTo("/api/community/posts/" + created.id() + "/files/" + fileId + "/download");
                });
    }

    @Test
    void rejectsNonZipCommunityAttachments() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var created = communityService.create(user.getStudentId(), new CommunityPostRequest("첨부", "내용", "GENERAL", false), null);
        MockMultipartFile text = new MockMultipartFile("file", "note.txt", "text/plain", "bad".getBytes());

        assertThatThrownBy(() -> communityService.addFile(user.getStudentId(), created.id(), text))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getReason()).contains("ZIP"));
    }

    @Test
    void rejectsExecutableDisguisedWithAZipExtension() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var created = communityService.create(user.getStudentId(), new CommunityPostRequest("첨부", "내용", "GENERAL", false), null);
        // payload.exe.zip: .zip 확장자 + 허용 MIME 이지만 내용은 PE 실행 파일(MZ).
        byte[] executable = {0x4D, 0x5A, (byte) 0x90, 0x00, 0x03, 0x00};
        MockMultipartFile disguised = new MockMultipartFile("file", "payload.exe.zip", "application/zip", executable);

        assertThatThrownBy(() -> communityService.addFile(user.getStudentId(), created.id(), disguised))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(org.springframework.http.HttpStatus.BAD_REQUEST));

        // 빈 content-type 으로도 우회할 수 없어야 한다.
        MockMultipartFile blankType = new MockMultipartFile("file", "payload.exe.zip", "", executable);
        assertThatThrownBy(() -> communityService.addFile(user.getStudentId(), created.id(), blankType))
                .isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void rejectsImageWhoseBytesDoNotMatchTheDeclaredType() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        // image/png 선언 + .png 이름이지만 내용은 HTML — inline 으로 서빙되면 저장형 XSS 가 된다.
        MockMultipartFile fakePng = new MockMultipartFile(
                "image", "xss.png", "image/png", "<html><script>alert(1)</script>".getBytes());

        assertThatThrownBy(() -> communityService.create(
                user.getStudentId(),
                new CommunityPostRequest("사진", "내용", "GENERAL", false),
                fakePng
        )).isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                assertThat(ex.getStatusCode()).isEqualTo(org.springframework.http.HttpStatus.BAD_REQUEST));
    }

    @Test
    void rejectsUnsupportedImageTypes() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        MockMultipartFile svg = new MockMultipartFile(
                "image",
                "bad.svg",
                "image/svg+xml",
                "<svg></svg>".getBytes()
        );

        assertThatThrownBy(() -> communityService.create(
                user.getStudentId(),
                new CommunityPostRequest("사진", "내용", "GENERAL", false),
                svg
        )).isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void createsPostWithSelectedCategory() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);

        var created = communityService.create(
                user.getStudentId(),
                new CommunityPostRequest("질문", "내용", "QUESTION", false),
                null
        );

        assertThat(created.category()).isEqualTo("QUESTION");
        assertThat(communityPostRepository.findById(created.id()).orElseThrow().getCategory())
                .isEqualTo(CommunityPost.Category.QUESTION);
    }

    @Test
    void anonymousPostsAreHiddenFromGraduatesAndMaskedForMembers() {
        Member author = member("2025123456", "작성자", Member.Role.USER);
        Member viewer = member("2026123456", "회원", Member.Role.USER);
        Member graduate = member("2018123456", "졸업생", Member.Role.USER);
        Member admin = member("2026129999", "관리자", Member.Role.ADMIN);
        memberRepository.save(author);
        memberRepository.save(viewer);
        memberRepository.save(graduate);
        memberRepository.save(admin);

        var created = communityService.create(
                author.getStudentId(),
                new CommunityPostRequest("익명글", "내용", "ANONYMOUS", false, "반고닉"),
                null,
                "118.235.10.20"
        );

        var visibleToMember = communityService.get(viewer.getStudentId(), created.id());
        var visibleToAdmin = communityService.get(admin.getStudentId(), created.id());

        assertThat(communityService.list(graduate.getStudentId())).isEmpty();
        assertThatThrownBy(() -> communityService.get(graduate.getStudentId(), created.id()))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND));
        // The IP is reduced to a salted, opaque tag — same IP stays linkable, but no real network
        // octets leak. The tag key is derived from jwt.secret (key separation), not jwt.secret
        // itself: "118.235.10.20" -> HmacSHA256(derivedKey, ip)[0..1] = 1e83.
        assertThat(visibleToMember.authorName()).isEqualTo("반고닉(1e83)");
        assertThat(visibleToMember.authorName()).doesNotContain("118.235");
        assertThat(visibleToMember.authorDisplayName()).isEqualTo("반고닉(1e83)");
        assertThat(visibleToMember.anonymousName()).isEqualTo("반고닉");
        assertThat(visibleToMember.authorProfileId()).isNull();
        assertThat(visibleToAdmin.authorDisplayName()).contains("작성자");
        // Staff still see who wrote it in the name, but never get a profile link to follow on an anonymous post.
        assertThat(visibleToAdmin.authorProfileId()).isNull();
        assertThat(visibleToAdmin.mine()).isFalse();
    }

    @Test
    void anonymousCommentsAreMaskedForMembersButVisibleToAdmins() {
        Member author = member("2025123456", "작성자", Member.Role.USER);
        Member commenter = member("2026123456", "댓글러", Member.Role.USER);
        Member admin = member("2026129999", "관리자", Member.Role.ADMIN);
        memberRepository.save(author);
        memberRepository.save(commenter);
        memberRepository.save(admin);
        var post = communityService.create(author.getStudentId(), new CommunityPostRequest("익명글", "내용", "ANONYMOUS", false), null);

        communityService.addComment(post.id(), commenter.getStudentId(), new CommunityCommentRequest("댓글", null, "ㅇㅇ"), "118.235.1.2");

        assertThat(communityService.listComments(post.id(), author.getStudentId()))
                .singleElement()
                .extracting("authorName")
                .isEqualTo("ㅇㅇ(d55f)");
        assertThat(communityService.listComments(post.id(), admin.getStudentId()))
                .singleElement()
                .extracting("authorName")
                .asString()
                .contains("댓글러");
    }

    @Test
    void pollVotesAreStoredPerPollAndReturnedWithCounts() {
        Member author = member("2025123456", "작성자", Member.Role.USER);
        Member voter = member("2026123456", "회원", Member.Role.USER);
        memberRepository.save(author);
        memberRepository.save(voter);
        String content = "[{\"type\":\"poll\",\"pollId\":\"poll-test1\",\"question\":\"선택\",\"options\":[\"A\",\"B\"]}]";
        var post = communityService.create(author.getStudentId(), new CommunityPostRequest("투표", content, "GENERAL", false), null);

        var updated = communityService.votePoll(voter.getStudentId(), post.id(), new CommunityPollVoteRequest("poll-test1", 1));

        assertThat(updated.pollResults()).singleElement().satisfies(result -> {
            assertThat(result.pollId()).isEqualTo("poll-test1");
            assertThat(result.optionCounts()).containsExactly(0L, 1L);
            assertThat(result.myOption()).isEqualTo(1);
            assertThat(result.closed()).isFalse();
        });
    }

    @Test
    void pollVotesCannotBeChangedAfterVoting() {
        Member author = member("2025123456", "작성자", Member.Role.USER);
        Member voter = member("2026123456", "회원", Member.Role.USER);
        memberRepository.save(author);
        memberRepository.save(voter);
        String content = "[{\"type\":\"poll\",\"pollId\":\"poll-test2\",\"question\":\"선택\",\"options\":[{\"label\":\"A\"},{\"label\":\"B\",\"imageUrl\":\"https://example.com/b.png\"}]}]";
        var post = communityService.create(author.getStudentId(), new CommunityPostRequest("투표", content, "GENERAL", false), null);

        communityService.votePoll(voter.getStudentId(), post.id(), new CommunityPollVoteRequest("poll-test2", 0));

        assertThatThrownBy(() -> communityService.votePoll(voter.getStudentId(), post.id(), new CommunityPollVoteRequest("poll-test2", 1)))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getReason()).contains("이미 투표"));
    }

    @Test
    void authorCanClosePollAndClosedPollRejectsVotes() {
        Member author = member("2025123456", "작성자", Member.Role.USER);
        Member voter = member("2026123456", "회원", Member.Role.USER);
        memberRepository.save(author);
        memberRepository.save(voter);
        String content = "[{\"type\":\"poll\",\"pollId\":\"poll-close\",\"question\":\"선택\",\"options\":[\"A\",\"B\"]}]";
        var post = communityService.create(author.getStudentId(), new CommunityPostRequest("투표", content, "GENERAL", false), null);

        var closed = communityService.closePoll(author.getStudentId(), post.id(), "poll-close");

        assertThat(closed.pollResults()).singleElement().satisfies(result -> assertThat(result.closed()).isTrue());
        assertThatThrownBy(() -> communityService.votePoll(voter.getStudentId(), post.id(), new CommunityPollVoteRequest("poll-close", 1)))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getReason()).contains("종료"));
    }

    @Test
    void expiredPollRejectsVotes() {
        Member author = member("2025123456", "작성자", Member.Role.USER);
        Member voter = member("2026123456", "회원", Member.Role.USER);
        memberRepository.save(author);
        memberRepository.save(voter);
        String closesAt = java.time.LocalDateTime.now().minusMinutes(1).toString();
        String content = "[{\"type\":\"poll\",\"pollId\":\"poll-expired\",\"question\":\"선택\",\"closesAt\":\"" + closesAt + "\",\"options\":[\"A\",\"B\"]}]";
        var post = communityService.create(author.getStudentId(), new CommunityPostRequest("투표", content, "GENERAL", false), null);

        assertThatThrownBy(() -> communityService.votePoll(voter.getStudentId(), post.id(), new CommunityPollVoteRequest("poll-expired", 1)))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex ->
                        assertThat(ex.getReason()).contains("종료"));
    }

    @Test
    void deleteCommunityDataForMemberRemovesPostsCommentsAndVotes() {
        Member author = member("2025123456", "작성자", Member.Role.USER);
        Member other = member("2026123456", "회원", Member.Role.USER);
        memberRepository.save(author);
        memberRepository.save(other);
        var authored = communityService.create(author.getStudentId(), new CommunityPostRequest("삭제될 글", "내용", "GENERAL", false), null);
        var otherPost = communityService.create(other.getStudentId(), new CommunityPostRequest("남을 글", "내용", "GENERAL", false), null);
        communityService.vote(other.getStudentId(), authored.id(), 1);
        communityService.addComment(otherPost.id(), author.getStudentId(), new CommunityCommentRequest("작성자 댓글", null));

        communityService.deleteCommunityDataForMember(author.getStudentId());

        assertThat(communityPostRepository.findById(authored.id())).isEmpty();
        assertThat(commentRepository.findByStudentId(author.getStudentId())).isEmpty();
        assertThat(voteRepository.findByPostIdIn(java.util.List.of(authored.id()))).isEmpty();
        assertThat(communityPostRepository.findById(otherPost.id())).isPresent();
    }

    @Test
    void adminCanDeleteAnyCommunityPostButOtherUsersCannot() {
        Member author = member("2025123456", "작성자", Member.Role.USER);
        Member otherUser = member("2024123456", "다른회원", Member.Role.USER);
        Member admin = member("2026123456", "관리자", Member.Role.ADMIN);
        memberRepository.save(author);
        memberRepository.save(otherUser);
        memberRepository.save(admin);
        var created = communityService.create(
                author.getStudentId(),
                new CommunityPostRequest("삭제 권한", "내용", "GENERAL", false),
                null
        );

        assertThatThrownBy(() -> communityService.delete(otherUser.getStudentId(), created.id()))
                .isInstanceOf(ResponseStatusException.class);

        communityService.delete(admin.getStudentId(), created.id(), "운영 기준 위반");

        assertThat(communityPostRepository.findById(created.id())).isEmpty();
    }

    @Test
    void reputationAggregatesPostsCommentsAndReceivedUpvotes() {
        Member author = member("2025123456", "작성자", Member.Role.USER);
        Member voter = member("2026123456", "투표자", Member.Role.USER);
        memberRepository.save(author);
        memberRepository.save(voter);

        var post = communityService.create(author.getStudentId(),
                new CommunityPostRequest("글", "내용", "GENERAL", false), null);
        communityService.addComment(post.id(), author.getStudentId(),
                new CommunityCommentRequest("댓글", null, null));
        communityService.vote(voter.getStudentId(), post.id(), 1);

        var reputation = communityService.reputation(voter.getStudentId(), author.getStudentId());

        assertThat(reputation.breakdown().posts()).isEqualTo(1);
        assertThat(reputation.breakdown().comments()).isEqualTo(1);
        assertThat(reputation.breakdown().upvotes()).isEqualTo(1);
        // 1 post * 3 + 1 comment * 1 + 1 upvote * 2 = 6
        assertThat(reputation.score()).isEqualTo(6);
        assertThat(reputation.tierLabel()).isEqualTo("신입");
    }

    @Test
    void listInlinesAuthorTierForNonAnonymousPosts() {
        Member author = member("2025123456", "작성자", Member.Role.USER);
        memberRepository.save(author);
        communityService.create(author.getStudentId(),
                new CommunityPostRequest("글", "내용", "GENERAL", false), null);

        var posts = communityService.list(author.getStudentId());

        assertThat(posts).singleElement().satisfies(p -> {
            assertThat(p.authorTier()).isEqualTo("NEWCOMER");
            assertThat(p.authorTierLabel()).isEqualTo("신입");
        });
    }

    @Test
    void anonymousPostsDoNotLeakAuthorTier() {
        Member author = member("2025123456", "작성자", Member.Role.USER);
        Member viewer = member("2026123456", "회원", Member.Role.USER);
        memberRepository.save(author);
        memberRepository.save(viewer);
        var created = communityService.create(author.getStudentId(),
                new CommunityPostRequest("익명글", "내용", "ANONYMOUS", false, "반고닉"), null);

        var detail = communityService.get(viewer.getStudentId(), created.id());

        assertThat(detail.authorTier()).isNull();
        assertThat(detail.authorTierLabel()).isNull();
    }

    @Test
    void toggleBookmarkRecoversFromConcurrentInsertConstraintViolation() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var created = communityService.create(user.getStudentId(),
                new CommunityPostRequest("질문", "내용", "GENERAL", false), null);

        // A concurrent request already bookmarked the same post.
        CommunityPostBookmark concurrent = new CommunityPostBookmark();
        concurrent.setPost(communityPostRepository.findById(created.id()).orElseThrow());
        concurrent.setStudentId(user.getStudentId());
        bookmarkRepository.saveAndFlush(concurrent);
        // The existence pre-check misses the concurrent row, so the service takes the INSERT branch;
        // that INSERT trips uk_community_post_bookmarks_post_student (simulated via the stubbed throw).
        // The recovery path then re-reads the now-visible row and reports the real bookmarked state.
        doReturn(false).doReturn(true)
                .when(bookmarkRepository).existsByPostIdAndStudentId(created.id(), user.getStudentId());
        doThrow(new DataIntegrityViolationException("uk_community_post_bookmarks_post_student"))
                .when(bookmarkRepository).saveAndFlush(any());

        boolean bookmarked = communityService.toggleBookmark(created.id(), user.getStudentId());

        assertThat(bookmarked).isTrue();
        assertThat(bookmarkRepository.findByStudentIdOrderByCreatedAtDesc(user.getStudentId())).hasSize(1);
    }

    @Test
    void toggleBookmarkInsertsThenRemovesOnSecondCall() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var created = communityService.create(user.getStudentId(),
                new CommunityPostRequest("질문", "내용", "GENERAL", false), null);

        assertThat(communityService.toggleBookmark(created.id(), user.getStudentId())).isTrue();
        assertThat(communityService.toggleBookmark(created.id(), user.getStudentId())).isFalse();
        assertThat(bookmarkRepository.existsByPostIdAndStudentId(created.id(), user.getStudentId())).isFalse();
    }

    @Test
    void listBookmarkedReturnsBookmarkedPostsMarkedBookmarked() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var bookmarkedPost = communityService.create(user.getStudentId(),
                new CommunityPostRequest("저장한 글", "내용", "GENERAL", false), null);
        communityService.create(user.getStudentId(),
                new CommunityPostRequest("저장 안 한 글", "내용", "GENERAL", false), null);

        communityService.toggleBookmark(bookmarkedPost.id(), user.getStudentId());

        var bookmarked = communityService.listBookmarked(user.getStudentId());

        assertThat(bookmarked).singleElement().satisfies(post -> {
            assertThat(post.id()).isEqualTo(bookmarkedPost.id());
            assertThat(post.bookmarked()).isTrue();
        });
    }

    @Test
    void listBookmarkedAndListByAuthorPageAfterTheVisibilityFilterWithTheFullTotal() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var ids = new java.util.ArrayList<Long>();
        for (int i = 0; i < 3; i++) {
            var post = communityService.create(user.getStudentId(), new CommunityPostRequest("글" + i, "내용", "GENERAL", false), null);
            communityService.toggleBookmark(post.id(), user.getStudentId());
            ids.add(post.id());
        }
        var all = communityService.listBookmarked(user.getStudentId(), null, null);
        var firstPage = communityService.listBookmarked(user.getStudentId(), 0, 2);
        var secondPage = communityService.listBookmarked(user.getStudentId(), 1, 2);
        assertThat(all.total()).isEqualTo(3);
        assertThat(firstPage.total()).isEqualTo(3);
        assertThat(firstPage.items()).extracting(CommunityPostResponse::id).containsExactlyElementsOf(
                all.items().stream().map(CommunityPostResponse::id).limit(2).toList());
        assertThat(secondPage.items()).extracting(CommunityPostResponse::id).containsExactly(all.items().get(2).id());
        assertThat(secondPage.items()).allSatisfy(post -> assertThat(post.bookmarked()).isTrue());
        assertThat(communityService.listBookmarked(user.getStudentId(), 5, 2).items()).isEmpty();

        var byAuthor = communityService.listByAuthor(user.getStudentId(), user.getStudentId(), 1, 2);
        assertThat(byAuthor.total()).isEqualTo(3);
        assertThat(byAuthor.items()).hasSize(1);
        assertThat(ids).contains(byAuthor.items().get(0).id());
    }

    @Test
    void listBatchesMediaAndBookmarkLookupsInsteadOfPerPost() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        var postWithImage = communityService.create(user.getStudentId(),
                new CommunityPostRequest("이미지 글", "내용", "GENERAL", false), null);
        var postWithFile = communityService.create(user.getStudentId(),
                new CommunityPostRequest("첨부 글", "내용", "GENERAL", false), null);
        MockMultipartFile image = new MockMultipartFile("images", "ok.png", "image/png", PNG_BYTES);
        MockMultipartFile zip = new MockMultipartFile("file", "source.zip", "application/zip", ZIP_BYTES);
        communityService.addImages(user.getStudentId(), postWithImage.id(), java.util.List.of(image));
        communityService.addFile(user.getStudentId(), postWithFile.id(), zip);
        communityService.toggleBookmark(postWithFile.id(), user.getStudentId());
        clearInvocations(imageRepository, fileRepository, videoRepository, bookmarkRepository);

        var posts = communityService.list(user.getStudentId());

        // Batched: one IN-query per media/bookmark kind for the whole page, never a per-post lookup.
        verify(imageRepository, never()).findByPostIdOrderByPositionAsc(anyLong());
        verify(imageRepository, times(1)).findByPostIdInOrderByPositionAsc(any());
        verify(fileRepository, never()).findByPostIdOrderByPositionAsc(anyLong());
        verify(fileRepository, times(1)).findByPostIdInOrderByPositionAsc(any());
        verify(videoRepository, never()).findByPostIdOrderByPositionAsc(anyLong());
        verify(videoRepository, times(1)).findByPostIdInOrderByPositionAsc(any());
        verify(bookmarkRepository, never()).existsByPostIdAndStudentId(anyLong(), anyString());
        verify(bookmarkRepository, times(1)).findByPostIdInAndStudentId(any(), anyString());

        // Batching must not change the actual data returned.
        assertThat(posts).filteredOn(p -> p.id().equals(postWithImage.id())).singleElement().satisfies(p -> {
            assertThat(p.imageUrls()).singleElement().asString()
                    .startsWith("/api/community/posts/" + postWithImage.id() + "/images/");
            assertThat(p.fileInfos()).isEmpty();
            assertThat(p.bookmarked()).isFalse();
        });
        assertThat(posts).filteredOn(p -> p.id().equals(postWithFile.id())).singleElement().satisfies(p -> {
            assertThat(p.imageUrls()).isEmpty();
            assertThat(p.fileInfos()).singleElement()
                    .satisfies(file -> assertThat(file.originalName()).isEqualTo("source.zip"));
            assertThat(p.bookmarked()).isTrue();
        });
    }

    @Test
    void listPagedMatchesUnpagedListContentAndRespectsAnonymousVisibility() {
        Member author = member("2025123456", "작성자", Member.Role.USER);
        Member viewer = member("2026123456", "회원", Member.Role.USER);
        Member graduate = member("2018123456", "졸업생", Member.Role.USER);
        memberRepository.save(author);
        memberRepository.save(viewer);
        memberRepository.save(graduate);
        for (int i = 0; i < 3; i++) {
            communityService.create(author.getStudentId(),
                    new CommunityPostRequest("글" + i, "내용", "GENERAL", false), null);
        }
        communityService.create(author.getStudentId(),
                new CommunityPostRequest("익명글", "내용", "ANONYMOUS", false), null);

        var fullList = communityService.list(viewer.getStudentId());
        var firstPage = communityService.listPaged(viewer.getStudentId(), 0, 2);
        var secondPage = communityService.listPaged(viewer.getStudentId(), 1, 2);

        assertThat(firstPage.total()).isEqualTo(fullList.size());
        assertThat(firstPage.items()).hasSize(2);
        assertThat(secondPage.items()).hasSize(2);
        java.util.List<Long> pagedIds = new java.util.ArrayList<>();
        pagedIds.addAll(firstPage.items().stream().map(CommunityPostResponse::id).toList());
        pagedIds.addAll(secondPage.items().stream().map(CommunityPostResponse::id).toList());
        assertThat(pagedIds).containsExactlyElementsOf(fullList.stream().map(CommunityPostResponse::id).toList());

        // A graduate can't see ANONYMOUS posts either way: paged total must match the filtered list.
        var graduateFullList = communityService.list(graduate.getStudentId());
        var graduatePaged = communityService.listPaged(graduate.getStudentId(), 0, 10);
        assertThat(graduatePaged.total()).isEqualTo(graduateFullList.size()).isEqualTo(3);
        assertThat(graduatePaged.items()).extracting(CommunityPostResponse::id)
                .containsExactlyElementsOf(graduateFullList.stream().map(CommunityPostResponse::id).toList());
    }

    @Test
    void searchMatchesTitleOrContentPaginatesAndRespectsAnonymousVisibility() {
        Member author = member("2025123456", "작성자", Member.Role.USER);
        Member viewer = member("2026123456", "회원", Member.Role.USER);
        Member graduate = member("2018123456", "졸업생", Member.Role.USER);
        memberRepository.save(author);
        memberRepository.save(viewer);
        memberRepository.save(graduate);
        communityService.create(author.getStudentId(), new CommunityPostRequest("리액트 훅 질문", "훅 사용법", "GENERAL", false), null);
        communityService.create(author.getStudentId(), new CommunityPostRequest("자바 정리", "스프링과 리액트 비교", "GENERAL", false), null);
        communityService.create(author.getStudentId(), new CommunityPostRequest("점심 잡담", "뭐 먹지", "GENERAL", false), null);
        communityService.create(author.getStudentId(), new CommunityPostRequest("익명 리액트 글", "비밀", "ANONYMOUS", false), null);

        var firstPage = communityService.searchPaged(viewer.getStudentId(), "리액트", 0, 2);
        var secondPage = communityService.searchPaged(viewer.getStudentId(), "리액트", 1, 2);
        assertThat(firstPage.total()).isEqualTo(3);
        assertThat(firstPage.items()).hasSize(2);
        assertThat(secondPage.items()).hasSize(1);
        java.util.List<String> titles = new java.util.ArrayList<>();
        firstPage.items().forEach(p -> titles.add(p.title()));
        secondPage.items().forEach(p -> titles.add(p.title()));
        assertThat(titles).containsExactlyInAnyOrder("리액트 훅 질문", "자바 정리", "익명 리액트 글");

        // A graduate cannot see ANONYMOUS posts: they are excluded from the search too.
        var graduateResults = communityService.searchPaged(graduate.getStudentId(), "리액트", 0, 10);
        assertThat(graduateResults.total()).isEqualTo(2);
        assertThat(graduateResults.items()).extracting(CommunityPostResponse::title)
                .containsExactlyInAnyOrder("리액트 훅 질문", "자바 정리");

        // No keyword match returns an empty page rather than everything.
        assertThat(communityService.searchPaged(viewer.getStudentId(), "존재하지않는단어", 0, 10).total()).isZero();
    }

    @Test
    void searchBlankReturnsEmptyAndTreatsLikeWildcardsLiterally() {
        Member user = member("2025123456", "회원", Member.Role.USER);
        memberRepository.save(user);
        communityService.create(user.getStudentId(), new CommunityPostRequest("50% 할인 공지", "이벤트", "GENERAL", false), null);
        communityService.create(user.getStudentId(), new CommunityPostRequest("그냥 글", "내용", "GENERAL", false), null);

        var blank = communityService.searchPaged(user.getStudentId(), "   ", 0, 10);
        assertThat(blank.items()).isEmpty();
        assertThat(blank.total()).isZero();

        // '%' must be matched literally, not act as a wildcard that returns every post.
        var literalPercent = communityService.searchPaged(user.getStudentId(), "50%", 0, 10);
        assertThat(literalPercent.total()).isEqualTo(1);
        assertThat(literalPercent.items()).singleElement()
                .satisfies(p -> assertThat(p.title()).isEqualTo("50% 할인 공지"));

        var bareWildcard = communityService.searchPaged(user.getStudentId(), "%", 0, 10);
        assertThat(bareWildcard.total()).isEqualTo(1);
    }

    private Member member(String studentId, String name, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName(name);
        member.setEmail(studentId + "@example.com");
        member.setPassword("encoded-password");
        member.setRole(role);
        return member;
    }
}
