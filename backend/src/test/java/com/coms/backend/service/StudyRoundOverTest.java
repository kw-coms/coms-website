package com.coms.backend.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.LocalDateTime;
import org.junit.jupiter.api.Test;

/** The card's next round and the room's next meeting (tests/studyRounds.test.mjs) follow the same rule. */
class StudyRoundOverTest {
    @Test void aRoundIsOverTwoHoursAfterItsStartOrAtTheEndOfItsDay() {
        LocalDate day = LocalDate.of(2026, 12, 24);
        LocalDateTime noon = day.atTime(12, 0);
        assertThat(StudyGroupService.over(day, "09:00", noon)).isTrue();
        assertThat(StudyGroupService.over(day, "10:30", noon)).isFalse();
        assertThat(StudyGroupService.over(day, "19:00", noon)).isFalse();
        assertThat(StudyGroupService.over(day, null, day.atTime(23, 59))).isFalse();
        assertThat(StudyGroupService.over(day, "23:00", day.plusDays(1).atTime(0, 30))).isFalse();
    }
}
