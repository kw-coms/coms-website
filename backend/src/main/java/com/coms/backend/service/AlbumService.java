package com.coms.backend.service;

import com.coms.backend.domain.Album;
import com.coms.backend.domain.AlbumPhoto;
import com.coms.backend.domain.ClubActivity;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Permission;
import com.coms.backend.dto.AlbumDtos;
import com.coms.backend.repository.AlbumPhotoRepository;
import com.coms.backend.repository.AlbumRepository;
import com.coms.backend.repository.ClubActivityRepository;
import com.coms.backend.repository.MemberRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import com.coms.backend.security.SlidingWindowRateLimiter;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Event photo albums. Visibility: public albums are readable by anyone, the rest by any signed-in
 * member. Uploading needs a regular member (정회원) or above; managing albums and removing other
 * people's photos needs the same permission that manages club activities.
 */
@Service
public class AlbumService {

    private static final Logger log = LoggerFactory.getLogger(AlbumService.class);
    public static final int MAX_FILES_PER_REQUEST = 20;
    static final int MAX_UPLOADS_PER_DAY = 100;
    static final long MAX_ALBUM_BYTES = 500L * 1024 * 1024;

    public record PhotoFile(Resource resource, boolean publicAlbum) {
    }

    private final AlbumRepository albums;
    private final AlbumPhotoRepository photos;
    private final MemberRepository members;
    private final ClubActivityRepository activities;
    private final PermissionService permissions;
    private final StorageService storage;
    private final AlbumImageProcessor images;
    private final Clock clock;
    private final TransactionTemplate transaction;
    /** Counts upload attempts, not rows: deleting a photo and sending it again does not buy more. */
    private final SlidingWindowRateLimiter dailyUploads;

    public AlbumService(AlbumRepository albums, AlbumPhotoRepository photos, MemberRepository members,
                        ClubActivityRepository activities, PermissionService permissions, StorageService storage,
                        AlbumImageProcessor images, Clock clock,
                        PlatformTransactionManager transactionManager) {
        this.albums = albums;
        this.photos = photos;
        this.members = members;
        this.activities = activities;
        this.permissions = permissions;
        this.storage = storage;
        this.images = images;
        this.clock = clock;
        this.transaction = new TransactionTemplate(transactionManager);
        this.dailyUploads = new SlidingWindowRateLimiter(MAX_UPLOADS_PER_DAY, Duration.ofDays(1), clock);
    }

    public List<AlbumDtos.Summary> list(Authentication authentication, Long activityId) {
        Member viewer = viewer(authentication);
        // Private albums show members' faces: regular members (정회원) and above only, like study access.
        List<Album> visible = !canUpload(viewer)
                ? albums.findByPublicAlbumTrueOrderByCreatedAtDescIdDesc()
                : albums.findAllByOrderByCreatedAtDescIdDesc();
        if (activityId != null) {
            visible = visible.stream().filter(a -> activityId.equals(a.getActivityId())).toList();
        }
        Map<Long, List<AlbumPhoto>> byAlbum = photos.findByAlbumIdIn(visible.stream().map(Album::getId).toList())
                .stream().collect(Collectors.groupingBy(AlbumPhoto::getAlbumId));
        return visible.stream().map(a -> summary(a, byAlbum.getOrDefault(a.getId(), List.of()))).toList();
    }

    public AlbumDtos.Detail detail(Authentication authentication, Long albumId) {
        Member viewer = viewer(authentication);
        Album album = readable(albumId, viewer);
        List<AlbumPhoto> items = photos.findByAlbumIdOrderByCreatedAtDescIdDesc(albumId);
        List<AlbumDtos.Photo> rows = items.stream().map(p -> toPhoto(p, viewer)).toList();
        return new AlbumDtos.Detail(summary(album, items), rows, canUpload(viewer), isStaff(viewer));
    }

