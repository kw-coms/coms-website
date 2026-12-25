package com.coms.backend.service;

import com.coms.backend.dto.SponsorAdminResponse;
import com.coms.backend.dto.SponsorPageSettings;
import com.coms.backend.dto.SponsorRequest;
import com.coms.backend.dto.SponsorTierRequest;
import com.coms.backend.dto.SponsorTierResponse;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.RichBodyMedia;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.RichBodyMediaRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.Resource;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.transaction.TestTransaction;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:sponsor-service-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/sponsor-service"
})
@Transactional
class SponsorServiceTest {

    // 업로드 검증이 매직 바이트를 확인하므로 픽스처도 실제 시그니처를 가져야 한다.
    // 실제로 디코딩되는 1x1 PNG — LocalStorageService 가 메타데이터 제거를 위해 재인코딩하므로
    // 헤더만 흉내 낸 픽스처로는 저장 경로 전체를 검증할 수 없다.
    private static final byte[] PNG_BYTES = {
            (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
            0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, (byte) 0x90, 0x77, 0x53,
            (byte) 0xDE, 0x00, 0x00, 0x00, 0x0C, 0x49, 0x44, 0x41, 0x54, 0x78, (byte) 0x9C, 0x63, (byte) 0xF8,
            (byte) 0xCF, (byte) 0xC0, 0x00, 0x00, 0x03, 0x01, 0x01, 0x00, (byte) 0xC9, (byte) 0xFE, (byte) 0x92,
            (byte) 0xEF, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, (byte) 0xAE, 0x42, 0x60, (byte) 0x82};
    private static final byte[] EXECUTABLE_BYTES = {0x4D, 0x5A, (byte) 0x90, 0x00, 0x03, 0x00, 0x00, 0x00};

    @Autowired private EntityManager entityManager;
    @Autowired
    private SponsorService sponsorService;
    @Autowired private org.springframework.jdbc.core.JdbcTemplate jdbc;
    @Autowired private MemberRepository memberRepository;
    @Autowired private RichBodyMediaService richBodyMediaService;
    @Autowired private RichBodyMediaRepository richBodyMediaRepository;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void pageSettingsKeepMediaReferencedFromEitherRichBody() {
        Member admin = new Member();
        admin.setStudentId("2099000123");
        admin.setName("후원 관리자");
        admin.setEmail("sponsor-media-test@kw.ac.kr");
        admin.setPassword("encoded-password");
        admin.setRole(Member.Role.ADMIN);
        memberRepository.save(admin);
        var intro = richBodyMediaService.upload(RichBodyMedia.Scope.SPONSOR, RichBodyMedia.Kind.FILE,
                new MockMultipartFile("file", "intro.pdf", "application/pdf", "%PDF-1.4 intro".getBytes()), admin.getStudentId());
        var howTo = richBodyMediaService.upload(RichBodyMedia.Scope.SPONSOR, RichBodyMedia.Kind.FILE,
                new MockMultipartFile("file", "howto.pdf", "application/pdf", "%PDF-1.4 howto".getBytes()), admin.getStudentId());
        Map<String, Object> page = settings("#112233", "grid");
        page.put("introHtml", "[{\"type\":\"file\",\"fileId\":" + intro.getId() + ",\"name\":\"intro.pdf\"}]");
        page.put("howToSection", Map.of("bodyHtml", "[{\"type\":\"file\",\"fileId\":" + howTo.getId() + ",\"name\":\"howto.pdf\"}]"));
        sponsorService.saveSettings(page, admin.getStudentId());
        assertThat(richBodyMediaRepository.findById(intro.getId()).orElseThrow().getOwnerId()).isEqualTo(1L);
        assertThat(richBodyMediaRepository.findById(howTo.getId()).orElseThrow().getOwnerId()).isEqualTo(1L);
        page.put("introHtml", null);
        sponsorService.saveSettings(page, admin.getStudentId());
        assertThat(richBodyMediaRepository.findById(intro.getId()).orElseThrow().getOwnerId()).isNull();
        assertThat(richBodyMediaRepository.findById(howTo.getId()).orElseThrow().getOwnerId()).isEqualTo(1L);
    }

    @Test
    void publicListAnonymizesAndNeverCarriesTheAmountNote() throws Exception {
        Long tierId = tier("골드");
        sponsorService.create(sponsor("익명 스폰서", tierId, b -> b.amountNote("300,000원").anonymous(true)));
        sponsorService.create(sponsor("공개 스폰서", tierId, b -> b.amountNote("500,000원")));

        List<SponsorTierResponse> groups = sponsorService.publicList(true);
        String json = objectMapper.writeValueAsString(groups);

        assertThat(json).doesNotContain("amountNote", "300,000원", "500,000원");
        assertThat(groups).singleElement().satisfies(group -> {
            assertThat(group.sponsors()).extracting("name").containsExactlyInAnyOrder("익명 후원자", "공개 스폰서");
            assertThat(group.sponsors()).filteredOn("anonymous", true).singleElement().satisfies(sponsor -> {
                // 익명 후원자는 DB 식별자/이름/로고/링크/소개가 모두 지워진 자리 표시자로만 나간다.
                assertThat(sponsor.id()).isNull();
                assertThat(sponsor.name()).isEqualTo("익명 후원자");
                assertThat(sponsor.logoUrl()).isNull();
                assertThat(sponsor.linkUrl()).isNull();
                assertThat(sponsor.description()).isNull();
            });
        });
    }

    @Test
    void guestsOnlyGetPlaceholdersWhileMembersGetRealFields() throws Exception {
        Long tierId = tier("골드");
        sponsorService.create(sponsor("공개 스폰서", tierId, b -> b.linkUrl("https://example.com")));

        var guest = sponsorService.publicList(false).stream().flatMap(g -> g.sponsors().stream()).toList();
        assertThat(guest).singleElement().satisfies(sponsor -> {
            assertThat(sponsor.name()).isEqualTo("익명 후원자");
            assertThat(sponsor.id()).isNull();
            assertThat(sponsor.logoUrl()).isNull();
            assertThat(sponsor.linkUrl()).isNull();
            assertThat(sponsor.description()).isNull();
            assertThat(sponsor.tierId()).isNull();
        });
        assertThat(objectMapper.writeValueAsString(sponsorService.publicList(false))).doesNotContain("공개 스폰서", "example.com");

        var member = sponsorService.publicList(true).stream().flatMap(g -> g.sponsors().stream()).toList();
        assertThat(member).singleElement().satisfies(sponsor -> {
            assertThat(sponsor.name()).isEqualTo("공개 스폰서");
            assertThat(sponsor.id()).isNotNull();
            assertThat(sponsor.linkUrl()).isEqualTo("https://example.com");
        });
    }

    @Test
    void guestOrderFollowsIdWhileMemberOrderFollowsName() {
        Long tierId = tier("골드");
        // Lower id has the later name; untilDate survives masking, so it identifies each placeholder.
        sponsorService.create(sponsor("나", tierId, b -> b.untilDate(LocalDate.of(2098, 1, 1))));
        sponsorService.create(sponsor("가", tierId, b -> b.untilDate(LocalDate.of(2099, 1, 1))));
        jdbc.update("UPDATE sponsors SET sort_order = 0");
        entityManager.clear(); // read the new order back

        assertThat(sponsorService.publicList(true).get(0).sponsors()).extracting("untilDate")
                .containsExactly(LocalDate.of(2099, 1, 1), LocalDate.of(2098, 1, 1));
        assertThat(sponsorService.publicList(false).get(0).sponsors()).extracting("untilDate")
                .containsExactly(LocalDate.of(2098, 1, 1), LocalDate.of(2099, 1, 1));
    }

    @Test
    void publicListIsOneTierlessGroupOrderedBySinceDateThenAdminOrder() {
        Long gold = tier("골드");
        Long silver = tier("실버");
        sponsorService.create(sponsor("날짜 없음", gold, b -> b));
        sponsorService.create(sponsor("늦게", gold, b -> b.sinceDate(LocalDate.of(2022, 1, 1))));
        sponsorService.create(sponsor("같은 날 둘째", gold, b -> b.sinceDate(LocalDate.of(2020, 1, 1))));
        sponsorService.create(sponsor("같은 날 첫째", silver, b -> b.sinceDate(LocalDate.of(2020, 1, 1))));
        jdbc.update("UPDATE sponsors SET sort_order = 5");
        jdbc.update("UPDATE sponsors SET sort_order = 1 WHERE name = '같은 날 첫째'");
        entityManager.clear();

        assertThat(sponsorService.publicList(true)).singleElement().satisfies(group -> {
            assertThat(group.id()).isNull();
            assertThat(group.name()).isEmpty();
            assertThat(group.color()).isNull();
            assertThat(group.description()).isNull();
            assertThat(group.sponsors()).extracting("name").containsExactly("같은 날 첫째", "같은 날 둘째", "늦게", "날짜 없음");
            assertThat(group.sponsors()).extracting("tierId").containsOnlyNulls();
        });
        assertThat(sponsorService.publicList(false)).singleElement().satisfies(group -> {
            assertThat(group.name()).isEmpty();
            assertThat(group.sponsors()).extracting("tierId").containsOnlyNulls();
        });
        assertThat(sponsorService.page().tierCount()).isZero();
    }

    @Test
    void anAnonymousSponsorsPlaceDoesNotTellItsName() {
        Long gold = tier("골드");
        // By name the hidden sponsor would stand first on one day and between the other two on the next.
        for (int year : new int[]{2020, 2021}) {
            LocalDate day = LocalDate.of(year, 1, 1);
            sponsorService.create(sponsor(year == 2020 ? "가" : "마", gold, b -> b.sinceDate(day).anonymous(true)));
            sponsorService.create(sponsor("사", gold, b -> b.sinceDate(day)));
            sponsorService.create(sponsor("다", gold, b -> b.sinceDate(day)));
        }
        jdbc.update("UPDATE sponsors SET sort_order = 0");
        entityManager.clear();
        assertThat(sponsorService.publicList(true).get(0).sponsors()).extracting("name")
                .containsExactly("다", "사", "익명 후원자", "다", "사", "익명 후원자");
    }

    @Test
    void sponsorAnonymizedByV106NoLongerExposesItsNamePublicly() throws Exception {
        Long tierId = tier("실버");
        jdbc.update("INSERT INTO sponsors (id, name, tier_id, description, since_date, anonymous, visible, sort_order)"
                + " VALUES (1, '테스트 후원자', ?, '테스트 소개', DATE '2026-09-04', FALSE, TRUE, 0)", tierId);

        try (var input = SponsorServiceTest.class.getResourceAsStream("/db/migration/V106__anonymize_sponsor.sql")) {
            jdbc.execute(new String(input.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8));
        }

        var sponsors = sponsorService.publicList(true).stream().flatMap(group -> group.sponsors().stream()).toList();
        assertThat(sponsors).singleElement().satisfies(sponsor -> {
            assertThat(sponsor.name()).isEqualTo("익명 후원자");
            assertThat(sponsor.anonymous()).isTrue();
            assertThat(sponsor.description()).isNull();
            assertThat(sponsor.id()).isNull();
        });
    }

    @Test
    void exportedLedgerCannotSmuggleSpreadsheetFormulas() {
        Long tierId = tier("=HYPERLINK(\"https://example.test\",\"등급\")");
        sponsorService.create(sponsor("=cmd|' /C calc'!A0", tierId, b -> b.amountNote("+82-10-0000-0000")));
        sponsorService.create(sponsor("정상 \"따옴표\" 후원사", tierId, b -> b.amountNote("500,000원")));

        String csv = sponsorService.exportCsv();

        // A cell that starts with = + - @ is run as a formula by spreadsheet apps; the leading
        // apostrophe makes them show it as the text it is.
        assertThat(csv).contains("\"'=cmd|' /C calc'!A0\"");
        assertThat(csv).contains("\"'+82-10-0000-0000\"");
        assertThat(csv).contains("\"'=HYPERLINK(\"\"https://example.test\"\",\"\"등급\"\")\"");
        // Ordinary values are untouched apart from standard quote doubling.
        assertThat(csv).contains("\"정상 \"\"따옴표\"\" 후원사\"").contains("\"500,000원\"");
        assertThat(csv.lines()).noneMatch(line -> line.startsWith("\"=") || line.contains(",\"=") || line.contains(",\"+"));
    }

    @Test
    void expiredAndHiddenSponsorsLeaveThePublicListButStayInTheAdminList() {
        Long tierId = tier("실버");
        sponsorService.create(sponsor("현재 후원", tierId, b -> b));
        sponsorService.create(sponsor("만료 후원", tierId, b -> b.untilDate(LocalDate.now().minusDays(1))));
        sponsorService.create(sponsor("숨김 후원", tierId, b -> b.visible(false)));

        assertThat(sponsorService.publicList(true))
                .flatExtracting(SponsorTierResponse::sponsors)
                .extracting("name")
                .containsExactly("현재 후원");
        assertThat(sponsorService.page().sponsorCount()).isEqualTo(1);

        assertThat(sponsorService.adminList()).extracting("name")
                .contains("현재 후원", "만료 후원", "숨김 후원");
        assertThat(sponsorService.adminList()).filteredOn("name", "만료 후원")
                .singleElement()
                .satisfies(row -> assertThat(row.expired()).isTrue());
    }

    @Test
    void imageUploadRejectsBytesThatAreNotTheDeclaredImage() {
        MockMultipartFile disguised = new MockMultipartFile(
                "image", "logo.png", "image/png", EXECUTABLE_BYTES);

        assertThatThrownBy(() -> sponsorService.uploadImage(disguised))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("이미지 파일 내용이 형식과 일치하지 않습니다");

        MockMultipartFile real = new MockMultipartFile("image", "logo.png", "image/png", PNG_BYTES);
        // Admin DTOs emit the admin-gated URL, not the public one — the freshly uploaded image
        // is still an orphan at this point and would 404 through the public endpoint.
        assertThat(sponsorService.uploadImage(real).url()).startsWith("/api/admin/sponsors/images/");
    }

    @Test
    void pageSettingsRejectABadAccentColourAndAnUnknownKey() {
        assertThatThrownBy(() -> sponsorService.saveSettings(settings("red", "grid"), null))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("#RRGGBB");
        assertThatThrownBy(() -> sponsorService.saveSettings(settings("#112233", "carousel"), null))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("grid");
        // 알 수 없는 키는 바인딩 단계에서 거부된다 — 서비스가 자체 strict ObjectMapper 로 파싱한다.
        Map<String, Object> withUnknownKey = settings("#112233", "grid");
        withUnknownKey.put("evil", 1);
        assertThatThrownBy(() -> sponsorService.saveSettings(withUnknownKey, null))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("알 수 없는");

        SponsorPageSettings saved = sponsorService.saveSettings(settings("#112233", "list"), null);
        assertThat(saved.accentColor()).isEqualTo("#112233");
        assertThat(saved.layout()).isEqualTo("list");
        assertThat(sponsorService.adminSettings().layout()).isEqualTo("list");
    }

    @Test
    void reorderPersistsTheRequestedOrder() {
        Long tierId = tier("플래티넘");
        Long first = sponsorService.create(sponsor("가", tierId, b -> b)).id();
        Long second = sponsorService.create(sponsor("나", tierId, b -> b)).id();
        Long third = sponsorService.create(sponsor("다", tierId, b -> b)).id();

        sponsorService.reorder(List.of(third, first, second));

        assertThat(sponsorService.adminList()).extracting(SponsorAdminResponse::id)
                .containsExactly(third, first, second);
        assertThat(sponsorService.publicList(true))
                .flatExtracting(SponsorTierResponse::sponsors)
                .extracting("name")
                .containsExactly("다", "가", "나");
    }

    @Test
    void sponsorLinksMustBeHttpOrHttps() {
        Long tierId = tier("골드");
        assertThatThrownBy(() -> sponsorService.create(sponsor("나쁜 링크", tierId, b -> b.linkUrl("javascript:alert(1)"))))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("http");

        assertThat(sponsorService.create(sponsor("좋은 링크", tierId, b -> b.linkUrl("https://example.com"))).linkUrl())
                .isEqualTo("https://example.com");
    }

    @Test
    void deletingSponsorDeletesItsUnreferencedLogoImage() {
        Long imageId = upload("delete-logo.png");
        Resource storedFile = sponsorService.loadImage(sponsorService.imageMeta(imageId));
        Long sponsorId = sponsorService.create(sponsor("삭제", null, b -> b.logoImageId(imageId))).id();

        sponsorService.delete(sponsorId);

        // The physical file delete is deferred to run after commit (see SponsorImageDeleter), so
        // it only happens for real once this test's transaction actually commits — this class's
        // usual rollback-based isolation would otherwise never let it fire. Commit before the
        // 404 assertion below: a propagated exception from a @Transactional call would otherwise
        // mark this transaction rollback-only and turn the commit into UnexpectedRollbackException.
        TestTransaction.flagForCommit();
        TestTransaction.end();
        TestTransaction.start();

        assertThatThrownBy(() -> sponsorService.imageMeta(imageId))
                .isInstanceOf(ResponseStatusException.class);
        assertThat(storedFile.exists()).isFalse();
    }

    @Test
    void replacingLogoAndBannerDeletesTheirUnreferencedPreviousImages() {
        Long oldLogo = upload("old-logo.png");
        Long newLogo = upload("new-logo.png");
        Long sponsorId = sponsorService.create(sponsor("교체", null, b -> b.logoImageId(oldLogo))).id();

        sponsorService.update(sponsorId, sponsor("교체", null, b -> b.logoImageId(newLogo)));

        assertThatThrownBy(() -> sponsorService.imageMeta(oldLogo))
                .isInstanceOf(ResponseStatusException.class);
        assertThat(sponsorService.imageMeta(newLogo).getId()).isEqualTo(newLogo);

        Long oldBanner = upload("old-banner.png");
        Long newBanner = upload("new-banner.png");
        sponsorService.saveSettings(settingsWithBanner(oldBanner), null);

        sponsorService.saveSettings(settingsWithBanner(newBanner), null);

        assertThatThrownBy(() -> sponsorService.imageMeta(oldBanner))
                .isInstanceOf(ResponseStatusException.class);
        assertThat(sponsorService.imageMeta(newBanner).getId()).isEqualTo(newBanner);
    }

    @Test
    void lifecycleKeepsAnImageUntilEverySponsorAndBannerReferenceIsGone() {
        Long shared = upload("shared.png");
        Long first = sponsorService.create(sponsor("첫째", null, b -> b.logoImageId(shared))).id();
        Long second = sponsorService.create(sponsor("둘째", null, b -> b.logoImageId(shared))).id();
        sponsorService.saveSettings(settingsWithBanner(shared), null);

        sponsorService.delete(first);
        sponsorService.update(second, sponsor("둘째", null, b -> b));

        assertThat(sponsorService.imageMeta(shared).getId()).isEqualTo(shared);

        sponsorService.saveSettings(settings("#112233", "grid"), null);

        assertThatThrownBy(() -> sponsorService.imageMeta(shared))
                .isInstanceOf(ResponseStatusException.class);
    }

    private Long tier(String name) {
        return sponsorService.createTier(new SponsorTierRequest(name, "#d4a017", null, null)).id();
    }

    private Long upload(String filename) {
        return sponsorService.uploadImage(new MockMultipartFile("image", filename, "image/png", PNG_BYTES)).id();
    }

    /** The service binds the raw body itself, so the tests feed it the same map shape MVC would. */
    private static Map<String, Object> settings(String accentColor, String layout) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("heroTitle", "후원자");
        body.put("heroSubtitle", "소개");
        body.put("accentColor", accentColor);
        body.put("layout", layout);
        body.put("thankYouMessage", "감사합니다.");
        return body;
    }

