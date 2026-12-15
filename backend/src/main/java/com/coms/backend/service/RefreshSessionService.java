package com.coms.backend.service;

import com.coms.backend.domain.RefreshSession;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.RefreshSessionRepository;
import com.coms.backend.repository.WebPushSubscriptionRepository;
import com.coms.backend.security.JwtTokenProvider;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

/**
 * Rotating refresh sessions with reuse detection.
 *
 * <p>A login opens a <em>family</em> (named after its first token's jti). Every refresh revokes the
 * presented token and issues a new one in the same family, so at most one token per family is live
 * at a time. If a token that was already rotated comes back, the only explanations are theft or a
 * replay — so the entire family is revoked and the device has to log in again.
 *
 * <p>Rotation and revocation of a member's sessions take that member's row lock first. A rotation
 * inserts the next token before it commits, and a revocation running alongside could not see that
 * row yet and left it live after a logout; with the lock the revocation waits and then sees it.
 */
@Service
@Transactional
public class RefreshSessionService {

    private static final Logger log = LoggerFactory.getLogger(RefreshSessionService.class);

    /**
     * Two refreshes firing at once (double-clicked tab, two in-flight requests after a 401) both
     * present the same jti. One wins the atomic claim; the loser must be rejected without nuking the
     * family, or ordinary users would be logged out by their own browser. We treat a rejection as a
     * benign race — rather than reuse — when the row was already replaced and was revoked within this
     * window, which is far shorter than any realistic attacker replay.
     */
    private static final Duration BENIGN_RACE_WINDOW = Duration.ofSeconds(10);

    /** Live sessions (devices) one member may hold; a new login past this ends the idlest one. */
    static final int MAX_ACTIVE_SESSIONS = 10;

    /**
     * {@code replaced_by} of a session ended by the cap. Not hex, so never a real jti: a token of
     * such a session coming back is the idle device returning, not a replay, and is refused quietly.
     */
    static final String EVICTED_BY_SESSION_CAP = "session-cap";

    public enum Outcome {
        /** Rotated: {@link Result#jti()} / {@link Result#family()} name the newly issued token. */
        ROTATED,
        /** A rotated token came back — the whole family has been revoked. */
        REUSE_DETECTED,
        /** Lost a concurrent rotation race. Reject the call, keep the family alive. */
        RACE_LOSER,
        /** No live session for this token (unknown, expired, or belongs to someone else). */
        REJECTED
    }

    public record Result(Outcome outcome, String jti, String family) {
        static Result rejected(Outcome outcome) {
            return new Result(outcome, null, null);
        }
    }

    private final RefreshSessionRepository refreshSessionRepository;
    private final MemberRepository memberRepository;
    private final JwtTokenProvider jwtTokenProvider;
    private final Clock clock;

    private WebPushSubscriptionRepository webPushSubscriptions;

    // Setter injection keeps the constructor stable; null (hand-built in tests) means no web push to clean.
    @Autowired(required = false)
    public void setWebPushSubscriptions(WebPushSubscriptionRepository webPushSubscriptions) {
        this.webPushSubscriptions = webPushSubscriptions;
    }

    public RefreshSessionService(RefreshSessionRepository refreshSessionRepository,
                                 MemberRepository memberRepository,
                                 JwtTokenProvider jwtTokenProvider,
                                 Clock clock) {
        this.refreshSessionRepository = refreshSessionRepository;
        this.memberRepository = memberRepository;
        this.jwtTokenProvider = jwtTokenProvider;
        this.clock = clock;
    }

    /**
     * Starts a new family for a fresh login (or for a legacy token accepted under the grace rule).
     * Past {@link #MAX_ACTIVE_SESSIONS} live sessions, the ones used longest ago are revoked: every
     * refresh replaces a family's live row, so the oldest live rows are the idlest devices.
     */
    public Result openSession(String studentId, boolean rememberMe) {
        // Locked like a revocation, so two logins at once cannot both count themselves under the cap.
        memberRepository.findWithLockByStudentId(studentId);
        String jti = JwtTokenProvider.newSessionId();
        insert(jti, jti, studentId, rememberMe);
        LocalDateTime now = LocalDateTime.now(clock);
        List<RefreshSession> live = refreshSessionRepository
                .findByStudentIdAndRevokedAtIsNullAndExpiresAtAfterOrderByIdAsc(studentId, now);
        for (int i = 0; i < live.size() - MAX_ACTIVE_SESSIONS; i++) {
            String evicted = live.get(i).getFamily();
            refreshSessionRepository.revokeFamilyAs(evicted, EVICTED_BY_SESSION_CAP, now);
            if (webPushSubscriptions != null) {
                webPushSubscriptions.deleteBySessionFamily(evicted);
            }
        }
        return new Result(Outcome.ROTATED, jti, jti);
    }

