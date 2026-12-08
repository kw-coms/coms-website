package com.coms.backend.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.LocalDateTime;
import java.util.List;

public record SiteSettingsRequest(
        @NotBlank @Size(max = 120) String semesterLabel,
        @NotBlank @Size(max = 120) String recruitmentStatus,
        @NotBlank @Size(max = 240) String recruitmentPeriod,
        @NotBlank @Size(max = 120) String homeHeroTitle,
        @NotBlank @Size(max = 500) String homeHeroCopy,
        @Valid @Size(max = 5) List<ContactLinkRequest> contactLinks,
        @Size(max = 254) String askInboxEmail,
        @Size(max = 80) String recruitCohort,
        @Size(max = 80) String recruitFee,
        @Size(max = 120) String recruitRoom,
        @Size(max = 120) String recruitHeadline,
        @Pattern(regexp = "ALWAYS_OPEN|PERIOD|CLOSED") String recruitMode,
        LocalDateTime recruitStartAt,
        LocalDateTime recruitEndAt,
        @Size(max = 240) String recruitApplyUrl
) {
    public SiteSettingsRequest(String semesterLabel, String recruitmentStatus, String recruitmentPeriod,
                               String homeHeroTitle, String homeHeroCopy, List<ContactLinkRequest> contactLinks,
                               String askInboxEmail, String recruitCohort, String recruitFee, String recruitRoom,
                               String recruitHeadline) {
        this(semesterLabel, recruitmentStatus, recruitmentPeriod, homeHeroTitle, homeHeroCopy, contactLinks,
                askInboxEmail, recruitCohort, recruitFee, recruitRoom, recruitHeadline, null, null, null, null);
    }

    public SiteSettingsRequest(String semesterLabel, String recruitmentStatus, String recruitmentPeriod,
                               String homeHeroTitle, String homeHeroCopy, List<ContactLinkRequest> contactLinks,
                               String askInboxEmail) {
        this(semesterLabel, recruitmentStatus, recruitmentPeriod, homeHeroTitle, homeHeroCopy,
                contactLinks, askInboxEmail, null, null, null, null, null, null, null, null);
    }

    public record ContactLinkRequest(
            @NotBlank @Size(max = 80) String label,
            @NotBlank @Size(max = 240) String href
    ) {
    }
}
