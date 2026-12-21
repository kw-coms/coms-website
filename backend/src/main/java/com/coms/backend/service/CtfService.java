package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.Permission;
import com.coms.backend.dto.CtfDto.*;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.SlidingWindowRateLimiter;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.http.HttpHeaders;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.sql.Timestamp;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

@Service
@Transactional(readOnly = true)
public class CtfService {
    /** A difficulty is shown on the list only once this many members voted. */
    static final int VOTED_TIER_MIN = 3;
    static final int MAX_COMMENT_LENGTH = 1000;
    static final int MAX_COMMENTS_PER_CHALLENGE = 500;
    static final int MAX_COMMENTS_PER_MEMBER = 20;
    private static final Pattern CONTROL = Pattern.compile("[\\x00-\\x09\\x0B-\\x1F\\x7F-\\x9F]");
    static final Pattern FLAG = Pattern.compile("COMS\\{[a-z0-9_]{3,80}}");
    private final CtfCatalog catalog;
    private final JdbcClient jdbc;
    private final MemberRepository members;
    private final SlidingWindowRateLimiter submissions;
    private final SlidingWindowRateLimiter commentPosts;
    private final PermissionService permissions;
    private final Clock clock;
    private final CtfLabCatalog labCatalog;
    private final CtfLabService labs;
    private final CtfAggregateCache aggregateCache = new CtfAggregateCache();

    public CtfService(CtfCatalog catalog, JdbcClient jdbc, MemberRepository members, PermissionService permissions, Clock clock,
                      CtfLabCatalog labCatalog, CtfLabService labs) {
        this.labCatalog = labCatalog;
        this.labs = labs;
        this.permissions = permissions;
        this.clock = clock;
        this.catalog = catalog;
        this.jdbc = jdbc;
        this.members = members;
        submissions = new SlidingWindowRateLimiter(12, Duration.ofMinutes(1), clock);
        commentPosts = new SlidingWindowRateLimiter(6, Duration.ofMinutes(1), clock);
    }

    public List<CtfSummary> listChallenges() {
        var aggregates = aggregateCache.get(this::loadAggregates);
        var counts = aggregates.solves();
        var votes = aggregates.votes();
        return catalog.all().stream().filter(item -> !hidden(item.id())).map(item -> summary(item, counts.getOrDefault(item.id(), 0), votes.get(item.id()))).toList();
    }

    private CtfAggregateCache.Aggregates loadAggregates() {
        Map<String, Integer> counts = new HashMap<>();
        jdbc.sql("SELECT challenge_id, COUNT(*) FROM ctf_solves GROUP BY challenge_id")
                .query((rs, row) -> {
                    counts.put(rs.getString(1), rs.getInt(2));
                    return row;
                }).list();
        Map<String, List<Integer>> votes = new HashMap<>();
        // Only challenges that show a voted tier are read; the public list must not scan every vote row.
        jdbc.sql("""
                SELECT challenge_id, tier FROM ctf_tier_votes
                WHERE challenge_id IN (SELECT challenge_id FROM ctf_tier_votes GROUP BY challenge_id HAVING COUNT(*) >= :min)
                ORDER BY challenge_id, tier""").param("min", VOTED_TIER_MIN)
                .query((rs, row) -> {
                    votes.computeIfAbsent(rs.getString(1), key -> new ArrayList<>()).add(rs.getInt(2));
                    return row;
                }).list();
        return new CtfAggregateCache.Aggregates(counts, votes);
    }

    /** Drops the cached list numbers; for tests, which roll back and so never reach the after-commit eviction. */
    public void clearAggregateCache() {
        aggregateCache.clear();
    }

    public CtfDetail challenge(String studentId, String id) {
        var item = required(id);
        int solved = jdbc.sql("SELECT COUNT(*) FROM ctf_solves WHERE challenge_id = :id")
                .param("id", id).query(Integer.class).single();
        var recent = jdbc.sql(SOLVER_SELECT + " WHERE s.challenge_id = :id ORDER BY s.id DESC LIMIT 5").param("id", id).query(SOLVER_ROW).list();
        var first = solved == 0 ? null : jdbc.sql(SOLVER_SELECT + " WHERE s.challenge_id = :id ORDER BY s.id LIMIT 1").param("id", id).query(SOLVER_ROW).optional().orElse(null);
        // A write-up is a spoiler: only a member who solved it gets it.
        String explanation = item.explanation() != null && solved(studentId, id) ? item.explanation() : null;
        return new CtfDetail(summary(item, solved, tiers(id)), item.briefing(), item.hint(), item.flagFormat(), item.artifacts(), item.attachments(),
                item.author(), item.source(), item.sourceUrl(), item.publishedAt(), explanation, first, recent, labIdFor(id));
    }

