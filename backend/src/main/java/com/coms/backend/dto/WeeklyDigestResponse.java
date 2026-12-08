package com.coms.backend.dto;

import java.time.LocalDate;
import java.util.List;

/** One member's weekly summary: the page and the mail are both built from this. */
public record WeeklyDigestResponse(LocalDate weekStart, LocalDate weekEnd, List<Section> sections) {

    /** {@code path} is a site-relative link, or null. */
    public record Item(String title, String when, String path) {}

    public record Section(String key, String title, List<Item> items) {}
}
