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
import java.util.Map;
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
    static final Duration WRONG_CODE_WINDOW = Duration.ofMinutes(5);
    private static final String ANONYMOUS_NAME = "회원";

    private final RoomPresenceRepository presences;
    private final RoomCheckinCodeRepository codes;
    private final RoomPresencePrefRepository prefs;
    private final MemberRepository members;
    private final BannedStudentService banned;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();
    private final SlidingWindowRateLimiter wrongCodesByMember;

    public RoomPresenceService(RoomPresenceRepository presences, RoomCheckinCodeRepository codes,
                               RoomPresencePrefRepository prefs, MemberRepository members,
                               BannedStudentService banned, Clock clock) {
        this.presences = presences;
        this.codes = codes;
        this.prefs = prefs;
        this.members = members;
        this.banned = banned;
        this.clock = clock;
        this.wrongCodesByMember = new SlidingWindowRateLimiter(MAX_WRONG_CODES, WRONG_CODE_WINDOW, clock);
    }

    @Transactional(readOnly = true)
    public RoomPresenceDto.Snapshot snapshot(String studentId) {
        Member me = requireMember(studentId);
        LocalDateTime now = LocalDateTime.now(clock);
        List<RoomPresence> active = presences.findByLeftAtIsNullAndCheckedInAtAfterOrderByCheckedInAtAsc(now.minus(STAY));
        Map<Long, Member> byId = members.findAllById(active.stream().map(RoomPresence::getMemberId).toList())
                .stream().collect(Collectors.toMap(Member::getId, Function.identity()));
        Map<Long, Boolean> hidden = prefs.findByMemberIdIn(byId.keySet()).stream()
                .collect(Collectors.toMap(RoomPresencePref::getMemberId, RoomPresencePref::isHideName));
        List<RoomPresenceDto.Person> people = active.stream()
                .filter(p -> byId.containsKey(p.getMemberId()) && !banned.isBanned(byId.get(p.getMemberId()).getStudentId()))
                .map(p -> new RoomPresenceDto.Person(Boolean.TRUE.equals(hidden.get(p.getMemberId())) ? ANONYMOUS_NAME : displayName(byId.get(p.getMemberId()))))
                .toList();
        RoomPresence mine = active.stream().filter(p -> p.getMemberId().equals(me.getId())).findFirst().orElse(null);
        boolean hideName = prefs.findById(me.getId()).map(RoomPresencePref::isHideName).orElse(false);
        return new RoomPresenceDto.Snapshot(people.size(), people, mine != null, mine == null ? null : mine.getCheckedInAt(),
                hideName, me.getRole().isAtLeast(Member.Role.USER));
    }

    public RoomPresenceDto.Snapshot checkIn(String studentId, String rawCode) {
        Member member = requireMember(studentId);
        if (!member.getRole().isAtLeast(Member.Role.USER) || banned.isBanned(studentId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "정회원만 체크인할 수 있습니다.");
        }
        if (wrongCodesByMember.isExhausted(studentId)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "코드가 여러 번 맞지 않았습니다. 5분 뒤에 다시 시도해 주세요.");
        }
        if (!matches(rawCode)) {
            wrongCodesByMember.tryAcquire(studentId);
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "방 코드가 맞지 않습니다. 동아리방의 최신 QR을 다시 찍어 주세요.");
        }
        LocalDateTime now = LocalDateTime.now(clock);
        // One open stay per member: a second scan renews it instead of adding a row.
        List<RoomPresence> open = presences.findByMemberIdAndLeftAtIsNull(member.getId());
        if (open.isEmpty()) {
            presences.save(new RoomPresence(member.getId(), now));
        } else {
            open.get(0).setCheckedInAt(now);
            open.stream().skip(1).forEach(stale -> stale.setLeftAt(now));
        }
        return snapshot(studentId);
    }

    public RoomPresenceDto.Snapshot checkOut(String studentId) {
        Member member = requireMember(studentId);
        LocalDateTime now = LocalDateTime.now(clock);
        presences.findByMemberIdAndLeftAtIsNull(member.getId()).forEach(p -> p.setLeftAt(now));
        return snapshot(studentId);
    }

    public RoomPresenceDto.Snapshot setHideName(String studentId, boolean hideName) {
        Member member = requireMember(studentId);
        RoomPresencePref pref = prefs.findById(member.getId()).orElseGet(() -> new RoomPresencePref(member.getId(), hideName));
        pref.setHideName(hideName);
        prefs.save(pref);
        return snapshot(studentId);
    }

    @Transactional(readOnly = true)
    public RoomPresenceDto.CodeStatus codeStatus() {
        return codes.findById(RoomCheckinCode.SINGLETON_ID)
                .map(code -> new RoomPresenceDto.CodeStatus(true, code.getRotatedAt()))
                .orElse(new RoomPresenceDto.CodeStatus(false, null));
    }

    /** Makes a new random code, keeps only its hash, and returns the plain code this once. */
    public RoomPresenceDto.RotatedCode rotateCode(String studentId) {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String plain = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        LocalDateTime now = LocalDateTime.now(clock);
        RoomCheckinCode row = codes.findById(RoomCheckinCode.SINGLETON_ID)
                .orElseGet(() -> new RoomCheckinCode(hash(plain), now, studentId));
        row.setCodeHash(hash(plain));
        row.setRotatedAt(now);
        row.setRotatedByStudentId(studentId);
        codes.save(row);
        return new RoomPresenceDto.RotatedCode(plain, now);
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
        RoomCheckinCode stored = codes.findById(RoomCheckinCode.SINGLETON_ID).orElse(null);
        if (stored == null || code.isEmpty() || code.length() > 100) return false;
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

    private Member requireMember(String studentId) {
        return members.findByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."));
    }

    private static String displayName(Member member) {
        String name = member.getName() == null ? "" : member.getName().trim();
        return name.isEmpty() ? ANONYMOUS_NAME : name;
    }
}
