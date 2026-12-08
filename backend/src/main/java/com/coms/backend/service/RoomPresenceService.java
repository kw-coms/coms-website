package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.RoomCheckinCode;
import com.coms.backend.domain.RoomPresence;
import com.coms.backend.domain.RoomPresencePref;
import com.coms.backend.dto.RoomPresenceDto;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.RoomCheckinCodeRepository;
import com.coms.backend.repository.RoomPresencePrefRepository;
import com.coms.backend.repository.RoomPresenceRepository;
import com.coms.backend.security.SlidingWindowRateLimiter;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * "지금 403호": a full member who scans the QR in the club room shows as being there until they
 * leave or four hours pass. Only a hash of the room code is stored; rotating it voids every
 * printed QR at once. Only signed-in members can read who is there.
 */
@Service
@Transactional
public class RoomPresenceService {
    static final Duration STAY = Duration.ofHours(4);
    static final int RETENTION_DAYS = 30;
    static final int MAX_WRONG_CODES = 10;
    /** Higher than the per-member limit: a whole club room can share one address. */
    static final int MAX_ATTEMPTS_PER_IP = 60;
    static final Duration WRONG_CODE_WINDOW = Duration.ofMinutes(5);
    private static final String ANONYMOUS_NAME = "회원";

    private final RoomPresenceRepository presences;
    private final RoomCheckinCodeRepository codes;
    private final RoomPresencePrefRepository prefs;
    private final MemberRepository members;
    private final BannedStudentService bannedStudents;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();
    private final SlidingWindowRateLimiter wrongCodesByMember;
    private final SlidingWindowRateLimiter wrongCodesByIp;

    public RoomPresenceService(RoomPresenceRepository presences, RoomCheckinCodeRepository codes,
                               RoomPresencePrefRepository prefs, MemberRepository members,
                               BannedStudentService banned, Clock clock) {
        this.presences = presences;
        this.codes = codes;
        this.prefs = prefs;
        this.members = members;
        this.bannedStudents = banned;
        this.clock = clock;
        this.wrongCodesByMember = new SlidingWindowRateLimiter(MAX_WRONG_CODES, WRONG_CODE_WINDOW, clock);
        this.wrongCodesByIp = new SlidingWindowRateLimiter(MAX_ATTEMPTS_PER_IP, WRONG_CODE_WINDOW, clock);
    }

