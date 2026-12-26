package com.coms.backend.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.LocalDateTime;
import java.util.List;

public record ArchiveFileResponse(
        Long id,
        String title,
        String description,
        String originalName,
        String mimeType,
        Long fileSize,
        String uploadedBy,
        String uploaderName,
        String category,
        String visibility,
        List<String> selectedStudentIds,
        Long studyGroupId,
        Long studySessionId,
        long viewCount,
        long upvotes,
        int myVote,
        LocalDateTime uploadedAt,
        String contentVersion,
        List<ArchiveAttachmentResponse> attachments,
        @JsonInclude(JsonInclude.Include.NON_NULL) String uploaderProfileId,
        @JsonInclude(JsonInclude.Include.NON_NULL) String uploaderGeneration,
        @Schema(description = "A study material uploaded by the study's current leader") boolean byLeader,
        @Schema(description = "The viewer reads this study file only because its study was opened: no recommending, editing or deleting") boolean readOnly
) {
}
