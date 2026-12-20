package com.coms.backend.dto;

import java.util.List;

public record LoginAttemptSummaryResponse(
        long failuresLast24h,
        List<LoginFailureCount> topAccounts,
        List<LoginFailureCount> topIps
) {}
