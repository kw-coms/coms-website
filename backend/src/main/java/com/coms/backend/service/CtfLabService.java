package com.coms.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Live-lab instances and their quotas (docs/ctf-live-labs.md sections 2 and 6). Starting, stopping and the access
 * check answer 404 while {@code CTF_LABS_ENABLED} is off, so no lab is reachable until it is turned on. The containers
 * are coms-labd's ({@link LabdClient}); this table is the one record of who owns which instance.
 */
@Service
public class CtfLabService {
    static final Duration LIFETIME = Duration.ofMinutes(60);
    static final Duration IDLE = Duration.ofMinutes(15);
    static final int STARTS_PER_HOUR = 6;
    /** A flag still counts this long after its instance ended, so a stop or expiry just before submitting costs nothing. */
    static final Duration FLAG_GRACE = Duration.ofMinutes(10);
    static final String RUNNING = "running";
    /** Inserted before labd is asked to start it; holds the member's slot and a global place until it runs or fails. */
    static final String STARTING = "starting";
    /** A start still "starting" this long after it began was cut short (the backend stopped mid-start). */
    static final Duration START_TIMEOUT = Duration.ofMinutes(2);
    private static final Logger log = LoggerFactory.getLogger(CtfLabService.class);
    /** Exactly what nginx captures from /ctf-lab/i/<id>/ and what {@link #newId} makes. */
    static final Pattern INSTANCE_ID = Pattern.compile("[0-9a-f]{16}");
    /** last_seen_at is written at most this often per instance: lab pages fetch many files, and the idle limit is minutes. */
    static final Duration SEEN_EVERY = Duration.ofSeconds(30);

    private final boolean enabled;
    private final int maxRunning;
    private final CtfLabCatalog catalog;
    private final CtfLabFlags flags;
    private final LabdClient labd;
    private final JdbcClient jdbc;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();

