package com.coms.backend.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.LocalDateTime;
import java.util.List;

public final class AlbumDtos {

    private AlbumDtos() {
    }

    public record CreateRequest(@Size(max = 120) String title, @Size(max = 500) String description, Long activityId,
                                Boolean publicAlbum, Long groupId, java.time.LocalDate eventDate) {
    }

    public record UpdateRequest(@NotBlank @Size(max = 120) String title, @Size(max = 500) String description,
                                boolean publicAlbum, java.time.LocalDate eventDate) {
    }

    public record Summary(Long id, String title, String description, Long activityId, boolean publicAlbum,
                          int photoCount, Long coverPhotoId, LocalDateTime createdAt,
                          Long groupId, String groupName, java.time.LocalDate eventDate) {
    }

    public record Photo(Long id, String uploaderName, LocalDateTime createdAt, int width, int height, boolean mine,
                        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String uploaderProfileId,
                        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String uploaderGeneration) {
    }

    /** {@code nextCursor}: pass it as {@code before} to get the next page; null when this is the last page. */
    public record Detail(Summary album, List<Photo> photos, boolean canUpload, boolean canManage, boolean canModeratePhotos, Long nextCursor) {
    }

    public record Rejected(String filename, String message) {
    }

    public record UploadResult(List<Photo> uploaded, List<Rejected> rejected) {
    }
}
