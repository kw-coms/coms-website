package com.coms.backend.service;

import com.coms.backend.domain.StudyGroup;
import com.coms.backend.dto.StudyGroupDto.Picture;
import com.coms.backend.repository.StudyGroupRepository;
import com.coms.backend.security.SlidingWindowRateLimiter;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * The colour and the one picture of a study or club. Whoever manages the group changes them, ended groups included.
 * The picture goes the way a profile photo does (MemberAvatarService): re-encoded without metadata, two sizes, 16:9.
 */
@Service
@Transactional(readOnly = true)
public class StudyGroupLookService {
    static final long MAX_BYTES = 5L * 1024 * 1024;
    public static final int SMALL = 480;
    public static final int LARGE = 1280;
    /** Uploads per account per day, counted in memory (single instance). */
    static final int MAX_UPLOADS_PER_DAY = 20;
    private static final String FILE_PREFIX = "study-picture-";

    public record PictureFile(Resource resource, String name, long lastModifiedMillis) {}

    private final StudyGroupRepository groups;
    private final StudyGroupService studies;
    private final StudyAccessService access;
    private final StorageService storage;
    private final AlbumImageProcessor images;
    private final Clock clock;
    private final SlidingWindowRateLimiter dailyUploads;
    private final TransactionTemplate transaction;

    public StudyGroupLookService(StudyGroupRepository groups, StudyGroupService studies, StudyAccessService access, StorageService storage,
                                 AlbumImageProcessor images, Clock clock, PlatformTransactionManager transactionManager) {
        this.groups = groups;
        this.studies = studies;
        this.access = access;
        this.storage = storage;
        this.images = images;
        this.clock = clock;
        this.transaction = new TransactionTemplate(transactionManager);
        this.dailyUploads = new SlidingWindowRateLimiter(MAX_UPLOADS_PER_DAY, Duration.ofDays(1), clock);
    }

    /** The picture's two addresses; null when the group has none. Who may be told is the caller's to decide. */
    static Picture picture(StudyGroup group) {
        if (group.getPictureSmallName() == null) return null;
        String base = "/api/study-groups/" + group.getId() + "/picture?v=" + millis(group) + "&size=";
        return new Picture(base + SMALL, base + LARGE);
    }

    @Transactional
    public void setColor(Long id, String color, String actorId) {
        access.lockAnyGroup(id);
        access.requireManager(id, actorId);
        if (!MemberProfileService.COLORS.contains(color)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "색은 목록에서 골라 주세요.");
        groups.setColor(id, color);
    }

    /** Refused before any work; decoded outside a transaction; only the swap of the stored names holds the group's lock. */
    @Transactional(propagation = Propagation.SUPPORTS)
    public void upload(Long id, MultipartFile file, String actorId) {
        access.requireManager(id, actorId);
        if (!dailyUploads.tryAcquire("study-picture:" + actorId))
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "모임 사진은 하루에 " + MAX_UPLOADS_PER_DAY + "번까지 바꿀 수 있습니다.");
        List<byte[]> jpegs = images.centred(file, MAX_BYTES, "모임 사진은 5MB 이하만 올릴 수 있습니다.", 16, 9, SMALL, LARGE);
        transaction.executeWithoutResult(status -> {
            StudyGroup group = access.lockAnyGroup(id);
            access.requireManager(id, actorId);
            List<String> names = StoredFiles.store(storage, FILE_PREFIX, jpegs);
            replace(group, names.get(0), names.get(1));
        });
    }

    @Transactional
    public void remove(Long id, String actorId) {
        StudyGroup group = access.lockAnyGroup(id);
        access.requireManager(id, actorId);
        replace(group, null, null);
    }

    private void replace(StudyGroup group, String small, String large) {
        StoredFiles.deleteAfterCommit(storage, java.util.Arrays.asList(group.getPictureSmallName(), group.getPictureLargeName()));
        LocalDateTime now = LocalDateTime.now(clock).truncatedTo(java.time.temporal.ChronoUnit.MILLIS);
        LocalDateTime before = group.getPictureUpdatedAt();
        // A new version every upload, even within the same millisecond (what the address carries), so the browser never keeps the old picture.
        LocalDateTime at = small == null ? null : before != null && !now.isAfter(before) ? before.plusNanos(1_000_000) : now;
        groups.setPicture(group.getId(), small, large, at);
    }

    public PictureFile file(Long id, boolean large, String actorId) {
        StudyGroup group = studies.requireVisible(id, actorId);
        String name = large ? group.getPictureLargeName() : group.getPictureSmallName();
        if (name == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "모임 사진이 없습니다.");
        return new PictureFile(storage.load(name), name, millis(group));
    }

    /** Picture files no group points at, once a day old. */
    @Scheduled(cron = "${coms.retention.profile-orphans-cron:0 40 4 * * *}", zone = "Asia/Seoul")
    public int sweepOrphanFiles() {
        Set<String> referenced = new HashSet<>(groups.allPictureSmallNames());
        referenced.addAll(groups.allPictureLargeNames());
        return StoredFiles.sweepOrphans(storage, FILE_PREFIX, referenced);
    }

    private static long millis(StudyGroup group) {
        return group.getPictureUpdatedAt().atZone(ZoneId.of("Asia/Seoul")).toInstant().toEpochMilli();
    }
}
