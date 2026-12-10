package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.dto.NoticeRequest;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NoticeRepository;
import com.coms.backend.repository.RichBodyMediaRepository;
import com.coms.backend.domain.RichBodyMedia;
import org.springframework.mock.web.MockMultipartFile;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:notice-service-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
class NoticeServiceTest {

    @Autowired
    private NoticeService noticeService;

    @Autowired
    private NoticeRepository noticeRepository;

    @Autowired
    private MemberRepository memberRepository;

    @Autowired private RichBodyMediaService richBodyMediaService;
    @Autowired private RichBodyMediaRepository richBodyMediaRepository;

    @BeforeEach
    void setUp() {
        richBodyMediaRepository.deleteAll();
        noticeRepository.deleteAll();
        memberRepository.deleteAll();
        memberRepository.save(admin("2026123000", "관리자"));
    }

    @Test
    void noticeSaveAndDeleteSynchronizeRichFiles() {
        var first = richBodyMediaService.upload(RichBodyMedia.Scope.NOTICE, RichBodyMedia.Kind.FILE,
                new MockMultipartFile("file", "guide.pdf", "application/pdf", "%PDF-1.4 guide".getBytes()), "2026123000");
        var otherScope = richBodyMediaService.upload(RichBodyMedia.Scope.ARCHIVE, RichBodyMedia.Kind.FILE,
                new MockMultipartFile("file", "other.pdf", "application/pdf", "%PDF-1.4 other".getBytes()), "2026123000");
        String body = "[{\"type\":\"file\",\"fileId\":" + first.getId() + ",\"name\":\"guide.pdf\"}]";
        var notice = noticeService.create("2026123000", new NoticeRequest("공지", body, null, false, "GENERAL"));
        assertThat(richBodyMediaRepository.findById(first.getId()).orElseThrow().getOwnerId()).isEqualTo(notice.id());
        assertThat(richBodyMediaRepository.findById(otherScope.getId()).orElseThrow().getOwnerId()).isNull();
        var withoutFile = noticeService.update("2026123000", notice.id(),
                new NoticeRequest("공지", "내용", null, false, "GENERAL", null, notice.version()));
        assertThat(richBodyMediaRepository.findById(first.getId()).orElseThrow().getOwnerId()).isNull();
        noticeService.update("2026123000", notice.id(),
                new NoticeRequest("공지", body, null, false, "GENERAL", null, withoutFile.version()));
        noticeService.delete("2026123000", notice.id());
        assertThat(richBodyMediaRepository.findById(first.getId()).orElseThrow().getOwnerId()).isNull();
    }

    @Test
    void defaultsNoticeCategoryToGeneral() {
        var notice = noticeService.create("2026123000", new NoticeRequest("공지", "내용", "스푸핑", false, null));

        assertThat(notice.category()).isEqualTo("GENERAL");
        assertThat(notice.author()).isEqualTo("관리자");
    }

    @Test
    void guestReadsOnlyPublicNoticesAndCannotOpenPrivateDetail() {
        var privateNotice = noticeService.create("2026123000", new NoticeRequest("비공개", "내용", null, false, null));
        var publicNotice = noticeService.create("2026123000", new NoticeRequest("공개", "내용", null, false, null, true));

        assertThat(noticeService.list(null)).extracting("id").containsExactly(publicNotice.id());
        assertThat(noticeService.listPaged(null, 0, 10).total()).isEqualTo(1);
        assertThat(noticeService.list("2026123000")).hasSize(2);
        assertThat(noticeService.getAndIncrementView(publicNotice.id(), null).authorProfileId()).isNull();
        assertThatThrownBy(() -> noticeService.getAndIncrementView(privateNotice.id(), null))
                .isInstanceOfSatisfying(org.springframework.web.server.ResponseStatusException.class,
                        ex -> assertThat(ex.getStatusCode().value()).isEqualTo(404));
        assertThat(noticeRepository.findById(privateNotice.id()).orElseThrow().getViewCount()).isZero();
    }

