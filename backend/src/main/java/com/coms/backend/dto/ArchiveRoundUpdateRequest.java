package com.coms.backend.dto;

import jakarta.validation.constraints.NotNull;

public record ArchiveRoundUpdateRequest(@NotNull Long studySessionId) {}
