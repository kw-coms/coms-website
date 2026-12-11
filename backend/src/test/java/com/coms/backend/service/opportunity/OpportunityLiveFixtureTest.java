package com.coms.backend.service.opportunity;

import org.jsoup.Jsoup;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** Short public excerpts captured from the configured source listings on 2026-12-12. */
class OpportunityLiveFixtureTest {
    private static final LocalDate CAPTURE_DAY = LocalDate.of(2026, 12, 12);
    private static final Instant CAPTURE_INSTANT = Instant.parse("2026-12-11T15:00:00Z");

    @Test
    void codeforcesKeepsTheRealUpcomingRoundAndItsSeoulTime() {
        String response = """
                {"status":"OK","result":[
                  {"id":2297,"name":"Codeforces Round (Div. 2)","phase":"BEFORE",
                   "durationSeconds":7200,"startTimeSeconds":1797345300}]}
                """;
        assertThat(OpportunitySources.parseCodeforces(response, CAPTURE_INSTANT)).singleElement().satisfies(item -> {
            assertThat(item.externalId()).isEqualTo("2297");
            assertThat(item.eventStart()).isEqualTo("2026-12-15T23:35");
            assertThat(item.eventEnd()).isEqualTo("2026-12-16T01:35");
        });
    }

    @Test
    void atCoderKeepsTheRealContestCalendarRow() {
        String html = """
                <div id="contest-table-upcoming"><table><tbody><tr>
                  <td><time>2026-12-12 10:30:00+0900</time></td>
                  <td><a href="/contests/future-contest-2027-final-open">HACK TO THE FUTURE 2027 10回目記念特別本選 オープンコンテスト</a></td>
                  <td>06:00</td>
                </tr></tbody></table></div>
                """;
        assertThat(OpportunitySources.parseAtCoder(Jsoup.parse(html), CAPTURE_INSTANT)).singleElement().satisfies(item -> {
            assertThat(item.externalId()).isEqualTo("future-contest-2027-final-open");
            assertThat(item.eventStart()).isEqualTo("2026-12-12T10:30");
            assertThat(item.eventEnd()).isEqualTo("2026-12-12T16:30");
        });
    }

    @Test
    void devpostKeepsTheRealOpenOnlineSubmissionWindow() {
        String response = """
                {"hackathons":[{"id":31572,"title":"Codegeist 2026: Build with context. Ship with confidence.",
                  "displayed_location":{"location":"Online"},"open_state":"open","invite_only":false,
                  "url":"https://codegeist2026.devpost.com/","submission_period_dates":"Oct 27 - Dec 22, 2026"}]}
                """;
        assertThat(OpportunitySources.parseDevpost(response, CAPTURE_DAY)).singleElement().satisfies(item -> {
            assertThat(item.externalId()).isEqualTo("31572");
            assertThat(item.applicationStart()).isNull();
            assertThat(item.applicationEnd()).isEqualTo("2026-12-22");
            assertThat(item.eventStart()).isEqualTo("2026-10-27");
            assertThat(item.eventEnd()).isEqualTo("2026-12-22");
        });
    }

    @Test
    void ctftimeKeepsTheRealOpenEventAndConvertsUtcToSeoul() {
        String response = """
                [{"id":3475,"title":"BSides Algiers 2026","start":"2026-12-17T19:00:00+00:00",
                  "finish":"2026-12-19T07:00:00+00:00","onsite":false,"location":"","restrictions":"Open"}]
                """;
        assertThat(OpportunitySources.parseCtftime(response, CAPTURE_INSTANT)).singleElement().satisfies(item -> {
            assertThat(item.externalId()).isEqualTo("3475");
            assertThat(item.eventStart()).isEqualTo("2026-12-18T04:00");
            assertThat(item.eventEnd()).isEqualTo("2026-12-19T16:00");
        });
    }

    @Test
    void dreamhackDoesNotReopenTheRealEndedRestrictedContest() {
        String response = """
                {"results":[{"id":874,"title":"2026 조선대학교 정보보안경진대회",
                  "starts_at":"2026-12-09T18:00:00+09:00","ends_at":"2026-12-09T20:30:00+09:00",
                  "is_restricted":true,"is_ended":true}]}
                """;
        assertThat(OpportunitySources.parseDreamhack(response)).isEmpty();
    }

    @Test
    void wevityUsesTheRealOpenGameJamDdayOnlyForApplicationEnd() {
        String html = """
                <ul class="list"><li><div class="tit">
                  <a href="?c=find&s=1&gub=1&cidx=21&gbn=view&gp=1&ix=112810">BAGELJAM : CAMPUS - 서울대학교 AI 게임잼</a>
                  </div><div class="day">D-9 <span class="dday ing">접수중</span></div></li></ul>
                """;
        assertThat(OpportunitySources.parseWevity(Jsoup.parse(html), CAPTURE_DAY)).singleElement().satisfies(item -> {
            assertThat(item.externalId()).isEqualTo("112810");
            assertThat(item.applicationEnd()).isEqualTo("2026-12-21");
            assertThat(item.eventStart()).isNull();
        });
    }