    @Test
    void guestCannotDownloadMediaFromPrivateNotice() {
        var file = richBodyMediaService.upload(RichBodyMedia.Scope.NOTICE, RichBodyMedia.Kind.FILE,
                new MockMultipartFile("file", "guide.pdf", "application/pdf", "%PDF-1.4 guide".getBytes()), "2026123000");
        String body = "[{\"type\":\"file\",\"fileId\":" + file.getId() + "}]";
        var notice = noticeService.create("2026123000", new NoticeRequest("비공개", body, null, false, null));

        assertThatThrownBy(() -> richBodyMediaService.get(file.getId(), null))
                .isInstanceOfSatisfying(org.springframework.web.server.ResponseStatusException.class,
                        ex -> assertThat(ex.getStatusCode().value()).isEqualTo(404));

        noticeService.update("2026123000", notice.id(),
                new NoticeRequest("공개", body, null, false, null, true, notice.version()));
        assertThat(richBodyMediaService.get(file.getId(), null).getOwnerId()).isEqualTo(notice.id());
    }

    @Test
    void authorWithoutNoticeWriteCannotChangeVisibility() {
        memberRepository.save(user("2026000001", "선택회원"));
        var notice = noticeService.create("2026123000", new NoticeRequest("공지", "내용", null, false, null));
        var reassigned = noticeService.updateAuthor("2026123000", notice.id(), null, "2026000001");

        assertThatThrownBy(() -> noticeService.update("2026000001", notice.id(),
                new NoticeRequest("수정", "내용", null, false, null, true, reassigned.version())))
                .isInstanceOfSatisfying(org.springframework.web.server.ResponseStatusException.class,
                        ex -> assertThat(ex.getStatusCode().value()).isEqualTo(403));
        assertThat(noticeRepository.findById(notice.id()).orElseThrow().isPublicVisible()).isFalse();
    }

    @Test
    void noticeWriterCanEditAnotherAuthorsNoticeAndAttachTheirOwnMedia() {
        var notice = noticeService.create("2026123000", new NoticeRequest("원본", "원본 내용", null, false, "GENERAL"));
        long version = notice.version();
        int next = 0;
        for (Member.Role role : java.util.List.of(Member.Role.OFFICER, Member.Role.VICE_PRESIDENT)) {
            Member editor = user("202699999" + next++, "운영진");
            editor.setRole(role);
            memberRepository.save(editor);
            var pending = richBodyMediaService.upload(RichBodyMedia.Scope.NOTICE, RichBodyMedia.Kind.FILE,
                    new MockMultipartFile("file", "guide.pdf", "application/pdf", "%PDF-1.4 guide".getBytes()),
                    editor.getStudentId());
            String body = "[{\"type\":\"file\",\"fileId\":" + pending.getId() + "}]";

            var edited = noticeService.update(editor.getStudentId(), notice.id(),
                    new NoticeRequest("변경 " + role, body, null, false, "GENERAL", null, version));

            version = edited.version();
            assertThat(edited.title()).isEqualTo("변경 " + role);
            // The editor's own pending upload is attached, so the real actor reached syncAttachments.
            assertThat(richBodyMediaRepository.findById(pending.getId()).orElseThrow().getOwnerId()).isEqualTo(notice.id());
        }
    }

    @Test
    void createsJobNoticeCategory() {
        var notice = noticeService.create("2026123000", new NoticeRequest("채용", "취업공고", null, true, "JOB"));

        assertThat(notice.category()).isEqualTo("JOB");
    }

    @Test
    void createsPromotionNoticeCategory() {
        var notice = noticeService.create("2026123000", new NoticeRequest("홍보", "행사 홍보", null, false, "PROMOTION"));

        assertThat(notice.category()).isEqualTo("PROMOTION");
    }

    @Test
    void createsSmallGroupNoticeCategory() {
        var notice = noticeService.create("2026123000", new NoticeRequest("소모임", "소모임 안내", null, false, "SMALL_GROUP"));

        assertThat(notice.category()).isEqualTo("SMALL_GROUP");
    }

