package com.coms.backend.service;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A request must start in the future: one that has started could never be approved. */
class RoomBookingTimeRuleTest {
    private static final LocalDateTime NOW = LocalDateTime.of(2030, 1, 7, 10, 20);

    @Test
    void theHalfHourSlotThatIsAlreadyUnderwayIsRefusedWith400() {
        assertThatThrownBy(() -> RoomBookingService.validateTime(NOW.withMinute(0), NOW.withMinute(0).plusHours(1), NOW))
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                    assertThat(e.getStatusCode().value()).isEqualTo(400);
                    assertThat(e.getReason()).contains("시작");
                });
        assertThatThrownBy(() -> RoomBookingService.validateTime(NOW.withMinute(20), NOW.withMinute(20).plusHours(1), NOW)).isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void theNextSlotIsFine() {
        assertThatCode(() -> RoomBookingService.validateTime(NOW.withMinute(30), NOW.withMinute(30).plusHours(1), NOW)).doesNotThrowAnyException();
    }
}