    @Test
    void sesacKeepsTheRealRecruitingTechnicalCourse() {
        String html = """
                <a class="course-card-tracking" href="/sesac/course/offline/courseDetail.do?crsSn=1270&amp;cPage=1">
                  <span class="clr01">모집중</span><span class="clr03">바이브코딩</span>
                  <p class="tit">클로드코드 마스터 포트폴리오 취창업 과정</p>
                  <div class="data-area"><dd>2026.11.02 - 2026.12.13</dd></div>
                </a>
                """;
        assertThat(OpportunitySources.parseSesac(Jsoup.parse(html))).singleElement().satisfies(item -> {
            assertThat(item.externalId()).isEqualTo("1270");
            assertThat(item.applicationEnd()).isEqualTo("2026-12-13");
        });
    }

    @Test
    void somaKeepsTheTwoRealCenterDeadlinesSeparate() {
        String html = """
                <h3 class="tit-page mb20">2026년도 AI·SW마에스트로 제17기 연수생 모집 공고</h3>
                <div class="group_com_w"><div class="group"><div class="f-col"><b>접수기간</b><ul>
                  <li>(1) 서울센터 : 2026. 1. 12.(월), 10:00 ∼ 2. 11.(수), 17:00</li>
                  <li>(2) 부산센터 : 2026. 2. 13.(금), 10:00 ∼ 3. 12.(목), 17:00</li>
                </ul></div></div></div>
                """;
        assertThat(OpportunitySources.parseSoma(Jsoup.parse(html)))
                .extracting(OpportunityNotice::applicationEnd)
                .containsExactly("2026-02-11T17:00", "2026-03-12T17:00");
    }

    @Test
    void kCtfKeepsTheOrganizersCorrectedDeadline() {
        String id = "6b07bcf0a744645a7de2d7ce";
        String home = """
                <button id="view-toggle">리스트 뷰</button>
                <div id="contestWrapper-upcoming"><div onclick="location.href='/contests/6b07bcf0a744645a7de2d7ce'"></div></div>
                """;
        String detail = """
                <h1>LISAthon2026 : ADAPT(Attack &amp; Defense Arena for Platform Threats)</h1>
                <div><h2>일정</h2>
                  <div><h3>예선 대회</h3><p>2026년 12월 12일 09:00 - 2026년 12월 12일 17:00</p></div>
                  <div><h3>신청 기간</h3><p>2026년 11월 26일 00:00 - 2026년 12월 09일 17:30</p></div>
                </div>
                """;
        assertThat(OpportunitySources.kCtfIds(Jsoup.parse(home))).containsExactly(id);
        assertThat(OpportunitySources.parseKCtf(Jsoup.parse(detail), id, CAPTURE_DAY)).satisfies(item -> {
            assertThat(item.applicationEnd()).isEqualTo("2026-12-09T17:30");
            assertThat(item.eventStart()).isEqualTo("2026-12-12T09:00");
        });
    }

    @Test
    void icpcResultsAndOldBoostcampRecruitmentProduceNoCurrentNotices() {
        String icpc = """
                <rss><channel><item><title>2026 대학생 프로그래밍 경시대회 수상자 명단</title>
                  <link>https://icpckorea.org/archives/3521/</link>
                  <pubDate>Tue, 24 Nov 2026 07:31:00 +0900</pubDate>
                </item></channel></rss>
                """;
        String boostcamp = """
                <rss><channel><item><title>[8기 모집 안내] 부스트캠프 AI Tech 8기 모집</title>
                  <link>https://blog.naver.com/boostcamp_official/223904972451</link>
                  <pubDate>Thu, 19 Jun 2025 19:11:40 +0900</pubDate>
                </item></channel></rss>
                """;
        assertThat(OpportunitySources.parseIcpc(icpc, CAPTURE_DAY)).isEmpty();
        assertThat(OpportunitySources.parseBoostcamp(boostcamp, CAPTURE_DAY)).isEmpty();
    }

    @Test
    void kwAndSsafyListingsDoNotTurnPublicationDatesIntoApplicationDeadlines() {
        // These two captured pages only list notices. Neither excerpt states an application period.
        String kw = "[총학생회] 2026년도 광운대학교 KW해커톤 진행 안내";
        String ssafy = "삼성청년SW·AI아카데미 17기 SSAFY 적성진단 결과 안내";
        for (String title : List.of(kw, ssafy)) {
            assertThat(OpportunityScheduleText.applicationDates(List.of(title), 2026))
                    .isEqualTo(new OpportunityScheduleText.Dates(null, null));
            assertThat(OpportunityScheduleText.eventDates(List.of(title), 2026))
                    .isEqualTo(new OpportunityScheduleText.Dates(null, null));
        }
    }
}
