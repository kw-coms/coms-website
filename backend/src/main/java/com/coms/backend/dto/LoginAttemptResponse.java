package com.coms.backend.dto;

import java.time.LocalDateTime;

/**
 * One login attempt read from the audit log. {@code reason} is only set for failures;
 * {@code userAgent} is null for rows written before it was stored and after retention cleared it.
 */
public record LoginAttemptResponse(
        Long id,
        String studentId,
        String name,
        boolean success,
        String reason,
        String ipAddress,
        String userAgent,
        LocalDateTime createdAt
) {}
