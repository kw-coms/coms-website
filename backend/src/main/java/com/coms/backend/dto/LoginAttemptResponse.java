package com.coms.backend.dto;

import java.time.LocalDateTime;

/** One login attempt read from the audit log. {@code reason} is only set for failures. */
public record LoginAttemptResponse(
        Long id,
        String studentId,
        String name,
        boolean success,
        String reason,
        String ipAddress,
        LocalDateTime createdAt
) {}