    @Test
    void createsAndReadsStudyNoticeCategory() {
        var notice = noticeService.create("2026123000", new NoticeRequest("스터디", "다음 주 학습 안내", null, false, "STUDY"));
        var publicNotice = noticeService.create("2026123000", new NoticeRequest("공개 스터디", "참여 방법", null, false, "STUDY", true));

        assertThat(notice.category()).isEqualTo("STUDY");
        assertThat(noticeService.list("2026123000")).extracting("category").containsOnly("STUDY");
        assertThat(noticeService.list(null)).extracting("id").containsExactly(publicNotice.id());
    }

    @Test
    void detailFetchIncrementsViewCount() {
        var notice = noticeService.create("2026123000", new NoticeRequest("공지", "내용", null, false, null));

        var first = noticeService.getAndIncrementView(notice.id(), "2026123000");
        var second = noticeService.getAndIncrementView(notice.id(), "2026123000");

        assertThat(first.viewCount()).isEqualTo(1);
        assertThat(second.viewCount()).isEqualTo(2);
    }

    @Test
    void guestReadsDoNotCountAsNoticeViews() {
        var notice = noticeService.create("2026123000", new NoticeRequest("공지", "내용", null, false, null, true));

        assertThat(noticeService.getAndIncrementView(notice.id(), null).viewCount()).isZero();
        assertThat(noticeService.getAndIncrementView(notice.id(), "2026123000").viewCount()).isEqualTo(1);
        assertThat(noticeService.getAndIncrementView(notice.id(), null).viewCount()).isEqualTo(1);
        assertThat(noticeRepository.findById(notice.id()).orElseThrow().getViewCount()).isEqualTo(1);
    }

    @Test
    void viewingANoticeDoesNotCountAsEditingIt() {
        var notice = noticeService.create("2026123000", new NoticeRequest("공지", "내용", null, true, null));
        var stored = noticeRepository.findById(notice.id()).orElseThrow();
        var updatedAtBeforeViews = stored.getUpdatedAt();

        noticeService.getAndIncrementView(notice.id(), "2026123000");
        var viewed = noticeService.getAndIncrementView(notice.id(), "2026123000");

        // The counter moves, nothing else does: reading is not an edit, so the row's other
        // columns (and the "수정됨" timestamp) must be exactly what the author last saved.
        var afterViews = noticeRepository.findById(notice.id()).orElseThrow();
        assertThat(afterViews.getViewCount()).isEqualTo(2);
        assertThat(afterViews.getUpdatedAt()).isEqualTo(updatedAtBeforeViews);
        assertThat(viewed.title()).isEqualTo("공지");
        assertThat(viewed.pinned()).isTrue();
    }

    @Test
    void viewingAMissingNoticeIsNotFound() {
        assertThatThrownBy(() -> noticeService.getAndIncrementView(987_654_321L, "2026123000"))
                .isInstanceOfSatisfying(org.springframework.web.server.ResponseStatusException.class,
                        ex -> assertThat(ex.getStatusCode().value()).isEqualTo(404));
    }

    @Test
    void upvoteTogglesAndTracksMyVote() {
        var notice = noticeService.create("2026123000", new NoticeRequest("공지", "내용", null, false, null));

        var upvoted = noticeService.vote("2026123000", notice.id(), 1);
        assertThat(upvoted.upvotes()).isEqualTo(1);
        assertThat(upvoted.myVote()).isEqualTo(1);

        var cleared = noticeService.vote("2026123000", notice.id(), 1);
        assertThat(cleared.upvotes()).isZero();
        assertThat(cleared.myVote()).isZero();
    }

    @Test
    void listExposesEngagementCountsWithViewerVote() {
        var notice = noticeService.create("2026123000", new NoticeRequest("공지", "내용", null, false, null, true));
        noticeService.vote("2026123000", notice.id(), 1);

        assertThat(noticeService.list("2026123000"))
                .filteredOn(item -> item.id().equals(notice.id()))
                .singleElement()
                .satisfies(item -> {
                    assertThat(item.upvotes()).isEqualTo(1);
                    assertThat(item.myVote()).isEqualTo(1);
                });
        assertThat(noticeService.list(null))
                .filteredOn(item -> item.id().equals(notice.id()))
                .singleElement()
                .satisfies(item -> assertThat(item.myVote()).isZero());
    }

