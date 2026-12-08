package com.coms.backend.dto;

import java.time.LocalDateTime;
import java.util.List;

public record AdminSiteSettingsResponse(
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
        List<SiteSettingsResponse.ContactLink> contactLinks,
        LocalDateTime createdAt,
        LocalDateTime updatedAt,
        boolean askEnabled,
        String askInboxEmail,
        String recruitMode,
        LocalDateTime recruitStartAt,
        LocalDateTime recruitEndAt,
        String recruitApplyUrl
) {
    public AdminSiteSettingsResponse(Long id, String semesterLabel, String recruitmentStatus, String recruitmentPeriod,
                                     String recruitCohort, String recruitFee, String recruitRoom, String recruitHeadline,
                                     String homeHeroTitle, String homeHeroCopy,
                                     List<SiteSettingsResponse.ContactLink> contactLinks,
                                     LocalDateTime createdAt, LocalDateTime updatedAt, boolean askEnabled,
                                     String askInboxEmail) {
        this(id, semesterLabel, recruitmentStatus, recruitmentPeriod, recruitCohort, recruitFee, recruitRoom,
                recruitHeadline, homeHeroTitle, homeHeroCopy, contactLinks, createdAt, updatedAt, askEnabled,
                askInboxEmail, "ALWAYS_OPEN", null, null, "");
    }

}