    public AlbumDtos.Summary create(Authentication authentication, AlbumDtos.CreateRequest request) {
        Member staff = requireStaff(authentication);
        Album album = new Album();
        String title = request.title() == null ? "" : request.title().trim();
        if (request.activityId() != null) {
            ClubActivity activity = activities.findById(request.activityId())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "활동을 찾을 수 없습니다."));
            if (albums.findByActivityId(activity.getId()).isPresent()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "이 활동에는 이미 사진첩이 있습니다.");
            }
            album.setActivityId(activity.getId());
            if (title.isEmpty()) {
                title = activity.getTitle();
            }
        }
        if (title.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "사진첩 제목을 입력해 주세요.");
        }
        album.setTitle(title);
        album.setDescription(blankToNull(request.description()));
        album.setPublicAlbum(Boolean.TRUE.equals(request.publicAlbum()));
        album.setCreatedByMemberId(staff.getId());
        return summary(albums.save(album), List.of());
    }

    public AlbumDtos.Summary update(Authentication authentication, Long albumId, AlbumDtos.UpdateRequest request) {
        requireStaff(authentication);
        Album album = albums.findById(albumId).orElseThrow(AlbumService::notFound);
        album.setTitle(request.title().trim());
        album.setDescription(blankToNull(request.description()));
        album.setPublicAlbum(request.publicAlbum());
        return summary(albums.save(album), photos.findByAlbumIdOrderByCreatedAtDescIdDesc(albumId));
    }

    public void deleteAlbum(Authentication authentication, Long albumId) {
        requireStaff(authentication);
        Album album = albums.findById(albumId).orElseThrow(AlbumService::notFound);
        List<AlbumPhoto> items = photos.findByAlbumIdOrderByCreatedAtDescIdDesc(albumId);
        photos.deleteAll(items);
        albums.delete(album);
        items.forEach(this::deleteFiles);
    }

    public AlbumDtos.UploadResult upload(Authentication authentication, Long albumId, List<MultipartFile> files) {
        Member uploader = viewer(authentication);
        if (!canUpload(uploader)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "정회원만 사진을 올릴 수 있습니다.");
        }
        Album album = readable(albumId, uploader);
        if (files == null || files.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "올릴 사진을 골라 주세요.");
        }
        if (files.size() > MAX_FILES_PER_REQUEST) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "한 번에 " + MAX_FILES_PER_REQUEST + "장까지 올릴 수 있습니다.");
        }
        List<AlbumDtos.Photo> uploaded = new ArrayList<>();
        List<AlbumDtos.Rejected> rejected = new ArrayList<>();
        boolean busy = false;
        for (MultipartFile file : files) {
            String name = MediaUploadValidator.cleanOriginalFilename(file);
            if (busy) {
                // The processor was full for this request already; waiting again per photo would hold it for minutes.
                rejected.add(new AlbumDtos.Rejected(name, new AlbumImageProcessor.BusyException().getReason()));
                continue;
            }
            if (!dailyUploads.tryAcquire("album:" + uploader.getId())) {
                rejected.add(new AlbumDtos.Rejected(name, "하루에 올릴 수 있는 사진 수(" + MAX_UPLOADS_PER_DAY + "장)를 넘었습니다."));
                continue;
            }
            try {
                AlbumImageProcessor.Processed processed = images.processUpload(file);
                long size = (long) processed.display().length + processed.thumb().length;
                // The album row is locked from the capacity check to the insert, so two uploads at
                // once cannot both fit into the last bytes.
                AlbumPhoto photo = transaction.execute(status -> {
                    albums.findWithLockById(album.getId()).orElseThrow(AlbumService::notFound);
                    if (photos.totalBytes(album.getId()) + size > MAX_ALBUM_BYTES) {
                        throw new ResponseStatusException(HttpStatus.INSUFFICIENT_STORAGE,
                                "이 사진첩의 저장 용량이 가득 찼습니다. 운영진에게 알려 주세요.");
                    }
                    try {
                        return save(album, uploader, processed, size);
                    } catch (IOException e) {
                        throw new java.io.UncheckedIOException(e);
                    }
                });
                uploaded.add(toPhoto(photo, uploader));
            } catch (AlbumImageProcessor.BusyException e) {
                // Nothing was stored yet: tell the client to retry the request as a whole. Otherwise
                // keep what already went in and report this photo as one to send again.
                if (uploaded.isEmpty()) {
                    throw e;
                }
                busy = true;
                rejected.add(new AlbumDtos.Rejected(name, e.getReason()));
            } catch (ResponseStatusException e) {
                rejected.add(new AlbumDtos.Rejected(name, e.getReason() == null ? "올리지 못했습니다." : e.getReason()));
            } catch (java.io.UncheckedIOException e) {
                log.warn("Album upload of {} failed", name, e);
                rejected.add(new AlbumDtos.Rejected(name, "올리지 못했습니다."));
            }
        }
        return new AlbumDtos.UploadResult(uploaded, rejected);
    }

    private AlbumPhoto save(Album album, Member uploader, AlbumImageProcessor.Processed processed, long size) throws IOException {
        String displayName = storage.storeBytes(processed.display(), "jpg");
        String thumbName;
        try {
            thumbName = storage.storeBytes(processed.thumb(), "jpg");
        } catch (IOException | RuntimeException e) {
            storage.delete(displayName);
            throw e;
        }
        AlbumPhoto photo = new AlbumPhoto();
        photo.setAlbumId(album.getId());
        photo.setUploaderMemberId(uploader.getId());
        photo.setUploaderName(uploader.getName());
        photo.setStoredName(displayName);
        photo.setThumbName(thumbName);
        photo.setSizeBytes(size);
        photo.setWidth(processed.width());
        photo.setHeight(processed.height());
        try {
            return photos.save(photo);
        } catch (RuntimeException e) {
            storage.delete(displayName);
            storage.delete(thumbName);
            throw e;
        }
    }

    public void deletePhoto(Authentication authentication, Long photoId) {
        Member member = viewer(authentication);
        if (member == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        AlbumPhoto photo = photos.findById(photoId).orElseThrow(AlbumService::notFound);
        if (!member.getId().equals(photo.getUploaderMemberId()) && !isStaff(member)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "내가 올린 사진만 지울 수 있습니다.");
        }
        photos.delete(photo);
        deleteFiles(photo);
    }

    public PhotoFile photoFile(Authentication authentication, Long photoId, boolean thumb) {
        AlbumPhoto photo = photos.findById(photoId).orElseThrow(AlbumService::notFound);
        Album album = readable(photo.getAlbumId(), viewer(authentication));
        return new PhotoFile(storage.load(thumb ? photo.getThumbName() : photo.getStoredName()), album.isPublicAlbum());
    }

    /** Withdrawal: every photo this member (by primary key) uploaded goes, files included. */
    public void deleteByUploader(Long memberId) {
        List<AlbumPhoto> mine = photos.findByUploaderMemberId(memberId);
        photos.deleteAll(mine);
        mine.forEach(this::deleteFiles);
    }

    private void deleteFiles(AlbumPhoto photo) {
        for (String name : new String[]{photo.getStoredName(), photo.getThumbName()}) {
            try {
                storage.delete(name);
            } catch (RuntimeException e) {
                log.warn("Could not delete album file {}", name, e);
            }
        }
    }

    private Album readable(Long albumId, Member viewer) {
        Album album = albums.findById(albumId).orElseThrow(AlbumService::notFound);
        if (!album.isPublicAlbum()) {
            if (viewer == null) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
            }
            if (!canUpload(viewer)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "정회원만 볼 수 있는 사진첩입니다.");
            }
        }
        return album;
    }

    private Member viewer(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated() || authentication instanceof AnonymousAuthenticationToken) {
            return null;
        }
        return members.findByStudentId(authentication.getName()).orElse(null);
    }

    private Member requireStaff(Authentication authentication) {
        Member member = viewer(authentication);
        if (member == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        if (!isStaff(member)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "운영진만 할 수 있습니다.");
        }
        return member;
    }

    private boolean isStaff(Member member) {
        return member != null && permissions.has(member, Permission.ACTIVITY_WRITE);
    }

    private static boolean canUpload(Member member) {
        return member != null && member.getRole().isAtLeast(Member.Role.USER);
    }

    private static AlbumDtos.Summary summary(Album album, Collection<AlbumPhoto> items) {
        Long cover = items.stream().max(Comparator.comparing(AlbumPhoto::getCreatedAt).thenComparing(AlbumPhoto::getId))
                .map(AlbumPhoto::getId).orElse(null);
        return new AlbumDtos.Summary(album.getId(), album.getTitle(), album.getDescription(), album.getActivityId(),
                album.isPublicAlbum(), items.size(), cover, album.getCreatedAt());
    }

    private static AlbumDtos.Photo toPhoto(AlbumPhoto photo, Member viewer) {
        return new AlbumDtos.Photo(photo.getId(), photo.getUploaderName(), photo.getCreatedAt(), photo.getWidth(),
                photo.getHeight(), viewer != null && viewer.getId().equals(photo.getUploaderMemberId()));
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "찾을 수 없습니다.");
    }
}
