package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.MemberAvatar;
import com.coms.backend.dto.MemberProfileDto.Avatar;
import com.coms.backend.repository.MemberAvatarRepository;
import com.coms.backend.repository.MemberRepository;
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
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Profile photos. The upload goes through the album pipeline (content sniffing, pixel limits, orientation baked in,
 * every metadata block dropped) and only its centre square is kept, as two fresh JPEGs. Members see each other's
 * photos the way they see profiles; only the owner replaces or removes theirs.
 */
@Service
@Transactional(readOnly = true)
public class MemberAvatarService {
    static final long MAX_BYTES = 5L * 1024 * 1024;
    static final int SMALL = 96;
    static final int LARGE = 400;
    /** Photos per member per day. Counted in memory (single instance), like album uploads. */
    static final int MAX_UPLOADS_PER_DAY = 20;
    private static final String FILE_PREFIX = "avatar-";

    /** The JPEG, its stored name (a new one each upload, so it serves as the ETag) and when it was uploaded. */
    public record AvatarFile(Resource resource, String name, long lastModifiedMillis) {}

    private final MemberAvatarRepository avatars;
    private final MemberRepository members;
    private final StorageService storage;
    private final AlbumImageProcessor images;
    private final Clock clock;
    private final SlidingWindowRateLimiter dailyUploads;
    private final TransactionTemplate transaction;

    public MemberAvatarService(MemberAvatarRepository avatars, MemberRepository members, StorageService storage,
                               AlbumImageProcessor images, Clock clock, PlatformTransactionManager transactionManager) {
        this.avatars = avatars;
        this.members = members;
        this.storage = storage;
        this.images = images;
        this.clock = clock;
        this.transaction = new TransactionTemplate(transactionManager);
        this.dailyUploads = new SlidingWindowRateLimiter(MAX_UPLOADS_PER_DAY, Duration.ofDays(1), clock);
    }

    /** The photo's two addresses, versioned so a replaced photo is fetched again; null when the member has none. */
    public Avatar avatar(String studentId, String profileId) {
        return avatars.findById(studentId).map(a -> urls(a, profileId)).orElse(null);
    }

    /** The photos of several members in one query, by student id; {@code profileIds} maps student id to profile id. */
    public Map<String, Avatar> avatars(Map<String, String> profileIds) {
        Map<String, Avatar> out = new HashMap<>();
        for (MemberAvatar avatar : avatars.findAllById(profileIds.keySet()))
            out.put(avatar.getStudentId(), urls(avatar, profileIds.get(avatar.getStudentId())));
        return out;
    }

    /**
     * The photo is decoded and re-encoded first, outside any transaction: the processor may wait for a free slot, and
     * no member row lock or database connection is held meanwhile. Only the swap of the stored names takes the lock.
     */
    @Transactional(propagation = Propagation.SUPPORTS)
    public Avatar upload(String studentId, MultipartFile file) {
        if (!dailyUploads.tryAcquire("avatar:" + studentId))
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "프로필 사진은 하루에 " + MAX_UPLOADS_PER_DAY + "번까지 바꿀 수 있습니다.");
        List<byte[]> squares = images.squares(file, MAX_BYTES, "프로필 사진은 5MB 이하만 올릴 수 있습니다.", SMALL, LARGE);
        return transaction.execute(status -> {
            Member member = members.findWithLockByStudentId(studentId)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."));
            List<String> names = StoredFiles.store(storage, FILE_PREFIX, squares);
            MemberAvatar avatar = avatars.findById(studentId).orElse(null);
            if (avatar == null) {
                avatar = new MemberAvatar();
                avatar.setStudentId(studentId);
            } else {
                StoredFiles.deleteAfterCommit(storage, List.of(avatar.getSmallName(), avatar.getLargeName()));
            }
            avatar.setSmallName(names.get(0));
            avatar.setLargeName(names.get(1));
            // A new version every upload, even within the same millisecond (what the address carries), so the browser never keeps the old photo.
            LocalDateTime now = LocalDateTime.now(clock).truncatedTo(java.time.temporal.ChronoUnit.MILLIS);
            avatar.setUpdatedAt(avatar.getUpdatedAt() != null && !now.isAfter(avatar.getUpdatedAt()) ? avatar.getUpdatedAt().plusNanos(1_000_000) : now);
            return urls(avatars.saveAndFlush(avatar), member.getProfileId());
        });
    }

    /** Back to the initials; also what withdrawal does. */
    @Transactional
    public void remove(String studentId) {
        // The same member row lock as an upload, taken before the names are read, so an upload committing meanwhile
        // cannot leave its files behind (withdrawal comes here too, and the row may already be gone then).
        members.findWithLockByStudentId(studentId);
        avatars.findById(studentId).ifPresent(avatar -> {
            avatars.delete(avatar);
            StoredFiles.deleteAfterCommit(storage, List.of(avatar.getSmallName(), avatar.getLargeName()));
        });
    }

    public AvatarFile file(String studentId, boolean large) {
        MemberAvatar avatar = avatars.findById(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "프로필 사진이 없습니다."));
        String name = large ? avatar.getLargeName() : avatar.getSmallName();
        return new AvatarFile(storage.load(name), name, millis(avatar));
    }

    /** Photo files no avatar row points at, once a day old. */
    @Scheduled(cron = "${coms.retention.profile-orphans-cron:0 40 4 * * *}", zone = "Asia/Seoul")
    public int sweepOrphanFiles() {
        Set<String> referenced = new HashSet<>(avatars.allSmallNames());
        referenced.addAll(avatars.allLargeNames());
        return StoredFiles.sweepOrphans(storage, FILE_PREFIX, referenced);
    }

    private static Avatar urls(MemberAvatar avatar, String profileId) {
        String base = "/api/members/" + profileId + "/avatar?v=" + millis(avatar) + "&size=";
        return new Avatar(base + SMALL, base + LARGE);
    }

    private static long millis(MemberAvatar avatar) {
        return avatar.getUpdatedAt().atZone(ZoneId.of("Asia/Seoul")).toInstant().toEpochMilli();
    }
}