    /** Only full members may see the room; for anyone else the route does not exist. */
    @Transactional(readOnly = true)
    public RoomPresenceDto.Snapshot snapshot(String studentId) {
        Member me = requireMember(studentId);
        if (!me.getRole().isAtLeast(Member.Role.USER)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return buildSnapshot(me);
    }

    private RoomPresenceDto.Snapshot buildSnapshot(Member me) {
        LocalDateTime now = LocalDateTime.now(clock);
        List<RoomPresence> active = presences.findByLeftAtIsNullAndCheckedInAtAfterOrderByCheckedInAtAsc(now.minus(STAY));
        Map<Long, Member> byId = members.findAllById(active.stream().map(RoomPresence::getMemberId).toList())
                .stream().collect(Collectors.toMap(Member::getId, Function.identity()));
        Map<Long, Boolean> hidden = prefs.findByMemberIdIn(byId.keySet()).stream()
                .collect(Collectors.toMap(RoomPresencePref::getMemberId, RoomPresencePref::isHideName));
        Set<String> banned = bannedStudents.activeBansAmong(byId.values().stream().map(Member::getStudentId).toList());
        // One person once, however many open rows exist; whoever lost full membership drops out.
        Map<Long, RoomPresence> oncePerMember = new LinkedHashMap<>();
        for (RoomPresence p : active) {
            Member who = byId.get(p.getMemberId());
            if (who != null && who.getRole().isAtLeast(Member.Role.USER) && !banned.contains(who.getStudentId())) {
                oncePerMember.putIfAbsent(p.getMemberId(), p);
            }
        }
        List<RoomPresenceDto.Person> people = oncePerMember.keySet().stream()
                .map(id -> new RoomPresenceDto.Person(Boolean.TRUE.equals(hidden.get(id)) ? ANONYMOUS_NAME : displayName(byId.get(id))))
                .toList();
        RoomPresence mine = oncePerMember.get(me.getId());
        boolean hideName = prefs.findById(me.getId()).map(RoomPresencePref::isHideName).orElse(false);
        return new RoomPresenceDto.Snapshot(people.size(), people, mine != null, mine == null ? null : mine.getCheckedInAt(),
                hideName, me.getRole().isAtLeast(Member.Role.USER));
    }

    /**
     * {@code ipKey} is the caller's network bucket. A wrong-code attempt is reserved before the
     * code is compared, so parallel guesses cannot all slip under the limit; a right code gives
     * the member's reservation back.
     */
    public RoomPresenceDto.Snapshot checkIn(String studentId, String rawCode, String ipKey) {
        Member member = lockMember(studentId);
        if (!member.getRole().isAtLeast(Member.Role.USER) || bannedStudents.isBanned(studentId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "정회원만 체크인할 수 있습니다.");
        }
        if (!wrongCodesByMember.tryAcquire(studentId) || !wrongCodesByIp.tryAcquire(ipKey == null ? "" : ipKey)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "코드가 여러 번 맞지 않았습니다. 5분 뒤에 다시 시도해 주세요.");
        }
        if (!matches(rawCode)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "방 코드가 맞지 않습니다. 동아리방의 최신 QR을 다시 찍어 주세요.");
        }
        wrongCodesByMember.reset(studentId);
        LocalDateTime now = LocalDateTime.now(clock);
        // A stay older than four hours is over: close it at its own expiry, never stretch it.
        LocalDateTime cutoff = now.minus(STAY);
        RoomPresence renewable = null;
        for (RoomPresence open : presences.findByMemberIdAndLeftAtIsNull(member.getId())) {
            if (open.getCheckedInAt().isAfter(cutoff) && renewable == null) {
                renewable = open;
            } else {
                LocalDateTime expiry = open.getCheckedInAt().plus(STAY);
                open.setLeftAt(expiry.isBefore(now) ? expiry : now);
            }
        }
        if (renewable == null) {
            presences.flush();
            presences.save(new RoomPresence(member.getId(), now));
        } else {
            renewable.setCheckedInAt(now);
        }
        return buildSnapshot(member);
    }

    public RoomPresenceDto.Snapshot checkOut(String studentId) {
        Member member = lockMember(studentId);
        LocalDateTime now = LocalDateTime.now(clock);
        presences.findByMemberIdAndLeftAtIsNull(member.getId()).forEach(p -> {
            LocalDateTime expiry = p.getCheckedInAt().plus(STAY);
            p.setLeftAt(expiry.isBefore(now) ? expiry : now);
        });
        return member.getRole().isAtLeast(Member.Role.USER) ? buildSnapshot(member) : snapshot(studentId);
    }

    /** The member's row is locked, so the first-time insert cannot race with a second tab. */
    public RoomPresenceDto.Snapshot setHideName(String studentId, boolean hideName) {
        Member member = lockMember(studentId);
        RoomPresencePref pref = prefs.findById(member.getId()).orElseGet(() -> new RoomPresencePref(member.getId(), hideName));
        pref.setHideName(hideName);
        prefs.save(pref);
        return member.getRole().isAtLeast(Member.Role.USER) ? buildSnapshot(member) : snapshot(studentId);
    }

    @Transactional(readOnly = true)
    public RoomPresenceDto.CodeStatus codeStatus() {
        return codes.findById(RoomCheckinCode.SINGLETON_ID)
                .filter(code -> code.getCodeHash() != null)
                .map(code -> new RoomPresenceDto.CodeStatus(true, code.getRotatedAt()))
                .orElse(new RoomPresenceDto.CodeStatus(false, null));
    }

    /** Makes a new random code, keeps only its hash, and returns the plain code this once. */
    public RoomPresenceDto.RotatedCode rotateCode() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String plain = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        LocalDateTime now = LocalDateTime.now(clock);
        // The migration creates the row; locking it makes rotation wait for in-flight check-ins.
        RoomCheckinCode row = codes.findLockedForUpdateById(RoomCheckinCode.SINGLETON_ID)
                .orElseGet(() -> new RoomCheckinCode(null, now));
        row.setCodeHash(hash(plain));
        row.setRotatedAt(now);
        codes.save(row);
        return new RoomPresenceDto.RotatedCode(plain, now);
    }

    /** Test support: forgets every wrong-code count. */
    public void clearAttemptLimits() {
        wrongCodesByMember.clear();
        wrongCodesByIp.clear();
    }

    /** Part of removing a member: their stays and their name preference go with them. */
    public void deleteDataForMember(Long memberId) {
        presences.deleteByMemberId(memberId);
        prefs.deleteById(memberId);
    }

    /** Nightly: stays older than the retention window hold nothing anyone needs. */
    public int purgeOld() {
        return presences.deleteOlderThan(LocalDateTime.now(clock).minusDays(RETENTION_DAYS));
    }

    private boolean matches(String rawCode) {
        String code = rawCode == null ? "" : rawCode.trim();
        RoomCheckinCode stored = codes.findLockedForReadById(RoomCheckinCode.SINGLETON_ID).orElse(null);
        if (stored == null || stored.getCodeHash() == null || code.isEmpty() || code.length() > 100) return false;
        // Equal-length hashes compared in constant time.
        return MessageDigest.isEqual(hash(code).getBytes(StandardCharsets.UTF_8), stored.getCodeHash().getBytes(StandardCharsets.UTF_8));
    }

    private static String hash(String code) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(code.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private Member lockMember(String studentId) {
        return members.findWithLockByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."));
    }

    private Member requireMember(String studentId) {
        return members.findByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."));
    }

    private static String displayName(Member member) {
        String name = member.getName() == null ? "" : member.getName().trim();
        return name.isEmpty() ? ANONYMOUS_NAME : name;
    }
}
