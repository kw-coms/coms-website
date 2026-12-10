package com.coms.backend.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** {@code attemptToken} is the one the signup start returned to this browser. */
public record ConfirmSignupEmailRequest(
        @NotBlank String studentId,
        @NotBlank String code,
        @Size(max = 100) String attemptToken
) {}
