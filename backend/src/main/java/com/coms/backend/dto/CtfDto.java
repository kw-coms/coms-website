package com.coms.backend.dto;

import java.time.LocalDateTime;
import java.util.List;

public final class CtfDto {
    private CtfDto() {}

    public record CtfSummary(String id, String title, String category, String difficulty,
                          int points, String summary, int solvedCount, int tier) {}

    /** A member who solved a challenge, for other members only: the club shows names, never student ids. */
    public record CtfSolver(String name, LocalDateTime solvedAt) {}

    public record CtfArtifact(String name, String content) {}

    public record CtfDetail(CtfSummary challenge, String briefing, String hint, String flagFormat,
                         List<CtfArtifact> artifacts) {}

    public record CtfProgress(List<String> solvedIds) {}

    public record CtfSubmission(String flag) {}

    public record CtfVerdict(boolean correct, boolean firstSolve) {}
}
