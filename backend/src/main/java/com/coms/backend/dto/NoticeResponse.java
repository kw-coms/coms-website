package com.coms.backend.dto;

import java.time.LocalDateTime;
import com.fasterxml.jackson.annotation.JsonInclude;

public record NoticeResponse(
        Long id,
        long version,
        String title,
        String content,
        String author,
        @JsonInclude(JsonInclude.Include.NON_NULL) String authorStudentId,
        /**
         * Present only for a signed-in reader and only while {@code author} is still that member's own name: a
         * label the president typed in ("운영팀") never points at the member who first wrote the notice.
         */
        @JsonInclude(JsonInclude.Include.NON_NULL) String authorProfileId,
        @JsonInclude(JsonInclude.Include.NON_NULL) String authorGeneration,
        boolean publicVisible,
        boolean pinned,
        String category,
        long viewCount,
        long upvotes,
        int myVote,
        LocalDateTime createdAt,
        LocalDateTime updatedAt
) {
}
