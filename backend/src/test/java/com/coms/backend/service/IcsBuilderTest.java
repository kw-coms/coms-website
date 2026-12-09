package com.coms.backend.service;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class IcsBuilderTest {

    private static final LocalDateTime NOW = LocalDateTime.of(2026, 12, 8, 1, 2, 3);

    private static IcsBuilder.Event event(String summary, LocalTime start, LocalTime end) {
        return new IcsBuilder.Event("activity-1@coms.kw.ac.kr", summary, "설명, 둘\n셋; 넷\\", "공학관 B101",
                "https://coms.kw.ac.kr/monthly-calendar", LocalDate.of(2026, 12, 10), null, start, end);
    }

    @Test
    void aControlCharacterBetweenCrAndLfStillGivesTwoLineBreaks() {
        assertThat(IcsBuilder.escape("a\r\u000B\nb")).isEqualTo("a\\n\\nb");
    }

    @Test
    void controlCharactersAreStrippedButLineBreaksAndTabsStay() {
        assertThat(IcsBuilder.escape("a\u0000b\u0007c\u001Fd\u007Fe\tf\r\ng")).isEqualTo("abcde\tf\\ng");
    }

    @Test
    void escapesCommaSemicolonBackslashAndNewline() {
        assertThat(IcsBuilder.escape("a,b;c\\d\ne")).isEqualTo("a\\,b\\;c\\\\d\\ne");
        String ics = IcsBuilder.build("달력", List.of(event("제목", null, null)), NOW);
        assertThat(ics).contains("DESCRIPTION:설명\\, 둘\\n셋\\; 넷\\\\");
    }

    @Test
    void foldsAt75OctetsWithoutSplittingKoreanCharacters() {
        String ics = IcsBuilder.build("달력", List.of(event("가".repeat(80), null, null)), NOW);
        for (String line : ics.split("\r\n")) {
            assertThat(line.getBytes(StandardCharsets.UTF_8).length).isLessThanOrEqualTo(75);
        }
        // Unfolding restores the original text exactly.
        assertThat(ics.replace("\r\n ", "")).contains("SUMMARY:" + "가".repeat(80));
        assertThat(ics).endsWith("END:VCALENDAR\r\n");
    }

    @Test
    void timedEventsUseSeoulTzidAndDeclareTheTimezone() {
        String ics = IcsBuilder.build("달력", List.of(event("모임", LocalTime.of(18, 0), LocalTime.of(20, 30))), NOW);
        assertThat(ics).contains("BEGIN:VTIMEZONE", "TZID:Asia/Seoul", "TZOFFSETTO:+0900",
                "DTSTART;TZID=Asia/Seoul:20261210T180000", "DTEND;TZID=Asia/Seoul:20261210T203000",
                "DTSTAMP:20261208T010203Z", "X-WR-CALNAME:달력", "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
                "X-PUBLISHED-TTL:PT1H");
    }

    @Test
    void allDayEventsHaveExclusiveEndAndUidStaysStableAcrossBuilds() {
        IcsBuilder.Event e = event("종일", null, null);
        String first = IcsBuilder.build("달력", List.of(e), NOW);
        String second = IcsBuilder.build("달력", List.of(e), NOW.plusDays(3));
        assertThat(first).contains("DTSTART;VALUE=DATE:20261210", "DTEND;VALUE=DATE:20261211");
        assertThat(first).contains("UID:activity-1@coms.kw.ac.kr");
        assertThat(second).contains("UID:activity-1@coms.kw.ac.kr");
    }

    @Test
    void endAtOrBeforeStartDropsDtend() {
        String same = IcsBuilder.build("달력", List.of(event("같음", LocalTime.of(18, 0), LocalTime.of(18, 0))), NOW);
        String early = IcsBuilder.build("달력", List.of(event("이름", LocalTime.of(18, 0), LocalTime.of(9, 0))), NOW);
        assertThat(same).contains("DTSTART;TZID=Asia/Seoul:20261210T180000").doesNotContain("DTEND");
        assertThat(early).doesNotContain("DTEND");
    }

    @Test
    void lineBreaksInTextNeverStartANewContentLine() {
        String ics = IcsBuilder.build("달력\r\nBEGIN:VEVENT", List.of(event("a\r\nBEGIN:VEVENT", null, null)), NOW);
        assertThat(ics.lines().filter(l -> l.equals("BEGIN:VEVENT")).count()).isEqualTo(1);
    }
}
