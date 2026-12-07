package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.dto.CommunityReputationResponse;
import com.coms.backend.dto.MemberProfileDto.*;
import com.coms.backend.dto.StudyCourseProgressDto.CourseSummary;
import com.coms.backend.repository.MemberRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.net.URISyntaxException;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * The site-wide member profile: what a member writes about themselves, and a read-only summary of their CTF solves and
 * study progress. Members see each other's profiles (the club shows names to members); only the owner edits theirs.
 * Badges are computed here from the member's own records, so a client can feature only a badge the member has.
 */
@Service
@Transactional(readOnly = true)
public class MemberProfileService {
    public static final List<String> INTERESTS = List.of("알고리즘", "웹", "앱", "보안", "CTF", "리버싱", "포렌식", "AI", "게임", "임베디드", "디자인", "인프라");
    /** Signup choices that name a profile interest by another word ("아두이노" is embedded work). */
    private static final Map<String, String> SIGNUP_ALIASES = Map.of("아두이노", "임베디드");
    public static final Set<String> COLORS = Set.of("blue", "sky", "teal", "green", "amber", "rose", "violet", "slate");
    static final String DEFAULT_COLOR = "blue";
    /** Allowed hosts per link type; an empty set takes any https host. */
    private static final Map<String, Set<String>> LINK_HOSTS = Map.of(
            "GITHUB", Set.of("github.com", "www.github.com"),
            "BOJ", Set.of("acmicpc.net", "www.acmicpc.net", "solved.ac", "www.solved.ac"),
            "BLOG", Set.of(),
            "OTHER", Set.of());
    private static final String[] TIER_FAMILIES = {"브론즈", "실버", "골드", "플래티넘", "다이아몬드", "루비"};
    private static final int RECENT_CTF = 5;
    // Control characters (a newline is kept only in the bio), the bidi marks and overrides that can make text read
    // backwards (U+061C included), and U+2028/U+2029, which break a line without being a newline.
    private static final Pattern CONTROL = Pattern.compile("[\\p{Cc}\\u061C\\u200E\\u200F\\u2028\\u2029\\u202A-\\u202E\\u2066-\\u2069]");
    private static final Pattern BIO_CONTROL = Pattern.compile("[[\\p{Cc}&&[^\\n]]\\u061C\\u200E\\u200F\\u2028\\u2029\\u202A-\\u202E\\u2066-\\u2069]");
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final TypeReference<List<String>> STRINGS = new TypeReference<>() {};
    private static final TypeReference<List<Link>> LINKS = new TypeReference<>() {};

    private final JdbcClient jdbc;
    private final MemberRepository members;
    private final CommunityReputationService reputations;
    private final StudyCourseProgressService study;
    private final CtfCatalog catalog;

    public MemberProfileService(JdbcClient jdbc, MemberRepository members, CommunityReputationService reputations,
                                StudyCourseProgressService study, CtfCatalog catalog) {
        this.jdbc = jdbc;
        this.members = members;
        this.reputations = reputations;
        this.study = study;
        this.catalog = catalog;
    }

