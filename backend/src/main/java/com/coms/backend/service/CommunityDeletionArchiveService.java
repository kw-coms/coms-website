package com.coms.backend.service;

import com.coms.backend.domain.CommunityPost;
import com.coms.backend.domain.CommunityComment;
import com.coms.backend.domain.CommunityPollVote;
import com.coms.backend.domain.CommunityPostBookmark;
import com.coms.backend.domain.CommunityPostFile;
import com.coms.backend.domain.CommunityPostImage;
import com.coms.backend.domain.CommunityPostVideo;
import com.coms.backend.domain.CommunityPostVote;
import com.coms.backend.domain.DeletedCommunityPostAppeal;
import com.coms.backend.domain.DeletedCommunityPost;
import com.coms.backend.domain.DeletedCommunityPostComment;
import com.coms.backend.domain.DeletedCommunityPostImage;
import com.coms.backend.domain.DeletedCommunityPostMedia;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Permission;
import com.coms.backend.dto.DeletedCommunityPostAppealRequest;
import com.coms.backend.dto.DeletedCommunityPostAppealResponse;
import com.coms.backend.dto.DeletedCommunityPostResponse;
import com.coms.backend.dto.DeletedCommunityPostRestoreResponse;
import com.coms.backend.repository.CommunityCommentRepository;
import com.coms.backend.repository.CommunityPollVoteRepository;
import com.coms.backend.repository.CommunityPostBookmarkRepository;
import com.coms.backend.repository.CommunityPostFileRepository;
import com.coms.backend.repository.CommunityPostImageRepository;
import com.coms.backend.repository.CommunityPostRepository;
import com.coms.backend.repository.CommunityPostVideoRepository;
import com.coms.backend.repository.CommunityPostVoteRepository;
import com.coms.backend.repository.DeletedCommunityPostCommentRepository;
import com.coms.backend.repository.DeletedCommunityPostAppealRepository;
import com.coms.backend.repository.DeletedCommunityPostImageRepository;
import com.coms.backend.repository.DeletedCommunityPostMediaRepository;
import com.coms.backend.repository.DeletedCommunityPostRepository;
import com.coms.backend.repository.MemberRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.core.io.Resource;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Service
public class CommunityDeletionArchiveService {
    private static final int DEFAULT_RECENT_LIMIT = 300;
    private static final int MAX_RECENT_LIMIT = 1000;
    private static final ObjectMapper JSON = new ObjectMapper();

    private final DeletedCommunityPostRepository repository;
    private final DeletedCommunityPostImageRepository deletedImageRepository;
    private final DeletedCommunityPostMediaRepository deletedMediaRepository;
    private final DeletedCommunityPostCommentRepository deletedCommentRepository;
    private final DeletedCommunityPostAppealRepository deletedAppealRepository;
    private final CommunityPostRepository communityPostRepository;
    private final CommunityPostImageRepository imageRepository;
    private final CommunityPostVideoRepository videoRepository;
    private final CommunityPostFileRepository fileRepository;
    private final CommunityCommentRepository commentRepository;
    private final CommunityPostVoteRepository voteRepository;
    private final CommunityPostBookmarkRepository bookmarkRepository;
    private final CommunityPollVoteRepository pollVoteRepository;
    private final MemberRepository memberRepository;
    private final StorageService storageService;
    private final AuditLogService auditLogService;
    private final NotificationService notificationService;
    private final PermissionService permissionService;
    private final AnonymousIdentityService anonymousIdentity;

    public CommunityDeletionArchiveService(DeletedCommunityPostRepository repository,
                                           DeletedCommunityPostImageRepository deletedImageRepository,
                                           DeletedCommunityPostMediaRepository deletedMediaRepository,
                                           DeletedCommunityPostCommentRepository deletedCommentRepository,
                                           DeletedCommunityPostAppealRepository deletedAppealRepository,
                                           CommunityPostRepository communityPostRepository,
                                           CommunityPostImageRepository imageRepository,
                                           CommunityPostVideoRepository videoRepository,
                                           CommunityPostFileRepository fileRepository,
                                           CommunityCommentRepository commentRepository,
                                           CommunityPostVoteRepository voteRepository,
                                           CommunityPostBookmarkRepository bookmarkRepository,
                                           CommunityPollVoteRepository pollVoteRepository,
                                           MemberRepository memberRepository,
                                           StorageService storageService,
                                           AuditLogService auditLogService,
                                           NotificationService notificationService,
                                           PermissionService permissionService,
                                           AnonymousIdentityService anonymousIdentity) {
        this.repository = repository;
        this.deletedImageRepository = deletedImageRepository;
        this.deletedMediaRepository = deletedMediaRepository;
        this.deletedCommentRepository = deletedCommentRepository;
        this.deletedAppealRepository = deletedAppealRepository;
        this.communityPostRepository = communityPostRepository;
        this.imageRepository = imageRepository;
        this.videoRepository = videoRepository;
        this.fileRepository = fileRepository;
        this.commentRepository = commentRepository;
        this.voteRepository = voteRepository;
        this.bookmarkRepository = bookmarkRepository;
        this.pollVoteRepository = pollVoteRepository;
        this.memberRepository = memberRepository;
        this.storageService = storageService;
        this.auditLogService = auditLogService;
        this.notificationService = notificationService;
        this.permissionService = permissionService;
        this.anonymousIdentity = anonymousIdentity;
    }