    /** The live lab of a challenge, or null while labs are off or the challenge has none: the page shows no lab panel then. */
    String labIdFor(String challengeId) {
        var lab = labs.enabled() ? labCatalog.forChallenge(challengeId) : null;
        return lab == null ? null : lab.id();
    }

    private static final String SOLVER_SELECT = "SELECT m.name, s.solved_at, m.profile_id, m.generation, m.student_id FROM ctf_solves s JOIN members m ON m.student_id = s.student_id";
    private static final org.springframework.jdbc.core.RowMapper<CtfSolver> SOLVER_ROW =
            (rs, row) -> solver(rs);

    private static CtfSolver solver(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new CtfSolver(rs.getString(1), rs.getTimestamp(2).toLocalDateTime(), rs.getString(3),
                CommunityDisplayNames.generationNumber(rs.getString(4), rs.getString(5)));
    }

    /** A listed attachment, streamed from the classpath. Only a name in the challenge's own list resolves, so no request text reaches the lookup. */
    public record Download(Resource resource, long size) {}

    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public Download attachment(String id, String name) {
        var item = required(id);
        var file = item.attachments().stream().filter(candidate -> candidate.name().equals(name)).findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        return new Download(new ClassPathResource("ctf/files/" + item.id() + "/" + file.name()), file.size());
    }

    /**
     * First solvers first, by insert order: solved_at is the transaction start, so a solve that waited on a lock
     * could carry an earlier time. Capped because the list is a leaderboard, not an export.
     */
    public List<CtfSolver> solvers(String id) {
        required(id);
        return jdbc.sql("""
                SELECT m.name, s.solved_at, m.profile_id, m.generation, m.student_id FROM ctf_solves s JOIN members m ON m.student_id = s.student_id
                WHERE s.challenge_id = :id ORDER BY s.id LIMIT 100""")
                .param("id", id)
                .query((rs, row) -> solver(rs)).list();
    }

    public CtfVote vote(String studentId, String id) {
        required(id);
        requireMember(studentId);
        return voteView(studentId, id);
    }

