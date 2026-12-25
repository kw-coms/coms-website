package com.coms.backend.service;

import com.coms.backend.domain.Album;
import com.coms.backend.domain.AlbumPhoto;
import com.coms.backend.domain.ClubActivity;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Permission;
import com.coms.backend.domain.StudyGroup;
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
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import com.coms.backend.security.SlidingWindowRateLimiter;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/**
 * Event photo albums. Visibility: public albums are readable by anyone, the rest by regular members
 * (정회원) and above; anyone else is told a private album does not exist. Uploading needs a regular member (정회원) or above; managing albums and removing other
 * people's photos needs the same permission that manages club activities.
 */
@Service
public class AlbumService {

    private static final Logger log = LoggerFactory.getLogger(AlbumService.class);
    public static final int MAX_FILES_PER_REQUEST = 20;
    /** Photos per member per 24 hours. Counted in memory, so a restart resets it (single instance). */
    static final int MAX_UPLOADS_PER_DAY = 300;
    static final int PAGE_SIZE = 120;
    static final String FILE_PREFIX = "album-";
    static final long MAX_ALBUM_BYTES = 500L * 1024 * 1024;

    public record PhotoFile(Resource resource, boolean publicAlbum, long lastModifiedMillis) {
    }

    private final AlbumRepository albums;
    private final AlbumPhotoRepository photos;
    private final MemberRepository members;
    private final ClubActivityRepository activities;
    private final PermissionService permissions;
    private final StudyAccessService access;
    private final NotificationService notifications;
    private final StorageService storage;
    private final AlbumImageProcessor images;
    private final Clock clock;
    private final TransactionTemplate transaction;
    /** Counts photos sent, not rows: deleting a photo and sending it again does not buy more. */
    private final SlidingWindowRateLimiter dailyUploads;

    public AlbumService(AlbumRepository albums, AlbumPhotoRepository photos, MemberRepository members,
                        ClubActivityRepository activities, PermissionService permissions, StudyAccessService access,
                        NotificationService notifications, StorageService storage,
                        AlbumImageProcessor images, Clock clock,
                        PlatformTransactionManager transactionManager) {
        this.albums = albums;
        this.photos = photos;
        this.members = members;
        this.activities = activities;
        this.permissions = permissions;
        this.access = access;
        this.notifications = notifications;
        this.storage = storage;
        this.images = images;
        this.clock = clock;
        this.transaction = new TransactionTemplate(transactionManager);
        this.dailyUploads = new SlidingWindowRateLimiter(MAX_UPLOADS_PER_DAY, Duration.ofDays(1), clock);
    }

