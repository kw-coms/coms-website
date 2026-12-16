package com.coms.backend.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.regex.Pattern;

/**
 * Live-lab instances and their quotas (docs/ctf-live-labs.md sections 2 and 6). Starting, stopping and the access
 * check answer 404 while {@code CTF_LABS_ENABLED} is off, so no lab is reachable until it is turned on.
 */
@Service
public class CtfLabService {
    static final Duration LIFETIME = Duration.ofMinutes(60);
    static final Duration IDLE = Duration.ofMinutes(15);
    static final int STARTS_PER_HOUR = 6;
    /** A flag still counts this long after its instance ended, so a stop or expiry just before submitting costs nothing. */
    static final Duration FLAG_GRACE = Duration.ofMinutes(10);
    static final String RUNNING = "running";
    /** Exactly what nginx captures from /ctf-lab/i/<id>/ and what {@link #newId} makes. */
    static final Pattern INSTANCE_ID = Pattern.compile("[0-9a-f]{16}");
    /** last_seen_at is written at most this often per instance: lab pages fetch many files, and the idle limit is minutes. */
    static final Duration SEEN_EVERY = Duration.ofSeconds(30);

    private final boolean enabled;
    private final int maxRunning;
    private final CtfLabCatalog catalog;
    private final CtfLabFlags flags;
    private final JdbcClient jdbc;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();

    public CtfLabService(@Value("${coms.ctf.labs.enabled:false}") boolean enabled, @Value("${coms.ctf.labs.max-global:8}") int maxRunning,
                         CtfLabCatalog catalog, CtfLabFlags flags, JdbcClient jdbc, Clock clock) {
        this.enabled = enabled;
        this.maxRunning = maxRunning;
        this.catalog = catalog;
        this.flags = flags;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    /** {@code expiresAt} is the fixed end of its lifetime; a stop moves it up to the moment of the stop. */
    public record Instance(String id, long memberId, String labId, String state, Instant createdAt, Instant expiresAt, Instant lastSeenAt) {
        /** When it stopped being usable: the end of its lifetime, or {@link #IDLE} after the last request, whichever is first. */
        public Instant endsAt() {
            Instant idle = lastSeenAt.plus(IDLE);
            return idle.isBefore(expiresAt) ? idle : expiresAt;
        }

        public boolean usableAt(Instant now) { return RUNNING.equals(state) && now.isBefore(endsAt()); }

        public boolean flagAcceptedAt(Instant now) { return now.isBefore(endsAt().plus(FLAG_GRACE)); }
    }

    private static final RowMapper<Instance> INSTANCE = (rs, row) -> new Instance(rs.getString("id"), rs.getLong("member_id"),
            rs.getString("lab_id"), rs.getString("state"), rs.getTimestamp("created_at").toInstant(),
            rs.getTimestamp("expires_at").toInstant(), rs.getTimestamp("last_seen_at").toInstant());

    public boolean enabled() { return enabled; }

    /** False while labs are off or this server has no lab key: no lab flag is graded then. */
    public boolean flagsReady() { return enabled && flags.ready(); }

    /**
     * Whether {@code flag} is the one handed to one of this member's instances of {@code labId} that is running or
     * ended less than {@link #FLAG_GRACE} ago. Another member's flag never matches: the member is part of the HMAC.
     */
    public boolean acceptsFlag(long memberId, String labId, String flag) {
        if (!enabled) return false;
        Instant now = clock.instant();
        byte[] given = flag.getBytes(StandardCharsets.UTF_8);
        // An instance never ends after expires_at, so this bound keeps every instance whose flag can still count.
        var candidates = jdbc.sql("SELECT * FROM ctf_lab_instance WHERE member_id = :memberId AND lab_id = :labId AND expires_at > :since")
                .param("memberId", memberId).param("labId", labId).param("since", Timestamp.from(now.minus(FLAG_GRACE)))
                .query(INSTANCE).list();
        boolean accepted = false;
        for (Instance instance : candidates)
            accepted |= instance.flagAcceptedAt(now)
                    && MessageDigest.isEqual(flags.flag(labId, memberId, instance.id()).getBytes(StandardCharsets.UTF_8), given);
        return accepted;
    }

    /**
     * Starts an instance of {@code labId} for the member: at most {@link #STARTS_PER_HOUR} starts an hour, one running
     * instance per member (a new start stops the previous one) and {@code coms.ctf.labs.max-global} running in all.
     */
    @Transactional
    public Instance start(String studentId, String labId) {
        if (!enabled || catalog.get(labId) == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        long memberId = jdbc.sql("SELECT id FROM members WHERE student_id = :studentId").param("studentId", studentId)
                .query(Long.class).optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        // Lock-free first look: a member already at the hourly limit is refused without queuing behind the lock below
        // (and holding a pooled connection there). The count under the lock stays the verdict.
        if (recentStarts(memberId, clock.instant()) >= STARTS_PER_HOUR) throw tooManyStarts();
        // ponytail: one lock for every start; starts are a few an hour per member, so serializing them costs nothing.
        // Held to commit, it makes the counts below and the insert one step: two starts cannot both see a free place.
        jdbc.sql("SELECT id FROM ctf_lab_start_lock WHERE id = 1 FOR UPDATE").query(Integer.class).single();
        Instant now = clock.instant();
        if (recentStarts(memberId, now) >= STARTS_PER_HOUR) throw tooManyStarts();
        // Rolled back with the rest if the start is refused below, so a refused start keeps the previous instance.
        jdbc.sql("UPDATE ctf_lab_instance SET state = 'stopped', running_member_id = NULL, expires_at = LEAST(expires_at, :now) WHERE running_member_id = :memberId")
                .param("now", Timestamp.from(now)).param("memberId", memberId).update();
        // A row past its end still says running until it is cleaned up, so the times decide what counts.
        int running = jdbc.sql("SELECT COUNT(*) FROM ctf_lab_instance WHERE state = 'running' AND expires_at > :now AND last_seen_at > :idleSince")
                .param("now", Timestamp.from(now)).param("idleSince", Timestamp.from(now.minus(IDLE))).query(Integer.class).single();
        if (running >= maxRunning)
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "지금은 실습 자리가 모두 찼어요. 잠시 뒤에 다시 시도해 주세요.");
        var instance = new Instance(newId(), memberId, labId, RUNNING, now, now.plus(LIFETIME), now);
        jdbc.sql("""
                INSERT INTO ctf_lab_instance (id, member_id, lab_id, state, running_member_id, created_at, expires_at, last_seen_at)
                VALUES (:id, :memberId, :labId, 'running', :memberId, :createdAt, :expiresAt, :createdAt)""")
                .param("id", instance.id()).param("memberId", memberId).param("labId", labId)
                .param("createdAt", Timestamp.from(now)).param("expiresAt", Timestamp.from(instance.expiresAt())).update();
        return instance;
    }

    private int recentStarts(long memberId, Instant now) {
        return jdbc.sql("SELECT COUNT(*) FROM ctf_lab_instance WHERE member_id = :memberId AND created_at > :since")
                .param("memberId", memberId).param("since", Timestamp.from(now.minus(Duration.ofHours(1)))).query(Integer.class).single();
    }

    private static ResponseStatusException tooManyStarts() {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "실습은 한 시간에 " + STARTS_PER_HOUR + "번까지 시작할 수 있어요. 잠시 뒤에 다시 시도해 주세요.");
    }