    public DeletedCommunityPost record(CommunityPost post, Member deletedBy, String reason) {
        DeletedCommunityPost snapshot = new DeletedCommunityPost();
        snapshot.setOriginalPostId(post.getId());
        snapshot.setTitle(post.getTitle());
        snapshot.setContent(post.getContent());
        snapshot.setAuthorStudentId(post.getAuthorStudentId());
        snapshot.setAuthorName(post.getAuthorName());
        snapshot.setCategory(post.getCategory().name());
        snapshot.setViewCount(post.getViewCount());
        snapshot.setOriginalCreatedAt(post.getCreatedAt());
        snapshot.setOriginalUpdatedAt(post.getUpdatedAt());
        snapshot.setDeletedByStudentId(deletedBy.getStudentId());
        snapshot.setDeletedByName(deletedBy.getName());
        snapshot.setDeletedByRole(deletedBy.getRole().name());
        snapshot.setDeletionReason(reason);
        // Taken now because the caller deletes the votes, bookmarks and poll answers next.
        snapshot.setRestoreState(CommunityRestoreState.capture(
                post,
                voteRepository.findByPostIdIn(List.of(post.getId())),
                bookmarkRepository.findByPostId(post.getId()),
                pollVoteRepository.findByPostIdIn(List.of(post.getId()))
        ).toJson());
        DeletedCommunityPost saved = repository.save(snapshot);
        recordImages(saved, post);
        recordMedia(saved, post);
        recordComments(saved, post);
        return saved;
    }

    @Transactional(readOnly = true)
    public List<DeletedCommunityPostResponse> recent() {
        return recent(DEFAULT_RECENT_LIMIT);
    }

    @Transactional(readOnly = true)
    public List<DeletedCommunityPostResponse> recent(int limit) {
        return toResponses(repository.findAllByOrderByDeletedAtDesc(PageRequest.of(0, boundedLimit(limit))),
                "/api/admin/community/deleted-posts", false);
    }

