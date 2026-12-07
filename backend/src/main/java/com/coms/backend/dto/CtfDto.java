package com.coms.backend.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.LocalDateTime;
import java.util.List;

public final class CtfDto {
    private CtfDto() {}

    /** {@code votes} and {@code votedTier} (the median vote) appear only once enough members have voted. */
    public record CtfSummary(String id, int number, String title, String category, String difficulty,
                          int points, String summary, int solvedCount, int tier,
                          @JsonInclude(JsonInclude.Include.NON_NULL) Integer votes,
                          @JsonInclude(JsonInclude.Include.NON_NULL) Integer votedTier) {}

    /** A member who solved a challenge, for other members only: the club shows names, never student ids. */
    public record CtfSolver(String name, LocalDateTime solvedAt) {}

    public record CtfArtifact(String name, String content) {}

    /** A downloadable file shipped with a challenge; {@code size} is bytes and {@code sha256} is lowercase hex. */
    public record CtfAttachment(String name, long size, String sha256) {}

    public record CtfDetail(CtfSummary challenge, String briefing, String hint, String flagFormat,
                         List<CtfArtifact> artifacts, List<CtfAttachment> attachments) {}

    public record CtfProgress(List<String> solvedIds) {}

    public record CtfSubmission(String flag) {}

    public record CtfVerdict(boolean correct, boolean firstSolve) {}

    public record CtfVote(int count, Integer median, Integer ownVote, boolean canVote) {}

    public record CtfVoteRequest(Number tier) {}

    /** {@code at} is epoch milliseconds; {@code name} is the author's display name. */
    public record CtfComment(String id, String name, String content, long at, boolean mine) {}

    public record CtfComments(boolean canView, boolean canPost, int total, List<CtfComment> comments) {}

    public record CtfCommentRequest(String content) {}
}
