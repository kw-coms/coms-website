package com.coms.backend.dto;

/**
 * A signup was started or edited. {@code attemptToken} binds the rest of it (confirm, resend, edit)
 * to this browser: keep it with the form, never in a URL.
 */
public record SignupStartResponse(String studentId, String name, String message, String attemptToken) {}
