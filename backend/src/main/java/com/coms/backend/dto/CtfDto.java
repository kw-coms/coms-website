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

    /**
     * A member who solved a challenge, for signed-in members only. {@code profileId} and {@code generation} let the
     * name open the member's profile and read "60기 홍길동"; both are what the profile page itself shows them.
     */
    public record CtfSolver(String name, LocalDateTime solvedAt, String profileId, String generation) {}

    public record CtfArtifact(String name, String content) {}

    /** A downloadable file shipped with a challenge; {@code size} is bytes and {@code sha256} is lowercase hex. */
    public record CtfAttachment(String name, long size, String sha256) {}

    /**
     * The member-only detail. {@code explanation} is sent only to a member who solved the challenge; {@code firstBlood}
     * and {@code recentSolvers} (newest first, at most 5) are the same names the solvers list shows. Credits are optional in the catalog.
     * {@code labId} names the live lab of this challenge, and is absent unless labs are on and the catalog has one.
     */
    public record CtfDetail(CtfSummary challenge, String briefing, String hint, String flagFormat,
                         List<CtfArtifact> artifacts, List<CtfAttachment> attachments,
                         String author, @JsonInclude(JsonInclude.Include.NON_NULL) String source, @JsonInclude(JsonInclude.Include.NON_NULL) String sourceUrl,
                         @JsonInclude(JsonInclude.Include.NON_NULL) String publishedAt, @JsonInclude(JsonInclude.Include.NON_NULL) String explanation,
                         @JsonInclude(JsonInclude.Include.NON_NULL) CtfSolver firstBlood, List<CtfSolver> recentSolvers,
                         @JsonInclude(JsonInclude.Include.NON_NULL) String labId) {}

    public record CtfProgress(List<String> solvedIds) {}

    public record CtfSubmission(String flag) {}

    public record CtfVerdict(boolean correct, boolean firstSolve) {}

    public record CtfVote(int count, Integer median, Integer ownVote, boolean canVote) {}

    public record CtfVoteRequest(Number tier) {}

    /** {@code at} is epoch milliseconds; {@code name} is the author's display name, {@code profileId} and {@code generation} complete it. */
    public record CtfComment(String id, String name, String content, long at, boolean mine, String profileId, String generation) {}

    public record CtfComments(boolean canView, boolean canPost, int total, List<CtfComment> comments) {}

    public record CtfCommentRequest(String content) {}

    /** A started live lab: {@code path} opens it, {@code expiresAt} (epoch milliseconds) is the end of its fixed lifetime. */
    public record CtfLabInstance(String id, String labId, long expiresAt, String path) {}
}
