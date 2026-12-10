package com.coms.backend.dto;

/**
 * {@code awaitingApproval}: the signup's email is verified but its roster row has no email, so the
 * account waits for the 회장 to approve it. Only confirm-signup sets it.
 */
public record EmailVerificationStatusResponse(
        String message,
        boolean emailVerified,
        boolean awaitingApproval
) {
    public EmailVerificationStatusResponse(String message, boolean emailVerified) {
        this(message, emailVerified, false);
    }
}
