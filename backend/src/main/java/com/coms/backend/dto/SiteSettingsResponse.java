package com.coms.backend.dto;

import java.time.LocalDateTime;
import java.util.List;

public record SiteSettingsResponse(
        Long id,
        String semesterLabel,
        String recruitmentStatus,
        String recruitmentPeriod,
        String recruitCohort,
        String recruitFee,
        String recruitRoom,
        String recruitHeadline,
        String homeHeroTitle,
        String homeHeroCopy,
        List<ContactLink> contactLinks,
        LocalDateTime createdAt,
        LocalDateTime updatedAt,
        boolean askEnabled,
        String recruitMode,
        LocalDateTime recruitStartAt,
        LocalDateTime recruitEndAt,
        String recruitApplyUrl
) {
    public SiteSettingsResponse(Long id, String semesterLabel, String recruitmentStatus, String recruitmentPeriod,
                                String recruitCohort, String recruitFee, String recruitRoom, String recruitHeadline,
                                String homeHeroTitle, String homeHeroCopy, List<ContactLink> contactLinks,
                                LocalDateTime createdAt, LocalDateTime updatedAt, boolean askEnabled) {
        this(id, semesterLabel, recruitmentStatus, recruitmentPeriod, recruitCohort, recruitFee, recruitRoom,
                recruitHeadline, homeHeroTitle, homeHeroCopy, contactLinks, createdAt, updatedAt, askEnabled,
                "ALWAYS_OPEN", null, null, "");
    }

    public record ContactLink(String label, String href) {
    }
}
