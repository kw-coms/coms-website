package com.coms.backend.service;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.List;

/** RFC 5545 text calendar writer for the subscription feeds. Times are Asia/Seoul. */
public final class IcsBuilder {

    /** {@code startTime == null} makes an all-day event; {@code endDate} is inclusive and may be null. */
    public record Event(String uid, String summary, String description, String location, String url,
                        LocalDate startDate, LocalDate endDate, LocalTime startTime, LocalTime endTime) {}

    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("yyyyMMdd");
    private static final DateTimeFormatter DATE_TIME = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss");
    private static final String TZ = "Asia/Seoul";
    // Korea has no DST, so one fixed STANDARD block is a complete VTIMEZONE.
    private static final String VTIMEZONE = String.join("\r\n",
            "BEGIN:VTIMEZONE", "TZID:" + TZ, "BEGIN:STANDARD", "DTSTART:19700101T000000",
            "TZOFFSETFROM:+0900", "TZOFFSETTO:+0900", "TZNAME:KST", "END:STANDARD", "END:VTIMEZONE");

    private IcsBuilder() {}

    public static String build(String calendarName, List<Event> events, LocalDateTime nowUtc) {
        StringBuilder out = new StringBuilder();
        line(out, "BEGIN:VCALENDAR");
        line(out, "VERSION:2.0");
        line(out, "PRODID:-//COMs//Calendar Feed//KO");
        line(out, "CALSCALE:GREGORIAN");
        line(out, "METHOD:PUBLISH");
        line(out, "X-WR-CALNAME:" + escape(calendarName));
        line(out, "X-WR-TIMEZONE:" + TZ);
        line(out, "REFRESH-INTERVAL;VALUE=DURATION:PT1H");
        line(out, "X-PUBLISHED-TTL:PT1H");
        out.append(VTIMEZONE).append("\r\n");
        String stamp = nowUtc.atOffset(ZoneOffset.UTC).format(DATE_TIME) + "Z";
        for (Event e : events) {
            line(out, "BEGIN:VEVENT");
            line(out, "UID:" + e.uid());
            line(out, "DTSTAMP:" + stamp);
            LocalDate last = e.endDate() == null || e.endDate().isBefore(e.startDate()) ? e.startDate() : e.endDate();
            if (e.startTime() == null) {
                line(out, "DTSTART;VALUE=DATE:" + e.startDate().format(DATE));
                line(out, "DTEND;VALUE=DATE:" + last.plusDays(1).format(DATE)); // exclusive
            } else {
                LocalDateTime start = e.startDate().atTime(e.startTime());
                // Clock times on a multi-day range apply to the last day, as on the site calendar.
                LocalDateTime end = e.endTime() == null ? start.plusHours(1) : last.atTime(e.endTime());
                line(out, "DTSTART;TZID=" + TZ + ":" + start.format(DATE_TIME));
                // An end at or before the start is invalid (RFC 5545): leave DTEND out.
                if (end.isAfter(start)) line(out, "DTEND;TZID=" + TZ + ":" + end.format(DATE_TIME));
            }
            line(out, "SUMMARY:" + escape(e.summary()));
            if (notBlank(e.location())) line(out, "LOCATION:" + escape(e.location()));
            if (notBlank(e.description())) line(out, "DESCRIPTION:" + escape(e.description()));
            if (notBlank(e.url())) line(out, "URL:" + e.url());
            line(out, "END:VEVENT");
        }
        line(out, "END:VCALENDAR");
        return out.toString();
    }

    /** RFC 5545 3.3.11: backslash, semicolon, comma and line breaks. */
    public static String escape(String value) {
        if (value == null) return "";
        // Line breaks are escaped first; then the control characters RFC 5545 3.3.11 forbids in TEXT are dropped.
        return value.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,")
                .replace("\r\n", "\\n").replace("\r", "\\n").replace("\n", "\\n")
                .replaceAll("[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]", "");
    }

    /** Folds at 75 octets (CRLF + space), never splitting a UTF-8 sequence. */
    static String fold(String content) {
        StringBuilder out = new StringBuilder();
        int octets = 0;
        for (int i = 0; i < content.length(); ) {
            int cp = content.codePointAt(i);
            int size = new String(Character.toChars(cp)).getBytes(StandardCharsets.UTF_8).length;
            if (octets + size > 75) {
                out.append("\r\n ");
                octets = 1;
            }
            out.appendCodePoint(cp);
            octets += size;
            i += Character.charCount(cp);
        }
        return out.toString();
    }

    private static void line(StringBuilder out, String content) {
        out.append(fold(content)).append("\r\n");
    }

    private static boolean notBlank(String v) {
        return v != null && !v.isBlank();
    }
}
