package com.coms.backend.service;

import com.coms.backend.domain.CommunityPost;
import com.coms.backend.domain.CommunityPostFile;
import com.coms.backend.domain.CommunityPostImage;
import com.coms.backend.domain.CommunityPostVideo;
import com.coms.backend.domain.Member;
import com.coms.backend.repository.CommunityPostFileRepository;
import com.coms.backend.repository.CommunityPostImageRepository;
import com.coms.backend.repository.CommunityPostRepository;
import com.coms.backend.repository.CommunityPostVideoRepository;
import com.coms.backend.repository.DeletedCommunityPostImageRepository;
import com.coms.backend.repository.DeletedCommunityPostMediaRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.coms.backend.security.SlidingWindowRateLimiter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Owns community post media: the cover image plus the extra image/video/file attachments — their
 * upload validation, storage, per-post and batched lookups, and the "which image represents this
 * post when shared" selection. Storage deletions honour the deletion archive so evidence stays
 * readable after a post is removed.
 */
@Service
@Transactional
class CommunityMediaService {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final long MAX_FILE_BYTES = 50L * 1024 * 1024;
    private static final int MAX_EXTRA_IMAGES_PER_POST = 5;
    private static final int MAX_VIDEOS_PER_POST = 3;
    private static final int MAX_FILES_PER_POST = 5;
    private static final Set<String> ALLOWED_FILE_TYPES = Set.of(
            "application/zip",
            "application/x-zip-compressed",
            "application/octet-stream"
    );

    private final CommunityPostRepository communityPostRepository;
    private final CommunityPostImageRepository imageRepository;
    private final CommunityPostFileRepository fileRepository;
    private final CommunityPostVideoRepository videoRepository;
    private final StorageService storageService;
    private final CommunityDeletionArchiveService deletionArchiveService;
    private final CommunityAccess access;
    private final MediaUploadValidator uploadValidator;
    private final DeletedCommunityPostImageRepository deletedImages;
    private final DeletedCommunityPostMediaRepository deletedMedia;
    private final long memberStorageMaxBytes;
    private final SlidingWindowRateLimiter uploadsByMember;

    CommunityMediaService(CommunityPostRepository communityPostRepository,
                          CommunityPostImageRepository imageRepository,
                          CommunityPostFileRepository fileRepository,
                          CommunityPostVideoRepository videoRepository,
                          StorageService storageService,
                          CommunityDeletionArchiveService deletionArchiveService,
                          CommunityAccess access,
                          MediaUploadValidator uploadValidator,
                          DeletedCommunityPostImageRepository deletedImages,
                          DeletedCommunityPostMediaRepository deletedMedia,
                          Clock clock,
                          @Value("${coms.community.member-storage-max-bytes:1073741824}") long memberStorageMaxBytes,
                          @Value("${coms.community.uploads-per-day:30}") int uploadsPerDay) {
        this.communityPostRepository = communityPostRepository;
        this.imageRepository = imageRepository;
        this.fileRepository = fileRepository;
        this.videoRepository = videoRepository;
        this.storageService = storageService;
        this.deletionArchiveService = deletionArchiveService;
        this.access = access;
        this.uploadValidator = uploadValidator;
        this.deletedImages = deletedImages;
        this.deletedMedia = deletedMedia;
        this.memberStorageMaxBytes = memberStorageMaxBytes;
        this.uploadsByMember = new SlidingWindowRateLimiter(uploadsPerDay, Duration.ofDays(1), clock);
    }

    // ---- Extra image attachments -------------------------------------------------------------

