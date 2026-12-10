package com.coms.backend.dto;

import java.time.LocalDateTime;

public record ClubProjectCommentResponse(
        Long id,
        Long parentCommentId,
        String authorName,
        String content,
        LocalDateTime createdAt,
        LocalDateTime updatedAt,
        boolean editable,
        boolean deletable,
        /** The author's public profile id and 기수, so the name can link and read "60기 홍길동"; null for a withdrawn author. */
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String authorProfileId,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String authorGeneration
) {}
