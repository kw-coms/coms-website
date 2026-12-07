package com.coms.backend.service;

import com.coms.backend.dto.CtfDto.*;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.SlidingWindowRateLimiter;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

@Service
@Transactional(readOnly = true)
public class CtfService {
    private static final Pattern FLAG = Pattern.compile("COMS\\{[a-z0-9_]{3,80}}");
    private final CtfCatalog catalog;
    private final JdbcClient jdbc;
    private final MemberRepository members;
    private final SlidingWindowRateLimiter submissions;

    public CtfService(CtfCatalog catalog, JdbcClient jdbc, MemberRepository members, Clock clock) {
        this.catalog = catalog;
        this.jdbc = jdbc;
        this.members = members;
        submissions = new SlidingWindowRateLimiter(12, Duration.ofMinutes(1), clock);
    }

    public List<CtfSummary> listChallenges() {
        Map<String, Integer> counts = new HashMap<>();
        jdbc.sql("SELECT challenge_id, COUNT(*) FROM ctf_solves GROUP BY challenge_id")
                .query((rs, row) -> {
                    counts.put(rs.getString(1), rs.getInt(2));
                    return row;
                }).list();
        return catalog.all().stream().map(item -> summary(item, counts.getOrDefault(item.id(), 0))).toList();
    }

    public CtfDetail challenge(String id) {
        var item = required(id);
        int solved = jdbc.sql("SELECT COUNT(*) FROM ctf_solves WHERE challenge_id = :id")
                .param("id", id).query(Integer.class).single();
        return new CtfDetail(summary(item, solved), item.briefing(), item.hint(), item.flagFormat(), item.artifacts());
    }

    /**
     * First solvers first, by insert order: solved_at is the transaction start, so a solve that waited on a lock
     * could carry an earlier time. Capped because the list is a leaderboard, not an export.
     */
    public List<CtfSolver> solvers(String id) {
        required(id);
        return jdbc.sql("""
                SELECT m.name, s.solved_at FROM ctf_solves s JOIN members m ON m.student_id = s.student_id
                WHERE s.challenge_id = :id ORDER BY s.id LIMIT 100""")
                .param("id", id)
                .query((rs, row) -> new CtfSolver(rs.getString(1), rs.getTimestamp(2).toLocalDateTime())).list();
    }

    public CtfProgress progress(String studentId) {
        requireMember(studentId);
        return new CtfProgress(jdbc.sql("SELECT challenge_id FROM ctf_solves WHERE student_id = :studentId ORDER BY solved_at, id")
                .param("studentId", studentId).query(String.class).list());
    }

    @Transactional
    public CtfVerdict submit(String studentId, String id, CtfSubmission submission) {
        var item = required(id);
        requireMember(studentId);
        if (!submissions.tryAcquire(studentId))
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "제출이 많습니다. 잠시 후 다시 시도해주세요.");
        String candidate = submission == null || submission.flag() == null ? "" : submission.flag().trim();
        if (!FLAG.matcher(candidate).matches()) return new CtfVerdict(false, false);
        boolean correct = MessageDigest.isEqual(digest(id, candidate), HexFormat.of().parseHex(item.answerDigest()));
        if (!correct) return new CtfVerdict(false, false);

        // Account lock serializes repeat solves before the unique row is inserted.
        members.findWithLockByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        int existing = jdbc.sql("SELECT COUNT(*) FROM ctf_solves WHERE student_id = :studentId AND challenge_id = :challengeId")
                .param("studentId", studentId).param("challengeId", id).query(Integer.class).single();
        if (existing != 0) return new CtfVerdict(true, false);
        jdbc.sql("INSERT INTO ctf_solves (student_id, challenge_id) VALUES (:studentId, :challengeId)")
                .param("studentId", studentId).param("challengeId", id).update();
        return new CtfVerdict(true, true);
    }

    private CtfCatalog.Source required(String id) {
        var item = catalog.get(id);
        if (item == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "문제를 찾을 수 없습니다.");
        return item;
    }

    private void requireMember(String studentId) {
        var member = members.findByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        if (!member.getRole().isAtLeast(com.coms.backend.domain.Member.Role.ASSOCIATE))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private static CtfSummary summary(CtfCatalog.Source item, int solvedCount) {
        int points = switch (item.difficulty()) {
            case "BEGINNER" -> 100;
            case "INTERMEDIATE" -> 200;
            case "ADVANCED" -> 300;
            default -> throw new IllegalStateException("Unknown CTF difficulty");
        };
        return new CtfSummary(item.id(), item.title(), item.category(), item.difficulty(), points, item.summary(), solvedCount, item.tier());
    }

    static byte[] digest(String id, String flag) {
        try {
            return MessageDigest.getInstance("SHA-256").digest((id + "\n" + flag).getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException("SHA-256 is unavailable", impossible);
        }
    }
}