    @Transactional(readOnly = true)
    public DeletedCommunityPostResponse detail(Long deletedPostId) {
        DeletedCommunityPost snapshot = repository.findById(deletedPostId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        return toResponse(snapshot, "/api/admin/community/deleted-posts",
                latestAppeals(List.of(snapshot.getId())).get(snapshot.getId()), false);
    }

    @Transactional(readOnly = true)
    public List<DeletedCommunityPostResponse> mine(String studentId) {
        return toResponses(repository.findByAuthorStudentIdOrderByDeletedAtDesc(studentId),
                "/api/community/posts/deleted", true);
    }

    @Transactional
    public DeletedCommunityPostAppealResponse requestRestore(Long deletedPostId,
                                                             String requesterStudentId,
                                                             DeletedCommunityPostAppealRequest request) {
        Member requester = memberRepository.findByStudentId(requesterStudentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        DeletedCommunityPost snapshot = repository.findById(deletedPostId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (!snapshot.getAuthorStudentId().equals(requester.getStudentId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        if (snapshot.getRestoredPostId() != null || snapshot.getRestoredAt() != null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이미 복원된 게시글입니다.");
        }
        String message = normalizeAppealMessage(request == null ? null : request.message());
        if (deletedAppealRepository.existsByDeletedPostIdAndRequesterStudentIdAndStatus(
                snapshot.getId(), requester.getStudentId(), DeletedCommunityPostAppeal.Status.OPEN)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이미 열린 복원 요청이 있습니다.");
        }
        DeletedCommunityPostAppeal appeal = new DeletedCommunityPostAppeal();
        appeal.setDeletedPostId(snapshot.getId());
        appeal.setRequesterStudentId(requester.getStudentId());
        appeal.setRequesterName(requester.getName());
        appeal.setMessage(message);
        DeletedCommunityPostAppeal saved = deletedAppealRepository.save(appeal);
        auditLogService.record(requester.getStudentId(), "COMMUNITY_POST_RESTORE_REQUEST", "DELETED_COMMUNITY_POST",
                String.valueOf(snapshot.getId()),
                String.join("\n",
                        "originalPostId=" + snapshot.getOriginalPostId(),
                        "title=" + snapshot.getTitle(),
                        "deletedBy=" + snapshot.getDeletedByName() + "(" + snapshot.getDeletedByStudentId() + ")",
                        "message=" + message
                ),
                null);
        return toAppealResponse(saved);
    }

    @Transactional(readOnly = true)
    public Set<String> archivedStoredNames(Long deletedPostId) {
        Set<String> names = deletedImageRepository.findByDeletedPostIdOrderByPositionAsc(deletedPostId).stream()
                .map(DeletedCommunityPostImage::getStoredName)
                .collect(java.util.stream.Collectors.toCollection(LinkedHashSet::new));
        deletedMediaRepository.findByDeletedPostIdOrderByPositionAsc(deletedPostId).stream()
                .map(DeletedCommunityPostMedia::getStoredName)
                .forEach(names::add);
        return names;
    }

    @Transactional(readOnly = true)
    public boolean isArchivedStoredName(String storedName) {
        return storedName != null && !storedName.isBlank()
                && (deletedImageRepository.existsByStoredName(storedName)
                || deletedMediaRepository.existsByStoredName(storedName));
    }

    @Transactional(readOnly = true)
    @PreAuthorize("@perm.has(authentication,'COMMUNITY_MODERATE')")
    public DeletedCommunityPostImage loadImageMeta(Long deletedPostId, Long imageId) {
        return deletedImageRepository.findById(imageId)
                .filter(image -> image.getDeletedPostId().equals(deletedPostId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @Transactional(readOnly = true)
    public DeletedCommunityPostImage loadOwnImageMeta(Long deletedPostId, Long imageId, String studentId) {
        requireAuthor(deletedPostId, studentId);
        return loadImageMeta(deletedPostId, imageId);
    }

    @Transactional(readOnly = true)
    public Resource loadOwnImage(Long deletedPostId, Long imageId, String studentId) {
        loadOwnImageMeta(deletedPostId, imageId, studentId);
        return loadImage(deletedPostId, imageId);
    }

    @Transactional(readOnly = true)
    @PreAuthorize("@perm.has(authentication,'COMMUNITY_MODERATE')")
    public Resource loadImage(Long deletedPostId, Long imageId) {
        DeletedCommunityPostImage image = loadImageMeta(deletedPostId, imageId);
        return storageService.load(image.getStoredName());
    }

    @Transactional(readOnly = true)
    @PreAuthorize("@perm.has(authentication,'COMMUNITY_MODERATE')")
    public DeletedCommunityPostMedia loadMediaMeta(Long deletedPostId, Long mediaId) {
        return deletedMediaRepository.findById(mediaId)
                .filter(media -> media.getDeletedPostId().equals(deletedPostId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @Transactional(readOnly = true)
    public DeletedCommunityPostMedia loadOwnMediaMeta(Long deletedPostId, Long mediaId, String studentId) {
        requireAuthor(deletedPostId, studentId);
        return loadMediaMeta(deletedPostId, mediaId);
    }

    @Transactional(readOnly = true)
    public Resource loadOwnMedia(Long deletedPostId, Long mediaId, String studentId) {
        loadOwnMediaMeta(deletedPostId, mediaId, studentId);
        return loadMedia(deletedPostId, mediaId);
    }

    @Transactional(readOnly = true)
    @PreAuthorize("@perm.has(authentication,'COMMUNITY_MODERATE')")
    public Resource loadMedia(Long deletedPostId, Long mediaId) {
        DeletedCommunityPostMedia media = loadMediaMeta(deletedPostId, mediaId);
        return storageService.load(media.getStoredName());
    }

    @Transactional
    public DeletedCommunityPostRestoreResponse restore(Long deletedPostId, String adminStudentId) {
        Member admin = memberRepository.findByStudentId(adminStudentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        if (!permissionService.has(admin, Permission.COMMUNITY_MODERATE)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        DeletedCommunityPost snapshot = repository.findByIdForUpdate(deletedPostId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (snapshot.getRestoredAt() != null || snapshot.getRestoredPostId() != null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이미 복원된 게시글입니다.");
        }
        CommunityRestoreState state = CommunityRestoreState.parse(snapshot.getRestoreState());

        List<DeletedCommunityPostImage> archivedImages = deletedImageRepository.findByDeletedPostIdOrderByPositionAsc(snapshot.getId());
        List<DeletedCommunityPostMedia> archivedMedia = deletedMediaRepository.findByDeletedPostIdOrderByPositionAsc(snapshot.getId());
        List<DeletedCommunityPostComment> archivedComments = deletedCommentRepository.findByDeletedPostIdOrderByDepthAscCreatedAtAsc(snapshot.getId());
        CommunityPost restored = new CommunityPost();
        restored.setTitle(snapshot.getTitle());
        restored.setContent(snapshot.getContent());
        restored.setAuthorStudentId(snapshot.getAuthorStudentId());
        restored.setAuthorName(snapshot.getAuthorName());
        restored.setCategory(parseCategory(snapshot.getCategory()));
        restored.setViewCount(snapshot.getViewCount());
        restored.setCreatedAt(snapshot.getOriginalCreatedAt());
        restored.setUpdatedAt(snapshot.getOriginalUpdatedAt());
        restored.setEdited(!snapshot.getOriginalCreatedAt().equals(snapshot.getOriginalUpdatedAt()));
        if (state != null) {
            // Without these an anonymous post came back under a different nickname and tag, so
            // its author no longer matched their own earlier comments in the thread.
            restored.setAnonymousName(state.anonymousName());
            restored.setIpAddress(state.ipAddress());
            restored.setAuthorNameOverridden(state.authorNameOverridden());
            if (state.pinned()) {
                restored.restorePinned(state.pinnedAt() == null ? LocalDateTime.now() : state.pinnedAt());
            }
        }
        archivedImages.stream()
                .filter(image -> DeletedCommunityPostImage.KIND_COVER.equals(image.getKind()))
                .findFirst()
                .ifPresent(image -> {
                    restored.setImageStoredName(image.getStoredName());
                    restored.setImageOriginalName(image.getOriginalName());
                    restored.setImageMimeType(image.getMimeType());
                    restored.setImageFileSize(image.getFileSize());
                });
        CommunityPost savedPost = communityPostRepository.save(restored);

        Map<Long, Long> imageIdMap = new HashMap<>();
        for (DeletedCommunityPostImage archivedImage : archivedImages) {
            if (!DeletedCommunityPostImage.KIND_INLINE.equals(archivedImage.getKind())) {
                continue;
            }
            CommunityPostImage restoredImage = new CommunityPostImage(
                    savedPost.getId(),
                    archivedImage.getStoredName(),
                    archivedImage.getOriginalName(),
                    archivedImage.getMimeType(),
                    archivedImage.getPosition()
            );
            restoredImage.setFileSize(archivedImage.getFileSize());
            CommunityPostImage savedImage = imageRepository.save(restoredImage);
            if (archivedImage.getOriginalImageId() != null) {
                imageIdMap.put(archivedImage.getOriginalImageId(), savedImage.getId());
            }
        }
        Map<Long, Long> videoIdMap = new HashMap<>();
        Map<Long, Long> fileIdMap = new HashMap<>();
        for (DeletedCommunityPostMedia archived : archivedMedia) {
            if (DeletedCommunityPostMedia.KIND_VIDEO.equals(archived.getKind())) {
                CommunityPostVideo restoredVideo = new CommunityPostVideo(
                        savedPost.getId(),
                        archived.getStoredName(),
                        archived.getOriginalName(),
                        archived.getMimeType(),
                        archived.getPosition()
                );
                restoredVideo.setFileSize(archived.getFileSize());
                CommunityPostVideo savedVideo = videoRepository.save(restoredVideo);
                videoIdMap.put(archived.getOriginalMediaId(), savedVideo.getId());
            } else if (DeletedCommunityPostMedia.KIND_FILE.equals(archived.getKind())) {
                CommunityPostFile restoredFile = new CommunityPostFile(
                        savedPost.getId(),
                        archived.getStoredName(),
                        archived.getOriginalName(),
                        archived.getMimeType(),
                        archived.getPosition()
                );
                restoredFile.setFileSize(archived.getFileSize());
                CommunityPostFile savedFile = fileRepository.save(restoredFile);
                fileIdMap.put(archived.getOriginalMediaId(), savedFile.getId());
            }
        }
        if (!imageIdMap.isEmpty() || !videoIdMap.isEmpty() || !fileIdMap.isEmpty()) {
            savedPost.setContent(rewriteMediaIds(snapshot.getContent(), imageIdMap, videoIdMap, fileIdMap));
            savedPost = communityPostRepository.save(savedPost);
        }
        restoreComments(savedPost.getId(), archivedComments);
        if (state != null) {
            restoreInteractions(savedPost, state);
        }

        snapshot.setRestoredPostId(savedPost.getId());
        snapshot.setRestoredByStudentId(admin.getStudentId());
        snapshot.setRestoredByName(admin.getName());
        snapshot.setRestoredAt(LocalDateTime.now());
        repository.save(snapshot);
        // Restoring the post is the answer to whoever asked for it. Nothing ever closed an appeal,
        // so each one stayed "open" for good — shown as a pending request on a post that was
        // already back on the board.
        List<DeletedCommunityPostAppeal> openAppeals = deletedAppealRepository.findByDeletedPostIdAndStatus(
                snapshot.getId(), DeletedCommunityPostAppeal.Status.OPEN);
        for (DeletedCommunityPostAppeal appeal : openAppeals) {
            appeal.setStatus(DeletedCommunityPostAppeal.Status.RESOLVED);
            appeal.setResolvedAt(snapshot.getRestoredAt());
            appeal.setResolvedByStudentId(admin.getStudentId());
            appeal.setResolutionNote("게시글 복원");
        }
        deletedAppealRepository.saveAll(openAppeals);
        auditLogService.record(admin.getStudentId(), "COMMUNITY_POST_RESTORE", "COMMUNITY_POST", String.valueOf(savedPost.getId()),
                String.join("\n",
                        "deletedSnapshotId=" + snapshot.getId(),
                        "originalPostId=" + snapshot.getOriginalPostId(),
                        "title=" + snapshot.getTitle(),
                        "author=" + snapshot.getAuthorName() + "(" + snapshot.getAuthorStudentId() + ")"
                ),
                null);
        notificationService.notifyPostRestored(savedPost, admin.getStudentId(), admin.getName());
        return new DeletedCommunityPostRestoreResponse(savedPost.getId());
    }

    private int boundedLimit(int limit) {
        if (limit < 1) {
            return 1;
        }
        return Math.min(limit, MAX_RECENT_LIMIT);
    }

    private void recordImages(DeletedCommunityPost snapshot, CommunityPost post) {
        int position = 0;
        if (post.getImageStoredName() != null) {
            DeletedCommunityPostImage cover = new DeletedCommunityPostImage(
                    snapshot.getId(),
                    null,
                    DeletedCommunityPostImage.KIND_COVER,
                    post.getImageStoredName(),
                    post.getImageOriginalName(),
                    post.getImageMimeType(),
                    position++
            );
            cover.setFileSize(post.getImageFileSize());
            deletedImageRepository.save(cover);
        }
        List<CommunityPostImage> images = imageRepository.findByPostIdOrderByPositionAsc(post.getId());
        for (CommunityPostImage image : images) {
            DeletedCommunityPostImage archived = new DeletedCommunityPostImage(
                    snapshot.getId(),
                    image.getId(),
                    DeletedCommunityPostImage.KIND_INLINE,
                    image.getStoredName(),
                    image.getOriginalName(),
                    image.getMimeType(),
                    position++
            );
            archived.setFileSize(image.getFileSize());
            deletedImageRepository.save(archived);
        }
    }

    private void recordMedia(DeletedCommunityPost snapshot, CommunityPost post) {
        List<CommunityPostVideo> videos = videoRepository.findByPostIdOrderByPositionAsc(post.getId());
        for (CommunityPostVideo video : videos) {
            DeletedCommunityPostMedia archived = new DeletedCommunityPostMedia(
                    snapshot.getId(),
                    video.getId(),
                    DeletedCommunityPostMedia.KIND_VIDEO,
                    video.getStoredName(),
                    video.getOriginalName(),
                    video.getMimeType(),
                    video.getPosition()
            );
            archived.setFileSize(video.getFileSize());
            deletedMediaRepository.save(archived);
        }
        List<CommunityPostFile> files = fileRepository.findByPostIdOrderByPositionAsc(post.getId());
        for (CommunityPostFile file : files) {
            DeletedCommunityPostMedia archived = new DeletedCommunityPostMedia(
                    snapshot.getId(),
                    file.getId(),
                    DeletedCommunityPostMedia.KIND_FILE,
                    file.getStoredName(),
                    file.getOriginalName(),
                    file.getMimeType(),
                    file.getPosition()
            );
            archived.setFileSize(file.getFileSize());
            deletedMediaRepository.save(archived);
        }
    }

    private void recordComments(DeletedCommunityPost snapshot, CommunityPost post) {
        for (CommunityComment comment : commentRepository.findByPostIdOrderByCreatedAtAsc(post.getId())) {
            deletedCommentRepository.save(new DeletedCommunityPostComment(
                    snapshot.getId(),
                    comment.getId(),
                    comment.getParentCommentId(),
                    comment.getStudentId(),
                    comment.getAuthorName(),
                    comment.getAnonymousName(),
                    comment.getIpAddress(),
                    comment.getContent(),
                    comment.getDepth(),
                    comment.getCreatedAt(),
                    comment.getUpdatedAt(),
                    comment.isEdited()
            ));
        }
    }

    /**
     * @param authorView the post author's own "내 삭제 기록" rather than the moderators' archive.
     *                   The author sees what the live post showed them and nothing more: comment
     *                   authors' 학번 are never included, and on an anonymous post the comments
     *                   keep their anonymous display names. Returning the stored real identities
     *                   here let anyone unmask every commenter by deleting their own anonymous post.
     */
    private List<DeletedCommunityPostResponse> toResponses(List<DeletedCommunityPost> snapshots, String mediaBasePath,
                                                           boolean authorView) {
        List<Long> snapshotIds = snapshots.stream().map(DeletedCommunityPost::getId).toList();
        Map<Long, DeletedCommunityPostAppeal> latestAppeals = latestAppeals(snapshotIds);
        Map<Long, List<DeletedCommunityPostImage>> imagesBySnapshot = deletedImageRepository
                .findByDeletedPostIdInOrderByPositionAsc(snapshotIds).stream()
                .collect(java.util.stream.Collectors.groupingBy(DeletedCommunityPostImage::getDeletedPostId));
        Map<Long, List<DeletedCommunityPostMedia>> mediaBySnapshot = deletedMediaRepository
                .findByDeletedPostIdInOrderByPositionAsc(snapshotIds).stream()
                .collect(java.util.stream.Collectors.groupingBy(DeletedCommunityPostMedia::getDeletedPostId));
        Map<Long, List<DeletedCommunityPostComment>> commentsBySnapshot = deletedCommentRepository
                .findByDeletedPostIdInOrderByDepthAscCreatedAtAsc(snapshotIds).stream()
                .collect(java.util.stream.Collectors.groupingBy(DeletedCommunityPostComment::getDeletedPostId));
        return snapshots.stream()
                .map(snapshot -> toResponse(snapshot, mediaBasePath, latestAppeals.get(snapshot.getId()),
                        imagesBySnapshot.getOrDefault(snapshot.getId(), List.of()),
                        mediaBySnapshot.getOrDefault(snapshot.getId(), List.of()),
                        commentsBySnapshot.getOrDefault(snapshot.getId(), List.of()),
                        authorView))
                .toList();
    }

    private DeletedCommunityPostResponse toResponse(DeletedCommunityPost snapshot,
                                                    String mediaBasePath,
                                                    DeletedCommunityPostAppeal latestAppeal,
                                                    boolean authorView) {
        return toResponse(snapshot, mediaBasePath, latestAppeal, null, null, null, authorView);
    }

    /**
     * {@code images}/{@code media}/{@code comments} are batch-prefetched by snapshot ID for list
     * responses (see {@link #toResponses}); when {@code null} (the single-snapshot {@link #detail}
     * path) each falls back to a per-snapshot repository query. {@code media} backs both the video
     * and file sections, fetched once instead of twice.
     */
    private DeletedCommunityPostResponse toResponse(DeletedCommunityPost snapshot,
                                                    String mediaBasePath,
                                                    DeletedCommunityPostAppeal latestAppeal,
                                                    List<DeletedCommunityPostImage> images,
                                                    List<DeletedCommunityPostMedia> media,
                                                    List<DeletedCommunityPostComment> comments,
                                                    boolean authorView) {
        boolean maskCommentAuthors = authorView
                && CommunityPost.Category.ANONYMOUS.name().equals(snapshot.getCategory());
        List<DeletedCommunityPostImage> resolvedImages = images != null
                ? images
                : deletedImageRepository.findByDeletedPostIdOrderByPositionAsc(snapshot.getId());
        List<DeletedCommunityPostMedia> resolvedMedia = media != null
                ? media
                : deletedMediaRepository.findByDeletedPostIdOrderByPositionAsc(snapshot.getId());
        List<DeletedCommunityPostComment> resolvedComments = comments != null
                ? comments
                : deletedCommentRepository.findByDeletedPostIdOrderByDepthAscCreatedAtAsc(snapshot.getId());

        List<DeletedCommunityPostResponse.ImageInfo> imageInfos = resolvedImages.stream()
                .map(image -> new DeletedCommunityPostResponse.ImageInfo(
                        image.getId(),
                        image.getOriginalImageId(),
                        image.getKind(),
                        mediaBasePath + "/" + snapshot.getId() + "/images/" + image.getId(),
                        image.getOriginalName()
                ))
                .toList();
        List<DeletedCommunityPostResponse.MediaInfo> videoInfos = resolvedMedia.stream()
                .filter(m -> DeletedCommunityPostMedia.KIND_VIDEO.equals(m.getKind()))
                .map(m -> new DeletedCommunityPostResponse.MediaInfo(
                        m.getId(),
                        m.getOriginalMediaId(),
                        m.getKind(),
                        mediaBasePath + "/" + snapshot.getId() + "/media/" + m.getId(),
                        m.getOriginalName()
                ))
                .toList();
        List<DeletedCommunityPostResponse.MediaInfo> fileInfos = resolvedMedia.stream()
                .filter(m -> DeletedCommunityPostMedia.KIND_FILE.equals(m.getKind()))
                .map(m -> new DeletedCommunityPostResponse.MediaInfo(
                        m.getId(),
                        m.getOriginalMediaId(),
                        m.getKind(),
                        mediaBasePath + "/" + snapshot.getId() + "/media/" + m.getId(),
                        m.getOriginalName()
                ))
                .toList();
        List<DeletedCommunityPostResponse.CommentInfo> commentInfos = resolvedComments.stream()
                .map(comment -> new DeletedCommunityPostResponse.CommentInfo(
                        comment.getOriginalCommentId(),
                        comment.getOriginalParentCommentId(),
                        authorView ? null : comment.getStudentId(),
                        maskCommentAuthors
                                ? anonymousIdentity.anonymousDisplayName(comment.getAnonymousName(), comment.getIpAddress())
                                : comment.getAuthorName(),
                        comment.getAnonymousName(),
                        comment.getDepth(),
                        comment.getContent(),
                        comment.getCreatedAt(),
                        comment.isEdited()
                ))
                .toList();
        return new DeletedCommunityPostResponse(
                snapshot.getId(),
                snapshot.getOriginalPostId(),
                snapshot.getTitle(),
                snapshot.getContent(),
                snapshot.getAuthorStudentId(),
                snapshot.getAuthorName(),
                snapshot.getCategory(),
                snapshot.getViewCount(),
                snapshot.getOriginalCreatedAt(),
                snapshot.getOriginalUpdatedAt(),
                // The author sees who handled the post by name and role; staff ids stay on the admin view.
                authorView ? null : snapshot.getDeletedByStudentId(),
                snapshot.getDeletedByName(),
                snapshot.getDeletedByRole(),
                snapshot.getDeletionReason(),
                snapshot.getDeletedAt(),
                imageInfos,
                videoInfos,
                fileInfos,
                resolvedComments.size(),
                commentInfos,
                snapshot.getRestoredPostId(),
                authorView ? null : snapshot.getRestoredByStudentId(),
                snapshot.getRestoredByName(),
                snapshot.getRestoredAt(),
                latestAppeal == null ? null : latestAppeal.getStatus().name(),
                latestAppeal == null ? null : latestAppeal.getRequesterStudentId(),
                latestAppeal == null ? null : latestAppeal.getRequesterName(),
                latestAppeal == null ? null : latestAppeal.getMessage(),
                latestAppeal == null ? null : latestAppeal.getCreatedAt(),
                latestAppeal == null ? null : latestAppeal.getResolutionNote(),
                latestAppeal == null ? null : latestAppeal.getResolvedAt()
        );
    }

    private Map<Long, DeletedCommunityPostAppeal> latestAppeals(Collection<Long> deletedPostIds) {
        if (deletedPostIds == null || deletedPostIds.isEmpty()) {
            return Map.of();
        }
        Map<Long, DeletedCommunityPostAppeal> latest = new HashMap<>();
        for (DeletedCommunityPostAppeal appeal : deletedAppealRepository.findByDeletedPostIdInOrderByCreatedAtDesc(deletedPostIds)) {
            latest.putIfAbsent(appeal.getDeletedPostId(), appeal);
        }
        return latest;
    }

    private DeletedCommunityPost requireAuthor(Long deletedPostId, String studentId) {
        DeletedCommunityPost snapshot = repository.findById(deletedPostId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (!snapshot.getAuthorStudentId().equals(studentId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        return snapshot;
    }

    private String normalizeAppealMessage(String value) {
        String normalized = value == null ? "" : value.trim().replaceAll("\\s+", " ");
        if (normalized.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "복원 요청 사유를 입력해주세요.");
        }
        if (normalized.length() > 500) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "복원 요청 사유는 500자 이하로 입력해주세요.");
        }
        return normalized;
    }

    private DeletedCommunityPostAppealResponse toAppealResponse(DeletedCommunityPostAppeal appeal) {
        return new DeletedCommunityPostAppealResponse(
                appeal.getId(),
                appeal.getDeletedPostId(),
                appeal.getRequesterStudentId(),
                appeal.getRequesterName(),
                appeal.getMessage(),
                appeal.getStatus().name(),
                appeal.getCreatedAt(),
                appeal.getResolvedAt(),
                appeal.getResolutionNote()
        );
    }

    private CommunityPost.Category parseCategory(String category) {
        if (category == null || category.isBlank()) {
            return CommunityPost.Category.GENERAL;
        }
        try {
            return CommunityPost.Category.valueOf(category);
        } catch (IllegalArgumentException ignored) {
            return CommunityPost.Category.GENERAL;
        }
    }

    private void restoreComments(Long restoredPostId, List<DeletedCommunityPostComment> archivedComments) {
        Map<Long, Long> restoredCommentIds = new HashMap<>();
        for (DeletedCommunityPostComment archived : archivedComments) {
            Long parentCommentId = archived.getOriginalParentCommentId() == null
                    ? null
                    : restoredCommentIds.get(archived.getOriginalParentCommentId());
            CommunityComment restored = new CommunityComment(
                    restoredPostId,
                    archived.getStudentId(),
                    archived.getAuthorName(),
                    archived.getContent(),
                    parentCommentId,
                    archived.getDepth()
            );
            restored.setAnonymousName(archived.getAnonymousName());
            restored.setIpAddress(archived.getIpAddress());
            restored.setCreatedAt(archived.getCreatedAt());
            restored.setUpdatedAt(archived.getUpdatedAt());
            restored.setEdited(archived.isEdited());
            CommunityComment saved = commentRepository.save(restored);
            restoredCommentIds.put(archived.getOriginalCommentId(), saved.getId());
        }
    }

    /**
     * Puts back the votes, bookmarks and poll answers the post had when it was deleted. A member
     * who has left since is skipped, and so is anything recorded before the current holder of a
     * 학번 joined: the 학번 belonged to someone else then, and a new member must not inherit it
     * (the same rule member removal follows for live data).
     */
    private void restoreInteractions(CommunityPost post, CommunityRestoreState state) {
        Set<String> studentIds = new LinkedHashSet<>();
        state.votes().forEach(vote -> studentIds.add(vote.studentId()));
        state.bookmarks().forEach(bookmark -> studentIds.add(bookmark.studentId()));
        state.pollVotes().forEach(vote -> studentIds.add(vote.studentId()));
        if (studentIds.isEmpty()) {
            return;
        }
        Map<String, LocalDateTime> joinedAt = new HashMap<>();
        for (Member member : memberRepository.findByStudentIdIn(studentIds)) {
            joinedAt.put(member.getStudentId(), member.getCreatedAt());
        }

        Set<String> voters = new HashSet<>();
        for (CommunityRestoreState.Vote archived : state.votes()) {
            if (Math.abs(archived.value()) != 1
                    || !sameMemberAsThen(joinedAt, archived.studentId(), archived.createdAt())
                    || !voters.add(archived.studentId())) {
                continue;
            }
            CommunityPostVote vote = new CommunityPostVote();
            vote.setPost(post);
            vote.setStudentId(archived.studentId());
            vote.setValue(archived.value());
            if (archived.createdAt() != null) {
                vote.setCreatedAt(archived.createdAt());
            }
            if (archived.updatedAt() != null) {
                vote.setUpdatedAt(archived.updatedAt());
            }
            voteRepository.save(vote);
        }

        Set<String> bookmarkers = new HashSet<>();
        for (CommunityRestoreState.Bookmark archived : state.bookmarks()) {
            if (!sameMemberAsThen(joinedAt, archived.studentId(), archived.createdAt())
                    || !bookmarkers.add(archived.studentId())) {
                continue;
            }
            CommunityPostBookmark bookmark = new CommunityPostBookmark();
            bookmark.setPost(post);
            bookmark.setStudentId(archived.studentId());
            if (archived.createdAt() != null) {
                bookmark.setCreatedAt(archived.createdAt());
            }
            bookmarkRepository.save(bookmark);
        }

        Map<String, Integer> optionCounts = pollOptionCounts(post.getContent());
        Set<String> pollAnswers = new HashSet<>();
        for (CommunityRestoreState.PollVote archived : state.pollVotes()) {
            Integer options = optionCounts.get(archived.pollId());
            if (options == null || archived.optionIndex() < 0 || archived.optionIndex() >= options
                    || !sameMemberAsThen(joinedAt, archived.studentId(), archived.createdAt())
                    || !pollAnswers.add(archived.pollId() + '\n' + archived.studentId())) {
                continue;
            }
            CommunityPollVote vote = new CommunityPollVote();
            vote.setPostId(post.getId());
            vote.setPollId(archived.pollId());
            vote.setStudentId(archived.studentId());
            vote.setOptionIndex(archived.optionIndex());
            if (archived.createdAt() != null) {
                vote.setCreatedAt(archived.createdAt());
            }
            if (archived.updatedAt() != null) {
                vote.setUpdatedAt(archived.updatedAt());
            }
            pollVoteRepository.save(vote);
        }
    }

    private static boolean sameMemberAsThen(Map<String, LocalDateTime> joinedAt, String studentId, LocalDateTime recordedAt) {
        LocalDateTime joined = joinedAt.get(studentId);
        if (joined == null) {
            return false;
        }
        return recordedAt == null || !recordedAt.isBefore(joined);
    }

    /** pollId -> number of options, for every poll block in a post body. */
    private Map<String, Integer> pollOptionCounts(String content) {
        Map<String, Integer> counts = new HashMap<>();
        try {
            JsonNode root = JSON.readTree(content);
            if (root.isArray()) {
                for (JsonNode block : root) {
                    String pollId = block.path("pollId").asText("");
                    if ("poll".equals(block.path("type").asText()) && !pollId.isBlank() && block.path("options").isArray()) {
                        counts.put(pollId, block.path("options").size());
                    }
                }
            }
        } catch (Exception ignored) {
            // A body that is not a block array has no polls.
        }
        return counts;
    }

    private String rewriteMediaIds(String content,
                                   Map<Long, Long> imageIdMap,
                                   Map<Long, Long> videoIdMap,
                                   Map<Long, Long> fileIdMap) {
        try {
            JsonNode root = JSON.readTree(content);
            if (!root.isArray()) {
                return content;
            }
            ArrayNode next = JSON.createArrayNode();
            for (JsonNode block : root) {
                if (block.isObject()) {
                    String type = block.path("type").asText();
                    String idField = "file".equals(type) ? "fileId" : "mediaId";
                    Map<Long, Long> idMap = switch (type) {
                        case "image" -> imageIdMap;
                        case "video" -> videoIdMap;
                        case "file" -> fileIdMap;
                        default -> Map.of();
                    };
                    if (!idMap.isEmpty() && block.path(idField).canConvertToLong()) {
                        Long nextId = idMap.get(block.path(idField).asLong());
                        if (nextId != null) {
                            ObjectNode copy = ((ObjectNode) block).deepCopy();
                            copy.put(idField, nextId);
                            next.add(copy);
                            continue;
                        }
                    }
                }
                next.add(block);
            }
            return JSON.writeValueAsString(next);
        } catch (Exception ignored) {
            return content;
        }
    }
}
