package com.coms.backend.dto;

import java.util.List;

public final class CtfDto {
    private CtfDto() {}

    public record Summary(String id, String title, String category, String difficulty,
                          int points, String summary, int solvedCount) {}

    public record Artifact(String name, String content) {}

    public record Detail(Summary challenge, String briefing, String hint, String flagFormat,
                         List<Artifact> artifacts) {}

    public record Progress(List<String> solvedIds) {}

    public record Submission(String flag) {}

    public record Verdict(boolean correct, boolean firstSolve) {}
}