    /**
     * nginx {@code auth_request} for one lab request (docs/ctf-live-labs.md section 4). A malformed id, an unknown id
     * and another member's instance are all 404, decided before or by one owner-scoped query, so an id's existence is
     * never told. The owner's instance that has stopped or ended is 401. Otherwise the request is recorded for the
     * idle limit.
     */
    @Transactional
    public void authorize(String studentId, String instanceId) {
        if (!enabled || instanceId == null || !INSTANCE_ID.matcher(instanceId).matches()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        var instance = jdbc.sql("SELECT i.* FROM ctf_lab_instance i JOIN members m ON m.id = i.member_id WHERE i.id = :id AND m.student_id = :studentId")
                .param("id", instanceId).param("studentId", studentId).query(INSTANCE).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        Instant now = clock.instant();
        if (!instance.usableAt(now)) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        if (instance.lastSeenAt().isAfter(now.minus(SEEN_EVERY))) return;
        // The write repeats the check, so a stop or the idle cutoff that lands after the read above cannot be undone
        // by this request: an instance that has ended is never revived, and the answer is then 401, not 204.
        // GREATEST, not a "last_seen_at < :now" condition: a parallel request of the same page that wrote a later
        // time first must not turn this one into a 401.
        int seen = jdbc.sql("""
                UPDATE ctf_lab_instance SET last_seen_at = GREATEST(last_seen_at, :now)
                WHERE id = :id AND member_id = :memberId AND state = 'running' AND expires_at > :now
                AND last_seen_at > :idleSince""")
                .param("now", Timestamp.from(now)).param("id", instanceId).param("memberId", instance.memberId())
                .param("idleSince", Timestamp.from(now.minus(IDLE))).update();
        if (seen == 0) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
    }

    /** Stops the member's own running instance; anything else (another member's, unknown, already stopped) is 404. */
    @Transactional
    public void stop(String studentId, String labId, String instanceId) {
        if (!enabled || catalog.get(labId) == null || instanceId == null || !INSTANCE_ID.matcher(instanceId).matches())
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        int stopped = jdbc.sql("""
                UPDATE ctf_lab_instance SET state = 'stopped', running_member_id = NULL, expires_at = LEAST(expires_at, :now)
                WHERE id = :id AND lab_id = :labId AND state = 'running' AND member_id = (SELECT id FROM members WHERE student_id = :studentId)""")
                .param("now", Timestamp.from(clock.instant())).param("id", instanceId).param("labId", labId).param("studentId", studentId).update();
        if (stopped == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    /** 8 random bytes as 16 lowercase hex: the id is the lab's address, so it must not be guessable. */
    private String newId() {
        byte[] bytes = new byte[8];
        random.nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }
}
