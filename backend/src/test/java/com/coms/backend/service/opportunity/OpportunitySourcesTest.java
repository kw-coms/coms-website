package com.coms.backend.service.opportunity;

import org.jsoup.Jsoup;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class OpportunitySourcesTest {
    @Test
    void structuredContestSourcesUseKoreanLocalTimesAndStableIds() {
        Instant today = Instant.parse("2026-11-23T00:00:00Z");
        String api = """
                {"status":"OK","result":[
                  {"id":123,"name":"Synthetic Contest","phase":"BEFORE","startTimeSeconds":%d,"durationSeconds":7200},
                  {"id":124,"name":"Old Contest","phase":"FINISHED","startTimeSeconds":%d,"durationSeconds":7200}
                ]}
                """.formatted(today.getEpochSecond(), today.getEpochSecond());
        assertThat(OpportunitySources.parseCodeforces(api, today)).singleElement().satisfies(item -> {
            assertThat(item.externalId()).isEqualTo("123");
            assertThat(item.eventStart()).isEqualTo("2026-11-23T09:00");
            assertThat(item.eventEnd()).isEqualTo("2026-11-23T11:00");
            assertThat(item.applicationEnd()).isNull();
            assertThat(item.dateSnippet()).isNull();
        });
        String calendar = """
                <div id="contest-table-upcoming"><table><tbody><tr>
                  <td><time>2026-11-28 21:00:00+0900</time></td>
                  <td><a href="/contests/mock01">Synthetic Beginner Contest</a></td><td>01:40</td>
                </tr><tr>
                  <td><time>2026-11-28 21:00:00+0900</time></td>
                  <td><a href="https://example.com/contests/nope">Untrusted link</a></td><td>01:40</td>
                </tr></tbody></table></div>
                """;
        assertThat(OpportunitySources.parseAtCoder(Jsoup.parse(calendar), today)).singleElement().satisfies(item -> {
            assertThat(item.sourceUrl()).isEqualTo("https://atcoder.jp/contests/mock01");
            assertThat(item.eventStart()).isEqualTo("2026-11-28T21:00");
            assertThat(item.eventEnd()).isEqualTo("2026-11-28T22:40");
            assertThat(item.dateSnippet()).isNull();
        });
    }

    @Test
    void icpcUsesOnlyRecentRecruitingOrScheduleNoticesFromOfficialLinks() {
        String feed = """
                <rss xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
                  <item><title>가상 프로그래밍 경시대회 참가 등록 안내</title>
                    <link>https://icpckorea.org/archives/123/</link>
                    <pubDate>Sun, 22 Nov 2026 20:00:00 +0900</pubDate>
                    <description>가상 대회에 참가하세요</description>
                    <content:encoded><![CDATA[<p>신청 기간</p><p>2026. 11. 25. ~ 12. 5.</p>]]></content:encoded>
                  </item>
                  <item><title>가상 프로그래밍 경시대회 결과 발표</title>
                    <link>https://icpckorea.org/archives/124/</link>
                    <pubDate>Sun, 22 Nov 2026 20:00:00 +0900</pubDate>
                  </item>
                  <item><title>가상 프로그래밍 경시대회 참가 등록 안내</title>
                    <link>https://example.com/archives/125/</link>
                    <pubDate>Sun, 22 Nov 2026 20:00:00 +0900</pubDate>
                  </item></channel></rss>
                """;
        assertThat(OpportunitySources.parseIcpc(feed, LocalDate.of(2026, 11, 23))).singleElement().satisfies(item -> {
            assertThat(item.externalId()).isEqualTo("123");
            assertThat(item.applicationStart()).isEqualTo("2026-11-25");
            assertThat(item.applicationEnd()).isEqualTo("2026-12-05");
            assertThat(item.dateSnippet()).isNull();
        });
    }

    @Test
    void boostcampFeedCollectsNewPreannouncementsAndFutureRecruitment() {
        String feed = """
                <rss><channel>
                  <item><title>부스트캠프 웹·모바일 11기 모집 예정 안내</title>
                    <link>https://blog.naver.com/boostcamp_official/999991?fromRss=true&amp;trackingCode=rss</link>
                    <pubDate>Sun, 22 Nov 2026 20:00:00 +0900</pubDate>
                    <description><![CDATA[<p>자세한 접수 일정은 추후 안내합니다.</p>]]></description>
                  </item>
                  <item><title>부스트캠프 AI Tech 9기 모집 안내</title>
                    <link>https://m.blog.naver.com/boostcamp_official/999992</link>
                    <pubDate>Mon, 23 Nov 2026 01:00:00 +0900</pubDate>
                    <description><![CDATA[<p>지원서 접수 기간</p><p>2026년 12월 1일 ~ 12월 10일 오전 11시</p>]]></description>
                  </item>
                  <item><title>부스트캠프 웹·모바일 11기 모집 예정 안내</title>
                    <link>https://blog.naver.com/boostcamp_official/999991</link>
                    <pubDate>Sun, 22 Nov 2026 20:00:00 +0900</pubDate>
                  </item>
                  <item><title>부스트캠프 웹·모바일 10기 모집 공고</title>
                    <link>https://blog.naver.com/boostcamp_official/999993</link>
                    <pubDate>Wed, 14 May 2025 11:59:35 +0900</pubDate>
                  </item>
                  <item><title>부스트캠프 AI Tech 8기 모집 설명회 다시보기</title>
                    <link>https://blog.naver.com/boostcamp_official/999994</link>
                    <pubDate>Sun, 22 Nov 2026 20:00:00 +0900</pubDate>
                  </item>
                  <item><title>부스트캠프 AI Tech 9기 모집 공고</title>
                    <link>https://blog.naver.com/other_account/999995</link>
                    <pubDate>Sun, 22 Nov 2026 20:00:00 +0900</pubDate>
                  </item>
                </channel></rss>
                """;

        List<OpportunityNotice> notices = OpportunitySources.parseBoostcamp(feed, LocalDate.of(2026, 11, 23));
        assertThat(notices).extracting(OpportunityNotice::externalId).containsExactly("999991", "999992");
        assertThat(notices.getFirst()).satisfies(notice -> {
            assertThat(notice.sourceKey()).isEqualTo("naver-boostcamp");
            assertThat(notice.sourceUrl()).isEqualTo("https://blog.naver.com/boostcamp_official/999991");
            assertThat(notice.applicationStart()).isNull();
            assertThat(notice.applicationEnd()).isNull();
            assertThat(notice.dateSnippet()).isNull();
        });
        assertThat(notices.getLast()).satisfies(notice -> {
            assertThat(notice.applicationStart()).isEqualTo("2026-12-01");
            assertThat(notice.applicationEnd()).isEqualTo("2026-12-10T11:00");
        });
    }

    @Test
    void officialTrainingParsersKeepSeparateCentersAndCanonicalCourseLinks() {
        String soma = """
                <h3 class="tit-page">2026년도 AI·SW마에스트로 제17기 연수생 모집 공고</h3>
                <div class="group_com_w"><div class="group"><div class="f-col"><b>접수 기간</b><ul>
                  <li>(1) 서울센터 : 2026. 1. 12.(월), 10:00 ∼ 2. 11.(수), 17:00</li>
                  <li>(2) 부산센터 : 2026. 2. 13.(금), 10:00 ∼ 3. 12.(목), 17:00</li>
                </ul></div></div></div>
                """;
        assertThat(OpportunitySources.parseSoma(Jsoup.parse(soma)))
                .extracting(OpportunityNotice::applicationEnd)
                .containsExactly("2026-02-11T17:00", "2026-03-12T17:00");
        String sesac = """
                <a class="course-card-tracking" href="/sesac/course/offline/courseDetail.do?crsSn=10&amp;cPage=4">
                  <p class="tit">가상 풀스택 과정</p><span class="clr01">모집중</span><span class="clr03">웹</span>
                  <div class="data-area"><dl><dd>2026.11.02 - 2026.12.06</dd></dl></div>
                </a>
                """;
        assertThat(OpportunitySources.parseSesac(Jsoup.parse(sesac))).singleElement().satisfies(item -> {
            assertThat(item.sourceUrl()).endsWith("?crsSn=10");
            assertThat(item.applicationEnd()).isEqualTo("2026-12-06");
            assertThat(item.eventStart()).isNull();
        });
    }

    @Test
    void applicationExtractionUsesLabelsAndOmitsProseFromModelSnippet() {
        List<String> schedule = List.of("행사 기간", "2026. 12. 15. ~ 12. 17.",
                "모집기간 : 2026년 11월 26일(목) 오전 9시부터 12월 9일(수) 오후 5시까지 담당 가상운영자",
                "지원 마감: 2026. 12. 10. 이메일 sample@example.com",
                "접수 기간: 2026. 12. 11. 전화 010-" + "0000-" + "0000",
                "합격자 발표: 2026. 12. 20.");
        String snippet = OpportunityScheduleText.applicationSnippet(schedule, 2026);
        assertThat(snippet).contains("2026", "오전", "오후", "9일")
                .doesNotContain("가상운영자", "sample", "0000", "12. 15.", "12. 20.");
        assertThat(OpportunityScheduleText.eventDates(schedule, 2026).end()).isEqualTo("2026-12-17");
        assertThat(OpportunityScheduleText.applicationDates(
                List.of("- 모집기간 : 2026년 10월 26일(월) ~ 11월 9일(월) 17시"), 2026).end())
                .isEqualTo("2026-11-09T17:00");
    }

    @Test
    void devpostKeepsOpenOnlineHackathonsOnDevpostLinks() {
        LocalDate today = LocalDate.parse("2026-11-26");
        String api = """
                {"hackathons":[
                  {"id":1,"title":"Synthetic Online Jam","url":"https://synthetic-jam.devpost.com/","open_state":"open",
                   "invite_only":false,"displayed_location":{"location":"Online"},"submission_period_dates":"Oct 30 - Dec 04, 2026"},
                  {"id":2,"title":"Same Month","url":"https://same.devpost.com","open_state":"open",
                   "invite_only":false,"displayed_location":{"location":"Online"},"submission_period_dates":"Nov 11 - 30, 2026"},
                  {"id":3,"title":"In Person","url":"https://campus.devpost.com/","open_state":"open",
                   "invite_only":false,"displayed_location":{"location":"Durham University"},"submission_period_dates":"Nov 11 - 30, 2026"},
                  {"id":4,"title":"Invite Only","url":"https://invite.devpost.com/","open_state":"open",
                   "invite_only":true,"displayed_location":{"location":"Online"},"submission_period_dates":"Nov 11 - 30, 2026"},
                  {"id":5,"title":"Foreign Link","url":"https://example.com/devpost.com/","open_state":"open",
                   "invite_only":false,"displayed_location":{"location":"Online"},"submission_period_dates":"Nov 11 - 30, 2026"},
                  {"id":6,"title":"Already Over","url":"https://over.devpost.com/","open_state":"open",
                   "invite_only":false,"displayed_location":{"location":"Online"},"submission_period_dates":"Oct 01 - 20, 2026"}
                ]}
                """;
        var items = OpportunitySources.parseDevpost(api, today);
        assertThat(items).extracting(OpportunityNotice::externalId).containsExactly("1", "2");
        assertThat(items.getFirst()).satisfies(item -> {
            assertThat(item.category()).isEqualTo("HACKATHON");
            assertThat(item.sourceName()).isEqualTo("Devpost");
            assertThat(item.sourceUrl()).isEqualTo("https://synthetic-jam.devpost.com/");
            assertThat(item.applicationStart()).isNull();
            assertThat(item.applicationEnd()).isEqualTo("2026-12-04");
            assertThat(item.eventStart()).isEqualTo("2026-10-30");
            assertThat(item.eventEnd()).isEqualTo("2026-12-04");
        });
        assertThat(items.get(1).sourceUrl()).isEqualTo("https://same.devpost.com/");
        assertThat(OpportunitySources.devpostPeriod("Foo 30 - Dec 04, 2026")).isNull();
        assertThat(OpportunitySources.devpostPeriod("Nov 11, 2026 - Jan 11, 2027"))
                .isEqualTo(new OpportunityScheduleText.Dates("2026-11-11", "2027-01-11"));
        assertThat(OpportunitySources.devpostPeriod("Dec 20 - Jan 05, 2027"))
                .isEqualTo(new OpportunityScheduleText.Dates("2026-12-20", "2027-01-05"));
        assertThat(OpportunitySources.devpostPeriod("Feb 30 - Mar 02, 2027")).isNull();
        assertThat(OpportunitySources.devpostPeriod("Ongoing")).isNull();
        String page = "{\"meta\":{\"total_count\":58,\"per_page\":9},\"hackathons\":[]}";
        assertThat(OpportunitySources.hasMoreDevpostPages(page, 6)).isTrue();
        assertThat(OpportunitySources.hasMoreDevpostPages(page, 7)).isFalse();
    }

    @Test
    void devpostStopsRequestingDetailsAfterTheFirstRefusal() {
        var items = java.util.stream.IntStream.range(0, 3).mapToObj(i -> new OpportunityNotice("devpost", "id" + i, "Devpost",
                "https://jam" + i + ".devpost.com/", "HACKATHON", "Jam " + i, null, "2099-01-0" + (i + 1), null, null,
                null, null, null)).toList();
        var calls = new java.util.concurrent.atomic.AtomicInteger();
        var current = OpportunitySources.devpostCurrent(items, url -> {
            calls.incrementAndGet();
            throw new IllegalStateException("HTTP 403 from jam0.devpost.com");
        }, Instant.parse("2026-12-12T00:00:00Z"), java.time.LocalDate.parse("2026-12-12"));

        assertThat(calls.get()).isEqualTo(1);
        assertThat(current).extracting(OpportunityNotice::applicationEnd)
                .containsExactly("2099-01-01", "2099-01-02", "2099-01-03");
    }

    @Test
    void devpostUsesTheOrganizerDeadlineAcrossTheSeoulDateBoundary() {
        var item = new OpportunityNotice("devpost", "31572", "Devpost", "https://codegeist2026.devpost.com/",
                "HACKATHON", "Codegeist 2026", null, "2026-12-22", "2026-10-27", "2026-12-22",
                null, null, null);
        var page = Jsoup.parse("""
                <script type="application/ld+json">
                {"@type":["Event","Hackathon"],"startDate":"2026-10-27T12:15:00.000-04:00",
                 "endDate":"2026-12-22T15:00:00.000-05:00","eventAttendanceMode":"https://schema.org/OnlineEventAttendanceMode"}
                </script>
                """);
        assertThat(OpportunitySources.devpostDetails(item, page, Instant.parse("2026-12-21T00:00:00Z")))
                .satisfies(details -> {
                    assertThat(details.applicationStart()).isNull();
                    assertThat(details.applicationEnd()).isEqualTo("2026-12-23T05:00");
                    assertThat(details.eventStart()).isEqualTo("2026-10-28T01:15");
                    assertThat(details.eventEnd()).isEqualTo("2026-12-23T05:00");
                });
        assertThat(OpportunitySources.devpostDetails(item, page, Instant.parse("2026-12-22T20:01:00Z"))).isNull();
    }

    @Test
    void wevityKeepsDeveloperContestsAndDerivesDeadlineFromDday() {
        LocalDate today = LocalDate.parse("2026-11-26");
        String list = """
                <ul class="list">
                  <li class="top"><div class="tit">공모전명</div></li>
                  <li><div class="tit"><a href="?c=find&s=1&gub=1&cidx=21&gbn=view&gp=1&ix=111884">2026 바이브코딩 해커톤 <span class='stat new'>신규</span></a></div>
                    <div class="day">D-10 <span class="dday ing">접수중</span></div></li>
                  <li><div class="tit"><a href="?c=find&s=1&gub=1&cidx=20&gbn=view&gp=1&ix=112565">제5회 AI 경진대회</a></div>
                    <div class="day">D-4 <span class="dday soon">마감임박</span></div></li>
                  <li><div class="tit"><a href="?c=find&s=1&gub=1&cidx=21&gbn=view&gp=1&ix=112600">AI 게임 개발 공모전</a></div>
                    <div class="day">D-40 <span class="dday future">접수예정</span></div></li>
                  <li><div class="tit"><a href="?c=find&s=1&gub=1&cidx=20&gbn=view&gp=1&ix=112700">영상처리 창업 해커톤</a></div>
                    <div class="day">D-DAY <span class="dday soon">마감임박</span></div></li>
                  <li><div class="tit"><a href="?c=find&s=1&gub=1&cidx=21&gbn=view&gp=1&ix=112700">영상처리 창업 해커톤</a></div>
                    <div class="day">D-DAY <span class="dday soon">마감임박</span></div></li>
                  <li><div class="tit"><a href="?c=find&s=1&gub=1&cidx=20&gbn=view&gp=1&ix=112589">AI 영상 공모전</a></div>
                    <div class="day">D-40 <span class="dday ing">접수중</span></div></li>
                  <li><div class="tit"><a href="?c=find&s=1&gub=1&cidx=20&gbn=view&gp=1&ix=112001">앱 개발 공모전</a></div>
                    <div class="day"><span class="dday end">마감</span></div></li>
                  <li><div class="tit"><a href="https://example.com/?ix=1">외부 해커톤</a></div>
                    <div class="day">D-3 <span class="dday ing">접수중</span></div></li>
                </ul>
                """;
        var items = OpportunitySources.parseWevity(Jsoup.parse(list), today);
        assertThat(items).extracting(OpportunityNotice::externalId)
                .containsExactly("111884", "112565", "112600", "112700", "112700");
        assertThat(items.get(3).category()).isEqualTo("HACKATHON");
        assertThat(items.get(3).applicationEnd()).isEqualTo("2026-11-26");
        assertThat(items.get(0)).satisfies(item -> {
            assertThat(item.title()).isEqualTo("2026 바이브코딩 해커톤");
            assertThat(item.category()).isEqualTo("HACKATHON");
            assertThat(item.sourceUrl()).isEqualTo("https://www.wevity.com/?c=find&s=1&gbn=view&ix=111884");
            assertThat(item.applicationEnd()).isEqualTo("2026-12-06");
        });
        assertThat(items.get(1).category()).isEqualTo("CONTEST");
        assertThat(items.get(1).applicationEnd()).isEqualTo("2026-11-30");
        assertThat(items.get(2).applicationEnd()).isNull();
    }

    @Test
    void ctftimeKeepsOpenOnlineAndKoreaOnsiteEventsOnCtftimeLinks() {
        String api = """
                [{"id":101,"title":"Synthetic Online CTF","url":"https://evil.example/","start":"2026-12-04T10:00:00+00:00",
                  "finish":"2026-12-05T10:00:00+00:00","onsite":false,"location":"","restrictions":"Open"},
                 {"id":102,"title":"Prequalified Final","start":"2026-12-04T10:00:00+00:00",
                  "finish":"2026-12-05T10:00:00+00:00","onsite":false,"location":"","restrictions":"Prequalified"},
                 {"id":103,"title":"Riyadh Onsite","start":"2026-12-04T10:00:00+00:00",
                  "finish":"2026-12-05T10:00:00+00:00","onsite":true,"location":"Riyadh, Saudi Arabia","restrictions":"Open"},
                 {"id":104,"title":"Seoul Onsite","start":"2026-12-04T10:00:00+00:00",
                  "finish":"2026-12-04T22:00:00+00:00","onsite":true,"location":"Seoul, South Korea","restrictions":"Open"}]
                """;
        var items = OpportunitySources.parseCtftime(api);
        assertThat(items).extracting(OpportunityNotice::externalId).containsExactly("101", "104");
        assertThat(items.get(0)).satisfies(item -> {
            assertThat(item.category()).isEqualTo("SECURITY");
            assertThat(item.sourceUrl()).isEqualTo("https://ctftime.org/event/101/");
            assertThat(item.eventStart()).isEqualTo("2026-12-04T19:00");
            assertThat(item.eventEnd()).isEqualTo("2026-12-05T19:00");
            assertThat(item.region()).isNull();
            assertThat(item.mode()).isNull();
        });
        assertThat(items.get(1).region()).isEqualTo(com.coms.backend.dto.OpportunityDto.Region.DOMESTIC);
        assertThat(items.get(1).mode()).isEqualTo(com.coms.backend.dto.OpportunityDto.Mode.OFFLINE);
        assertThatThrownBy(() -> OpportunitySources.parseCtftime("{}")).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void dreamhackKeepsOpenCtfsThatHaveNotEnded() {
        String api = """
                {"results":[
                  {"id":873,"title":"Synthetic CTF","starts_at":"2026-11-14T09:00:00+09:00","ends_at":"2026-11-15T09:00:00+09:00",
                   "is_restricted":false,"is_ended":false},
                  {"id":874,"title":"Restricted CTF","starts_at":"2026-11-14T09:00:00+09:00","ends_at":"2026-11-15T09:00:00+09:00",
                   "is_restricted":true,"is_ended":false},
                  {"id":875,"title":"Ended CTF","starts_at":"2026-10-14T09:00:00+09:00","ends_at":"2026-10-15T09:00:00+09:00",
                   "is_restricted":false,"is_ended":true}]}
                """;
        assertThat(OpportunitySources.parseDreamhack(api)).singleElement().satisfies(item -> {
            assertThat(item.externalId()).isEqualTo("873");
            assertThat(item.category()).isEqualTo("SECURITY");
            assertThat(item.sourceUrl()).isEqualTo("https://dreamhack.io/ctf/873");
            assertThat(item.eventStart()).isEqualTo("2026-11-14T09:00");
            assertThat(item.eventEnd()).isEqualTo("2026-11-15T09:00");
        });
        assertThatThrownBy(() -> OpportunitySources.parseDreamhack("{}")).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void domesticSecurityContestsDoNotFallIntoTheGeneralContestCategory() {
        String markdown = """
                ## `26년 12월`
                - __[LISAthon-ADAPT 2026 (Attack & Defense Arena for Platform Threats)](https://schlisa.org/)__
                  - 분류: `온라인`, `오프라인`, `대회`, `기술일반`
                  - 접수: 11. 26(목) ~ 12. 11(금) 23:59
                  - 일시: 12. 12(토) 09:00 ~ 12. 12(토) 17:00
                """;
        assertThat(OpportunitySources.parseDevEvent(markdown, LocalDate.of(2026, 12, 3)))
                .singleElement().satisfies(item -> {
                    assertThat(item.category()).isEqualTo("SECURITY");
                    assertThat(item.applicationEnd()).isEqualTo("2026-12-11T23:59");
                    assertThat(item.eventStart()).isEqualTo("2026-12-12T09:00");
                });
    }

    @Test
    void kCtfReadsCurrentDomesticEventsFromItsOwnContestPages() {
        String id = "6b07bcf0a744645a7de2d7ce";
        var homepage = Jsoup.parse("""
                <button id="view-toggle">리스트 뷰</button>
                <div id="contestWrapper-registering"><div onclick="location.href='/contests/%s'"></div>
                  <div onclick="location.href='https://example.com/contests/%s'"></div></div>
                <div id="contestWrapper-upcoming"><div onclick="location.href='/contests/%s'"></div></div>
                <div id="contestWrapper-ended"><div onclick="location.href='/contests/64e00be00000000000000000'"></div></div>
                """.formatted(id, id, id));
        assertThat(OpportunitySources.kCtfIds(homepage)).containsExactly(id);

        var detail = Jsoup.parse("""
                <h1>LISAthon2026 : ADAPT(Attack &amp; Defense Arena for Platform Threats)</h1>
                <div><h2>일정</h2>
                  <div><h3>예선 대회</h3><p>2026년 12월 12일 09:00 - 2026년 12월 12일 17:00</p></div>
                  <div><h3>신청 기간</h3><p>2026년 11월 26일 00:00 - 2026년 12월 11일 23:59</p></div>
                  <div><h3>본선 대회</h3><p>2026년 12월 15일 11:00 - 2026년 12월 16일 13:00</p></div>
                </div>
                <div><span>대회 유형:</span><p><span>온/오프라인</span></p></div>
                """);
        assertThat(OpportunitySources.parseKCtf(detail, id, LocalDate.of(2026, 12, 3))).satisfies(item -> {
            assertThat(item.category()).isEqualTo("SECURITY");
            assertThat(item.sourceUrl()).isEqualTo("https://k-ctf.org/contests/" + id);
            assertThat(item.applicationEnd()).isEqualTo("2026-12-11T23:59");
            assertThat(item.eventStart()).isEqualTo("2026-12-12T09:00");
            assertThat(item.eventEnd()).isEqualTo("2026-12-12T17:00");
            assertThat(item.mode()).isEqualTo(com.coms.backend.dto.OpportunityDto.Mode.HYBRID);
        });
        assertThat(OpportunitySources.parseKCtf(detail, id, LocalDate.of(2026, 12, 17))).isNull();
    }

    @Test
    void devEventKeepsUpcomingContestsAndSeminarsWithModeFromTags() {
        String readme = """
                # Dev-Event
                ## `26년 11월`
                - __[영원톤 2026](https://luma.com/xcqt808i)__
                  - 분류: `오프라인(부산)`, `무료`, `대회`, `기술일반`
                  - 주최: 경성대학교 멋쟁이사자처럼
                  - 접수: 11. 26(목) ~ 11. 27(금)
                - __[가상 개발 세미나](https://example.com/seminar)__
                  - 분류: `온라인`, `무료`, `세미나`
                  - 일시: 11. 26(목) 19:00 ~ 11. 26(목) 21:10
                - __[가상 컨퍼런스](https://example.com/conf)__
                  - 분류: `온라인`, `오프라인(서울)`, `세미나`
                  - 일시: 10. 30(금) ~ 11. 27(금) 18:00
                - __[가상 모임](https://example.com/meetup)__
                  - 분류: `온라인`, `모임`
                  - 일시: 11. 27(금)
                - __[이미 끝난 해커톤](https://example.com/over)__
                  - 분류: `온라인`, `대회`
                  - 일시: 11. 1(일) ~ 11. 2(월)
                - __[새싹 대회](https://sesac.seoul.kr/x)__
                  - 분류: `오프라인`, `대회`
                  - 접수: 11. 26(목) ~ 11. 27(금)
                ## `27년 1월`
                - __[연말 해커톤](https://example.com/year)__
                  - 분류: `온라인`, `대회`
                  - 접수: 12. 20(일) ~ 1. 10(일)
                ## 지난 행사 기록
                ## `26년 10월`
                - __[지난 세미나](https://example.com/old)__
                  - 분류: `온라인`, `세미나`
                  - 일시: 10. 1(목)
                """;
        var items = OpportunitySources.parseDevEvent(readme, LocalDate.of(2026, 11, 26));
        assertThat(items).extracting(OpportunityNotice::title)
                .containsExactly("영원톤 2026", "가상 개발 세미나", "가상 컨퍼런스", "연말 해커톤");
        assertThat(items.get(0)).satisfies(item -> {
            assertThat(item.category()).isEqualTo("CONTEST");
            assertThat(item.externalId()).hasSize(32).matches("[0-9a-f]+");
            assertThat(item.sourceUrl()).isEqualTo("https://luma.com/xcqt808i");
            assertThat(item.applicationStart()).isEqualTo("2026-11-26");
            assertThat(item.applicationEnd()).isEqualTo("2026-11-27");
            assertThat(item.eventStart()).isNull();
            assertThat(item.mode()).isEqualTo(com.coms.backend.dto.OpportunityDto.Mode.OFFLINE);
        });
        assertThat(items.get(1)).satisfies(item -> {
            assertThat(item.category()).isEqualTo("CONFERENCE");
            assertThat(item.eventStart()).isEqualTo("2026-11-26T19:00");
            assertThat(item.eventEnd()).isEqualTo("2026-11-26T21:10");
            assertThat(item.applicationStart()).isNull();
            assertThat(item.mode()).isEqualTo(com.coms.backend.dto.OpportunityDto.Mode.ONLINE);
        });
        assertThat(items.get(2).mode()).isEqualTo(com.coms.backend.dto.OpportunityDto.Mode.HYBRID);
        assertThat(items.get(2).eventStart()).isEqualTo("2026-10-30");
        assertThat(items.get(2).eventEnd()).isEqualTo("2026-11-27T18:00");
        assertThat(items.get(3).applicationStart()).isEqualTo("2026-12-20");
        assertThat(items.get(3).applicationEnd()).isEqualTo("2027-01-10");
        assertThatThrownBy(() -> OpportunitySources.parseDevEvent("# nothing", LocalDate.of(2026, 11, 26)))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void everySourceHasDefaultsAndOnlyStructuredApisPublishAutomatically() {
        var sources = new OpportunitySources().sources();
        assertThat(sources).extracting(OpportunitySources.Source::key).contains("ctftime", "dreamhack", "k-ctf", "dev-event");
        assertThat(sources).filteredOn(OpportunitySources.Source::autoPublish).extracting(OpportunitySources.Source::key)
                .containsExactlyInAnyOrder("codeforces", "atcoder", "devpost", "ctftime", "dreamhack", "k-ctf");
        assertThat(sources).allSatisfy(source -> assertThat(source.region()).isNotNull());
        assertThat(OpportunitySources.traits("ssafy").mode()).isEqualTo(com.coms.backend.dto.OpportunityDto.Mode.OFFLINE);
    }

    @Test
    void devEventKeepsBracketedTitlesAndSkipsOnlyTheBadLink() {
        String readme = """
                ## `26년 11월`
                - __[[kt cloud 웨비나] 클라우드 소개](https://example.com/a)__
                  - 분류: `온라인`, `세미나`
                  - 일시: 11. 28(토) 14:00 ~ 11. 28(토) 15:00
                - __[깨진 링크 행사](https://example.com/a|b)__
                  - 분류: `온라인`, `세미나`
                  - 일시: 11. 28(토)
                - __[새싹 하위 도메인](https://www.sesac.seoul.kr/x)__
                  - 분류: `온라인`, `세미나`
                  - 일시: 11. 28(토)
                - __[뒤의 정상 행사](https://example.com/b)__
                  - 분류: `온라인`, `세미나`
                  - 일시: 11. 29(일)
                """;
        assertThat(OpportunitySources.parseDevEvent(readme, LocalDate.of(2026, 11, 26)))
                .extracting(OpportunityNotice::title).containsExactly("[kt cloud 웨비나] 클라우드 소개", "뒤의 정상 행사");
    }

    @Test
    void devEventSkipsHugeBlocksQuickly() {
        String readme = "## `26년 11월`\n- __[x](https://example.com/a)__\n" + "\n".repeat(50_000)
                + "  - 분류: `세미나`\n  - 일시: 11. 28(토)\n";
        assertThat(OpportunitySources.parseDevEvent(readme, LocalDate.of(2026, 11, 26))).isEmpty();
    }

    @Test
    void devEventSeparatesOrganizerRegistrationAndEventDates() {
        String readme = """
                ## `26년 12월`
                - __[AI로 혼자 게임 만들어 성공하기](https://event-us.kr/datanet/event/141619)__
                  - 분류: `오프라인`, `세미나`
                  - 접수: 12. 02(수) 20:00 ~ 12. 15(화) 16:00
                - __[잇츠맨 웨비나](https://onoffmix.com/event/354073)__
                  - 분류: `온라인`, `세미나`
                  - 접수: 11. 26(목) ~ 12. 15(화) 14:00
                - __[DEVFEST INCHEON 2026](https://ticketa.co/event/8dedugs6)__
                  - 분류: `오프라인`, `세미나`
                  - 접수: 10. 09(금) 09:00 ~ 12. 12(토) 02:10
                ## `27년 03월`
                - __[Seoul Physical AI & Robotics Conference 2027](https://event-us.kr/hacklabrobotics/event/141768)__
                  - 분류: `오프라인`, `세미나`
                  - 접수: 12. 04(금) 14:00 ~ 03. 25(목) 23:30
                """;
        // Short excerpts from the four linked organizer pages (2026-12-12).
        var pages = java.util.Map.of(
                "https://event-us.kr/datanet/event/141619", """
                        <script type="application/ld+json">
                        {"@type":"SocialEvent","startDate":"2026-12-15T19:00:00+09:00","endDate":"2026-12-15T22:00:00+09:00",
                         "offers":{"validFrom":"2026-12-02T20:00:00+09:00"}}
                        </script>
                        <dl><dt><span>신청</span></dt><dd><span>12월 02일(수) 20:00 ~ 12월 15일(화) 16:00</span></dd></dl>
                        """,
                "https://onoffmix.com/event/354073", """
                        <script type="application/ld+json">
                        {"@type":"Event","startDate":"2026-12-15T14:00:00+09:00","endDate":"2026-12-15T15:00:00+09:00",
                         "offers":{"validFrom":"2026-11-25T00:00:00+09:00"}}
                        </script>
                        <ul class="group_list"><li class="etc_group date">2026.12.15 (화) 14:00 까지 신청가능</li></ul>
                        """,
                "https://ticketa.co/event/8dedugs6", """
                        <script type="application/ld+json">
                        {"@type":"Event","startDate":"2026-12-12T13:00:00+09:00","endDate":"2026-12-12T18:50:00+09:00"}
                        </script>
                        <div data-sentry-component="SalePhaseRow"><p>판매기간<!-- -->:<!-- --> 11.01 02:10 - 12.12 16:00</p></div>
                        <div data-sentry-component="SalePhaseRow"><p>신청기간: 10.28 23:20 - 12.12 10:00</p></div>
                        """,
                "https://event-us.kr/hacklabrobotics/event/141768", """
                        <script type="application/ld+json">
                        {"@type":"SocialEvent","startDate":"2027-04-16T09:00:00+09:00","endDate":"2027-04-16T18:00:00+09:00",
                         "offers":{"validFrom":"2026-12-04T14:00:00+09:00"}}
                        </script>
                        <dl><dt><span>신청</span></dt><dd><span>12월 04일(금) 14:00 ~ 04월 15일(목) 23:30</span></dd></dl>
                        """);
        var items = OpportunitySources.devEventNotices(readme, Instant.parse("2026-12-11T17:30:00Z"),
                url -> Jsoup.parse(pages.get(url)));
        assertThat(items).extracting(OpportunityNotice::applicationStart)
                .containsExactly("2026-12-02T20:00", "2026-11-25T00:00", "2026-11-01T02:10", "2026-12-04T14:00");
        assertThat(items).extracting(OpportunityNotice::applicationEnd)
                .containsExactly("2026-12-15T16:00", "2026-12-15T14:00", "2026-12-12T16:00", "2027-04-15T23:30");
        assertThat(items).extracting(OpportunityNotice::eventStart)
                .containsExactly("2026-12-15T19:00", "2026-12-15T14:00", "2026-12-12T13:00", "2027-04-16T09:00");
        assertThat(items).extracting(OpportunityNotice::eventEnd)
                .containsExactly("2026-12-15T22:00", "2026-12-15T15:00", "2026-12-12T18:50", "2027-04-16T18:00");
    }

    @Test
    void devEventReadsTrainingAndSeparateEventPeriodsAcrossTheNewYear() {
        String readme = """
                ## `26년 12월`
                - __[2027 KRAFTON AI FELLOWSHIP PROGRAM](https://example.com/fellowship)__
                  - 분류: `교육`, `AI`
                  - 접수 기간: 12. 02(수) 10:00 ~ 12. 27(일) 11:59
                  - 기간: 01. 11(월) ~ 03. 12(금)
                """;
        assertThat(OpportunitySources.parseDevEvent(readme, LocalDate.of(2026, 12, 12))).singleElement().satisfies(item -> {
            assertThat(item.category()).isEqualTo("TRAINING");
            assertThat(item.applicationEnd()).isEqualTo("2026-12-27T11:59");
            assertThat(item.eventStart()).isEqualTo("2027-01-11");
            assertThat(item.eventEnd()).isEqualTo("2027-03-12");
        });
        assertThat(OpportunityEventPage.supports("https://event-us.kr/datanet/event/141619")).isTrue();
        assertThat(OpportunityEventPage.supports("https://event-us.kr@example.com/datanet/event/141619")).isFalse();
        assertThat(OpportunityEventPage.supports("https://event-us.kr/datanet/event/141619?redirect=example.com")).isFalse();
    }

    @Test
    void aifactoryKeepsExplicitRegistrationOpenDuringTheContest() {
        var page = Jsoup.parse("""
                <div data-slot="schedule-row"><div><div>참가 접수</div><div>2026.12.01 23:17 ~ 2026.12.21 20:00</div></div></div>
                <div data-slot="schedule-row"><div><div>팀 병합 기간</div><div>2026.12.01 23:17 ~ 2026.12.14 20:00</div></div></div>
                <div data-slot="schedule-row"><div><div>대회 기간</div><div>2026.12.07 20:00 ~ 2026.12.21 20:00</div></div></div>
                """);
        var dates = OpportunityEventPage.parse(page, "https://aifactory.space/ko/competitions/9326",
                Instant.parse("2026-12-11T17:30:00Z"));
        assertThat(dates.application()).isEqualTo(new OpportunityScheduleText.Dates("2026-12-01T23:17", "2026-12-21T20:00"));
        assertThat(dates.event()).isEqualTo(new OpportunityScheduleText.Dates("2026-12-07T20:00", "2026-12-21T20:00"));
    }
}