    @Test
    void updateIgnoresClientSuppliedAuthor() {
        var notice = noticeService.create("2026123000", new NoticeRequest("공지", "내용", "가짜", false, null));

        var updated = noticeService.update("2026123000", notice.id(),
                new NoticeRequest("수정", "수정 내용", "다른 작성자", false, "GENERAL", null, notice.version()));

        assertThat(updated.author()).isEqualTo("관리자");
        assertThat(updated.title()).isEqualTo("수정");
    }

    @Test
    void authorOverrideSurvivesLaterEdits() {
        var notice = noticeService.create("2026123000", new NoticeRequest("공지", "내용", null, false, null));

        var overridden = noticeService.updateAuthor("2026123000", notice.id(), "  동아리 임원진  ", null);
        assertThat(overridden.author()).isEqualTo("동아리 임원진");
        // a typed-in label never points at the member who first wrote the notice
        assertThat(overridden.authorProfileId()).isNull();

        var updated = noticeService.update("2026123000", notice.id(),
                new NoticeRequest("수정", "내용", null, false, "GENERAL", null, overridden.version()));
        assertThat(updated.author()).isEqualTo("동아리 임원진");
        assertThat(updated.authorProfileId()).isNull();
    }

    @Test
    void adminCanReassignNoticeAuthorToMemberWithoutInferringLegacyNames() {
        memberRepository.save(admin("2026000001", "새작성자"));
        var notice = noticeService.create("2026123000", new NoticeRequest("공지", "내용", null, false, null));

        var displayOnly = noticeService.updateAuthor("2026123000", notice.id(), "동아리 임원진", null);
        assertThat(displayOnly.author()).isEqualTo("동아리 임원진");
        assertThat(displayOnly.authorProfileId()).isNull();

        var reassigned = noticeService.updateAuthor("2026123000", notice.id(), null, "2026000001");
        assertThat(reassigned.author()).isEqualTo("새작성자");
        assertThat(reassigned.authorProfileId()).isEqualTo(memberRepository.findByStudentId("2026000001").orElseThrow().getProfileId());
    }

    @Test
    void aNamedAuthorOpensTheirProfileForMembersOnlyAndACustomLabelNeverDoes() {
        Member writer = admin("2026123001", "홍길동");
        writer.setGeneration("60");
        memberRepository.save(writer);
        var notice = noticeService.create("2026123001", new NoticeRequest("공지", "내용", null, false, null, true));

        var forMember = noticeService.list("2026123000").stream().filter(item -> item.id().equals(notice.id())).findFirst().orElseThrow();
        assertThat(forMember.authorProfileId()).matches(com.coms.backend.domain.ProfileIds.PATTERN).isNotEqualTo("2026123001");
        assertThat(forMember.authorGeneration()).isEqualTo("60");
        var forGuest = noticeService.list(null).stream().filter(item -> item.id().equals(notice.id())).findFirst().orElseThrow();
        assertThat(forGuest.author()).isEqualTo("COM's 운영진");
        assertThat(forGuest.authorProfileId()).isNull();
        assertThat(forGuest.authorGeneration()).isNull();

        // The president types a label over the author: the stale author id must not make the label a link.
        var relabelled = noticeService.updateAuthor("2026123000", notice.id(), "동아리 임원진", null);
        assertThat(relabelled.author()).isEqualTo("동아리 임원진");
        assertThat(relabelled.authorProfileId()).isNull();
        assertThat(relabelled.authorGeneration()).isNull();
    }