    /** Rotates the presented refresh token, or explains why it was refused. */
    public Result rotate(String studentId, String jti, String family, boolean rememberMe) {
        if (jti == null || family == null) {
            return Result.rejected(Outcome.REJECTED);
        }
        memberRepository.findWithLockByStudentId(studentId);
        LocalDateTime now = LocalDateTime.now(clock);
        Optional<RefreshSession> found = refreshSessionRepository.findByJti(jti);
        if (found.isEmpty()) {
            return Result.rejected(Outcome.REJECTED);
        }
        RefreshSession session = found.get();
        if (!session.getStudentId().equals(studentId) || !session.getFamily().equals(family)) {
            return Result.rejected(Outcome.REJECTED);
        }
        if (session.getRevokedAt() != null) {
            if (EVICTED_BY_SESSION_CAP.equals(session.getReplacedBy())) {
                return Result.rejected(Outcome.REJECTED);
            }
            if (isBenignRace(session, now)) {
                return Result.rejected(Outcome.RACE_LOSER);
            }
            revokeFamily(session.getFamily());
            log.warn("Refresh-token reuse detected for {} — revoked session family {}",
                    mask(studentId), session.getFamily());
            return Result.rejected(Outcome.REUSE_DETECTED);
        }
        if (session.getExpiresAt().isBefore(now)) {
            return Result.rejected(Outcome.REJECTED);
        }

        String newJti = JwtTokenProvider.newSessionId();
        if (refreshSessionRepository.claimForRotation(jti, newJti, now) == 0) {
            // Another request rotated this exact token between our read and this update.
            return Result.rejected(Outcome.RACE_LOSER);
        }
        insert(newJti, session.getFamily(), studentId, rememberMe);
        return new Result(Outcome.ROTATED, newJti, session.getFamily());
    }

    /**
     * Revokes one device's session. Used by logout. The member is taken from the family's own rows,
     * so the caller's token (possibly expired) only has to name the family.
     */
    public void revokeFamily(String family) {
        if (family == null) {
            return;
        }
        refreshSessionRepository.findFirstByFamily(family)
                .ifPresent(session -> memberRepository.findWithLockByStudentId(session.getStudentId()));
        refreshSessionRepository.revokeFamily(family, LocalDateTime.now(clock));
        // The device's push subscription belongs to this login: it must not outlive it.
        if (webPushSubscriptions != null) {
            webPushSubscriptions.deleteBySessionFamily(family);
        }
    }

    /** Revokes every session of the member — password change, admin password reset, bans. */
    public void revokeAllForStudent(String studentId) {
        if (studentId != null) {
            memberRepository.findWithLockByStudentId(studentId);
            refreshSessionRepository.revokeAllForStudent(studentId, LocalDateTime.now(clock));
            if (webPushSubscriptions != null) {
                webPushSubscriptions.deleteByStudentId(studentId);
            }
        }
    }

    /** Deletes every session row of the member — withdrawal / admin delete. */
    public void deleteAllForStudent(String studentId) {
        if (studentId != null) {
            refreshSessionRepository.deleteByStudentId(studentId);
            if (webPushSubscriptions != null) {
                webPushSubscriptions.deleteByStudentId(studentId);
            }
        }
    }

    private boolean isBenignRace(RefreshSession session, LocalDateTime now) {
        return session.getReplacedBy() != null
                && session.getRevokedAt().isAfter(now.minus(BENIGN_RACE_WINDOW));
    }

    private void insert(String jti, String family, String studentId, boolean rememberMe) {
        LocalDateTime expiresAt = LocalDateTime.now(clock).plus(jwtTokenProvider.refreshLifetime(rememberMe));
        refreshSessionRepository.save(new RefreshSession(jti, family, studentId, rememberMe, expiresAt));
    }

    private static String mask(String studentId) {
        if (studentId == null || studentId.length() <= 3) {
            return "***";
        }
        return studentId.substring(0, 3) + "***";
    }
}