    public CtfLabService(@Value("${coms.ctf.labs.enabled:false}") boolean enabled, @Value("${coms.ctf.labs.max-global:8}") int maxRunning,
                         CtfLabCatalog catalog, CtfLabFlags flags, LabdClient labd, JdbcClient jdbc,
                         PlatformTransactionManager transactions, Clock clock) {
        this.enabled = enabled;
        this.maxRunning = maxRunning;
        this.catalog = catalog;
        this.flags = flags;
        this.labd = labd;
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(transactions);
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
     * The row goes in as {@link #STARTING} under the start lock; labd is asked outside any transaction (it waits for the
     * lab's socket to answer); then the row becomes {@link #RUNNING}. A failed start is stopped and answered 503.
     */
    public Instance start(String studentId, String labId) {
        if (!enabled || catalog.get(labId) == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        long memberId = jdbc.sql("SELECT id FROM members WHERE student_id = :studentId").param("studentId", studentId)
                .query(Long.class).optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        // Lock-free first look: a member already at the hourly limit is refused without queuing behind the lock below
        // (and holding a pooled connection there). The count under the lock stays the verdict.
        if (recentStarts(memberId, clock.instant()) >= STARTS_PER_HOUR) throw tooManyStarts();
        // Without the flag key or the labd secret nothing can run: refused before the start is counted.
        if (!flags.ready() || !labd.ready()) throw unavailable();
        Reserved reserved = tx.execute(status -> reserve(memberId, labId));
        String id = reserved.instance().id();
        // The replaced instance first, so labd's own cap does not count it.
        for (String replaced : reserved.replaced()) stopContainer(replaced);
        try {
            labd.start(labId, id, flags.flag(labId, memberId, id));
        } catch (IOException | RuntimeException failed) {
            log.warn("CTF labs: labd did not start instance {}: {}", id, failed.getMessage());
            // Like the catch below: a database failure here must not skip the stop, nor turn the 503 into a 500.
            try {
                end(id, "state = 'starting'", clock.instant());
            } catch (RuntimeException alsoFailed) {
                log.warn("CTF labs: instance {} stays for the sweep to end: {}", id, alsoFailed.getMessage());
            }
            stopContainer(id);
            throw unavailable();
        }
        try {
            // Zero rows: a newer start of the same member (or a stop) ended it while labd was starting it. Like two
            // starts in a row, this one answers with its instance, which is already stopped; only its container has to go.
            boolean running = tx.execute(status -> jdbc.sql("UPDATE ctf_lab_instance SET state = 'running' WHERE id = :id AND state = 'starting'")
                    .param("id", id).update()) == 1;
            if (!running) stopContainer(id);
            return jdbc.sql("SELECT * FROM ctf_lab_instance WHERE id = :id").param("id", id).query(INSTANCE).single();
        } catch (RuntimeException failed) {
            // The lab runs but the database failed after labd started it: no lab may outlive its row, so the row is
            // ended if the database lets it (the sweep ends it otherwise) and the container stops either way.
            log.warn("CTF labs: the database failed after labd started instance {}: {}", id, failed.getMessage());
            try {
                end(id, "state IN ('starting', 'running')", clock.instant());
            } catch (RuntimeException alsoFailed) {
                log.warn("CTF labs: instance {} stays for the sweep to end: {}", id, alsoFailed.getMessage());
            }
            stopContainer(id);
            throw unavailable();
        }
    }

    private record Reserved(Instance instance, List<String> replaced) {}

    /** The counts and the insert, as one step under the start lock (one transaction). */
    private Reserved reserve(long memberId, String labId) {
        // ponytail: one lock for every start; starts are a few an hour per member, so serializing them costs nothing.
        // Held to commit, it makes the counts below and the insert one step: two starts cannot both see a free place.
        jdbc.sql("SELECT id FROM ctf_lab_start_lock WHERE id = 1 FOR UPDATE").query(Integer.class).single();
        Instant now = clock.instant();
        if (recentStarts(memberId, now) >= STARTS_PER_HOUR) throw tooManyStarts();
        List<String> replaced = jdbc.sql("SELECT id FROM ctf_lab_instance WHERE running_member_id = :memberId")
                .param("memberId", memberId).query(String.class).list();
        // Rolled back with the rest if the start is refused below, so a refused start keeps the previous instance.
        jdbc.sql("UPDATE ctf_lab_instance SET state = 'stopped', running_member_id = NULL, expires_at = LEAST(expires_at, :now) WHERE running_member_id = :memberId")
                .param("now", Timestamp.from(now)).param("memberId", memberId).update();
        // A row past its end still says running until it is cleaned up, so the times decide what counts. A start
        // holds its place for START_TIMEOUT after it began, not for the idle limit: labd answers long before that, and
        // the sweep ends a start that is still "starting" after it.
        int running = jdbc.sql("""
                SELECT COUNT(*) FROM ctf_lab_instance
                WHERE (state = 'running' AND expires_at > :now AND last_seen_at > :idleSince)
                OR (state = 'starting' AND created_at > :startedAfter)""")
                .param("now", Timestamp.from(now)).param("idleSince", Timestamp.from(now.minus(IDLE)))
                .param("startedAfter", Timestamp.from(now.minus(START_TIMEOUT))).query(Integer.class).single();
        if (running >= maxRunning)
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "지금은 실습 자리가 모두 찼어요. 잠시 뒤에 다시 시도해 주세요.");
        var instance = new Instance(newId(), memberId, labId, STARTING, now, now.plus(LIFETIME), now);
        jdbc.sql("""
                INSERT INTO ctf_lab_instance (id, member_id, lab_id, state, running_member_id, created_at, expires_at, last_seen_at)
                VALUES (:id, :memberId, :labId, 'starting', :memberId, :createdAt, :expiresAt, :createdAt)""")
                .param("id", instance.id()).param("memberId", memberId).param("labId", labId)
                .param("createdAt", Timestamp.from(now)).param("expiresAt", Timestamp.from(instance.expiresAt())).update();
        return new Reserved(instance, replaced);
    }

    private static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "실습을 시작하지 못했어요. 잠시 뒤에 다시 시도해 주세요.");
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

    /** The member's own running instance that is still usable (not past its lifetime or idle limit), or null. Never another member's. */
    public Instance current(String studentId) {
        if (!enabled) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        Instant now = clock.instant();
        return jdbc.sql("SELECT i.* FROM ctf_lab_instance i JOIN members m ON m.id = i.member_id WHERE m.student_id = :studentId AND i.state = 'running' ORDER BY i.created_at DESC")
                .param("studentId", studentId).query(INSTANCE).list().stream().filter(i -> i.usableAt(now)).findFirst().orElse(null);
    }

    /**
     * Stops the member's own starting or running instance; anything else (another member's, unknown, already stopped)
     * is 404. The row is stopped first, so the lab is unreachable at once; the container goes after the commit.
     */
    public void stop(String studentId, String labId, String instanceId) {
        if (!enabled || catalog.get(labId) == null || instanceId == null || !INSTANCE_ID.matcher(instanceId).matches())
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        int stopped = jdbc.sql("""
                UPDATE ctf_lab_instance SET state = 'stopped', running_member_id = NULL, expires_at = LEAST(expires_at, :now)
                WHERE id = :id AND lab_id = :labId AND state IN ('starting', 'running') AND member_id = (SELECT id FROM members WHERE student_id = :studentId)""")
                .param("now", Timestamp.from(clock.instant())).param("id", instanceId).param("labId", labId).param("studentId", studentId).update();
        if (stopped == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        stopContainer(instanceId);
    }

    /**
     * Every minute (docs/ctf-live-labs.md section 2): ends instances past their lifetime or idle limit and starts that
     * never finished, stops their containers, then reconciles the table with labd's containers. A container whose row
     * is stopped or missing is stopped; a running row whose container is gone is ended. With labs switched off, every
     * instance ends. The first labd call that fails (labd down or timing out) ends the run's labd work, so one run waits
     * on a failing labd at most once; the next run retries what is left. labd's own janitor stops containers past their
     * expiry label even when this cannot reach it.
     */
    @Scheduled(initialDelayString = "${coms.ctf.labs.sweep-interval:PT1M}", fixedDelayString = "${coms.ctf.labs.sweep-interval:PT1M}")
    public void sweep() {
        // Off and no labd: nothing can be running, and a test or dev database may not even have the table.
        if (!enabled && !labd.ready()) return;
        Instant now = clock.instant();
        String ended = enabled
                ? "(state = 'running' AND (expires_at <= :now OR last_seen_at <= :idleSince)) OR (state = 'starting' AND created_at <= :startedBefore)"
                : "state IN ('starting', 'running')";
        List<String> candidates = jdbc.sql("SELECT id FROM ctf_lab_instance WHERE " + ended)
                .param("now", Timestamp.from(now)).param("idleSince", Timestamp.from(now.minus(IDLE)))
                .param("startedBefore", Timestamp.from(now.minus(START_TIMEOUT))).query(String.class).list();
        List<String> stopped = candidates.stream().filter(id -> end(id, "(" + ended + ")", now)).toList();
        if (!labd.ready()) return;
        for (String id : stopped) if (!sweepStop(id)) return;
        try {
            // Running rows first, then the containers: a row becomes running only after labd started its container, so
            // a row running before the list that is missing from it has lost its container.
            Set<String> running = new HashSet<>(jdbc.sql("SELECT id FROM ctf_lab_instance WHERE state = 'running'").query(String.class).list());
            Set<String> containers = labd.list();
            for (String id : containers) {
                // Read after the list: a container exists only once its row is in, so no row, or a stopped one, means no owner.
                String state = jdbc.sql("SELECT state FROM ctf_lab_instance WHERE id = :id").param("id", id).query(String.class).optional().orElse(null);
                if ((state == null || "stopped".equals(state)) && !sweepStop(id)) return;
            }
            for (String id : running) {
                if (containers.contains(id)) continue;
                end(id, "state = 'running'", now);
                if (!sweepStop(id)) return; // labd removes the files the container left
            }
        } catch (IOException | RuntimeException unreachable) {
            log.warn("CTF labs: could not reconcile with labd: {}", unreachable.getMessage());
        }
    }

    /** Stops the row if it still matches {@code condition}; true when this call stopped it. */
    private boolean end(String id, String condition, Instant now) {
        return jdbc.sql("UPDATE ctf_lab_instance SET state = 'stopped', running_member_id = NULL, expires_at = LEAST(expires_at, :now) WHERE id = :id AND " + condition)
                .param("now", Timestamp.from(now)).param("id", id).param("idleSince", Timestamp.from(now.minus(IDLE)))
                .param("startedBefore", Timestamp.from(now.minus(START_TIMEOUT))).update() == 1;
    }

    /** One labd stop for the sweep; false when labd failed, and the sweep leaves the rest to its next run. */
    private boolean sweepStop(String id) {
        try {
            labd.stop(id);
            return true;
        } catch (IOException | RuntimeException failed) {
            log.warn("CTF labs: labd did not stop instance {}; this sweep stops calling labd: {}", id, failed.getMessage());
            return false;
        }
    }

    /** Best effort: the row already says stopped, and the next sweep retries a container labd still lists. */
    private void stopContainer(String id) {
        try {
            labd.stop(id);
        } catch (IOException | RuntimeException failed) {
            log.warn("CTF labs: labd did not stop instance {}: {}", id, failed.getMessage());
        }
    }

    /** 8 random bytes as 16 lowercase hex: the id is the lab's address, so it must not be guessable. */
    private String newId() {
        byte[] bytes = new byte[8];
        random.nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }
}
