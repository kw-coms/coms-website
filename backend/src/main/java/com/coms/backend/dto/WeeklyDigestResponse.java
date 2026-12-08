package com.coms.backend.dto;

import java.time.LocalDate;
import java.util.List;

/** One member's weekly summary: the page and the mail are both built from this. */
public record WeeklyDigestResponse(LocalDate weekStart, LocalDate weekEnd, List<WeeklyDigestSection> sections) {}
