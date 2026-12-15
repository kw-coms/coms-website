package com.coms.backend.service.opportunity;

import com.coms.backend.domain.Member;
import com.coms.backend.dto.OpportunityDto.*;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:opportunity-workflow;MODE=PostgreSQL;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
class OpportunityWorkflowTest {
    @Autowired OpportunityStore store;
    @Autowired JdbcClient jdbc;
    @Autowired MemberRepository members;
    @Autowired JwtTokenProvider tokens;
    @Autowired MockMvc mvc;

    @BeforeEach
    void reset() {
        jdbc.sql("DELETE FROM external_opportunities").update();
        jdbc.sql("""
                UPDATE external_opportunity_collection SET lease_token = NULL, lease_until = NULL, next_at = NULL,
                    last_run_at = NULL, source_report_json = NULL, ai_usage_day = NULL, ai_attempts = 0, auto_approval = FALSE
                """).update();
    }

    @Test
    void changedOfficialNoticeReturnsToReviewWhileApprovedVersionStaysPublic() throws Exception {
        var first = prepare("예제 공개 코딩 대회", "2027-03-07T19:00");
        assertThat(store.saveCollected(first, first.content())).isTrue();
        assertThat(store.unchanged(first)).isTrue();
        assertThat(store.saveCollected(first, first.content())).isFalse();
        var draft = store.candidates(Status.PENDING, 0).items().getFirst();
        assertThat(draft.published()).isFalse();
        mvc.perform(get("/api/opportunities")).andExpect(status().isOk()).andExpect(jsonPath("$").isEmpty());

        var chair = account("opportunity-chair", Member.Role.ADMIN);
        mvc.perform(put("/api/admin/opportunities/" + draft.id()).cookie(chair)
                        .header("Origin", "https://coms.kw.ac.kr").contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"version":0,"action":"PUBLISH","category":"CONTEST","title":"검토한 예제 대회",
                                 "eventStart":"2027-03-07T19:00"}
                                """))
                .andExpect(status().isOk()).andExpect(jsonPath("$.published").value(true));
        mvc.perform(get("/api/opportunities")).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].title").value("검토한 예제 대회"))
                .andExpect(jsonPath("$[0].eventStart").value("2027-03-07T19:00"))
                .andExpect(jsonPath("$[0].version").doesNotExist())
                .andExpect(jsonPath("$[0].aiAssisted").doesNotExist());

        var changed = prepare("예제 대회 일정 변경", "2027-03-08");
        assertThat(store.saveCollected(changed, changed.content())).isTrue();
        assertThat(store.candidates(Status.PENDING, 0).items()).singleElement().satisfies(item -> {
            assertThat(item.published()).isTrue();
            assertThat(item.eventStart()).isEqualTo("2027-03-08");
        });
        assertThat(store.published().getFirst().eventStart()).isEqualTo("2027-03-07T19:00");
        assertThatThrownBy(() -> store.review(draft.id(), new Review(0L, Action.IGNORE, null, null, null, null, null, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("409");
        var ignored = store.review(draft.id(), new Review(2L, Action.IGNORE, null, null, null, null, null, null));
        assertThat(ignored.published()).isTrue();
        store.review(draft.id(), new Review(3L, Action.UNPUBLISH, null, null, null, null, null, null));
        assertThat(store.published()).isEmpty();
    }

    @Test
    void administrationCannotBeReadByGuestsOrOrdinaryMembers() throws Exception {
        mvc.perform(get("/api/admin/opportunities")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/admin/opportunities").cookie(account("opportunity-member", Member.Role.USER)))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/admin/opportunities/collect").cookie(account("opportunity-chair", Member.Role.ADMIN))
                        .header("Origin", "https://coms.kw.ac.kr"))
                .andExpect(status().isServiceUnavailable());
    }

    @Test
    void publishedCrossPostsShareACardAndKeepTheirSourceIds() throws Exception {
        String title = "2026 제5회 대국민 K-water AI 경진대회";
        var wevity = publishNotice("wevity", "1", title, "2026-12-06");
        var devEvent = publishNotice("dev-event", "2", "2026 제5회 대국민 K water AI 경진대회", "2026-12-06T23:59");
        var nextRound = publishNotice("dev-event", "3", title, "2027-12-06T23:59");
        var firstPublication = OffsetDateTime.parse("2026-01-01T00:00:00Z");
        jdbc.sql("UPDATE external_opportunities SET published_at = :publishedAt WHERE id = :id")
                .param("publishedAt", firstPublication).param("id", wevity.id()).update();

        mvc.perform(get("/api/opportunities")).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].id").value(nextRound.id()))
                .andExpect(jsonPath("$[1].id").value(devEvent.id()))
                .andExpect(jsonPath("$[1].applicationEnd").value("2026-12-06T23:59"))
                .andExpect(jsonPath("$[1].publishedAt").value("2026-01-01T00:00:00Z"))
                .andExpect(jsonPath("$[1].relatedSources[0].id").value(wevity.id()));
    }

    @Test
    void organizerDatesWinWhenCrossPostsUseDifferentTitlesAndDeadlines() {
        var kCtf = store.prepare(new OpportunityNotice("k-ctf", "lisa", "K-CTF",
                "https://k-ctf.org/contests/6b07bcf0a744645a7de2d7ce", "SECURITY",
                "LISAthon2026 : ADAPT(Attack & Defense Arena for Platform Threats)",
                "2026-11-26T00:00", "2026-12-09T17:30", "2026-12-12T09:00", "2026-12-12T17:00", null), "").orElseThrow();
        store.saveCollected(kCtf, kCtf.content());
        var kCtfId = store.published().getFirst().id();
        var community = store.prepare(new OpportunityNotice("dev-event", "lisa", "Dev-Event",
                "https://schlisa.org/", "SECURITY",
                "LISAthon-ADAPT 2026 (Attack & Defense Arena for Platform Threats)",
                "2026-11-26", "2026-12-11T23:59", null, null, null), "").orElseThrow();
        store.saveCollected(community, community.content());
        var draft = store.candidates(Status.PENDING, 0).items().getFirst();
        var devEvent = store.review(draft.id(), new Review(draft.version(), Action.PUBLISH,
                community.content().title(), Category.SECURITY, community.content().applicationStart(),
                community.content().applicationEnd(), null, null));

        assertThat(store.published()).singleElement().satisfies(item -> {
            assertThat(item.id()).isEqualTo(kCtfId);
            assertThat(item.applicationEnd()).isEqualTo("2026-12-09T17:30");
            assertThat(item.relatedSources()).singleElement().satisfies(source -> assertThat(source.id()).isEqualTo(devEvent.id()));
        });
    }

    @Test
    void adminPublishedCopyKeepsItsDatesOverAHigherAuthorityAutomaticCopy() {
        String title = "예제 전국 코딩 챌린지 2027";
        saveNotice("wevity", "manual-dates", title, "2027-03-01"); // the admin corrects this deadline to 03-02
        var draft = store.candidates(Status.PENDING, 0).items().getFirst();
        var manual = store.review(draft.id(), new Review(draft.version(), Action.PUBLISH, title, Category.CONTEST,
                null, "2027-03-02", "2027-03-07", null));
        var automatic = store.prepare(new OpportunityNotice("codeforces", "auto-dates", "Codeforces",
                "https://example.com/events/auto-dates", "CONTEST", title, null, null, "2027-03-07T19:00", null, null), "")
                .orElseThrow();
        store.saveCollected(automatic, automatic.content());

        assertThat(store.published()).singleElement().satisfies(item -> {
            assertThat(item.id()).isEqualTo(manual.id());
            assertThat(item.applicationEnd()).isEqualTo("2027-03-02");
            assertThat(item.eventStart()).isEqualTo("2027-03-07");
            assertThat(item.relatedSources()).singleElement().satisfies(source -> assertThat(source.name()).isEqualTo("Codeforces"));
        });
    }

    @Test
    void organizerLinkedCommunityPostWinsOverAggregatorWithoutMergingNextRound() {
        var wevity = publishNotice("wevity", "idea", "AI·공공데이터·정보공개 대국민 혁신 아이디어 공모전", "2026-12-10");
        var organizer = store.prepare(new OpportunityNotice("dev-event", "idea", "Dev-Event",
                "https://bigtori.kalis.or.kr/contest/ai-idea-contest", "CONTEST",
                "AI·공공데이터·정보공개 대국민 혁신 아이디어 공모전 (국토안전관리원)",
                "2026-11-23", "2026-12-10T23:59", null, null, null), "").orElseThrow();
        store.saveCollected(organizer, organizer.content());
        var organizerRow = store.candidates(Status.PENDING, 0).items().getFirst();
        store.review(organizerRow.id(), new Review(organizerRow.version(), Action.PUBLISH,
                organizer.content().title(), Category.CONTEST, organizer.content().applicationStart(),
                organizer.content().applicationEnd(), null, null));
        publishNotice("dev-event", "next-idea", "AI·공공데이터·정보공개 대국민 혁신 아이디어 공모전 (국토안전관리원)",
                "2027-12-10");

        assertThat(store.published()).hasSize(2);
        assertThat(store.published().get(1)).satisfies(item -> {
            assertThat(item.id()).isEqualTo(organizerRow.id());
            assertThat(item.applicationEnd()).isEqualTo("2026-12-10T23:59");
            assertThat(item.relatedSources()).singleElement().satisfies(source -> assertThat(source.id()).isEqualTo(wevity.id()));
        });
    }

    @Test
    void differentParticipantTracksWithTheSameDeadlineStaySeparate() {
        publishNotice("wevity", "high-school", "2027 AI 코딩 대회 (고등부)", "2027-12-10");
        publishNotice("dev-event", "college", "2027 AI 코딩 대회 (대학부)", "2027-12-10");

        assertThat(store.published()).hasSize(2);
    }

    @Test
    void editingPublishedNoticeKeepsItsFirstPublicationTime() {
        var first = publishNotice("wevity", "first-publication", "예제 코딩 대회", "2027-12-06");
        var firstPublication = OffsetDateTime.parse("2026-01-01T00:00:00Z");
        jdbc.sql("UPDATE external_opportunities SET published_at = :publishedAt WHERE id = :id")
                .param("publishedAt", firstPublication).param("id", first.id()).update();

        store.review(first.id(), new Review(first.version(), Action.PUBLISH, "예제 코딩 대회 수정", Category.CONTEST,
                null, "2027-12-06", null, null));

        assertThat(store.published()).singleElement().satisfies(item -> {
            assertThat(item.title()).isEqualTo("예제 코딩 대회 수정");
            assertThat(item.publishedAt()).isEqualTo(firstPublication);
        });
    }

    @Test
    void reorderedWordsInAnotherContestDoNotMergeCards() {
        publishNotice("wevity", "word-order-1", "2027 대학생 AI 대회", "2027-12-06");
        publishNotice("dev-event", "word-order-2", "AI 대학생 2027 대회", "2027-12-06");

        assertThat(store.published()).hasSize(2);
    }

    @Test
    void operatorsCanEnableAutomaticApprovalForDatedNoticesFromEverySource() throws Exception {
        String endpoint = "/api/admin/opportunities/collection/auto-approval";
        String day = LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(14).toString();
        var chair = account("opportunity-chair", Member.Role.ADMIN);
        var member = account("opportunity-member", Member.Role.USER);
        mvc.perform(get("/api/admin/opportunities/collection").cookie(chair))
                .andExpect(status().isOk()).andExpect(jsonPath("$.autoApproval").value(false));
        mvc.perform(put(endpoint).cookie(member).header("Origin", "https://coms.kw.ac.kr")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":true}"))
                .andExpect(status().isForbidden());
        saveNotice("wevity", "pending", "기존 검토 대기 공고", day);
        assertThat(store.autoApproveQueue()).isZero();
        mvc.perform(put(endpoint).cookie(chair).header("Origin", "https://coms.kw.ac.kr")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":true}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.autoApproval").value(true));
        saveNotice("wevity", "new", "신청 마감이 확인된 공고", day);
        saveNotice("wevity", "undated", "일정 미정 공고", null);
        saveNotice("wevity", "past", "마감 지난 공고", "2020-01-01");
        saveNotice("dev-event", "community", "커뮤니티 공고", day);
        // Saving publishes nothing from a review source; the sweep at the end of a collection run does.
        assertThat(store.published()).isEmpty();
        assertThat(store.autoApproveQueue()).isEqualTo(3);
        assertThat(store.published()).extracting(Published::title)
                .containsExactlyInAnyOrder("기존 검토 대기 공고", "신청 마감이 확인된 공고", "커뮤니티 공고");
        assertThat(store.candidates(Status.PENDING, 0).items()).hasSize(2);
    }

    @Test
    void reviewQueueExcludesCrossPostsOnlyWhenAnotherCopyIsPublic() throws Exception {
        String title = "예제 대국민 AI 경진대회";
        var published = publishNotice("wevity", "public", title, "2027-12-06");
        saveNotice("dev-event", "duplicate", title, "2027-12-06T18:00");
        saveNotice("dev-event", "other-round", title, "2027-12-08");
        saveNotice("dev-event", "missing-date", title, null);

        var chair = account("opportunity-chair", Member.Role.ADMIN);
        mvc.perform(queueReview(chair, "EXCLUDE_DUPLICATES"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.changed").value(1));
        mvc.perform(queueReview(chair, "EXCLUDE_DUPLICATES"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.changed").value(0));

        assertThat(store.published()).extracting(Published::id).containsExactly(published.id());
        var ignored = store.candidates(Status.IGNORED, 0).items().getFirst();
        assertThat(ignored.sourceUrl()).endsWith("/duplicate");
        assertThat(ignored.version()).isEqualTo(1);
        assertThat(store.candidates(Status.PENDING, 0).total()).isEqualTo(2);
    }

    @Test
    void reviewQueueCanApproveEligibleNoticesWithoutEnablingFutureAutomaticApproval() throws Exception {
        String day = LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(14).toString();
        String title = "신청 마감을 확인한 공고";
        saveNotice("wevity", "eligible", title, day);
        saveNotice("kw-hackathon", "same-event", title, day);
        saveNotice("wevity", "undated", "일정 미정 공고", null);
        saveNotice("wevity", "past", "마감 지난 공고", "2020-01-01");
        saveNotice("dev-event", "community", "커뮤니티 목록의 공고", day);
        var aiNotice = new OpportunityNotice("wevity", "assisted", "위비티", "https://example.com/assisted",
                "CONTEST", "AI로 날짜를 채운 공고", null, null, null, null, null);
        var prepared = store.prepare(aiNotice, "").orElseThrow();
        store.saveCollected(prepared, OpportunityStore.fillDates(prepared.content(),
                new OpportunityDateExtraction.Dates(null, day, null, null)));
        var manual = publishEdited("wevity", "manual", "수집된 원문 제목", "운영자가 공개한 공고", day);
        saveNotice("wevity", "manual", "운영자 검토가 필요한 변경 공고", day);

        var chair = account("opportunity-chair", Member.Role.ADMIN);
        var member = account("opportunity-member", Member.Role.USER);
        mvc.perform(queueReview(member, "AUTO_APPROVE")).andExpect(status().isForbidden());
        mvc.perform(queueReview(chair, "AUTO_APPROVE"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.changed").value(2));
        mvc.perform(queueReview(chair, "AUTO_APPROVE"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.changed").value(0));
        mvc.perform(get("/api/admin/opportunities/collection").cookie(chair))
                .andExpect(jsonPath("$.autoApproval").value(false));

        assertThat(store.published()).extracting(Published::title)
                .containsExactlyInAnyOrder(title, manual.title(), "커뮤니티 목록의 공고");
        assertThat(store.candidates(Status.PENDING, 0).total()).isEqualTo(5);
    }

    @Test
    void anUpcomingNoticeStaysPublicAndCatchesCrossPostsAfterTwoHundredNewerOnes() {
        String day = LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(14).toString();
        var early = publishNotice("sesac", "early", "일찍 공개한 교육 과정", day);
        for (int i = 0; i < 200; i++) saveNotice("codeforces", "round-" + i, "예제 라운드 " + i, "2020-01-01");

        assertThat(store.published()).hasSize(201).extracting(Published::title).contains(early.title());
        jdbc.sql("UPDATE external_opportunity_collection SET auto_approval = TRUE WHERE id = 1").update();
        saveNotice("dev-event", "early-copy", early.title(), day);
        assertThat(store.autoApproveQueue()).isZero();
    }

    @Test
    void anApprovalWithoutEditsFollowsLaterSourceChangesButAHandEditedCopyWaitsForReview() {
        String day = LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(14).toString();
        String later = LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(21).toString();
        publishAsShown("dev-event", "as-shown", "그대로 승인한 공고", day);
        var edited = publishEdited("dev-event", "edited", "원문 그대로의 제목", "운영자가 고친 제목", day);
        // Saving the hand-edited copy again without changes keeps it marked as edited.
        store.review(edited.id(), new Review(edited.version(), Action.PUBLISH, edited.title(), edited.category(),
                edited.applicationStart(), edited.applicationEnd(), edited.eventStart(), edited.eventEnd(),
                edited.region(), edited.mode()));
        jdbc.sql("UPDATE external_opportunity_collection SET auto_approval = TRUE WHERE id = 1").update();

        saveNotice("dev-event", "as-shown", "그대로 승인한 공고", later);
        saveNotice("dev-event", "edited", "원문 그대로의 제목", later);

        assertThat(store.published()).extracting(Published::title, Published::applicationEnd)
                .containsExactlyInAnyOrder(tuple("그대로 승인한 공고", later), tuple("운영자가 고친 제목", day));
        assertThat(store.candidates(Status.PENDING, 0).items()).singleElement()
                .satisfies(item -> assertThat(item.title()).isEqualTo("원문 그대로의 제목"));
    }

    @Test
    void onlyAnApprovalThatChangesAShownFieldMarksTheCopyAsHandEdited() {
        String day = LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(14).toString();
        String other = LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(15).toString();
        // Wevity drafts carry no region; the queue shows the source's DOMESTIC default, and approving that is no edit.
        assertThat(handEdited(publishAsShown("wevity", "shown", "그대로 승인한 공고", day))).isFalse();
        assertThat(handEdited(publishReviewed("wevity", "category", "분야를 바꾼 공고", day, draft -> new Review(draft.version(),
                Action.PUBLISH, draft.title(), Category.HACKATHON, draft.applicationStart(), draft.applicationEnd(),
                draft.eventStart(), draft.eventEnd(), draft.region(), draft.mode())))).isTrue();
        assertThat(handEdited(publishReviewed("wevity", "deadline", "마감을 바꾼 공고", day, draft -> new Review(draft.version(),
                Action.PUBLISH, draft.title(), draft.category(), draft.applicationStart(), other,
                draft.eventStart(), draft.eventEnd(), draft.region(), draft.mode())))).isTrue();
        assertThat(handEdited(publishReviewed("wevity", "region", "지역을 바꾼 공고", day, draft -> new Review(draft.version(),
                Action.PUBLISH, draft.title(), draft.category(), draft.applicationStart(), draft.applicationEnd(),
                draft.eventStart(), draft.eventEnd(), Region.OVERSEAS, draft.mode())))).isTrue();
        assertThat(handEdited(publishReviewed("wevity", "mode", "방식을 바꾼 공고", day, draft -> new Review(draft.version(),
                Action.PUBLISH, draft.title(), draft.category(), draft.applicationStart(), draft.applicationEnd(),
                draft.eventStart(), draft.eventEnd(), draft.region(), Mode.ONLINE)))).isTrue();
        // Dates an AI filled in are checked by the approving operator, so that copy stays protected as well.
        var assisted = store.prepare(new OpportunityNotice("wevity", "ai", "wevity", "https://example.com/wevity/ai",
                "CONTEST", "AI가 날짜를 채운 공고", null, null, null, null, null), "").orElseThrow();
        store.saveCollected(assisted, OpportunityStore.fillDates(assisted.content(),
                new OpportunityDateExtraction.Dates(null, day, null, null)));
        var aiDraft = store.candidates(Status.PENDING, 0).items().stream()
                .filter(item -> item.sourceUrl().endsWith("/ai")).findFirst().orElseThrow();
        assertThat(handEdited(store.review(aiDraft.id(), new Review(aiDraft.version(), Action.PUBLISH, aiDraft.title(),
                aiDraft.category(), aiDraft.applicationStart(), aiDraft.applicationEnd(), aiDraft.eventStart(),
                aiDraft.eventEnd(), aiDraft.region(), aiDraft.mode())))).isTrue();
    }

    @Test
    void reviewQueueComparesNewNoticesWithPublicCopiesAfterApplyingTheirSourceChanges() throws Exception {
        String day = LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(14).toString();
        publishAsShown("dev-event", "renamed", "이전 공고 제목", day);
        saveNotice("dev-event", "renamed", "예제 대국민 AI 경진대회", day);
        saveNotice("wevity", "cross-post", "예제 대국민 AI 경진대회", day);

        mvc.perform(queueReview(account("opportunity-chair", Member.Role.ADMIN), "AUTO_APPROVE"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.changed").value(1));

        assertThat(store.published()).singleElement().satisfies(item -> {
            assertThat(item.title()).isEqualTo("예제 대국민 AI 경진대회");
            assertThat(item.sourceUrl()).endsWith("/renamed");
        });
        assertThat(store.candidates(Status.PENDING, 0).items()).singleElement()
                .satisfies(item -> assertThat(item.sourceUrl()).endsWith("/cross-post"));
    }

    @Test
    void reviewQueueLeavesAIDatedPastVerifiedAndDuplicateSourceChangesForReview() throws Exception {
        // Row 96 is inserted by hand below, so keep generated ids clear of it whatever ran before.
        jdbc.sql("ALTER TABLE external_opportunities ALTER COLUMN id RESTART WITH 1000").update();
        String day = LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(14).toString();
        String later = LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(21).toString();
        publishAsShown("dev-event", "ai", "AI가 날짜를 바꾼 공고", day);
        var aiChange = store.prepare(new OpportunityNotice("dev-event", "ai", "dev-event", "https://example.com/dev-event/ai",
                "CONTEST", "AI가 날짜를 바꾼 공고", null, null, null, null, null), "").orElseThrow();
        store.saveCollected(aiChange, OpportunityStore.fillDates(aiChange.content(),
                new OpportunityDateExtraction.Dates(null, later, null, null)));
        publishAsShown("dev-event", "past", "날짜가 지난 공고", day);
        saveNotice("dev-event", "past", "날짜가 지난 공고", "2020-01-01");
        // A dev-event copy of a public wevity event: a waiting change must not be ignored as a duplicate either.
        publishAsShown("wevity", "original", "예제 대국민 AI 경진대회", day);
        publishAsShown("dev-event", "copy", "예제 대국민 AI 경진대회", day);
        store.saveCollected(store.prepare(new OpportunityNotice("dev-event", "copy", "dev-event",
                "https://example.com/dev-event/copy", "CONTEST", "예제 대국민 AI 경진대회", null, day, later, null, null), "")
                .orElseThrow(), store.prepare(new OpportunityNotice("dev-event", "copy", "dev-event",
                "https://example.com/dev-event/copy", "CONTEST", "예제 대국민 AI 경진대회", null, day, later, null, null), "")
                .orElseThrow().content());
        // V138's verified schedule (row 96) keeps its public copy whatever the source says later.
        String verified = "{\"category\":\"CONFERENCE\",\"title\":\"모두콘 2026: Deeper in AI\",\"sourceName\":\"Dev-Event\","
                + "\"sourceUrl\":\"https://service.modulabs.co.kr/r/moducon-github\",\"applicationStart\":null,"
                + "\"applicationEnd\":null,\"eventStart\":\"2026-12-12T10:00\",\"eventEnd\":\"2026-12-12T18:00\"}";
        jdbc.sql("""
                INSERT INTO external_opportunities (id, source_key, external_id, source_fingerprint, draft_json, published_json,
                    published_at, collected_at, status)
                VALUES (96, 'dev-event', 'moducon', :fingerprint, :draft, :published, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'PENDING')
                """).param("fingerprint", "0".repeat(64)).param("published", verified)
                .param("draft", verified.replace("2026-12-12T10:00", later).replace("2026-12-12T18:00", later)).update();
        assertThat(store.candidates(Status.PENDING, 0).total()).isEqualTo(4);

        var chair = account("opportunity-chair", Member.Role.ADMIN);
        mvc.perform(queueReview(chair, "EXCLUDE_DUPLICATES"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.changed").value(0));
        mvc.perform(queueReview(chair, "AUTO_APPROVE"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.changed").value(1));

        assertThat(store.candidates(Status.PENDING, 0).items()).extracting(Candidate::title)
                .containsExactlyInAnyOrder("AI가 날짜를 바꾼 공고", "날짜가 지난 공고", "모두콘 2026: Deeper in AI");
        assertThat(jdbc.sql("SELECT published_json FROM external_opportunities WHERE id = 96").query(String.class).single())
                .isEqualTo(verified);
    }

    @Test
    void reviewQueueAppliesWaitingSourceChangesToUneditedPublicCopiesOnly() throws Exception {
        String day = LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(14).toString();
        String later = LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(21).toString();
        publishAsShown("dev-event", "waited", "검토를 기다린 공고", day);
        publishEdited("dev-event", "kept", "원문 공고", "운영자가 고친 공고", day);
        // Automatic approval is off, so both source changes wait for review and the public copies stay.
        saveNotice("dev-event", "waited", "검토를 기다린 공고", later);
        saveNotice("dev-event", "kept", "원문 공고", later);
        assertThat(store.candidates(Status.PENDING, 0).total()).isEqualTo(2);

        var chair = account("opportunity-chair", Member.Role.ADMIN);
        mvc.perform(queueReview(chair, "AUTO_APPROVE"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.changed").value(1));

        assertThat(store.published()).extracting(Published::title, Published::applicationEnd)
                .containsExactlyInAnyOrder(tuple("검토를 기다린 공고", later), tuple("운영자가 고친 공고", day));
        assertThat(store.candidates(Status.PENDING, 0).items()).singleElement()
                .satisfies(item -> assertThat(item.title()).isEqualTo("원문 공고"));
    }

    @Test
    void collectionRunPublishesWaitingNoticesFromEverySourceButNotCopiesOfAPublicEvent() {
        String day = LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(14).toString();
        var published = publishNotice("sesac", "public", "예제 청년 SW 교육", day);
        saveNotice("dev-event", "waiting", "대기 중이던 커뮤니티 공고", day);
        jdbc.sql("UPDATE external_opportunity_collection SET auto_approval = TRUE WHERE id = 1").update();
        OpportunitySources sources = mock(OpportunitySources.class);
        when(sources.sources()).thenReturn(List.of(new OpportunitySources.Source("dev-event", "Dev-Event", () -> List.of(
                new OpportunityNotice("dev-event", "copy", "Dev-Event", "https://example.com/dev-event/copy",
                        "CONTEST", "예제 청년 SW 교육", null, day, null, null, null),
                new OpportunityNotice("dev-event", "fresh", "Dev-Event", "https://example.com/dev-event/fresh",
                        "CONTEST", "새로 올라온 해커톤", null, day, null, null, null)))));
        var collection = new OpportunityCollection(store, sources, mock(OpportunityDateExtraction.class), Runnable::run, true);

        collection.scheduled();

        assertThat(store.published()).extracting(Published::title)
                .containsExactlyInAnyOrder(published.title(), "대기 중이던 커뮤니티 공고", "새로 올라온 해커톤");
        assertThat(store.candidates(Status.PENDING, 0).items()).singleElement()
                .satisfies(item -> assertThat(item.sourceUrl()).endsWith("/copy"));
    }

    @Test
    void boostcampPreannouncementWithoutDatesAppearsOnlyInOperatorReview() throws Exception {
        String feed = """
                <rss><channel><item>
                  <title>부스트캠프 AI Tech 9기 모집 예정 안내</title>
                  <link>https://blog.naver.com/boostcamp_official/999996</link>
                  <pubDate>Sun, 22 Nov 2026 20:00:00 +0900</pubDate>
                </item></channel></rss>
                """;
        OpportunitySources sources = mock(OpportunitySources.class);
        var officialSource = new OpportunitySources().sources().stream()
                .filter(source -> source.key().equals("naver-boostcamp")).findFirst().orElseThrow();
        when(sources.sources()).thenReturn(List.of(new OpportunitySources.Source(officialSource.key(), officialSource.name(),
                () -> OpportunitySources.parseBoostcamp(feed, LocalDate.of(2026, 11, 23)))));
        var collection = new OpportunityCollection(store, sources, mock(OpportunityDateExtraction.class), Runnable::run, true);

        collection.scheduled();

        mvc.perform(get("/api/admin/opportunities").cookie(account("opportunity-chair", Member.Role.ADMIN)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].sourceName").value("네이버 부스트캠프"))
                .andExpect(jsonPath("$.items[0].status").value("PENDING"))
                .andExpect(jsonPath("$.items[0].applicationEnd").doesNotExist());
        mvc.perform(get("/api/opportunities")).andExpect(status().isOk()).andExpect(jsonPath("$").isEmpty());
    }

    @Test
    void collectorLeaseAndDailyAiBudgetAreEnforcedInTheDatabase() {
        assertThat(store.acquire("attempt-one")).isTrue();
        assertThat(store.acquire("attempt-two")).isFalse();
        assertThat(store.claimAiAttempt("attempt-two", 2)).isFalse();
        assertThat(store.claimAiAttempt("attempt-one", 2)).isTrue();
        assertThat(store.claimAiAttempt("attempt-one", 2)).isTrue();
        assertThat(store.claimAiAttempt("attempt-one", 2)).isFalse();
        store.finish("attempt-one", List.of(new SourceReport("test", "예제 공식 출처", SourceResult.SUCCESS, 1, 1)));
        var status = store.collectionStatus(true);
        assertThat(status.running()).isFalse();
        assertThat(status.sources()).hasSize(1);
        assertThat(store.acquire("attempt-two")).isFalse();
    }

    @Test
    void hackathonWithKnownApplicationDeadlineStillFillsEventDateFromScheduleEvidence() {
        String snippet = "본선 2027년 3월 8일";
        OpportunitySources sources = mock(OpportunitySources.class);
        when(sources.sources()).thenReturn(List.of(new OpportunitySources.Source("dev-event", "Dev-Event", () ->
                List.of(new OpportunityNotice("dev-event", "dated-final", "Dev-Event", "https://example.com/dated-final",
                        "HACKATHON", "행사일 보완 예제", null, "2027-03-01", null, null, snippet)))));
        OpportunityDateExtraction dates = mock(OpportunityDateExtraction.class);
        when(dates.prepareSnippet(snippet)).thenReturn(Optional.of(snippet));
        when(dates.enabled()).thenReturn(true);
        when(dates.extract(snippet, "HACKATHON"))
                .thenReturn(Optional.of(new OpportunityDateExtraction.Dates(null, null, "2027-03-08", null)));
        var collection = new OpportunityCollection(store, sources, dates, Runnable::run, true);

        collection.scheduled();

        assertThat(store.candidates(Status.PENDING, 0).items()).singleElement().satisfies(item -> {
            assertThat(item.applicationEnd()).isEqualTo("2027-03-01");
            assertThat(item.eventStart()).isEqualTo("2027-03-08");
            assertThat(item.aiAssisted()).isTrue();
        });
        assertThat(store.published()).isEmpty();
    }

    @Test
    void collectorKeepsNoticesPastTheFirstThirtyFromAnUpstreamSource() {
        OpportunitySources sources = mock(OpportunitySources.class);
        when(sources.sources()).thenReturn(List.of(new OpportunitySources.Source("dev-event", "Dev-Event", () ->
                IntStream.rangeClosed(1, 36).mapToObj(id -> new OpportunityNotice("dev-event", Integer.toString(id),
                        "Dev-Event", "https://example.com/event/" + id, "SECURITY", "예제 CTF " + id,
                        null, null, "2027-03-08", null, null)).toList())));
        var collection = new OpportunityCollection(store, sources, mock(OpportunityDateExtraction.class), Runnable::run, true);

        collection.scheduled();

        assertThat(store.candidates(Status.PENDING, 0).total()).isEqualTo(36);
        assertThat(collection.status().sources()).singleElement().satisfies(report -> {
            assertThat(report.found()).isEqualTo(36);
            assertThat(report.changed()).isEqualTo(36);
        });
    }

    @Test
    void rejectContactAndIdentifiersInPublishedTitles() {
        var privateData = new OpportunityNotice("test", "p1", "예제 공식 출처", "https://example.com/events/p1",
                "HACKATHON", "담당자: 예제", null, null, null, null, "ignored");
        assertThat(store.prepare(privateData, "")).isEmpty();
    }


    @Test
    void missingRegionAndModeFallBackToTheSourceDefaultWithoutChangingTheFingerprint() throws Exception {
        var item = new OpportunityNotice("ssafy", "s1", "삼성청년SW·AI아카데미", "https://example.com/events/s1",
                "TRAINING", "예제 모집", null, "2027-03-07", null, null, null);
        var prepared = store.prepare(item, "").orElseThrow();
        assertThat(prepared.content().region()).isNull();
        assertThat(new ObjectMapper().writeValueAsString(prepared.content())).doesNotContain("region", "mode");
        store.saveCollected(prepared, prepared.content());
        var candidate = store.candidates(Status.PENDING, 0).items().getFirst();
        assertThat(candidate.region()).isEqualTo(Region.DOMESTIC);
        assertThat(candidate.mode()).isEqualTo(Mode.OFFLINE);
        assertThat(store.unchanged(prepared)).isTrue();

        var chair = account("opportunity-chair", Member.Role.ADMIN);
        mvc.perform(put("/api/admin/opportunities/" + candidate.id()).cookie(chair)
                        .header("Origin", "https://coms.kw.ac.kr").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"version\":0,\"action\":\"PUBLISH\",\"category\":\"TRAINING\",\"title\":\"검토한 모집\"}"))
                .andExpect(status().isOk());
        assertThat(store.published()).singleElement().satisfies(p -> {
            assertThat(p.region()).isEqualTo(Region.DOMESTIC);
            assertThat(p.mode()).isEqualTo(Mode.OFFLINE);
        });
    }

    @Test
    void oldStoredJsonWithoutRegionAndModeStillDecodes() {
        jdbc.sql("""
                INSERT INTO external_opportunities (source_key, external_id, source_fingerprint, draft_json, published_json,
                    published_at, collected_at, status, ai_assisted)
                VALUES ('codeforces', 'old1', 'fp', :json, :json, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'PUBLISHED', FALSE)
                """).param("json", "{\"category\":\"CONTEST\",\"title\":\"예전 대회\",\"sourceName\":\"Codeforces\","
                + "\"sourceUrl\":\"https://codeforces.com/contest/1\",\"applicationStart\":null,\"applicationEnd\":null,"
                + "\"eventStart\":\"2027-03-07T19:00\",\"eventEnd\":null}").update();
        assertThat(store.published()).singleElement().satisfies(p -> {
            assertThat(p.title()).isEqualTo("예전 대회");
            assertThat(p.region()).isEqualTo(Region.OVERSEAS);
            assertThat(p.mode()).isEqualTo(Mode.ONLINE);
        });
        assertThat(store.candidates(Status.PUBLISHED, 0).items()).singleElement()
                .satisfies(c -> assertThat(c.region()).isEqualTo(Region.OVERSEAS));
    }

    @Test
    void autoPublishSourcesPublishNewAndChangedRowsButNeverOverrideIgnored() {
        var first = autoNotice("a1", "첫 대회", "2027-03-07T19:00");
        var prepared = store.prepare(first, "").orElseThrow();
        assertThat(store.saveCollected(prepared, prepared.content())).isTrue();
        var published = store.published().getFirst();
        assertThat(published.title()).isEqualTo("첫 대회");
        var publishedAt = published.publishedAt();

        var changed = store.prepare(autoNotice("a1", "바뀐 대회", "2027-03-08T19:00"), "").orElseThrow();
        assertThat(store.saveCollected(changed, changed.content())).isTrue();
        assertThat(store.published()).singleElement().satisfies(p -> {
            assertThat(p.title()).isEqualTo("바뀐 대회");
            assertThat(p.publishedAt()).isEqualTo(publishedAt);
        });
        assertThat(store.candidates(Status.PENDING, 0).items()).isEmpty();

        long id = store.published().getFirst().id();
        var row = store.candidates(Status.PUBLISHED, 0).items().getFirst();
        store.review(id, new Review(row.version(), Action.UNPUBLISH, null, null, null, null, null, null));
        assertThat(store.published()).isEmpty();
        for (String title : List.of("다시 바뀐 대회", "또 바뀐 대회")) {
            var again = store.prepare(autoNotice("a1", title, "2027-03-09T19:00"), "").orElseThrow();
            assertThat(store.saveCollected(again, again.content())).isTrue();
            assertThat(store.candidates(Status.IGNORED, 0).items()).singleElement()
                    .satisfies(c -> assertThat(c.title()).isEqualTo(title));
            assertThat(store.candidates(Status.PENDING, 0).items()).isEmpty();
            assertThat(store.published()).isEmpty();
        }

        var review = prepare("검토 출처 대회", "2027-03-07T19:00");
        assertThat(store.saveCollected(review, review.content())).isTrue();
        assertThat(store.candidates(Status.PENDING, 0).items()).hasSize(1);
    }

    @Test
    void handPublishedAutoRowIsNeverOverwrittenBySourceChanges() throws Exception {
        var first = store.prepare(autoNotice("m1", "원본 대회", "2027-03-07T19:00"), "").orElseThrow();
        store.saveCollected(first, first.content());
        var row = store.candidates(Status.PUBLISHED, 0).items().getFirst();
        mvc.perform(put("/api/admin/opportunities/" + row.id()).cookie(account("opportunity-chair", Member.Role.ADMIN))
                        .header("Origin", "https://coms.kw.ac.kr").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"version\":" + row.version() + ",\"action\":\"PUBLISH\",\"category\":\"SECURITY\","
                                + "\"title\":\"관리자 수정 제목\",\"eventStart\":\"2027-03-07T20:00\"}"))
                .andExpect(status().isOk());
        for (String title : List.of("원본 변경 1", "원본 변경 2")) {
            var changed = store.prepare(autoNotice("m1", title, "2027-04-01T19:00"), "").orElseThrow();
            assertThat(store.saveCollected(changed, changed.content())).isTrue();
            assertThat(store.candidates(Status.PENDING, 0).items()).singleElement()
                    .satisfies(c -> assertThat(c.title()).isEqualTo(title));
            assertThat(store.published()).singleElement().satisfies(p -> {
                assertThat(p.title()).isEqualTo("관리자 수정 제목");
                assertThat(p.category()).isEqualTo(Category.SECURITY);
                assertThat(p.eventStart()).isEqualTo("2027-03-07T20:00");
            });
        }
    }

    @Test
    void recollectionKeepsBothV138OrganizerVerifiedEventDatesPublic() throws Exception {
        var verified = List.of(
                new OpportunityNotice("dev-event", "moducon", "Dev-Event",
                        "https://service.modulabs.co.kr/r/moducon-github", "CONFERENCE",
                        "모두콘 2026: Deeper in AI", null, "2026-12-07T12:00",
                        "2026-12-12T10:00", "2026-12-12T18:00", null),
                new OpportunityNotice("dev-event", "dopamine", "Dev-Event",
                        "https://aifactory.space/ko/competitions/9320", "HACKATHON",
                        "2026 서울 야간경제 활성화 해커톤 (Dopamine Seoul 24)", null, "2026-12-07T23:59",
                        "2026-12-18", "2026-12-19", null));
        long[] ids = {96, 99};
        for (int index = 0; index < verified.size(); index++) {
            var prepared = store.prepare(verified.get(index), "").orElseThrow();
            String data = new ObjectMapper().writeValueAsString(prepared.content());
            jdbc.sql("""
                    INSERT INTO external_opportunities (id, source_key, external_id, source_fingerprint, draft_json,
                        published_json, published_at, collected_at, status, ai_assisted)
                    VALUES (:id, 'dev-event', :external, :fingerprint, :data,
                        :data, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'PUBLISHED', FALSE)
                    """).param("id", ids[index]).param("external", verified.get(index).externalId())
                    .param("fingerprint", prepared.fingerprint()).param("data", data).update();
            assertThat(OpportunityStore.verifiedEventDatesFromV138("dev-event", ids[index], prepared.content())).isTrue();
            assertThat(OpportunityStore.verifiedEventDatesFromV138("dev-event", ids[index] + 1, prepared.content())).isFalse();

            var changed = store.prepare(new OpportunityNotice("dev-event", verified.get(index).externalId(), "Dev-Event",
                    verified.get(index).sourceUrl(), verified.get(index).category(), verified.get(index).title(),
                    null, verified.get(index).applicationEnd(), "2026-12-20", "2026-12-21", null), "").orElseThrow();
            assertThat(store.saveCollected(changed, changed.content())).isTrue();
            long id = ids[index];
            var original = verified.get(index);
            assertThat(store.candidates(Status.PENDING, 0).items()).filteredOn(candidate -> candidate.id() == id)
                    .singleElement().satisfies(candidate -> assertThat(candidate.eventStart()).isEqualTo("2026-12-20"));
            assertThat(store.published()).filteredOn(item -> item.id() == id).singleElement().satisfies(item -> {
                assertThat(item.eventStart()).isEqualTo(original.eventStart());
                assertThat(item.eventEnd()).isEqualTo(original.eventEnd());
            });
        }
    }

    @Test
    void oldJsonWithoutManualMarkerIsNotManualAndFingerprintsIgnoreTheMarkerWhenFalse() throws Exception {
        var prepared = prepare("마커 없는 대회", "2027-03-07T19:00");
        assertThat(new ObjectMapper().writeValueAsString(prepared.content())).doesNotContain("manual");
        jdbc.sql("""
                INSERT INTO external_opportunities (source_key, external_id, source_fingerprint, draft_json, published_json,
                    published_at, collected_at, status, ai_assisted)
                VALUES ('codeforces', 'old2', 'fp', :json, :json, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'PUBLISHED', FALSE)
                """).param("json", "{\"category\":\"CONTEST\",\"title\":\"옛 대회\",\"sourceName\":\"Codeforces\","
                + "\"sourceUrl\":\"https://codeforces.com/contest/2\",\"eventStart\":\"2027-03-07T19:00\"}").update();
        var changed = store.prepare(autoNotice("old2", "새 제목", "2027-03-08T19:00"), "").orElseThrow();
        assertThat(store.saveCollected(changed, changed.content())).isTrue();
        assertThat(store.published()).singleElement().satisfies(p -> assertThat(p.title()).isEqualTo("새 제목"));
    }

    @Test
    void prepareRejectsIpLiteralAndSingleLabelHosts() {
        for (String url : List.of("https://127.0.0.1/e", "https://[::1]/e", "https://localhost/e", "https://10.0.0.1/e")) {
            var item = new OpportunityNotice("test", "h1", "예제 공식 출처", url, "CONTEST", "예제 대회", null, null, null, null, null);
            assertThat(store.prepare(item, "")).as(url).isEmpty();
        }
    }

    @Test
    void reviewPublishStoresRegionAndModeAsGiven() throws Exception {
        var first = prepare("예제 공개 코딩 대회", "2027-03-07T19:00");
        store.saveCollected(first, first.content());
        var draft = store.candidates(Status.PENDING, 0).items().getFirst();
        assertThat(draft.region()).isNull();
        mvc.perform(put("/api/admin/opportunities/" + draft.id()).cookie(account("opportunity-chair", Member.Role.ADMIN))
                        .header("Origin", "https://coms.kw.ac.kr").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"version\":0,\"action\":\"PUBLISH\",\"category\":\"SECURITY\",\"title\":\"검토 CTF\","
                                + "\"region\":\"OVERSEAS\",\"mode\":\"HYBRID\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.region").value("OVERSEAS"));
        mvc.perform(get("/api/opportunities")).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].category").value("SECURITY"))
                .andExpect(jsonPath("$[0].region").value("OVERSEAS"))
                .andExpect(jsonPath("$[0].mode").value("HYBRID"));
    }

    private OpportunityNotice autoNotice(String id, String title, String start) {
        return new OpportunityNotice("codeforces", id, "Codeforces", "https://example.com/events/" + id,
                "CONTEST", title, null, null, start, null, null);
    }

    private Candidate publishNotice(String source, String id, String title, String end) {
        saveNotice(source, id, title, end);
        var draft = store.candidates(Status.PENDING, 0).items().stream()
                .filter(item -> item.sourceUrl().endsWith("/" + id)).findFirst().orElseThrow();
        return store.review(draft.id(), new Review(draft.version(), Action.PUBLISH, title, Category.CONTEST,
                null, end, null, null));
    }

    // Approves the draft exactly as the review queue shows it, as the admin page does.
    private Candidate publishAsShown(String source, String id, String title, String end) {
        return publishEdited(source, id, title, title, end);
    }

    private Candidate publishEdited(String source, String id, String title, String publicTitle, String end) {
        return publishReviewed(source, id, title, end, draft -> new Review(draft.version(), Action.PUBLISH, publicTitle,
                draft.category(), draft.applicationStart(), draft.applicationEnd(), draft.eventStart(), draft.eventEnd(),
                draft.region(), draft.mode()));
    }

    private Candidate publishReviewed(String source, String id, String title, String end,
                                      java.util.function.Function<Candidate, Review> review) {
        saveNotice(source, id, title, end);
        var draft = store.candidates(Status.PENDING, 0).items().stream()
                .filter(item -> item.sourceUrl().endsWith("/" + id)).findFirst().orElseThrow();
        return store.review(draft.id(), review.apply(draft));
    }

    private boolean handEdited(Candidate published) {
        return jdbc.sql("SELECT published_json FROM external_opportunities WHERE id = :id").param("id", published.id())
                .query(String.class).single().contains("\"manual\":true");
    }

    private void saveNotice(String source, String id, String title, String end) {
        var notice = new OpportunityNotice(source, id, source, "https://example.com/" + source + "/" + id,
                "CONTEST", title, null, end, null, null, null);
        var prepared = store.prepare(notice, "").orElseThrow();
        store.saveCollected(prepared, prepared.content());
    }

    private org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder queueReview(Cookie operator, String action) {
        return post("/api/admin/opportunities/review-queue").cookie(operator)
                .header("Origin", "https://coms.kw.ac.kr").contentType(MediaType.APPLICATION_JSON)
                .content("{\"action\":\"" + action + "\"}");
    }

    private OpportunityStore.Prepared prepare(String title, String start) {
        var item = new OpportunityNotice("test", "c1", "예제 공식 출처", "https://example.com/events/c1",
                "CONTEST", title, null, null, start, null, null);
        return store.prepare(item, "").orElseThrow();
    }

    private Cookie account(String id, Member.Role role) {
        var member = members.findByStudentId(id).orElseGet(() -> {
            var fixture = new Member();
            fixture.setStudentId(id);
            fixture.setName("검증 계정");
            fixture.setGeneration("1");
            fixture.setEmail(id + "@example.com");
            fixture.setPassword("fixture-password-hash");
            fixture.setRole(role);
            fixture.setEmailVerified(true);
            return members.save(fixture);
        });
        return new Cookie("token", tokens.generateToken(member.getStudentId(), member.getTokenVersion()));
    }
}
