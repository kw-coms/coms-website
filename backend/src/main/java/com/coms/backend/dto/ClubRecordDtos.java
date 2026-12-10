package com.coms.backend.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;
import java.util.List;

public final class ClubRecordDtos {

    private ClubRecordDtos() {
    }

    /** {@code studentId} links a club member (the name is then taken from the account); otherwise {@code name} is free text. */
    public record MemberRef(@Size(max = 20) String studentId, @Size(max = 60) String name) {
    }

    public record RecordRequest(@NotBlank @Size(max = 120) String title, @NotBlank @Size(max = 20) String category,
                                @NotNull LocalDate awardedOn, @NotBlank @Size(max = 60) String award,
                                @Size(max = 10) String medal, @Size(max = 80) String teamName,
                                @Size(max = 500) String linkUrl, @Size(max = 12) List<@NotNull @Valid MemberRef> members) {
    }

    public record RejectRequest(@Size(max = 200) String reason) {
    }

    /**
     * {@code profileId} (the profile link) is null for visitors: only signed-in members get it. {@code studentId} is
     * only for the people who may edit the record (staff and the submitter), whose form needs it.
     */
    public record Member(String studentId, String name, String profileId,
                         @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String generation) {
    }

    public record Item(Long id, String title, String category, LocalDate awardedOn, String award, String medal,
                       String teamName, String linkUrl, boolean hasPhoto, Long photoRev, List<Member> members, String status,
                       String rejectReason) {
    }

    public record Stats(int total, int thisYear, int gold, int silver, int bronze) {
    }

    public record Overview(List<Item> records, Stats stats) {
    }

    // ---- 기수 아카이브 ------------------------------------------------------------------------

    public record CohortRequest(@Size(max = 500) String summary, Integer year) {
    }

    /** Numbers that are null could not be computed for this 기수 (no year set), and are not shown as zero. */
    public record CohortCard(String generation, Integer year, String summary, boolean hasCover, Long coverRev, int members,
                             int projects, int studyGroups, Integer events, int awards) {
    }

    public record Highlight(Long id, String title, String sub, String url) {
    }

    public record CohortDetail(CohortCard card, List<Highlight> projects, List<Item> awards,
                               List<Highlight> events, List<Highlight> albums) {
    }
}
