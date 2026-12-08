package com.coms.backend.dto;

import java.time.LocalDateTime;
import java.util.List;

/** Wire shapes of the "지금 403호" feature. */
public final class RoomPresenceDto {
    private RoomPresenceDto() {}

    /** {@code name} is "회원" for a member who hid their name. */
    public record Person(String name) {}

    public record Snapshot(int count, List<Person> people, boolean mePresent, LocalDateTime meSince, boolean hideName,
                           boolean canCheckIn) {}

    public record CheckInRequest(String code) {}

    public record PreferenceRequest(boolean hideName) {}

    public record CodeStatus(boolean configured, LocalDateTime rotatedAt) {}

    /** The plain code, returned once when it is made; the server keeps only its hash. */
    public record RotatedCode(String code, LocalDateTime rotatedAt) {}
}
