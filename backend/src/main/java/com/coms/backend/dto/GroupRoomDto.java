package com.coms.backend.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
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
                             String authorName, LocalDateTime createdAt, LocalDateTime updatedAt,
                             @JsonInclude(JsonInclude.Include.NON_NULL) String authorGeneration) {}
    @Schema(name = "GroupNoticePage", description = "pinned: all pinned notices (up to 20); notices: unpinned, newest first, continue with before=<last id>")
    public record NoticePage(List<NoticeView> pinned, List<NoticeView> notices, boolean hasMore) {}
    @Schema(name = "GroupMessageWrite")
    public record MessageWrite(@NotBlank @Size(max = 1000) String body) {}
    @Schema(name = "GroupMessagePage", description = "since=<seq> returns new messages and deletion tombstones in commit order; send `cursor` back as `since`. No cursor on a `before` page.")
    public record MessagePage(List<MessageView> messages, Long cursor, boolean hasMore) {}
    @Schema(name = "GroupMessageView", description = "A tombstone has deleted=true, no body and no author")
    public record MessageView(Long id, String authorStudentId, String authorName, String body,
                              boolean deleted, LocalDateTime createdAt,
                              @JsonInclude(JsonInclude.Include.NON_NULL) String authorGeneration) {}
}
