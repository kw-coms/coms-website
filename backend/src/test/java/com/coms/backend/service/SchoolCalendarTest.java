package com.coms.backend.service;

import com.coms.backend.domain.ExternalContest;
import com.coms.backend.repository.ExternalContestRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.function.UnaryOperator;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:school-calendar-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
@Transactional
class SchoolCalendarTest {
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-12-09T00:00:00Z"), ZoneOffset.UTC);

    @Autowired ExternalContestRepository repository;
    @Autowired CalendarFeedService feeds;
    @Autowired MockMvc mvc;

    @BeforeEach
    void clean() {
        repository.deleteAll();
    }

    private static String sample(int year) {
        try (InputStream in = SchoolCalendarTest.class.getResourceAsStream("/school-calendar/" + year + ".html")) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new AssertionError(e);
        }
    }

    /** 네트워크 없이: 연도별 응답을 샘플에서 만든다. */
    private ExternalContestService service(UnaryOperator<String> in2026) {
        return new ExternalContestService(repository, CLOCK, true, uri -> uri.getQuery().contains("sy=2026")
                ? in2026.apply(sample(2026)) : sample(2027));
    }

    private static LocalDate day(String value) {
        return LocalDate.parse(value);
    }

    @Test
    void readsBothSamplesAndDropsTheStaffOnlyItems() throws Exception {
        var first = ExternalContestService.parseSchool(sample(2026), 2026);
        var second = ExternalContestService.parseSchool(sample(2027), 2027);
        assertThat(first).hasSize(39);
        assertThat(second).hasSize(38);
        assertThat(first).extracting("title").noneMatch(t -> t.toString().matches(".*(교수회의|수업일수|졸업종합시험|학위 ?수여식).*"));
        assertThat(first).extracting("externalId").doesNotHaveDuplicates();

        var service = service(UnaryOperator.identity());
        // 1월의 계절수업은 작년 학사일정에만 있어서 작년도 묻는다.
        assertThat(service.refreshSchool()).containsOnlyKeys(2025, 2026, 2027).containsEntry(2026, 39).containsEntry(2027, 38);
        assertThat(service.school(day("2027-01-14"), day("2027-01-14"))).singleElement().satisfies(e -> {
            assertThat(e.title()).isEqualTo("동계 계절수업");
            assertThat(e.startDate()).isEqualTo(day("2026-12-22"));
            assertThat(e.endDate()).isEqualTo(day("2027-01-14"));
            assertThat(e.url()).isEqualTo(ExternalContestService.SCHOOL_PAGE);
        });
        assertThat(service.school(day("2027-01-15"), day("2027-01-31"))).isEmpty();
        // 날짜 하나짜리와 "03.02 ~ 03.02" 는 같은 뜻이다.
        assertThat(service.school(day("2026-02-20"), day("2026-02-20"))).extracting("endDate").contains(day("2026-02-20"));
        assertThat(service.school(day("2027-03-02"), day("2027-03-02"))).singleElement()
                .satisfies(e -> assertThat(e.endDate()).isEqualTo(e.startDate()));
    }

    @Test
    void titlesAreTextWithEntitiesDecoded() throws Exception {
        String html = sample(2026).replace("<p>개교기념일</p>", "<p>A &amp; B &lt;b&gt;</p>");
        assertThat(ExternalContestService.parseSchool(html, 2026)).extracting("title").contains("A & B <b>");
    }

    @Test
    void oddAnswersAreRejected() {
        String good = sample(2026);
        String fewer = "<div class=\"schedule-this-year\"><h3>2026 CALENDAR</h3><div class=\"schedule-this-yearlist\"><ul>"
                + "<li><strong>03.02(월)</strong><p>개강</p></li>".repeat(9) + "</ul></div></div>";
        for (String bad : List.of("<html><body>점검 중</body></html>", "", fewer,
                good.substring(0, good.length() / 2), good.replace("2026 CALENDAR", "2025 CALENDAR"),
                good.replace("05.20(수)", "05.20(수) ~ 05.19(화)"), good.replace("03.03(화)", "미정"), good.replace("03.03(화)", "02.30(화)"))) {
            assertThatThrownBy(() -> ExternalContestService.parseSchool(bad, 2026)).isInstanceOfAny(IOException.class, java.time.DateTimeException.class);
        }
    }

    @Test
    void aBadYearKeepsItsRowsAndDoesNotStopTheOtherYear() {
        service(UnaryOperator.identity()).refreshSchool();

        var down = new ExternalContestService(repository, CLOCK, true, uri -> {
            if (uri.getQuery().contains("sy=2026")) throw new IOException("boom");
            return sample(2027);
        });
        assertThat(down.refreshSchool()).containsEntry(2026, -1).containsEntry(2027, 38);
        assertThat(service(s -> "<html></html>").refreshSchool()).containsEntry(2026, -1);
        assertThat(repository.count()).isEqualTo(77);
    }

    @Test
    void movedOrRemovedEventsDisappearEvenWhenAlreadyPast() {
        service(UnaryOperator.identity()).refreshSchool();
        var moved = service(s -> s.replace("05.20(수)", "05.21(목)"));
        moved.refreshSchool();

        assertThat(moved.school(day("2026-05-20"), day("2026-05-20"))).extracting("title").doesNotContain("개교기념일");
        assertThat(moved.school(day("2026-05-21"), day("2026-05-21"))).extracting("title").contains("개교기념일");
        assertThat(repository.count()).isEqualTo(77);
    }

    @Test
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    void movedEventsAreSavedAndRemovedTogetherOrNotAtAll() {
        Instant start = Instant.parse("2026-05-20T00:00:00Z");
        var before = new ExternalContest("KWU", "2026-before");
        before.update("개교기념일", start, start.plusSeconds(86400), ExternalContestService.SCHOOL_PAGE, "SCHOOL", start);
        repository.save(before);
        var after = new ExternalContest("KWU", "2026-after");
        after.update("개교기념일", start, start.plusSeconds(86400), ExternalContestService.SCHOOL_PAGE, "SCHOOL", start);
        var broken = new ExternalContest("KWU", "2026-broken"); // 제목이 없어 저장할 수 없다

        try {
            assertThatThrownBy(() -> repository.replace(List.of(after, broken), List.of(before))).isInstanceOf(RuntimeException.class);
            assertThat(repository.findBySource("KWU")).extracting("externalId").containsExactly("2026-before");
            var moved = new ExternalContest("KWU", "2026-moved");
            moved.update("개교기념일", start, start.plusSeconds(86400), ExternalContestService.SCHOOL_PAGE, "SCHOOL", start);
            repository.replace(List.of(moved), List.of(before));
            assertThat(repository.findBySource("KWU")).extracting("externalId").containsExactly("2026-moved");
        } finally {
            repository.deleteAll();
        }
    }

    @Test
    void contestsNeverShowSchoolRowsAndCleanupKeepsThemSinceLastYear() {
        Instant old = Instant.parse("2024-03-01T00:00:00Z");
        var ancient = new ExternalContest("KWU", "2024-x");
        ancient.update("재작년 일정", old, old.plusSeconds(86400), ExternalContestService.SCHOOL_PAGE, "SCHOOL", old);
        repository.save(ancient);
        var service = new ExternalContestService(repository, CLOCK, true, uri -> {
            if (uri.getHost().contains("kw.ac.kr")) return sample(uri.getQuery().contains("sy=2026") ? 2026 : 2027);
            return uri.getHost().contains("codeforces") ? "{\"status\":\"OK\",\"result\":[]}" : "[]";
        });
        service.refreshSchool();
        service.refreshAll();

        assertThat(repository.count()).isEqualTo(77);
        assertThat(service.upcoming(old, Instant.parse("2028-01-01T00:00:00Z"))).isEmpty();
        assertThat(service.next(20, null)).isEmpty();
        assertThat(service.next(20, "SCHOOL")).isEmpty();
    }

    @Test
    void feedsCarrySchoolEventsAsAllDayOnlyWhenAsked() {
        service(UnaryOperator.identity()).refreshSchool();
        String feed = feeds.publicFeed(false, true).replace("\r\n ", "");
        assertThat(feed).contains("SUMMARY:동계 계절수업", "DTSTART;VALUE=DATE:20261222", "DTEND;VALUE=DATE:20270115", "UID:school-2026-");
        assertThat(feeds.publicFeed(true, false)).doesNotContain("동계 계절수업");
    }

    @Test
    void schoolEndpointIsPublicSortedCachedAndValidatesTheRange() throws Exception {
        service(UnaryOperator.identity()).refreshSchool();
        mvc.perform(get("/api/calendar/school?from=2026-02-23&to=2026-02-23")).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "max-age=300, public"))
                .andExpect(jsonPath("$[0].title").value("2026학년도 1학기 복학신청"))
                .andExpect(jsonPath("$[0].startDate").value("2026-02-02"))
                .andExpect(jsonPath("$[0].endDate").value("2026-02-27"));
        mvc.perform(get("/api/calendar/school?from=2026-01-01&to=2027-02-04")).andExpect(status().isOk());
        for (String bad : List.of("", "?from=2026-01-01", "?to=2026-01-01", "?from=2026-01-02&to=2026-01-01",
                "?from=2026-01-01&to=2027-02-05", "?from=x&to=y", "?from=%2B300000-01-01&to=%2B300000-01-01")) {
            mvc.perform(get("/api/calendar/school" + bad)).andExpect(status().isBadRequest());
        }
        mvc.perform(get("/api/contests/external?limit=20&category=SCHOOL")).andExpect(jsonPath("$").isEmpty());
        mvc.perform(get("/api/contests/external?from=2026-01-01T00:00:00Z&to=2027-01-01T00:00:00Z")).andExpect(jsonPath("$").isEmpty());
    }
}