    private static Map<String, Object> settingsWithBanner(Long bannerImageId) {
        Map<String, Object> body = settings("#112233", "grid");
        body.put("bannerImageId", bannerImageId);
        return body;
    }

    /**
     * A sponsor request with every optional field empty, then whatever the caller overrides —
     * so each test only spells out the one field it is actually about.
     */
    private static SponsorRequest sponsor(String name, Long tierId, java.util.function.UnaryOperator<Draft> customize) {
        return customize.apply(new Draft()).toRequest(name, tierId);
    }

    private static final class Draft {
        private Long logoImageId;
        private String linkUrl;
        private String amountNote;
        private LocalDate sinceDate;
        private LocalDate untilDate;
        private Boolean anonymous;
        private Boolean visible;

        Draft logoImageId(Long value) { this.logoImageId = value; return this; }
        Draft linkUrl(String value) { this.linkUrl = value; return this; }
        Draft amountNote(String value) { this.amountNote = value; return this; }
        Draft sinceDate(LocalDate value) { this.sinceDate = value; return this; }
        Draft untilDate(LocalDate value) { this.untilDate = value; return this; }
        Draft anonymous(boolean value) { this.anonymous = value; return this; }
        Draft visible(boolean value) { this.visible = value; return this; }

        SponsorRequest toRequest(String name, Long tierId) {
            return new SponsorRequest(name, tierId, logoImageId, linkUrl, null, amountNote, sinceDate, untilDate, anonymous, visible, null);
        }
    }
}
