package com.coms.backend.dto;

import java.time.LocalDateTime;
import java.util.UUID;

/**
 * A live signup as the 회장 sees it. {@code awaitingApproval}: the email is verified and the roster
 * row has no email, so it waits for approval; otherwise it is still at the email-code step and can
 * only be cleared. {@code requestedAt} is when it started waiting (or was submitted, before that).
 * {@code rosterPhone} is the roster's number for that row, shown beside the one the applicant typed.
 */
public record PendingSignupApprovalResponse(
        UUID id,
        String studentId,
        String name,
        String email,
        String phone,
        String department,
        String generation,
        String signupType,
        LocalDateTime requestedAt,
        String rosterPhone,
        boolean awaitingApproval,
        LocalDateTime expiresAt
) {}
