package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.ClubActivityRepository;
import com.coms.backend.repository.MemberRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:club-activity-service-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/club-activity-service"
})
@Transactional
@WithMockUser(username = "2026123456", roles = "ADMIN")
class ClubActivityServiceTest {

    @Autowired
    private ClubActivityService clubActivityService;

    @Autowired
    private ClubActivityCategoryService clubActivityCategoryService;

    @Autowired
    private ClubActivityRepository clubActivityRepository;

    @Autowired
    private com.coms.backend.repository.ClubActivityFileRepository clubActivityFileRepository;

    @Autowired
    private RecurringScheduleService recurringScheduleService;

    @Autowired
    private MemberRepository memberRepository;

    // Real 1x1 pictures: the upload path now checks that the bytes are the declared image type.
    private static final byte[] JPEG = picture("jpg");
    private static final byte[] PNG = picture("png");

    private static byte[] picture(String format) {
        try {
            var out = new java.io.ByteArrayOutputStream();
            javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(1, 1, java.awt.image.BufferedImage.TYPE_INT_RGB), format, out);
            return out.toByteArray();
        } catch (java.io.IOException e) {
            throw new java.io.UncheckedIOException(e);
        }
    }

    @BeforeEach
    void setUp() {
        clubActivityRepository.deleteAll();
        memberRepository.deleteAll();
        saveMember("2026123456", "관리자");
    }

    @Test
    void createsActivityRecordWithImageMetadataAndCreatorName() throws Exception {
        MockMultipartFile image = new MockMultipartFile(
                "image",
                "seminar.jpg",
                "image/jpeg",
                JPEG
        );

        var response = clubActivityService.create(
                "ACTIVITY",
                "SEMINAR",
                "정기 세미나",
                "React 상태 관리",
                LocalDate.of(2026, 6, 18),
                image,
                "2026123456"
        );

        assertThat(response.kind()).isEqualTo("ACTIVITY");
        assertThat(response.category()).isEqualTo("SEMINAR");
        assertThat(response.categoryName()).isEqualTo("세미나");
        assertThat(response.title()).isEqualTo("정기 세미나");
        assertThat(response.description()).isEqualTo("React 상태 관리");
        assertThat(response.eventDate()).isEqualTo(LocalDate.of(2026, 6, 18));
        // The uploaded image is mirrored into the multi-image table, so the
        // primary imageUrl now resolves through the multi-image endpoint.
        assertThat(response.imageInfos()).hasSize(1);
        assertThat(response.imageUrl()).isEqualTo(response.imageInfos().get(0).url());
        assertThat(response.imageOriginalName()).isEqualTo("seminar.jpg");
        assertThat(response.fileInfos()).isEmpty();
        assertThat(response.createdByName()).isEqualTo("관리자");
    }

    @Test
    void createsScheduleWithoutImageAndListsNewestFirst() throws Exception {
        clubActivityService.create("SCHEDULE", "MEETING", "정기 회의", null, LocalDate.of(2026, 6, 1), null, "2026123456");
        clubActivityService.create("SCHEDULE", "PROJECT", "프로젝트 발표", null, LocalDate.of(2026, 6, 20), null, "2026123456");

        var responses = clubActivityService.list();

        assertThat(responses).extracting("title").containsExactly("프로젝트 발표", "정기 회의");
        assertThat(responses.get(0).imageUrl()).isNull();
    }

    @Test
    void undatedActivityIsSavedAndSortedAfterDatedItems() throws Exception {
        var undated = clubActivityService.create("SCHEDULE", "EVENT", "날짜 미정", null,
                null, null, null, null, null, null, "2026123456",
                "PLANNED", true, "2026 2학기", "12월 중", null);
        clubActivityService.create("SCHEDULE", "EVENT", "날짜 확정", null,
                LocalDate.of(2026, 12, 10), null, "2026123456");

        assertThat(undated.eventDate()).isNull();
        assertThat(undated.endDate()).isNull();
        assertThat(clubActivityService.list()).extracting("title").containsExactly("날짜 확정", "날짜 미정");

        var changed = clubActivityService.update(undated.id(), null, null, null, null,
                LocalDate.of(2026, 12, 11), null, null, null, null, "2026123456",
                "", null, "", "", null, false);
        assertThat(changed.eventDate()).isEqualTo(LocalDate.of(2026, 12, 11));
        assertThat(changed.timelineStatus()).isNull();
        assertThat(changed.timelineTerm()).isEqualTo("2026 2학기");
        var cleared = clubActivityService.update(undated.id(), null, null, null, null,
                null, null, null, null, null, "2026123456",
                null, null, null, null, null, true);
        assertThat(cleared.eventDate()).isNull();
        assertThat(cleared.endDate()).isNull();
    }

    @Test
    void categoryChangeDropsSeedKindLabelOverride() throws Exception {
        var seeded = clubActivityService.create("ACTIVITY", "ACHIEVEMENT", "해커톤 결과", null,
                null, null, null, null, null, null, "2026123456",
                "DONE", true, "2026 2학기", null, null);
        var row = clubActivityRepository.findById(seeded.id()).orElseThrow();
        row.setTimelineKindLabel("해커톤");
        clubActivityRepository.saveAndFlush(row);

        clubActivityService.update(seeded.id(), null, "PROJECT", null, null,
                null, null, null, null, null, "2026123456");

        assertThat(clubActivityService.timeline(false)).filteredOn(item -> item.id().equals(seeded.id()))
                .singleElement().satisfies(item -> assertThat(item.kindLabel()).isEqualTo("프로젝트"));
    }

    @Test
    void createsScheduleRangeWithTimes() throws Exception {
        var response = clubActivityService.create(
                "SCHEDULE",
                "GENERAL",
                "신입 부원 OT",
                null,
                LocalDate.of(2026, 6, 1),
                LocalDate.of(2026, 6, 3),
                "18:30",
                "20:00",
                null,
                "2026123456"
        );

        assertThat(response.eventDate()).isEqualTo(LocalDate.of(2026, 6, 1));
        assertThat(response.endDate()).isEqualTo(LocalDate.of(2026, 6, 3));
        assertThat(response.startTime()).isEqualTo("18:30");
        assertThat(response.endTime()).isEqualTo("20:00");
        assertThat(response.description()).isNull();
    }

    @Test
    void createsAndUpdatesScheduleColor() throws Exception {
        var created = clubActivityService.create(
                "SCHEDULE",
                "MEETING",
                "색상 있는 회의",
                null,
                LocalDate.of(2026, 6, 4),
                LocalDate.of(2026, 6, 4),
                "18:00",
                "19:00",
                "#ff9f0a",
                null,
                "2026123456"
        );

        assertThat(created.colorHex()).isEqualTo("#ff9f0a");

        var updated = clubActivityService.update(
                created.id(),
                "SCHEDULE",
                "MEETING",
                "색상 변경 회의",
                null,
                LocalDate.of(2026, 6, 5),
                LocalDate.of(2026, 6, 5),
                "19:00",
                "20:00",
                "#34c759",
                "2026123456"
        );

        assertThat(updated.colorHex()).isEqualTo("#34c759");
    }

    @Test
    void detailFetchIncrementsViewCountAndUpvoteTogglesMyVote() throws Exception {
        var activity = clubActivityService.create("ACTIVITY", "SEMINAR", "세미나", null, LocalDate.of(2026, 6, 18), null, "2026123456");

        var firstView = clubActivityService.getAndIncrementView(activity.id(), "2026123456");
        var secondView = clubActivityService.getAndIncrementView(activity.id(), "2026123456");
        assertThat(firstView.viewCount()).isEqualTo(1);
        assertThat(secondView.viewCount()).isEqualTo(2);

        var upvoted = clubActivityService.vote("2026123456", activity.id(), 1);
        assertThat(upvoted.upvotes()).isEqualTo(1);
        assertThat(upvoted.myVote()).isEqualTo(1);

        var cleared = clubActivityService.vote("2026123456", activity.id(), 1);
        assertThat(cleared.upvotes()).isZero();
        assertThat(cleared.myVote()).isZero();

        assertThat(clubActivityService.list("2026123456"))
                .filteredOn(item -> item.id().equals(activity.id()))
                .singleElement()
                .satisfies(item -> assertThat(item.viewCount()).isEqualTo(2));
    }

    @Test
    void rejectsNonImageActivityUpload() {
        MockMultipartFile pdf = new MockMultipartFile(
                "image",
                "notes.pdf",
                "application/pdf",
                "%PDF".getBytes()
        );

        assertThatThrownBy(() -> clubActivityService.create(
                "ACTIVITY",
                "SEMINAR",
                "세미나",
                null,
                LocalDate.of(2026, 6, 18),
                pdf,
                "2026123456"
        )).isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void rejectsScheduleImageUpload() {
        MockMultipartFile image = new MockMultipartFile(
                "image",
                "schedule.jpg",
                "image/jpeg",
                JPEG
        );

        assertThatThrownBy(() -> clubActivityService.create(
                "SCHEDULE",
                "MEETING",
                "정기 회의",
                null,
                LocalDate.of(2026, 6, 18),
                image,
                "2026123456"
        )).isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void rejectsInvalidKindAndCategory() {
        assertThatThrownBy(() -> clubActivityService.create(
                "NOTICE",
                "SEMINAR",
                "잘못된 종류",
                null,
                LocalDate.of(2026, 6, 18),
                null,
                "2026123456"
        )).isInstanceOf(ResponseStatusException.class);

        assertThatThrownBy(() -> clubActivityService.create(
                "ACTIVITY",
                "UNKNOWN",
                "잘못된 분류",
                null,
                LocalDate.of(2026, 6, 18),
                null,
                "2026123456"
        )).isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void uploadsMultipleImagesAndFilesThenRemovesThem() throws Exception {
        var activity = clubActivityService.create("ACTIVITY", "SEMINAR", "다중 미디어", null,
                LocalDate.of(2026, 6, 18), null, "2026123456");

        var imageIds = clubActivityService.addImages(activity.id(), java.util.List.of(
                new MockMultipartFile("images", "a.png", "image/png", PNG),
                new MockMultipartFile("images", "b.png", "image/png", PNG)
        ));
        assertThat(imageIds).hasSize(2);

        var fileId = clubActivityService.addFile(activity.id(),
                new MockMultipartFile("file", "notes.pdf", "application/pdf", "%PDF".getBytes()));
        assertThat(fileId).isNotNull();

        var detail = clubActivityService.getAndIncrementView(activity.id(), "2026123456");
        assertThat(detail.imageInfos()).hasSize(2);
        assertThat(detail.fileInfos()).hasSize(1);
        assertThat(detail.fileInfos().get(0).originalName()).isEqualTo("notes.pdf");

        clubActivityService.deleteImage(activity.id(), imageIds.get(0));
        clubActivityService.deleteFile(activity.id(), fileId);
        var after = clubActivityService.getAndIncrementView(activity.id(), "2026123456");
        assertThat(after.imageInfos()).hasSize(1);
        assertThat(after.fileInfos()).isEmpty();
    }

    @Test
    void disguisedImageAnywhereInABatchIsRejectedBeforeAnyImageIsStored() throws Exception {
        var activity = clubActivityService.create("ACTIVITY", "SEMINAR", "위장 사진", null,
                LocalDate.of(2026, 6, 18), null, "2026123456");
        java.nio.file.Path uploads = java.nio.file.Path.of("./build/test-uploads/club-activity-service");
        java.nio.file.Files.createDirectories(uploads);
        long storedBefore;
        try (var listing = java.nio.file.Files.list(uploads)) { storedBefore = listing.count(); }

        for (MockMultipartFile disguised : java.util.List.of(
                new MockMultipartFile("images", "x.png", "image/png", "<html><script>alert(1)</script>".getBytes()),
                new MockMultipartFile("images", "x.gif", "image/gif", PNG))) {
            assertThatThrownBy(() -> clubActivityService.addImages(activity.id(), java.util.List.of(
                    new MockMultipartFile("images", "ok.png", "image/png", PNG), disguised)))
                    .isInstanceOfSatisfying(ResponseStatusException.class,
                            ex -> assertThat(ex.getStatusCode().value()).isEqualTo(400));
        }

        try (var listing = java.nio.file.Files.list(uploads)) { assertThat(listing.count()).isEqualTo(storedBefore); }
        assertThat(clubActivityService.getAndIncrementView(activity.id(), "2026123456").imageInfos()).isEmpty();
    }

    @Test
    // Outside the test transaction, so the service's own transaction rolls back and its cleanup runs.
    @Transactional(propagation = org.springframework.transaction.annotation.Propagation.NOT_SUPPORTED)
    void batchThatFailsWhileStoringRemovesTheImagesItAlreadyStored() throws Exception {
        var activity = clubActivityService.create("ACTIVITY", "SEMINAR", "저장 중 실패", null,
                LocalDate.of(2026, 6, 18), null, "2026123456");
        java.nio.file.Path uploads = java.nio.file.Path.of("./build/test-uploads/club-activity-service");
        java.nio.file.Files.createDirectories(uploads);
        long storedBefore;
        try (var listing = java.nio.file.Files.list(uploads)) { storedBefore = listing.count(); }
        // PNG signature and the start of the header chunk, then nothing: passes the sniff, fails to decode.
        byte[] truncated = java.util.Arrays.copyOf(PNG, 16);

        try {
            assertThatThrownBy(() -> clubActivityService.addImages(activity.id(), java.util.List.of(
                    new MockMultipartFile("images", "ok.png", "image/png", PNG),
                    new MockMultipartFile("images", "cut.png", "image/png", truncated))))
                    .isInstanceOfSatisfying(ResponseStatusException.class,
                            ex -> assertThat(ex.getStatusCode().value()).isEqualTo(400));

            try (var listing = java.nio.file.Files.list(uploads)) { assertThat(listing.count()).isEqualTo(storedBefore); }
            assertThat(clubActivityService.getAndIncrementView(activity.id(), "2026123456").imageInfos()).isEmpty();
        } finally {
            // Nothing here rolls back: remove what setUp and this test committed.
            clubActivityRepository.deleteById(activity.id());
            memberRepository.deleteAll();
        }
    }

    @Test
    void attachmentsFollowTheArchiveExtensionAllowListAndContentCheck() throws Exception {
        var activity = clubActivityService.create("ACTIVITY", "SEMINAR", "첨부 제한", null,
                LocalDate.of(2026, 6, 18), null, "2026123456");
        for (MockMultipartFile rejected : java.util.List.of(
                new MockMultipartFile("file", "page.html", "text/html", "<script>alert(1)</script>".getBytes()),
                new MockMultipartFile("file", "tool.exe", "application/octet-stream", "MZ".getBytes()),
                new MockMultipartFile("file", "noext", "application/pdf", "%PDF".getBytes()),
                new MockMultipartFile("file", "fake.pdf", "application/pdf", "<html></html>".getBytes()),
                new MockMultipartFile("file", "fake.docx", "application/octet-stream", "MZ".getBytes()),
                new MockMultipartFile("file", "clip.mp4", "video/mp4", "<html></html>".getBytes()),
                new MockMultipartFile("file", "notes.txt", "text/html; charset=utf-8", "<script>alert(1)</script>".getBytes()))) {
            assertThatThrownBy(() -> clubActivityService.addFile(activity.id(), rejected))
                    .as(rejected.getOriginalFilename())
                    .isInstanceOfSatisfying(ResponseStatusException.class,
                            ex -> assertThat(ex.getStatusCode().value()).isEqualTo(400));
        }
        assertThat(clubActivityService.addFile(activity.id(),
                new MockMultipartFile("file", "slides.PPTX", "application/octet-stream", ZIP_HEADER))).isNotNull();

        // The stored type is the passive download type, within the 100-character column.
        Long saved = clubActivityService.addFile(activity.id(),
                new MockMultipartFile("file", "data.csv", "text/csv; x=" + "y".repeat(150), "a,b".getBytes()));
        assertThat(clubActivityFileRepository.findById(saved).orElseThrow().getMimeType()).isEqualTo("text/csv");
    }

    /** A local file entry: what every real .pptx/.docx/.xlsx begins with. */
    private static final byte[] ZIP_HEADER = {0x50, 0x4B, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00};

    @Test
    void updatesActivityFieldsPreservingViewsAndAuthor() throws Exception {
        var activity = clubActivityService.create("ACTIVITY", "SEMINAR", "이전 제목", "이전 내용",
                LocalDate.of(2026, 6, 18), null, "2026123456");
        clubActivityService.getAndIncrementView(activity.id(), "2026123456");

        var updated = clubActivityService.update(activity.id(), "ACTIVITY", "STUDY", "새 제목", "새 내용",
                LocalDate.of(2026, 7, 1), "2026123456");

        assertThat(updated.title()).isEqualTo("새 제목");
        assertThat(updated.description()).isEqualTo("새 내용");
        assertThat(updated.category()).isEqualTo("STUDY");
        assertThat(updated.eventDate()).isEqualTo(LocalDate.of(2026, 7, 1));
        assertThat(updated.createdByName()).isEqualTo("관리자");
        assertThat(updated.viewCount()).isEqualTo(1);
    }

    @Test
    void categoryCrudAndDeletionGuardWhenInUse() throws Exception {
        var created = clubActivityCategoryService.create(
                new com.coms.backend.dto.ClubActivityCategoryRequest(null, "해커톤", null));
        assertThat(created.key()).isNotBlank();
        assertThat(created.name()).isEqualTo("해커톤");

        var renamed = clubActivityCategoryService.update(created.id(),
                new com.coms.backend.dto.ClubActivityCategoryRequest(null, "대회", null));
        assertThat(renamed.name()).isEqualTo("대회");

        // Unused category can be deleted.
        clubActivityCategoryService.delete(created.id());

        // A category in use cannot be deleted.
        var inUse = clubActivityCategoryService.create(
                new com.coms.backend.dto.ClubActivityCategoryRequest(null, "워크숍", null));
        clubActivityService.create("ACTIVITY", inUse.key(), "워크숍 후기", null,
                LocalDate.of(2026, 6, 18), null, "2026123456");
        assertThatThrownBy(() -> clubActivityCategoryService.delete(inUse.id()))
                .isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void deletingTheCoverImageLeavesNoPointerToTheRemovedFile() throws Exception {
        MockMultipartFile cover = new MockMultipartFile("image", "cover.jpg", "image/jpeg", JPEG);
        var activity = clubActivityService.create("ACTIVITY", "SEMINAR", "표지 삭제", null,
                LocalDate.of(2026, 6, 18), cover, "2026123456");
        assertThat(activity.imageInfos()).hasSize(1);

        clubActivityService.deleteImage(activity.id(), activity.imageInfos().get(0).id());

        // The cover is recorded twice (image table + the activity row itself). With only the
        // table row removed, the response kept advertising an image URL that answered 404.
        var after = clubActivityService.getAndIncrementView(activity.id(), "2026123456");
        assertThat(after.imageInfos()).isEmpty();
        assertThat(after.imageUrl()).isNull();
        assertThat(clubActivityRepository.findById(activity.id()).orElseThrow().getImageStoredName()).isNull();
    }

    @Test
    void deletingAnotherImageKeepsTheCover() throws Exception {
        MockMultipartFile cover = new MockMultipartFile("image", "cover.jpg", "image/jpeg", JPEG);
        var activity = clubActivityService.create("ACTIVITY", "SEMINAR", "표지 유지", null,
                LocalDate.of(2026, 6, 18), cover, "2026123456");
        var extraIds = clubActivityService.addImages(activity.id(), java.util.List.of(
                new MockMultipartFile("images", "b.png", "image/png", PNG)));

        clubActivityService.deleteImage(activity.id(), extraIds.get(0));

        assertThat(clubActivityRepository.findById(activity.id()).orElseThrow().getImageStoredName()).isNotNull();
        assertThat(clubActivityService.getAndIncrementView(activity.id(), "2026123456").imageInfos()).hasSize(1);
    }

    @Test
    void viewingAMissingActivityIsNotFound() {
        assertThatThrownBy(() -> clubActivityService.getAndIncrementView(987_654_321L, "2026123456"))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        ex -> assertThat(ex.getStatusCode().value()).isEqualTo(404));
    }

    @Test
    void titleLongerThanTheColumnIsRejectedAsBadInput() throws Exception {
        // club_activities.title is VARCHAR(120).
        assertThat(clubActivityService.create("ACTIVITY", "SEMINAR", "가".repeat(120), null,
                LocalDate.of(2026, 6, 18), null, "2026123456").title()).hasSize(120);

        assertThatThrownBy(() -> clubActivityService.create("ACTIVITY", "SEMINAR", "가".repeat(121), null,
                LocalDate.of(2026, 6, 18), null, "2026123456"))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        ex -> assertThat(ex.getStatusCode().value()).isEqualTo(400));
    }

    @Test
    void categoryUsedOnlyByARecurringScheduleCannotBeDeleted() {
        var category = clubActivityCategoryService.create(
                new com.coms.backend.dto.ClubActivityCategoryRequest(null, "정기 모임", null));
        recurringScheduleService.create(new com.coms.backend.dto.RecurringScheduleRequest(
                "주간 스터디", null, LocalDate.of(2026, 9, 1), LocalDate.of(2026, 12, 15),
                java.util.List.of("MONDAY"), "18:00", "20:00", "동아리방", category.key()), "2026123456");

        // No activity record uses it, but the schedule does: deleting it would leave a schedule
        // whose every later save fails the category check.
        assertThatThrownBy(() -> clubActivityCategoryService.delete(category.id()))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                    assertThat(ex.getStatusCode().value()).isEqualTo(409);
                    assertThat(ex.getReason()).contains("정기 일정");
                });
    }

    private void saveMember(String studentId, String name) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName(name);
        member.setEmail(studentId + "@kw.ac.kr");
        member.setPassword("encoded");
        member.setEmailVerified(true);
        member.setRole(Member.Role.ADMIN);
        memberRepository.save(member);
    }
}
