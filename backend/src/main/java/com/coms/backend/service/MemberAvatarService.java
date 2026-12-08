package com.coms.backend.service;

import com.coms.backend.domain.MemberAvatar;
import com.coms.backend.dto.MemberProfileDto.Avatar;
import com.coms.backend.repository.MemberAvatarRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.SlidingWindowRateLimiter;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;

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

    public record AvatarFile(Resource resource, long lastModifiedMillis) {}

    private final MemberAvatarRepository avatars;
    private final MemberRepository members;
    private final StorageService storage;
    private final AlbumImageProcessor images;
    private final Clock clock;
    private final SlidingWindowRateLimiter dailyUploads;

    public MemberAvatarService(MemberAvatarRepository avatars, MemberRepository members, StorageService storage,
                               AlbumImageProcessor images, Clock clock) {
        this.avatars = avatars;
        this.members = members;
        this.storage = storage;
        this.images = images;
        this.clock = clock;
        this.dailyUploads = new SlidingWindowRateLimiter(MAX_UPLOADS_PER_DAY, Duration.ofDays(1), clock);
    }

    /** The photo's two addresses, versioned so a replaced photo is fetched again; null when the member has none. */
    public Avatar avatar(String studentId) {
        return avatars.findById(studentId).map(MemberAvatarService::urls).orElse(null);
    }

    @Transactional
    public Avatar upload(String studentId, MultipartFile file) {
        members.findWithLockByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."));
        if (!dailyUploads.tryAcquire("avatar:" + studentId))
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "프로필 사진은 하루에 " + MAX_UPLOADS_PER_DAY + "번까지 바꿀 수 있습니다.");
        List<byte[]> squares = images.squares(file, MAX_BYTES, "프로필 사진은 5MB 이하만 올릴 수 있습니다.", SMALL, LARGE);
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
        // A new version every upload, even within the same second, so the browser never keeps the old photo.
        LocalDateTime now = LocalDateTime.now(clock);
        avatar.setUpdatedAt(avatar.getUpdatedAt() != null && !now.isAfter(avatar.getUpdatedAt()) ? avatar.getUpdatedAt().plusNanos(1_000_000) : now);
        return urls(avatars.saveAndFlush(avatar));
    }

    /** Back to the initials; also what withdrawal does. */
    @Transactional
    public void remove(String studentId) {
        avatars.findById(studentId).ifPresent(avatar -> {
            avatars.delete(avatar);
            StoredFiles.deleteAfterCommit(storage, List.of(avatar.getSmallName(), avatar.getLargeName()));
        });
    }

    public AvatarFile file(String studentId, boolean large) {
        MemberAvatar avatar = avatars.findById(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "프로필 사진이 없습니다."));
        return new AvatarFile(storage.load(large ? avatar.getLargeName() : avatar.getSmallName()), millis(avatar));
    }

    private static Avatar urls(MemberAvatar avatar) {
        String base = "/api/members/" + java.net.URLEncoder.encode(avatar.getStudentId(), java.nio.charset.StandardCharsets.UTF_8)
                + "/avatar?v=" + millis(avatar) + "&size=";
        return new Avatar(base + SMALL, base + LARGE);
    }

    private static long millis(MemberAvatar avatar) {
        return avatar.getUpdatedAt().atZone(ZoneId.of("Asia/Seoul")).toInstant().toEpochMilli();
    }
}
