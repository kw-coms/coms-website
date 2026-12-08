package com.coms.backend.service;

import com.coms.backend.dto.WeeklyDigestResponse;

import java.time.LocalDate;

/**
 * One block of the weekly digest. To add a block (say small groups), declare another
 * {@code WeeklyDigestSource} bean in {@link WeeklyDigestSources}; the page and the mail pick it up
 * in bean order.
 */
@FunctionalInterface
public interface WeeklyDigestSource {

    /** Monday to Sunday (KST dates) containing {@code today}. */
    record Week(LocalDate start, LocalDate end) {
        public static Week containing(LocalDate today) {
            LocalDate monday = today.minusDays(today.getDayOfWeek().getValue() - 1L);
            return new Week(monday, monday.plusDays(6));
        }
    }

    record Context(String studentId, LocalDate today, Week week) {}

    WeeklyDigestResponse.Section load(Context context);
}
