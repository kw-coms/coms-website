package com.coms.backend.dto;

import java.time.LocalDateTime;
import java.util.UUID;

/**
 * A verified signup through a roster row without an email, waiting for the 회장. {@code rosterPhone}
 * is the roster's number for that row, shown beside the one the applicant typed.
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
        String rosterPhone
) {}