    public Profile get(String viewerId, String studentId) {
        Member target = members.findByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "회원을 찾을 수 없습니다."));
        CtfRead ctf = ctf(studentId);
        Study progress = study(studentId);
        List<Badge> badges = badges(viewerId, studentId, ctf, progress);
        Set<String> earned = new LinkedHashSet<>(badges.stream().map(Badge::id).toList());

        record Row(String headline, String bio, String interests, String links, String color, String featured) {}
        Row row = jdbc.sql("SELECT headline, bio, interests, links, color, featured_badges FROM member_profiles WHERE student_id = :studentId")
                .param("studentId", studentId)
                .query((rs, n) -> new Row(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6)))
                .optional().orElse(null);
        // Until the member saves a profile, it starts from the interests they picked at signup. Once saved, the saved
        // list stands, an emptied one included, so a member can clear what signup filled in.
        List<String> interests = row == null ? signupInterests(target.getInterests()) : read(row.interests(), STRINGS);
        if (row == null) row = new Row("", "", "[]", "[]", DEFAULT_COLOR, "[]");
        // A badge lost since it was featured (the catalog changed, a course gained a chapter) quietly drops out.
        List<String> featured = read(row.featured(), STRINGS).stream().filter(earned::contains).toList();
        return new Profile(target.getStudentId(), target.getName(), target.getGeneration(), studentId.equals(viewerId),
                row.headline(), row.bio(), interests, read(row.links(), LINKS),
                COLORS.contains(row.color()) ? row.color() : DEFAULT_COLOR, featured, badges, ctf.summary(), progress);
    }

    /**
     * The signup form stores interests as "웹,앱,기타:게임" (older builds wrote "기타: 알고리즘 / 디자인"). Keeps those that
     * name one of the profile's interests, in order and at most five; anything else is dropped.
     */
    static List<String> signupInterests(String stored) {
        if (stored == null) return List.of();
        Set<String> picked = new LinkedHashSet<>();
        for (String item : stored.split("[,/]")) {
            String value = item.strip();
            if (value.startsWith("기타:")) value = value.substring("기타:".length()).strip();
            value = SIGNUP_ALIASES.getOrDefault(value, value);
            if (INTERESTS.contains(value)) picked.add(value);
        }
        return picked.stream().limit(5).toList();
    }

    @Transactional
    public Profile update(String studentId, UpdateRequest request) {
        members.findWithLockByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."));
        if (request == null) throw badRequest("프로필 내용을 보내 주세요.");
        String headline = clean(request.headline(), CONTROL).replaceAll("\\s+", " ");
        String bio = clean(request.bio(), BIO_CONTROL).replaceAll("[ \\t]+\\n", "\n").replaceAll("\\n{3,}", "\n\n");
        if (headline.length() > 60) throw badRequest("한 줄 소개는 60자 이내로 적어 주세요.");
        if (bio.length() > 500) throw badRequest("자기소개는 500자 이내로 적어 주세요.");
        List<String> interests = distinct(request.interests(), 5, "관심 분야");
        if (!INTERESTS.containsAll(interests)) throw badRequest("관심 분야는 목록에서 골라 주세요.");
        List<Link> links = links(request.links());
        String color = request.color() == null ? DEFAULT_COLOR : request.color();
        if (!COLORS.contains(color)) throw badRequest("프로필 색은 목록에서 골라 주세요.");
        List<String> featured = distinct(request.featuredBadges(), 3, "대표 배지");
        Set<String> earned = new LinkedHashSet<>(badges(studentId, studentId, ctf(studentId), study(studentId)).stream().map(Badge::id).toList());
        if (!earned.containsAll(featured)) throw badRequest("가지고 있는 배지만 대표 배지로 고를 수 있습니다.");

        var params = Map.<String, Object>of("studentId", studentId, "headline", headline, "bio", bio,
                "interests", write(interests), "links", write(links), "color", color, "featured", write(featured));
        int updated = jdbc.sql("""
                UPDATE member_profiles SET headline = :headline, bio = :bio, interests = :interests, links = :links,
                color = :color, featured_badges = :featured, updated_at = CURRENT_TIMESTAMP WHERE student_id = :studentId""")
                .params(params).update();
        if (updated == 0) {
            jdbc.sql("""
                    INSERT INTO member_profiles (student_id, headline, bio, interests, links, color, featured_badges)
                    VALUES (:studentId, :headline, :bio, :interests, :links, :color, :featured)""")
                    .params(params).update();
        }
        return get(studentId, studentId);
    }

    /** The CTF summary plus the highest catalog tier among the solves, which decides the CTF badge. */
    private record CtfRead(Ctf summary, int hardestTier) {}

    private CtfRead ctf(String studentId) {
        record Solve(String id, LocalDateTime at) {}
        List<Solve> solves = jdbc.sql("SELECT challenge_id, solved_at FROM ctf_solves WHERE student_id = :studentId ORDER BY solved_at DESC, id DESC")
                .param("studentId", studentId)
                .query((rs, n) -> new Solve(rs.getString(1), rs.getTimestamp(2).toLocalDateTime())).list();
        Map<String, Integer> byCategory = new LinkedHashMap<>();
        List<CtfSolve> recent = new ArrayList<>();
        int solved = 0;
        int hardest = 0;
        for (Solve solve : solves) {
            CtfCatalog.Source item = catalog.get(solve.id());
            if (item == null) continue; // a retired challenge no longer counts
            solved++;
            hardest = Math.max(hardest, item.tier());
            byCategory.merge(item.category(), 1, Integer::sum);
            if (recent.size() < RECENT_CTF) recent.add(new CtfSolve(item.id(), item.number(), item.title(), item.category(), solve.at()));
        }
        return new CtfRead(new Ctf(solved, byCategory, recent), hardest);
    }

    private Study study(String studentId) {
        List<CourseSummary> courses = study.summary(studentId);
        return new Study(courses.stream().mapToInt(CourseSummary::chaptersDone).sum(),
                courses.stream().mapToInt(CourseSummary::practicesDone).sum(),
                (int) courses.stream().filter(CourseSummary::completed).count(), courses);
    }

    private List<Badge> badges(String viewerId, String studentId, CtfRead ctf, Study progress) {
        List<Badge> badges = new ArrayList<>();
        CommunityReputationResponse reputation = reputations.reputation(viewerId, studentId);
        if (!"NEWCOMER".equals(reputation.tier()))
            badges.add(new Badge("community:" + reputation.tier().toLowerCase(Locale.ROOT), "COMMUNITY", "커뮤니티 " + reputation.tierLabel()));
        if (ctf.hardestTier() > 0) {
            int family = Math.min((ctf.hardestTier() - 1) / 5, TIER_FAMILIES.length - 1);
            badges.add(new Badge("ctf:" + family, "CTF", "CTF " + TIER_FAMILIES[family]));
        }
        for (CourseSummary course : progress.courses())
            if (course.completed()) badges.add(new Badge("study:" + course.courseId(), "STUDY", "강의 완주"));
        return badges;
    }

    private static List<Link> links(List<LinkRequest> requested) {
        if (requested == null) return List.of();
        if (requested.size() > 4) throw badRequest("링크는 4개까지 넣을 수 있습니다.");
        List<Link> links = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();
        for (LinkRequest link : requested) {
            if (link == null || link.type() == null || !LINK_HOSTS.containsKey(link.type())) throw badRequest("링크 종류를 골라 주세요.");
            String url = link.url() == null ? "" : link.url().strip();
            if (url.length() > 200) throw badRequest("링크 주소는 200자 이내로 적어 주세요.");
            // new URI() takes a raw U+202E; a direction override in a link would make its label read backwards.
            if (CONTROL.matcher(url).find()) throw badRequest("링크 주소가 올바르지 않습니다.");
            if (!seen.add(url)) throw badRequest("같은 링크를 두 번 넣을 수 없습니다.");
            URI uri;
            try { uri = new URI(url); }
            catch (URISyntaxException e) { throw badRequest("링크 주소가 올바르지 않습니다."); }
            if (!"https".equals(uri.getScheme()) || uri.getRawAuthority() == null || uri.getHost() == null || uri.getRawUserInfo() != null
                    || uri.getPort() == 0 || uri.getPort() > 65535)
                throw badRequest("링크는 https:// 로 시작하는 주소만 넣을 수 있습니다.");
            Set<String> hosts = LINK_HOSTS.get(link.type());
            if (!hosts.isEmpty() && !hosts.contains(uri.getHost().toLowerCase(Locale.ROOT)))
                throw badRequest("GITHUB".equals(link.type()) ? "GitHub 링크는 github.com 주소여야 합니다." : "백준 링크는 acmicpc.net 또는 solved.ac 주소여야 합니다.");
            links.add(new Link(link.type(), url));
        }
        return links;
    }

    private static List<String> distinct(List<String> values, int max, String label) {
        if (values == null) return List.of();
        List<String> unique = List.copyOf(new LinkedHashSet<>(values));
        if (unique.size() != values.size()) throw badRequest(label + "에 같은 항목이 두 번 있습니다.");
        if (unique.size() > max) throw badRequest(label + "는 " + max + "개까지 고를 수 있습니다.");
        return unique;
    }

    private static String clean(String value, Pattern control) {
        return value == null ? "" : control.matcher(value.replace("\r\n", "\n").replace('\r', '\n')).replaceAll("").strip();
    }

    private static <T> List<T> read(String json, TypeReference<List<T>> type) {
        try { return json == null ? List.of() : JSON.readValue(json, type); }
        catch (JsonProcessingException e) { return List.of(); }
    }

    private static String write(Object value) {
        try { return JSON.writeValueAsString(value); }
        catch (JsonProcessingException e) { throw new IllegalStateException(e); }
    }

    private static ResponseStatusException badRequest(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