    @Test
    void noticeAuthorUpdateRejectsBothModesAndNonAdminReassignment() {
        memberRepository.save(user("2026000001", "일반회원"));
        memberRepository.save(user("2026000002", "새작성자"));
        var notice = noticeService.create("2026123000", new NoticeRequest("공지", "내용", null, false, null));

        assertThatThrownBy(() -> noticeService.updateAuthor("2026123000", notice.id(), "이름", "2026000002"))
                .isInstanceOfSatisfying(org.springframework.web.server.ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode().value()).isEqualTo(400));
        assertThatThrownBy(() -> noticeService.updateAuthor("2026123000", notice.id(), null, null))
                .isInstanceOfSatisfying(org.springframework.web.server.ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode().value()).isEqualTo(400));
        assertThatThrownBy(() -> noticeService.updateAuthor("2026000001", notice.id(), null, "2026000002"))
                .isInstanceOfSatisfying(org.springframework.web.server.ResponseStatusException.class, ex ->
                        assertThat(ex.getStatusCode().value()).isEqualTo(403));
    }

    @Test
    void authorWithoutNoticeWriteCannotEditTheirOwnNotice() {
        memberRepository.save(user("2026000001", "선택회원"));
        var notice = noticeService.create("2026123000", new NoticeRequest("공지", "내용", null, false, null));
        var reassigned = noticeService.updateAuthor("2026123000", notice.id(), null, "2026000001");

        assertThatThrownBy(() -> noticeService.update("2026000001", notice.id(),
                new NoticeRequest("회원 수정", "회원 수정 내용", null, true, "PROMOTION", null, reassigned.version())))
                .isInstanceOfSatisfying(org.springframework.web.server.ResponseStatusException.class,
                        ex -> assertThat(ex.getStatusCode().value()).isEqualTo(403));
        assertThat(noticeRepository.findById(notice.id()).orElseThrow().getTitle()).isEqualTo("공지");
    }

    @Test
    void ownerWithoutNoticeWriteCannotAttachPendingMediaOnEdit() {
        memberRepository.save(user("2026000001", "선택회원"));
        var notice = noticeService.create("2026123000", new NoticeRequest("공지", "내용", null, false, null));
        var reassigned = noticeService.updateAuthor("2026123000", notice.id(), null, "2026000001");
        var pending = richBodyMediaService.upload(RichBodyMedia.Scope.NOTICE, RichBodyMedia.Kind.FILE,
                new MockMultipartFile("file", "guide.pdf", "application/pdf", "%PDF-1.4 guide".getBytes()), "2026000001");
        String body = "[{\"type\":\"file\",\"fileId\":" + pending.getId() + "}]";

        assertThatThrownBy(() -> noticeService.update("2026000001", notice.id(),
                new NoticeRequest("수정", body, null, false, "GENERAL", null, reassigned.version())))
                .isInstanceOfSatisfying(org.springframework.web.server.ResponseStatusException.class,
                        ex -> assertThat(ex.getStatusCode().value()).isEqualTo(403));
        assertThat(richBodyMediaRepository.findById(pending.getId()).orElseThrow().getOwnerId()).isNull();
    }

    @Test
    void pagesNoticesInTheSameOrderAsTheUnpagedListAndReportsTheFullTotal() {
        for (int i = 1; i <= 5; i++) {
            noticeService.create("2026123000", new NoticeRequest("공지 " + i, "내용", null, false, null));
        }
        // Pinned rows sort first in both paths, so the pin has to survive the page boundary.
        var pinned = noticeService.create("2026123000", new NoticeRequest("고정 공지", "내용", null, true, null));

        var all = noticeService.list("2026123000");
        assertThat(all).hasSize(6);
        assertThat(all.get(0).id()).isEqualTo(pinned.id());

        var firstPage = noticeService.listPaged("2026123000", 0, 2);
        assertThat(firstPage.total()).isEqualTo(6);
        assertThat(firstPage.items()).extracting("id").containsExactly(all.get(0).id(), all.get(1).id());

        var secondPage = noticeService.listPaged("2026123000", 1, 2);
        assertThat(secondPage.total()).isEqualTo(6);
        assertThat(secondPage.items()).extracting("id").containsExactly(all.get(2).id(), all.get(3).id());

        // A page past the end is empty, not an error — the pager relies on total, not a 404.
        assertThat(noticeService.listPaged("2026123000", 9, 2).items()).isEmpty();
    }

    private Member admin(String studentId, String name) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName(name);
        member.setEmail(studentId + "@kw.ac.kr");
        member.setPassword("encoded-password");
        member.setEmailVerified(true);
        member.setRole(Member.Role.ADMIN);
        return member;
    }

    private Member user(String studentId, String name) {
        Member member = admin(studentId, name);
        member.setRole(Member.Role.USER);
        return member;
    }
}
