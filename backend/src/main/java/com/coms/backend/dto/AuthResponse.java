package com.coms.backend.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;

public record AuthResponse(
        String token,
        String studentId,
        String name,
        String message,
        @JsonIgnore String refreshToken,
        // Set as an HttpOnly cookie by the controller, never sent in the body.
        @JsonIgnore String deviceToken
) {
    public AuthResponse(String token, String studentId, String name, String message) {
        this(token, studentId, name, message, null, null);
    }

    public AuthResponse(String token, String studentId, String name, String message, String refreshToken) {
        this(token, studentId, name, message, refreshToken, null);
    }
}
