package com.coms.backend.service.opportunity;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

import java.io.IOException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.regex.Pattern;
import java.util.stream.StreamSupport;

import static com.coms.backend.service.opportunity.OpportunityScheduleText.*;

/** Schedule fields from the organizer's event listing on supported platforms. */
final class OpportunityEventPage {
    private static final Pattern SUPPORTED = Pattern.compile(
            "https://(?:event-us\\.kr/[a-zA-Z0-9_-]+/event/\\d+|onoffmix\\.com/event/\\d+"
                    + "|ticketa\\.co/event/[a-zA-Z0-9]+|luma\\.com/[a-zA-Z0-9_-]+"
                    + "|aifactory\\.space/ko/competitions/\\d+)/?");
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final DateTimeFormatter MINUTE = DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm").withZone(SEOUL);

    record Schedule(Dates application, Dates event) {}

    private OpportunityEventPage() {}

    static boolean supports(String url) {
        // Exact HTTPS hosts and paths; no redirects, credentials, query parameters or arbitrary organizer URLs.
        return SUPPORTED.matcher(url).matches();
    }

    static Schedule parse(Document page, String url, Instant now) {
        if (url.startsWith("https://aifactory.space/")) {
            return new Schedule(aifactoryPeriod(page, "참가 접수"), aifactoryPeriod(page, "대회 기간"));
        }
        for (Element script : page.select("script[type=application/ld+json]")) {
            try {
                JsonNode data = JSON.readTree(script.data());
                if (data == null || !isEvent(data.path("@type"))) continue;
                String start = minute(data.path("startDate").asText());
                String end = minute(data.path("endDate").asText());
                if (start == null || end != null && end.compareTo(start) < 0) continue;
                int year = LocalDate.parse(start.substring(0, 10)).getYear();
                String opens = minute(data.path("offers").path("validFrom").asText());
                Dates application = url.startsWith("https://event-us.kr/") ? eventUsApplication(page, opens, year)
                        : url.startsWith("https://onoffmix.com/") ? onoffmixApplication(page, opens, year)
                        : url.startsWith("https://ticketa.co/") ? ticketaApplication(page, start, now) : null;
                return new Schedule(application, new Dates(start, end));
            } catch (IOException ignored) {
                // An unrelated or broken metadata block does not prevent reading the event block.
            }
        }
        return new Schedule(null, null);
    }

    private static boolean isEvent(JsonNode type) {
        return type.asText().endsWith("Event") || type.isArray()
                && StreamSupport.stream(type.spliterator(), false).anyMatch(value -> value.asText().endsWith("Event"));
    }

    private static Dates aifactoryPeriod(Document page, String label) {
        // https://aifactory.space/ko/competitions/9326 publishes independent registration and contest periods.
        Element field = page.selectFirst("[data-slot=schedule-row] div:matchesOwn(^" + label + "$) + div");
        if (field == null) return null;
        Dates period = parseRange(field.text(), null);
        return validApplication(period.start(), period.end());
    }

    private static Dates eventUsApplication(Document page, String opens, int eventYear) {
        Element field = page.selectFirst("dt:has(span:matchesOwn(^신청$)) + dd");
        if (field == null || opens == null) return null;
        String[] sides = field.text().split("~", 2);
        if (sides.length != 2) return null;
        int openingYear = LocalDate.parse(opens.substring(0, 10)).getYear();
        String start = dateValue(sides[0], openingYear);
        String end = dateValue(sides[1], eventYear);
        if (end != null && eventYear > openingYear && end.compareTo(opens) > 0
                && end.substring(5, 10).compareTo(opens.substring(5, 10)) >= 0) {
            end = dateValue(sides[1], openingYear);
        }
        return validApplication(start, end);
    }

    private static Dates onoffmixApplication(Document page, String opens, int year) {
        Element deadline = page.selectFirst(".group_list .etc_group.date:contains(까지 신청가능)");
        return deadline == null ? null : validApplication(opens, dateValue(deadline.text(), year));
    }

    private static Dates ticketaApplication(Document page, String eventStart, Instant now) {
        LocalDate eventDay = LocalDate.parse(eventStart.substring(0, 10));
        var periods = new ArrayList<Dates>();
        for (Element row : page.select("[data-sentry-component=SalePhaseRow]")) {
            // Invitation-only and approval-required tickets don't establish public registration.
            Element field = row.selectFirst("p:matchesOwn(^판매기간\\s*:)");
            if (field == null || row.text().contains("매진")) continue;
            String[] sides = field.text().substring("판매기간".length()).strip().replaceFirst("^:\\s*", "").split("\\s+-\\s+", 2);
            if (sides.length != 2) continue;
            String end = dateValue(sides[1], eventDay.getYear());
            if (end == null) continue;
            int endYear = eventDay.getMonthValue() == 1 && end.substring(5, 7).equals("12")
                    ? eventDay.getYear() - 1 : eventDay.getYear();
            end = dateValue(sides[1], endYear);
            String start = dateValue(sides[0], endYear);
            if (start != null && end != null && start.compareTo(end) > 0) start = dateValue(sides[0], endYear - 1);
            Dates period = validApplication(start, end);
            if (period != null && start != null) periods.add(period);
        }
        periods.sort(Comparator.comparing(Dates::start));
        String currentMinute = MINUTE.format(now);
        Dates window = null;
        for (Dates period : periods) {
            if (window != null && period.start().compareTo(window.end()) <= 0) {
                if (period.end().compareTo(window.end()) > 0) window = new Dates(window.start(), period.end());
            } else {
                if (window != null && window.end().compareTo(currentMinute) > 0) return window;
                window = period;
            }
        }
        return window;
    }

    private static Dates validApplication(String start, String end) {
        return end == null || start != null && end.compareTo(start) < 0 ? null : new Dates(start, end);
    }

    private static String minute(String text) {
        try {
            return MINUTE.format(OffsetDateTime.parse(text));
        } catch (DateTimeParseException invalid) {
            return null;
        }
    }
}
