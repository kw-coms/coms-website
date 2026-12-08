package com.coms.backend.service;

import com.coms.backend.dto.WeeklyDigestSection;

import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * One block of the weekly digest. To add a block (say small groups), declare another
 * {@code WeeklyDigestSource} bean in {@link WeeklyDigestSources}; the page and the mail pick it up
 * in bean order. A block that is the same for every member should be a
 * {@link SharedWeeklyDigestSource}: the mail run builds those once, not once per member.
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

    /** {@code studentId} is null while a shared block is built. */
    record Context(String studentId, LocalDateTime now, Week week) {
        public LocalDate today() {
            return now.toLocalDate();
        }
    }

    WeeklyDigestSection load(Context context);

    /** Same content for every member (it must not read {@code studentId}). */
    @FunctionalInterface
    interface Shared extends WeeklyDigestSource {}
}