    public List<Long> addImages(String studentId, Long postId, List<MultipartFile> images) {
        if (images == null || images.isEmpty()) return List.of();
        Member member = access.requireMember(studentId);
        CommunityPost post = requirePost(postId);
        access.requireOwnerOrAdmin(post, member);
        List<CommunityPostImage> existing = imageRepository.findByPostIdOrderByPositionAsc(postId);
        long uploadCount = images.stream().filter(image -> image != null && !image.isEmpty()).count();
        if (existing.size() + uploadCount > MAX_EXTRA_IMAGES_PER_POST) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "게시글 이미지는 최대 5개까지 업로드할 수 있습니다.");
        }
        List<MultipartFile> batch = images.stream().filter(image -> image != null && !image.isEmpty()).toList();
        // Check every image before anything is counted or stored: one bad file must not burn the day's count.
        List<String> contentTypes = batch.stream().map(uploadValidator::validateImage).toList();
        requireStorageRoom(member, post, batch.stream().mapToLong(MultipartFile::getSize).sum());
        requireDailyRoom(member, batch.size());
        int startPos = existing.size();
        List<Long> createdIds = new java.util.ArrayList<>();
        for (int i = 0; i < batch.size(); i++) {
            MultipartFile image = batch.get(i);
            String contentType = contentTypes.get(i);
            try {
                String stored = storageService.storeImage(image, contentType);
                RecordFiles.deleteOnRollback(storageService, List.of(stored));
                CommunityPostImage row = new CommunityPostImage(postId, stored, image.getOriginalFilename(), contentType, startPos + i);
                row.setFileSize(image.getSize());
                CommunityPostImage saved = imageRepository.save(row);
                createdIds.add(saved.getId());
            } catch (IOException e) {
                throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "이미지 저장에 실패했습니다.");
            }
        }
        spendDailyCount(member, batch.size());
        return createdIds;
    }

    public void deleteImage(String studentId, Long postId, Long imageId) {
        Member member = access.requireMember(studentId);
        CommunityPost post = requirePost(postId);
        access.requireOwnerOrAdmin(post, member);
        CommunityPostImage img = imageRepository.findById(imageId)
                .filter(i -> i.getPostId().equals(postId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        deleteStoredFile(img.getStoredName(), Set.of());
        imageRepository.delete(img);
    }

    public Resource loadExtraImage(Long postId, Long imageId) {
        CommunityPostImage img = loadExtraImageMeta(postId, imageId);
        return storageService.load(img.getStoredName());
    }

    public CommunityPostImage loadExtraImageMeta(Long postId, Long imageId) {
        return imageRepository.findById(imageId)
                .filter(i -> i.getPostId().equals(postId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    public String getExtraImageMimeType(Long postId, Long imageId) {
        return loadExtraImageMeta(postId, imageId).getMimeType();
    }

    // ---- Video attachments -------------------------------------------------------------------

    public Long addVideo(String studentId, Long postId, MultipartFile video) {
        Member member = access.requireMember(studentId);
        CommunityPost post = requirePost(postId);
        access.requireOwnerOrAdmin(post, member);
        String contentType = uploadValidator.validateVideo(video);
        long existing = videoRepository.findByPostIdOrderByPositionAsc(postId).size();
        if (existing >= MAX_VIDEOS_PER_POST) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "게시글 영상은 최대 3개까지 업로드할 수 있습니다.");
        }
        requireUploadRoom(member, post, 1, video.getSize());
        try {
            String stored = storageService.store(video);
            CommunityPostVideo row = new CommunityPostVideo(postId, stored, video.getOriginalFilename(), contentType, (int) existing);
            row.setFileSize(video.getSize());
            CommunityPostVideo saved = videoRepository.save(row);
            return saved.getId();
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "영상 저장에 실패했습니다.");
        }
    }

    public void deleteVideo(String studentId, Long postId, Long videoId) {
        Member member = access.requireMember(studentId);
        CommunityPost post = requirePost(postId);
        access.requireOwnerOrAdmin(post, member);
        CommunityPostVideo vid = videoRepository.findById(videoId)
                .filter(v -> v.getPostId().equals(postId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        deleteStoredFile(vid.getStoredName(), Set.of());
        videoRepository.delete(vid);
    }

    public CommunityPostVideo loadVideoMeta(Long postId, Long videoId) {
        return videoRepository.findById(videoId)
                .filter(v -> v.getPostId().equals(postId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    public Resource loadVideo(Long postId, Long videoId) {
        CommunityPostVideo vid = loadVideoMeta(postId, videoId);
        return storageService.load(vid.getStoredName());
    }

    // ---- File attachments --------------------------------------------------------------------

    public Long addFile(String studentId, Long postId, MultipartFile file) {
        Member member = access.requireMember(studentId);
        CommunityPost post = requirePost(postId);
        access.requireOwnerOrAdmin(post, member);
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "첨부파일을 선택해주세요.");
        }
        String originalName = file.getOriginalFilename() == null ? "" : file.getOriginalFilename();
        String contentType = file.getContentType() == null ? "" : file.getContentType();
        if (!isAllowedArchiveFile(file, originalName, contentType)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "ZIP 압축파일만 업로드할 수 있습니다.");
        }
        if (file.getSize() > MAX_FILE_BYTES) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "첨부파일은 50MB 이하만 업로드할 수 있습니다.");
        }
        long existing = fileRepository.findByPostIdOrderByPositionAsc(postId).size();
        if (existing >= MAX_FILES_PER_POST) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "첨부파일은 최대 5개까지 업로드할 수 있습니다.");
        }
        requireUploadRoom(member, post, 1, file.getSize());
        try {
            String stored = storageService.store(file);
            CommunityPostFile row = new CommunityPostFile(postId, stored, originalName, normalizeArchiveMime(contentType), (int) existing);
            row.setFileSize(file.getSize());
            CommunityPostFile saved = fileRepository.save(row);
            return saved.getId();
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "첨부파일 저장에 실패했습니다.");
        }
    }

    public void deleteFile(String studentId, Long postId, Long fileId) {
        Member member = access.requireMember(studentId);
        CommunityPost post = requirePost(postId);
        access.requireOwnerOrAdmin(post, member);
        CommunityPostFile file = fileRepository.findById(fileId)
                .filter(candidate -> candidate.getPostId().equals(postId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        deleteStoredFile(file.getStoredName(), Set.of());
        fileRepository.delete(file);
    }

    public CommunityPostFile loadFileMeta(Long postId, Long fileId) {
        return fileRepository.findById(fileId)
                .filter(file -> file.getPostId().equals(postId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    public Resource loadFile(Long postId, Long fileId) {
        CommunityPostFile file = loadFileMeta(postId, fileId);
        return storageService.load(file.getStoredName());
    }

    // ---- Cover image on the post entity ------------------------------------------------------

    void attachImage(Member actor, CommunityPost post, MultipartFile image) {
        if (image == null || image.isEmpty()) {
            return;
        }
        String contentType = uploadValidator.validateImage(image);
        // A replaced cover is deleted, so its bytes do not count against the new one.
        requireStorageRoom(actor, post, image.getSize() - post.getImageFileSize());
        requireDailyRoom(actor, 1);
        // Store the new picture before letting go of the old one: the header check above does not
        // decode the body, so a corrupt upload fails here and must leave the current cover intact.
        String stored;
        try {
            stored = storageService.storeImage(image, contentType);
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "이미지 저장에 실패했습니다.");
        }
        RecordFiles.deleteOnRollback(storageService, List.of(stored));
        spendDailyCount(actor, 1);
        clearImage(post);
        post.setImageStoredName(stored);
        post.setImageOriginalName(image.getOriginalFilename());
        post.setImageMimeType(contentType);
        post.setImageFileSize(image.getSize());
    }

    void clearImage(CommunityPost post) {
        clearImage(post, Set.of());
    }

    void clearImage(CommunityPost post, Set<String> preservedStoredNames) {
        if (post.getImageStoredName() != null) {
            deleteStoredFile(post.getImageStoredName(), preservedStoredNames);
        }
        post.setImageStoredName(null);
        post.setImageOriginalName(null);
        post.setImageMimeType(null);
        post.setImageFileSize(0);
    }

    void clearExtraMedia(Long postId, Set<String> preservedStoredNames) {
        List<CommunityPostImage> images = imageRepository.findByPostIdOrderByPositionAsc(postId);
        images.forEach(image -> deleteStoredFile(image.getStoredName(), preservedStoredNames));
        imageRepository.deleteByPostId(postId);
        List<CommunityPostVideo> videos = videoRepository.findByPostIdOrderByPositionAsc(postId);
        videos.forEach(video -> deleteStoredFile(video.getStoredName(), preservedStoredNames));
        videoRepository.deleteByPostId(postId);
        List<CommunityPostFile> files = fileRepository.findByPostIdOrderByPositionAsc(postId);
        files.forEach(file -> deleteStoredFile(file.getStoredName(), preservedStoredNames));
        fileRepository.deleteByPostId(postId);
    }

    // ---- Per-post and batched lookups used by response assembly ------------------------------

    List<CommunityPostImage> imagesForPost(Long postId) {
        return imageRepository.findByPostIdOrderByPositionAsc(postId);
    }

    List<CommunityPostVideo> videosForPost(Long postId) {
        return videoRepository.findByPostIdOrderByPositionAsc(postId);
    }

    List<CommunityPostFile> filesForPost(Long postId) {
        return fileRepository.findByPostIdOrderByPositionAsc(postId);
    }

    Map<Long, List<CommunityPostImage>> imagesByPost(List<CommunityPost> posts) {
        List<Long> postIds = postIds(posts);
        if (postIds.isEmpty()) {
            return Map.of();
        }
        return imageRepository.findByPostIdInOrderByPositionAsc(postIds).stream()
                .collect(Collectors.groupingBy(CommunityPostImage::getPostId));
    }

    Map<Long, List<CommunityPostVideo>> videosByPost(List<CommunityPost> posts) {
        List<Long> postIds = postIds(posts);
        if (postIds.isEmpty()) {
            return Map.of();
        }
        return videoRepository.findByPostIdInOrderByPositionAsc(postIds).stream()
                .collect(Collectors.groupingBy(CommunityPostVideo::getPostId));
    }

    Map<Long, List<CommunityPostFile>> filesByPost(List<CommunityPost> posts) {
        List<Long> postIds = postIds(posts);
        if (postIds.isEmpty()) {
            return Map.of();
        }
        return fileRepository.findByPostIdInOrderByPositionAsc(postIds).stream()
                .collect(Collectors.groupingBy(CommunityPostFile::getPostId));
    }

    // ---- Share image selection ---------------------------------------------------------------

    boolean hasShareImage(CommunityPost post) {
        return firstShareImage(post).isPresent() || post.getImageStoredName() != null;
    }

    /**
     * The image that represents the post on the public share endpoints. For block content that is
     * the first image the body actually shows. Falling back to "any uploaded image" is kept only
     * for legacy bodies that never referenced their attachments: with block content it served a
     * photo the author had already removed from the post to anyone holding the share link.
     */
    Optional<CommunityPostImage> firstShareImage(CommunityPost post) {
        List<CommunityPostImage> images = imageRepository.findByPostIdOrderByPositionAsc(post.getId());
        Optional<CommunityPostImage> shown = firstContentImage(post.getContent(), images);
        if (shown.isPresent() || isBlockContent(post.getContent())) {
            return shown;
        }
        return images.stream().findFirst();
    }

    private static boolean isBlockContent(String content) {
        if (content == null || content.isBlank()) {
            return false;
        }
        try {
            return JSON.readTree(content).isArray();
        } catch (Exception notJson) {
            return false;
        }
    }

    private Optional<CommunityPostImage> firstContentImage(String content, List<CommunityPostImage> images) {
        if (content == null || content.isBlank() || images.isEmpty()) {
            return Optional.empty();
        }
        Map<Long, CommunityPostImage> imagesById = images.stream()
                .collect(Collectors.toMap(CommunityPostImage::getId, Function.identity()));
        try {
            JsonNode root = JSON.readTree(content);
            if (!root.isArray()) {
                return Optional.empty();
            }
            for (JsonNode block : root) {
                if (!"image".equals(block.path("type").asText())) {
                    continue;
                }
                Long mediaId = block.path("mediaId").canConvertToLong() ? block.path("mediaId").asLong() : null;
                if (mediaId != null && imagesById.containsKey(mediaId)) {
                    return Optional.of(imagesById.get(mediaId));
                }
            }
        } catch (Exception ignored) {
            return Optional.empty();
        }
        return Optional.empty();
    }

    // ---- Internals ---------------------------------------------------------------------------

    /**
     * The same two limits as the archive: uploads per day (one per file, all or none, 429) and the bytes a member's
     * posts may hold in total (413). Admins are exempt.
     */
    private void requireUploadRoom(Member actor, CommunityPost post, int incomingCount, long incomingBytes) {
        requireStorageRoom(actor, post, incomingBytes);
        spendDailyCount(actor, incomingCount);
    }

    private void requireStorageRoom(Member actor, CommunityPost post, long incomingBytes) {
        if (actor.getRole() == Member.Role.ADMIN) return;
        String owner = post.getAuthorStudentId();
        long used = imageRepository.sumFileSizeByAuthor(owner) + videoRepository.sumFileSizeByAuthor(owner)
                + fileRepository.sumFileSizeByAuthor(owner) + communityPostRepository.sumCoverSizeByAuthor(owner)
                // A deleted post's files stay on disk in the deletion archive until it is purged or restored.
                + deletedImages.sumFileSizeByAuthor(owner) + deletedMedia.sumFileSizeByAuthor(owner);
        // ponytail: check-then-store without a row lock, so concurrent uploads can overshoot by about one in-flight
        // upload (100MB) because the upload filter caps a caller at 2. Upgrade: a per-member row lock around sum + insert.
        if (used + incomingBytes > memberStorageMaxBytes) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE,
                    "게시글 첨부 저장 한도(회원당 " + memberStorageMaxBytes / (1024 * 1024) + "MB)를 넘습니다. 삭제한 게시글의 첨부도 보관 중에는 포함됩니다. 쓰지 않는 첨부를 지운 뒤 다시 올려주세요.");
        }
    }

    /** Looks only: a member with no room left is refused before any file is written. */
    private void requireDailyRoom(Member actor, int incomingCount) {
        if (actor.getRole() == Member.Role.ADMIN) return;
        if (!uploadsByMember.hasRoom(actor.getStudentId(), incomingCount)) throw tooManyUploads();
    }

    /** Spent only after the files are stored: a body that fails to decode must not cost the day's count. A parallel request can win the race between the look and this, then the rollback deletes the files. */
    private void spendDailyCount(Member actor, int incomingCount) {
        if (actor.getRole() == Member.Role.ADMIN) return;
        if (!uploadsByMember.tryAcquire(actor.getStudentId(), incomingCount)) throw tooManyUploads();
    }

    private static ResponseStatusException tooManyUploads() {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "오늘 올릴 수 있는 첨부 수를 넘었습니다. 내일 다시 시도해주세요.");
    }

    private CommunityPost requirePost(Long postId) {
        return communityPostRepository.findById(postId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    /** The file goes only once the transaction commits: a rollback restores the row, so it must still find its file. */
    private void deleteStoredFile(String storedName, Set<String> preservedStoredNames) {
        if (storedName == null || preservedStoredNames.contains(storedName) || deletionArchiveService.isArchivedStoredName(storedName)) {
            return;
        }
        // Asked again once committed: a post deletion that ran meanwhile may have archived this name, and the
        // archive must keep its file. A file that could not be removed is named in the log so it can be found.
        AfterCommit.run(() -> {
            if (deletionArchiveService.isArchivedStoredName(storedName)) {
                return;
            }
            try {
                storageService.delete(storedName);
            } catch (RuntimeException e) {
                throw new IllegalStateException("Stored file left on disk: " + storedName, e);
            }
        });
    }

    /**
     * Rejects anything that is not really a ZIP. The declared extension and content-type are both
     * client-supplied — {@code payload.exe.zip} with a blank content-type used to sail through —
     * so the archive signature in the actual bytes is the check that matters.
     */
    private boolean isAllowedArchiveFile(MultipartFile file, String originalName, String contentType) {
        String lowerName = originalName.toLowerCase(Locale.ROOT);
        return lowerName.endsWith(".zip")
                && (contentType == null || contentType.isBlank() || ALLOWED_FILE_TYPES.contains(contentType))
                && UploadSniffer.isZip(UploadSniffer.header(file));
    }

    private String normalizeArchiveMime(String contentType) {
        return contentType == null || contentType.isBlank() || "application/octet-stream".equals(contentType)
                ? "application/zip"
                : contentType;
    }

    private static List<Long> postIds(List<CommunityPost> posts) {
        return posts.stream().map(CommunityPost::getId).filter(Objects::nonNull).toList();
    }
}