    public List<AlbumDtos.Summary> list(Authentication authentication, Long activityId, Long groupId) {
        Member viewer = viewer(authentication);
        if (groupId != null) {
            // A group's albums: members only, everyone else (officers too) gets the 404 of an unknown group.
            if (viewer == null) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
            }
            access.requireRoomMember(groupId, viewer.getStudentId());
            List<Album> mine = albums.findByStudyGroupIdOrderByCreatedAtDescIdDesc(groupId);
            Map<Long, long[]> groupStats = stats(mine.stream().map(Album::getId).toList());
            String name = access.requireGroup(groupId).getName();
            return mine.stream().map(a -> summary(a, groupStats.get(a.getId()), name)).toList();
        }
        // Private albums show members' faces: regular members (정회원) and above only, like study access.
        List<Album> visible = !canUpload(viewer)
                ? albums.findByPublicAlbumTrueAndStudyGroupIdIsNullOrderByCreatedAtDescIdDesc()
                : albums.findByStudyGroupIdIsNullOrderByCreatedAtDescIdDesc();
        if (activityId != null) {
            visible = visible.stream().filter(a -> activityId.equals(a.getActivityId())).toList();
        }
        Map<Long, long[]> stats = stats(visible.stream().map(Album::getId).toList());
        return visible.stream().map(a -> summary(a, stats.get(a.getId()), null)).toList();
    }

    /** Photo count and newest photo id per album, in one grouped query. */
    private Map<Long, long[]> stats(Collection<Long> albumIds) {
        Map<Long, long[]> stats = new java.util.HashMap<>();
        if (albumIds.isEmpty()) {
            return stats;
        }
        for (Object[] row : photos.stats(albumIds)) {
            stats.put((Long) row[0], new long[]{(Long) row[1], (Long) row[2]});
        }
        return stats;
    }

    private AlbumDtos.Summary summaryOf(Album album) {
        String groupName = album.getStudyGroupId() == null ? null : access.requireGroup(album.getStudyGroupId()).getName();
        return summary(album, stats(List.of(album.getId())).get(album.getId()), groupName);
    }

    /** @param before cursor from a previous page (photo id), or null for the newest photos */
    public AlbumDtos.Detail detail(Authentication authentication, Long albumId, Long before) {
        Member viewer = viewer(authentication);
        Album album = readable(albumId, viewer);
        PageRequest page = PageRequest.ofSize(PAGE_SIZE + 1);
        List<AlbumPhoto> items = before == null
                ? photos.findByAlbumIdOrderByIdDesc(albumId, page)
                : photos.findByAlbumIdAndIdLessThanOrderByIdDesc(albumId, before, page);
        boolean more = items.size() > PAGE_SIZE;
        if (more) {
            items = items.subList(0, PAGE_SIZE);
        }
        Map<Long, Member> uploaders = viewer == null ? Map.of() : members.findAllById(items.stream().map(AlbumPhoto::getUploaderMemberId).distinct().toList()).stream()
                .collect(java.util.stream.Collectors.toMap(Member::getId, java.util.function.Function.identity()));
        List<AlbumDtos.Photo> rows = items.stream().map(p -> toPhoto(p, viewer, uploaders)).toList();
        Long next = more ? items.get(items.size() - 1).getId() : null;
        return new AlbumDtos.Detail(summaryOf(album), rows, canUpload(viewer), canManage(album, viewer), canModeratePhotos(album, viewer), next);
    }

    public AlbumDtos.Summary create(Authentication authentication, AlbumDtos.CreateRequest request) {
        Album album = new Album();
        Member staff;
        String title = request.title() == null ? "" : request.title().trim();
        if (request.groupId() != null) {
            // Any approved member may start a group album; it is never public and never tied to an activity.
            if (request.activityId() != null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "모임 사진첩은 활동에 붙일 수 없습니다.");
            }
            Member actor = viewer(authentication);
            if (actor == null) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
            }
            staff = access.requireRoomMember(request.groupId(), actor.getStudentId());
            album.setStudyGroupId(request.groupId());
            album.setEventDate(checkedDate(request.eventDate()));
        } else {
            staff = requireStaff(authentication);
        }
        if (request.activityId() != null) {
            ClubActivity activity = activities.findById(request.activityId())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "활동을 찾을 수 없습니다."));
            if (albums.findByActivityId(activity.getId()).isPresent()) {
                throw alreadyHasAlbum();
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
        album.setPublicAlbum(request.groupId() == null && Boolean.TRUE.equals(request.publicAlbum()));
        album.setCreatedByMemberId(staff.getId());
        try {
            Album saved = albums.saveAndFlush(album);
            if (saved.getStudyGroupId() == null) {
                return summary(saved, null, null);
            }
            StudyGroup group = access.requireGroup(saved.getStudyGroupId());
            try {
                // The album is already saved: a notice that fails must not turn this into an error the client retries.
                notifications.notifyStudyMembersAt(access.fullMemberIds(group.getId()), staff.getStudentId(),
                        "/albums/" + saved.getId(), group.getName() + " 새 사진첩: " + saved.getTitle());
            } catch (RuntimeException e) {
                log.warn("Could not notify group {} about album {}", group.getId(), saved.getId(), e);
            }
            return summary(saved, null, group.getName());
        } catch (DataIntegrityViolationException e) {
            // Two staff created the activity's album at once: the unique key let one of them win.
            throw alreadyHasAlbum();
        }
    }

    public AlbumDtos.Summary update(Authentication authentication, Long albumId, AlbumDtos.UpdateRequest request) {
        LocalDate date = checkedDate(request.eventDate());
        Album saved = transaction.execute(status -> {
            Album album = manageable(authentication, albumId);
            album.setTitle(request.title().trim());
            album.setDescription(blankToNull(request.description()));
            album.setPublicAlbum(album.getStudyGroupId() == null && request.publicAlbum());
            if (album.getStudyGroupId() != null && date != null) {
                album.setEventDate(date); // omitted keeps the stored date
            }
            return albums.save(album);
        });
        return summaryOf(saved);
    }

    /** Takes the same album row lock as an upload, so a photo cannot be added to an album being removed. */
    public void deleteAlbum(Authentication authentication, Long albumId) {
        transaction.executeWithoutResult(status -> {
            manageable(authentication, albumId);
            Album album = albums.findWithLockById(albumId).orElseThrow(AlbumService::notFound);
            List<AlbumPhoto> items = photos.findByAlbumIdOrderByCreatedAtDescIdDesc(albumId);
            List<String> names = fileNames(items);
            photos.deleteAll(items);
            albums.delete(album);
            deleteFilesAfterCommit(names);
        });
    }

    public AlbumDtos.UploadResult upload(Authentication authentication, Long albumId, List<MultipartFile> files) {
        Member uploader = viewer(authentication);
        if (!canUpload(uploader)) {
            if (albums.findById(albumId).map(a -> a.getStudyGroupId() != null).orElse(false)) {
                throw notFound(); // a group album does not exist for anyone who cannot read it
            }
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
                AlbumPhoto photo = transaction.execute(status -> {
                    // Lock order member -> group -> album, the same as withdrawal and a leader change (member
                    // row first, then the group): the member cannot leave or be removed between the check and
                    // the insert, and two uploads cannot both fit into the last bytes of an album.
                    members.findWithLockById(uploader.getId()).orElseThrow(AlbumService::notFound);
                    if (album.getStudyGroupId() != null) {
                        access.lockAnyGroup(album.getStudyGroupId());
                        readable(album.getId(), uploader); // access is checked again now that the group row is held
                    }
                    albums.findWithLockById(album.getId()).orElseThrow(AlbumService::notFound);
                    // Looked up under the album lock, so two identical requests cannot both insert.
                    AlbumPhoto stored = album.getActivityId() == null ? null : sameAsStored(album.getId(), uploader.getId(), processed, size);
                    if (stored != null) {
                        return stored;
                    }
                    if (photos.totalBytes(album.getId()) + size > MAX_ALBUM_BYTES) {
                        throw new ResponseStatusException(HttpStatus.INSUFFICIENT_STORAGE,
                                album.getStudyGroupId() == null
                                        ? "이 사진첩의 저장 용량이 가득 찼습니다. 운영진에게 알려 주세요."
                                        : "이 사진첩의 저장 용량이 가득 찼습니다. 모임장에게 알려 주세요.");
                    }
                    try {
                        return save(album, uploader, processed, size);
                    } catch (IOException e) {
                        throw new java.io.UncheckedIOException(e);
                    }
                });
                uploaded.add(toPhoto(photo, uploader, Map.of(uploader.getId(), uploader)));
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

    /**
     * The activity's photo of this member that the upload would store byte for byte, or null. A retry after a lost
     * answer sends the same file again; the re-encoding is repeatable, so it comes out the same. Someone else's
     * identical photo does not count: it goes when they delete it or leave, and would take this member's with it.
     */
    private AlbumPhoto sameAsStored(Long albumId, Long uploaderId, AlbumImageProcessor.Processed processed, long size) {
        for (AlbumPhoto photo : photos.findByAlbumIdOrderByCreatedAtDescIdDesc(albumId)) {
            if (photo.getSizeBytes() != size || !uploaderId.equals(photo.getUploaderMemberId())) {
                continue;
            }
            try {
                if (Arrays.equals(storage.load(photo.getStoredName()).getContentAsByteArray(), processed.display())) {
                    return photo;
                }
            } catch (IOException | ResponseStatusException e) {
                log.warn("Could not compare album file {}", photo.getStoredName(), e);
            }
        }
        return null;
    }

    /** Runs inside the upload transaction: files written here are removed again if it does not commit. */
    private AlbumPhoto save(Album album, Member uploader, AlbumImageProcessor.Processed processed, long size) throws IOException {
        List<String> written = new ArrayList<>();
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status != STATUS_COMMITTED) {
                    written.forEach(AlbumService.this::deleteQuietly);
                }
            }
        });
        String displayName = storage.storeBytes(processed.display(), "jpg", FILE_PREFIX);
        written.add(displayName);
        String thumbName = storage.storeBytes(processed.thumb(), "jpg", FILE_PREFIX);
        written.add(thumbName);
        AlbumPhoto photo = new AlbumPhoto();
        photo.setAlbumId(album.getId());
        photo.setUploaderMemberId(uploader.getId());
        photo.setUploaderName(uploader.getName());
        photo.setStoredName(displayName);
        photo.setThumbName(thumbName);
        photo.setSizeBytes(size);
        photo.setWidth(processed.width());
        photo.setHeight(processed.height());
        return photos.saveAndFlush(photo);
    }

    public void deletePhoto(Authentication authentication, Long photoId) {
        Member member = viewer(authentication);
        if (member == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        transaction.executeWithoutResult(status -> {
            AlbumPhoto photo = photos.findById(photoId).orElseThrow(AlbumService::notFound);
            Album album = albums.findById(photo.getAlbumId()).orElseThrow(AlbumService::notFound);
            if (album.getStudyGroupId() != null) {
                access.lockAnyGroup(album.getStudyGroupId());
            }
            readable(photo.getAlbumId(), member); // a photo of an album the caller cannot see does not exist for them
            if (!member.getId().equals(photo.getUploaderMemberId()) && !canModeratePhotos(album, member)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "내가 올린 사진만 지울 수 있습니다.");
            }
            photos.delete(photo);
            deleteFilesAfterCommit(fileNames(List.of(photo)));
        });
    }

    public PhotoFile photoFile(Authentication authentication, Long photoId, boolean thumb) {
        Member viewer = viewer(authentication);
        AlbumPhoto photo = photos.findById(photoId).orElse(null);
        if (photo == null) {
            throw viewer == null ? new ResponseStatusException(HttpStatus.UNAUTHORIZED) : notFound();
        }
        Album album = readable(photo.getAlbumId(), viewer);
        long modified = photo.getCreatedAt().atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli();
        return new PhotoFile(storage.load(thumb ? photo.getThumbName() : photo.getStoredName()), album.isPublicAlbum(), modified);
    }

    /** Withdrawal: every photo this member (by primary key) uploaded goes, files after the commit. */
    public void deleteByUploader(Long memberId) {
        List<AlbumPhoto> mine = photos.findByUploaderMemberId(memberId);
        photos.deleteAll(mine);
        deleteFilesAfterCommit(fileNames(mine));
    }

    /**
     * Files nothing points at any more (a delete that failed, a transaction that rolled back after
     * the file was written, a crash) are removed once they are a day old; younger ones may belong
     * to an upload that is still committing.
     */
    @Scheduled(cron = "${coms.retention.album-orphans-cron:0 30 4 * * *}", zone = "Asia/Seoul")
    public void sweepOrphanFiles() {
        Set<String> referenced = new HashSet<>(photos.allStoredNames());
        referenced.addAll(photos.allThumbNames());
        int removed = 0;
        for (String name : storage.listOlderThan(FILE_PREFIX, Duration.ofDays(1))) {
            if (!referenced.contains(name)) {
                deleteQuietly(name);
                removed++;
            }
        }
        if (removed > 0) {
            log.info("Removed {} orphaned album files", removed);
        }
    }

    private static List<String> fileNames(Collection<AlbumPhoto> items) {
        List<String> names = new ArrayList<>();
        for (AlbumPhoto photo : items) {
            names.add(photo.getStoredName());
            names.add(photo.getThumbName());
        }
        return names;
    }

    /** Rows go with the transaction; the files only once it has committed, so a rollback never loses them. */
    private void deleteFilesAfterCommit(List<String> names) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    names.forEach(AlbumService.this::deleteQuietly);
                }
            });
        } else {
            names.forEach(this::deleteQuietly);
        }
    }

    private void deleteQuietly(String name) {
        try {
            storage.delete(name);
        } catch (RuntimeException e) {
            // The daily sweep picks it up.
            log.warn("Could not delete album file {}", name, e);
        }
    }

    /** Private albums do not exist for guests and associate members (not 401/403: that would confirm them). */
    private Album readable(Long albumId, Member viewer) {
        Album album = albums.findById(albumId).orElse(null);
        // Without a session anything but a public club album answers 401 whether or not it exists, so a
        // guest cannot tell a group or private album from a missing id (an expired session signs in again).
        if (viewer == null && (album == null || album.getStudyGroupId() != null || !album.isPublicAlbum())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        if (album == null) {
            throw notFound();
        }
        if (album.getStudyGroupId() != null) {
            // Group albums ignore the public flag and the staff role: members of that group only.
            try {
                access.requireRoomMember(album.getStudyGroupId(), viewer.getStudentId());
            } catch (ResponseStatusException e) {
                throw notFound(); // same body as an album that does not exist
            }
            return album;
        }
        if (!album.isPublicAlbum() && !canUpload(viewer)) {
            throw notFound();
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

    /** Loads an album the caller may edit or delete: the staff for a club album, its creator or the group leader for a group one. */
    private Album manageable(Authentication authentication, Long albumId) {
        Album album = albums.findById(albumId).orElseThrow(AlbumService::notFound);
        if (album.getStudyGroupId() == null) {
            requireStaff(authentication);
            return album;
        }
        Member member = viewer(authentication);
        if (member == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        access.lockAnyGroup(album.getStudyGroupId());
        readable(albumId, member);
        if (!canManage(album, member)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "만든 사람이나 모임 리더만 할 수 있습니다.");
        }
        return album;
    }

    private boolean canManage(Album album, Member member) {
        if (album.getStudyGroupId() == null) {
            return isStaff(member);
        }
        return member != null && (member.getId().equals(album.getCreatedByMemberId())
                || access.isLeader(album.getStudyGroupId(), member.getStudentId()));
    }

    /** Removing someone else's photo: staff for a club album, only the current group leader for a group one (not the album's creator). */
    private boolean canModeratePhotos(Album album, Member member) {
        if (album.getStudyGroupId() == null) {
            return isStaff(member);
        }
        return member != null && access.isLeader(album.getStudyGroupId(), member.getStudentId());
    }

    private LocalDate checkedDate(LocalDate date) {
        if (date != null && (date.isBefore(LocalDate.of(2000, 1, 1)) || date.isAfter(LocalDate.now(clock).plusYears(2)))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "날짜가 올바르지 않습니다.");
        }
        return date;
    }

    private boolean isStaff(Member member) {
        return member != null && permissions.has(member, Permission.ACTIVITY_WRITE);
    }

    private static boolean canUpload(Member member) {
        return member != null && member.getRole().isAtLeast(Member.Role.USER);
    }

    /** @param stats [photo count, newest photo id], or null for an album with no photos */
    private static AlbumDtos.Summary summary(Album album, long[] stats, String groupName) {
        return new AlbumDtos.Summary(album.getId(), album.getTitle(), album.getDescription(), album.getActivityId(),
                album.isPublicAlbum(), stats == null ? 0 : (int) stats[0], stats == null ? null : stats[1],
                album.getCreatedAt(), album.getStudyGroupId(), groupName, album.getEventDate());
    }

    /** Guests see the photos but not who took them. The name links only while it is still the uploader's own name. */
    private static AlbumDtos.Photo toPhoto(AlbumPhoto photo, Member viewer, Map<Long, Member> uploaders) {
        Member who = viewer == null ? null : uploaders.get(photo.getUploaderMemberId());
        boolean link = who != null && who.getName() != null && who.getName().equals(photo.getUploaderName());
        return new AlbumDtos.Photo(photo.getId(), viewer == null ? null : photo.getUploaderName(), photo.getCreatedAt(),
                photo.getWidth(), photo.getHeight(), viewer != null && viewer.getId().equals(photo.getUploaderMemberId()),
                link ? who.getProfileId() : null,
                link ? CommunityDisplayNames.generationNumber(who.getGeneration(), who.getStudentId()) : null);
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static ResponseStatusException alreadyHasAlbum() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "이 활동에는 이미 사진첩이 있습니다.");
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "찾을 수 없습니다.");
    }
}