    @Transactional
    public CtfVote putVote(String studentId, String id, CtfVoteRequest request) {
        required(id);
        requireMember(studentId);
        Number given = request == null ? null : request.tier();
        // A fractional tier such as 31.9 is refused rather than silently rounded down.
        if (given == null || given.doubleValue() != Math.rint(given.doubleValue()) || given.doubleValue() < 1 || given.doubleValue() > CtfCatalog.MAX_TIER)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "난이도를 다시 선택해 주세요.");
        int tier = given.intValue();
        if (!solved(studentId, id))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "이 문제를 해결한 회원만 투표할 수 있어요.");
        // Account lock serializes this member's writes, so update-then-insert cannot collide on the key.
        members.findWithLockByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        int updated = jdbc.sql("UPDATE ctf_tier_votes SET tier = :tier, updated_at = CURRENT_TIMESTAMP WHERE student_id = :studentId AND challenge_id = :id")
                .param("tier", tier).param("studentId", studentId).param("id", id).update();
        if (updated == 0)
            jdbc.sql("INSERT INTO ctf_tier_votes (student_id, challenge_id, tier) VALUES (:studentId, :id, :tier)")
                    .param("studentId", studentId).param("id", id).param("tier", tier).update();
        aggregateCache.evict();
        return voteView(studentId, id);
    }

    public CtfComments comments(String studentId, String id) {
        required(id);
        var member = requireMember(studentId);
        int total = count("SELECT COUNT(*) FROM ctf_comments WHERE challenge_id = :id", id, null);
        if (!canDiscuss(member, id)) return new CtfComments(false, false, total, List.of());
        List<CtfComment> newestFirst = jdbc.sql("""
                SELECT c.id, m.name, c.content, c.created_at, c.student_id, m.generation, m.profile_id
                FROM ctf_comments c JOIN members m ON m.student_id = c.student_id
                WHERE c.challenge_id = :id ORDER BY c.id DESC LIMIT :limit""")
                .param("id", id).param("limit", MAX_COMMENTS_PER_CHALLENGE)
                .query((rs, row) -> new CtfComment(rs.getString(1), rs.getString(2), rs.getString(3),
                        rs.getTimestamp(4).getTime(), studentId.equals(rs.getString(5)), rs.getString(7),
                        CommunityDisplayNames.generationNumber(rs.getString(6), rs.getString(5)))).list();
        var oldestFirst = new ArrayList<>(newestFirst);
        Collections.reverse(oldestFirst);
        return new CtfComments(true, true, total, oldestFirst);
    }

    @Transactional
    public CtfComment postComment(String studentId, String id, CtfCommentRequest request) {
        required(id);
        var member = requireMember(studentId);
        String raw = request == null || request.content() == null ? "" : request.content();
        // Bound the raw size before any scan so a huge body cannot burn CPU; the trim itself is linear.
        String content = raw.length() > MAX_COMMENT_LENGTH * 4 ? raw : trimEdges(raw);
        if (content.isEmpty() || content.length() > MAX_COMMENT_LENGTH || CONTROL.matcher(content).find())
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "후기는 1자 이상 1000자 이하로, 제어 문자 없이 적어 주세요.");
        if (!canDiscuss(member, id))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "이 문제를 해결한 회원만 후기를 남길 수 있어요.");
        if (!commentPosts.tryAcquire(studentId))
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "후기를 너무 빨리 남기고 있어요. 잠시 후 다시 시도해 주세요.");
        // Account lock serializes this member's posts so the per-member cap cannot be raced past.
        members.findWithLockByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        // ponytail: the per-challenge cap is soft (concurrent posts by different members can exceed it by a few);
        // add a per-challenge lock if it ever matters. The per-member cap is exact under the account lock.
        // Caps refuse the new post; an existing comment is never removed to make room.
        if (count("SELECT COUNT(*) FROM ctf_comments WHERE challenge_id = :id", id, null) >= MAX_COMMENTS_PER_CHALLENGE)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이 문제의 후기가 가득 찼어요. 관리자에게 문의해 주세요.");
        if (count("SELECT COUNT(*) FROM ctf_comments WHERE challenge_id = :id AND student_id = :studentId", id, studentId) >= MAX_COMMENTS_PER_MEMBER)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "한 문제에는 후기를 20개까지 남길 수 있어요. 이전 후기를 지우고 다시 남겨 주세요.");
        var at = Timestamp.from(clock.instant());
        var keys = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO ctf_comments (challenge_id, student_id, content, created_at) VALUES (:id, :studentId, :content, :at)")
                .param("id", id).param("studentId", studentId).param("content", content).param("at", at)
                .update(keys, "id");
        return new CtfComment(String.valueOf(keys.getKey().longValue()), member.getName(), content, at.getTime(), true,
                member.getProfileId(), CommunityDisplayNames.generationNumber(member.getGeneration(), studentId));
    }

    @Transactional
    public void deleteComment(String studentId, String id, String commentId) {
        required(id);
        var member = requireMember(studentId);
        long key;
        try { key = Long.parseLong(commentId); }
        catch (NumberFormatException invalid) { throw notFoundComment(); }
        var owner = jdbc.sql("SELECT student_id FROM ctf_comments WHERE id = :key AND challenge_id = :id")
                .param("key", key).param("id", id).query(String.class).optional().orElseThrow(CtfService::notFoundComment);
        if (!owner.equals(studentId) && !permissions.has(member, Permission.COMMUNITY_MODERATE))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "내 후기만 지울 수 있어요.");
        jdbc.sql("DELETE FROM ctf_comments WHERE id = :key").param("key", key).update();
    }

    public CtfProgress progress(String studentId) {
        requireMember(studentId);
        return new CtfProgress(jdbc.sql("SELECT challenge_id FROM ctf_solves WHERE student_id = :studentId ORDER BY solved_at, id")
                .param("studentId", studentId).query(String.class).list());
    }

    /** Counts one submission. The controller calls this before {@link #submit}, so a throttled guess never opens a transaction. */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public void acquireSubmission(String studentId, String id) {
        required(id); // an unknown challenge is a 404 and costs no quota
        if (submissions.tryAcquire(studentId))
            return;
        // ponytail: the window is one minute, so that is the longest wait; exact time-to-free needs a limiter API.
        throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "제출이 많습니다. 잠시 후 다시 시도해주세요.") {
            @Override public HttpHeaders getHeaders() {
                var headers = new HttpHeaders();
                headers.set(HttpHeaders.RETRY_AFTER, "60");
                return headers;
            }
        };
    }

    @Transactional
    public CtfVerdict submit(String studentId, String id, CtfSubmission submission) {
        var item = required(id);
        var member = requireMember(studentId);
        // A live lab's challenge is graded by the flag of the member's own instance, never by a digest.
        var lab = labCatalog.forChallenge(id);
        // No digest (for a lab: labs off, or no key) on this server (see CtfCatalog, CtfLabService): say so, count nothing as a wrong attempt, reveal nothing.
        if (lab == null ? item.answerDigest() == null : !labs.flagsReady())
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "이 문제의 채점을 준비하고 있어요. 잠시 뒤에 다시 제출해 주세요.");
        String candidate = submission == null || submission.flag() == null ? "" : submission.flag().trim();
        if (!FLAG.matcher(candidate).matches()) return new CtfVerdict(false, false);
        boolean correct = lab == null
                ? MessageDigest.isEqual(digest(id, candidate), HexFormat.of().parseHex(item.answerDigest()))
                : labs.acceptsFlag(member.getId(), lab.id(), candidate);
        if (!correct) return new CtfVerdict(false, false);

        // Account lock serializes repeat solves before the unique row is inserted.
        members.findWithLockByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        int existing = jdbc.sql("SELECT COUNT(*) FROM ctf_solves WHERE student_id = :studentId AND challenge_id = :challengeId")
                .param("studentId", studentId).param("challengeId", id).query(Integer.class).single();
        if (existing != 0) return new CtfVerdict(true, false);
        jdbc.sql("INSERT INTO ctf_solves (student_id, challenge_id) VALUES (:studentId, :challengeId)")
                .param("studentId", studentId).param("challengeId", id).update();
        aggregateCache.evict();
        return new CtfVerdict(true, true);
    }

    /** A lab's challenge does not exist for members while labs are off: no list entry, and 404 on every route. */
    private boolean hidden(String challengeId) {
        return !labs.enabled() && labCatalog.forChallenge(challengeId) != null;
    }

    private CtfCatalog.Source required(String id) {
        var item = catalog.get(id);
        if (item == null || hidden(id)) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "문제를 찾을 수 없습니다.");
        return item;
    }

    private static ResponseStatusException notFoundComment() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "후기를 찾을 수 없어요.");
    }

    private int count(String sql, String id, String studentId) {
        var statement = jdbc.sql(sql).param("id", id);
        if (studentId != null) statement = statement.param("studentId", studentId);
        return statement.query(Integer.class).single();
    }

    private boolean solved(String studentId, String id) {
        return count("SELECT COUNT(*) FROM ctf_solves WHERE challenge_id = :id AND student_id = :studentId", id, studentId) > 0;
    }

    /** Solvers and moderators (ADMIN, or COMMUNITY_MODERATE as used for other moderation) read and write comments. */
    private boolean canDiscuss(Member member, String id) {
        return solved(member.getStudentId(), id) || permissions.has(member, Permission.COMMUNITY_MODERATE);
    }

    private List<Integer> tiers(String id) {
        return jdbc.sql("SELECT tier FROM ctf_tier_votes WHERE challenge_id = :id ORDER BY tier")
                .param("id", id).query(Integer.class).list();
    }

    /** Same rounding as the algorithm judge: the mean of the two middle votes when the count is even. */
    private static Integer median(List<Integer> sorted) {
        if (sorted.isEmpty()) return null;
        int low = sorted.get((sorted.size() - 1) / 2), high = sorted.get(sorted.size() / 2);
        return (int) Math.floor((low + high) / 2.0 + 0.5);
    }

    private CtfVote voteView(String studentId, String id) {
        var tiers = tiers(id);
        Integer own = jdbc.sql("SELECT tier FROM ctf_tier_votes WHERE challenge_id = :id AND student_id = :studentId")
                .param("id", id).param("studentId", studentId).query(Integer.class).optional().orElse(null);
        return new CtfVote(tiers.size(), median(tiers), own, solved(studentId, id));
    }

    private Member requireMember(String studentId) {
        var member = members.findByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        if (!member.getRole().isAtLeast(Member.Role.ASSOCIATE))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        return member;
    }

    private static CtfSummary summary(CtfCatalog.Source item, int solvedCount, List<Integer> votes) {
        int points = switch (item.difficulty()) {
            case "BEGINNER" -> 100;
            case "INTERMEDIATE" -> 200;
            case "ADVANCED" -> 300;
            default -> throw new IllegalStateException("Unknown CTF difficulty");
        };
        boolean voted = votes != null && votes.size() >= VOTED_TIER_MIN;
        return new CtfSummary(item.id(), item.number(), item.title(), item.category(), item.difficulty(), points, item.summary(),
                solvedCount, item.tier(), voted ? votes.size() : null, voted ? median(votes) : null);
    }

    static byte[] digest(String id, String flag) {
        try {
            return MessageDigest.getInstance("SHA-256").digest((id + "\n" + flag).getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException("SHA-256 is unavailable", impossible);
        }
    }

    /** Drops leading and trailing whitespace, Unicode space separators (NBSP, U+3000) and BOM, matching JS trim(). */
    static String trimEdges(String value) {
        int start = 0, end = value.length();
        while (start < end && isEdgeSpace(value.charAt(start))) start++;
        while (end > start && isEdgeSpace(value.charAt(end - 1))) end--;
        return value.substring(start, end);
    }

    private static boolean isEdgeSpace(char c) {
        return Character.isWhitespace(c) || Character.isSpaceChar(c) || c == '\uFEFF';
    }
}
