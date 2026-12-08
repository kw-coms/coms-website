package com.coms.backend.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.LocalDateTime;
import java.util.List;

public final class GroupRoomDto {
    private GroupRoomDto() {}
    @Schema(name = "GroupNoticeWrite")
    public record NoticeWrite(@NotBlank @Size(max = 120) String title, @NotBlank @Size(max = 5000) String body, boolean pinned) {}
    @Schema(name = "GroupNoticeView")
    public record NoticeView(Long id, String title, String body, boolean pinned, String authorStudentId,
                             String authorName, LocalDateTime createdAt, LocalDateTime updatedAt) {}
    @Schema(name = "GroupMessageWrite")
    public record MessageWrite(@NotBlank @Size(max = 1000) String body) {}
    @Schema(name = "GroupMessagePage", description = "deletedIds: messages deleted at or after the request's `since`; send `cursor` back as `since` on the next poll")
    public record MessagePage(List<MessageView> messages, List<Long> deletedIds, LocalDateTime cursor) {}
    @Schema(name = "GroupMessageView", description = "body is null when deleted is true")
    public record MessageView(Long id, String authorStudentId, String authorName, String body,
                              boolean deleted, LocalDateTime createdAt) {}
}
