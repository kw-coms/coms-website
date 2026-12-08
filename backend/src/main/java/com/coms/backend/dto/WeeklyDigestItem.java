package com.coms.backend.dto;

/**
 * One line of the weekly digest. {@code detail} (a study session's topic, say) is shown on the
 * logged-in page only: the mail is stored before it is sent, so it cannot follow later changes of
 * who may read what. {@code path} is a site-relative link, or null.
 */
public record WeeklyDigestItem(String title, String when, String detail, String path) {}
