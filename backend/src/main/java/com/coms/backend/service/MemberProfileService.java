package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.ProfileIds;
import com.coms.backend.dto.MemberProfileDto.*;
import com.coms.backend.dto.MemberRewardDto.Reward;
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
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.OptionalInt;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * The site-wide member profile: what a member writes about themselves, and a read-only summary of their CTF solves and
 * study progress. Members see each other's profiles (the club shows names to members); only the owner edits theirs.
 * Badges and the cover background come from MemberRewardService, so a client can show only what the member has.
 */
@Service
@Transactional(readOnly = true)
public class MemberProfileService {
    public static final List<String> INTERESTS = List.of("알고리즘", "웹", "앱", "보안", "CTF", "리버싱", "포렌식", "AI", "게임", "임베디드", "디자인", "인프라");
    /** Signup choices that name a profile interest by another word ("아두이노" is embedded work). */
    private static final Map<String, String> SIGNUP_ALIASES = Map.of("아두이노", "임베디드");
    public static final Set<String> COLORS = Set.of("blue", "sky", "teal", "green", "amber", "rose", "violet", "slate");
    static final String DEFAULT_COLOR = "blue";
    /**
     * Allowed hosts per https link type; an empty set takes any https host, and an entry starting with a dot takes
     * any subdomain of it (blog.tistory.com). EMAIL is not here: it is a mailto: address, checked on its own.
     */
    private static final Map<String, Set<String>> LINK_HOSTS = Map.ofEntries(
            Map.entry("GITHUB", Set.of("github.com", "www.github.com")),
            Map.entry("INSTAGRAM", Set.of("instagram.com", "www.instagram.com")),
            Map.entry("TISTORY", Set.of(".tistory.com")),
            Map.entry("VELOG", Set.of("velog.io", "www.velog.io")),
            Map.entry("BLOG", Set.of()),
            Map.entry("LINKEDIN", Set.of("linkedin.com", "www.linkedin.com", ".linkedin.com")),
            Map.entry("YOUTUBE", Set.of("youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be")),
            Map.entry("BOJ", Set.of("acmicpc.net", "www.acmicpc.net", "solved.ac", "www.solved.ac")),
            Map.entry("NOTION", Set.of("notion.so", "www.notion.so", ".notion.site")),
            Map.entry("WEBSITE", Set.of()));
    private static final Map<String, String> LINK_LABELS = Map.of("GITHUB", "GitHub", "INSTAGRAM", "Instagram",
            "TISTORY", "티스토리", "VELOG", "velog", "LINKEDIN", "LinkedIn", "YOUTUBE", "YouTube", "BOJ", "백준", "NOTION", "Notion");
    static final int MAX_LINKS = 8;
    /**
     * Per type, counted on what the member typed: a web address up to 200 characters, an email address up to 254
     * (RFC 5321), the mailto: in front not counted, whether typed or added. The editor (src/utils/memberProfile.ts)
     * holds the same limits.
     */
    static final int MAX_URL = 200;
    static final int MAX_EMAIL = 254;
    /** One plain address: no display name, no second address, no ?subject= or other mailto: fields. */
    private static final Pattern EMAIL = Pattern.compile("[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+");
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
    private final MemberRewardService rewards;
    private final MemberAvatarService avatars;
    private final CtfCatalog catalog;
    private final BannedStudentService banned;

    public MemberProfileService(JdbcClient jdbc, MemberRepository members, MemberRewardService rewards, MemberAvatarService avatars,
                                CtfCatalog catalog, BannedStudentService banned) {
        this.jdbc = jdbc;
        this.members = members;
        this.rewards = rewards;
        this.avatars = avatars;
        this.catalog = catalog;
        this.banned = banned;
    }

    /** The student id behind a public profile id; the controller turns the address into this before anything else. */
    public String studentIdOf(String profileId) {
        return ProfileIds.isValid(profileId) ? members.findByProfileId(profileId).map(Member::getStudentId).orElse(null) : null;
    }

    /** The student id behind a profile id taken from an address; 404 when no member has it. */
    public String requireStudentId(String profileId) {
        String studentId = studentIdOf(profileId);
        if (studentId == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "회원을 찾을 수 없습니다.");
        return studentId;
    }

    /** The public profile id of a student id (the old address form), null when no member has it. */
    public String profileIdOf(String studentId) {
        return members.findByStudentId(studentId).map(Member::getProfileId).orElse(null);
    }

    /** Whether a member has this id: checked before the runner is asked about it, so a made-up id costs no runner call. */
    public boolean exists(String studentId) {
        return members.existsByStudentId(studentId);
    }

    /**
     * The members page: everyone who wrote a line and is a current full member. Writing the line is the consent, and
     * clearing it takes the card away. Current: the account exists (withdrawal deletes it), can sign in (email
     * verified, or the president's) and is not banned. Associates are left out, as they cannot open the page.
     * Newest generation first, then name. A fixed number of queries, whatever the number of members.
     */
    public List<Introduction> introductions(String viewerId) {
        record Row(String studentId, String profileId, String name, String generation, String headline, String interests,
                   String color, String background) {}
        List<Row> rows = jdbc.sql("""
                        SELECT m.student_id, m.profile_id, m.name, m.generation, p.headline, p.interests, p.color, p.background
                        FROM member_profiles p JOIN members m ON m.student_id = p.student_id
                        WHERE p.headline <> '' AND m.role <> 'ASSOCIATE' AND (m.email_verified = TRUE OR m.role = 'ADMIN')""")
                .query((rs, n) -> new Row(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
                        rs.getString(6), rs.getString(7), rs.getString(8)))
                .list();
        Set<String> blocked = banned.activeBansAmong(rows.stream().map(Row::studentId).toList());
        rows = rows.stream().filter(row -> !blocked.contains(row.studentId()) && !row.headline().isBlank())
                .sorted(Comparator.comparingInt((Row row) -> generationRank(row.generation())).reversed()
                        .thenComparing(Row::name).thenComparing(Row::profileId))
                .toList();
        Map<String, Avatar> photos = avatars.avatars(rows.stream().collect(Collectors.toMap(Row::studentId, Row::profileId)));
        Map<String, Background> backgrounds = rewards.listBackgrounds(rows.stream().collect(Collectors.toMap(Row::studentId, Row::background)));
        Background plain = new Background(MemberRewardService.DEFAULT_BACKGROUND, MemberRewardService.DEFAULT_BACKGROUND, null);
        return rows.stream().map(row -> new Introduction(row.profileId(), row.name(), row.generation(), row.headline(),
                        read(row.interests(), STRINGS), COLORS.contains(row.color()) ? row.color() : DEFAULT_COLOR,
                        photos.get(row.studentId()), backgrounds.getOrDefault(row.studentId(), plain), row.studentId().equals(viewerId)))
                .toList();
    }

    /** "60" or "60기" as 60; anything else sorts after every generation. */
    private static int generationRank(String generation) {
        String digits = generation == null ? "" : generation.strip().replaceAll("기$", "");
        return digits.matches("\\d{1,3}") ? Integer.parseInt(digits) : 0;
    }

    /** {@code algo} is MemberRewardService.algoCount(studentId), read by the caller before this transaction. */
    public Profile get(String viewerId, String studentId, OptionalInt algo) {
        Member target = members.findByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "회원을 찾을 수 없습니다."));
        boolean owner = studentId.equals(viewerId);
        // CTF solves and study courses are read once and shared by the rewards and the activity summary.
        MemberRewardService.Records records = rewards.records(studentId);
        List<Reward> all = rewards.rewards(viewerId, target, records, algo);
        // Attendance is the member's own business: another member sees neither the attendance badges nor a background
        // unlocked by attendance (the cover falls back to the plain one).
        if (!owner) all = all.stream().filter(r -> !r.kind().equals("ATTENDANCE")).toList();
        record Row(String headline, String bio, String interests, String links, String color, String featured, String background) {}
        Row row = jdbc.sql("SELECT headline, bio, interests, links, color, featured_badges, background FROM member_profiles WHERE student_id = :studentId")
                .param("studentId", studentId)
                .query((rs, n) -> new Row(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7)))
                .optional().orElse(null);
        // Until the member saves a profile, it starts from the interests they picked at signup. Once saved, the saved
        // list stands, an emptied one included, so a member can clear what signup filled in.
        List<String> interests = row == null ? signupInterests(target.getInterests()) : read(row.interests(), STRINGS);
        if (row == null) row = new Row("", "", "[]", "[]", DEFAULT_COLOR, "[]", MemberRewardService.DEFAULT_BACKGROUND);
        // A badge or background lost since it was equipped (a revoked grant, a course that gained a chapter) quietly drops out.
        // An algorithm reward whose count the runner could not give right now stays shown (MemberRewardService.shown).
        Set<String> earned = MemberRewardService.shown(all, "BADGE");
        List<String> featured = read(row.featured(), STRINGS).stream().filter(earned::contains).toList();
        List<Badge> badges = all.stream().filter(r -> r.type().equals("BADGE") && (r.unlocked() || featured.contains(r.id()) && earned.contains(r.id())))
                .map(r -> new Badge(r.id(), r.kind(), r.name(), r.artKey(), r.rarity(), r.imageUrl())).toList();
        String backgroundId = MemberRewardService.shown(all, "BACKGROUND").contains(row.background()) ? row.background() : MemberRewardService.DEFAULT_BACKGROUND;
        Reward background = all.stream().filter(r -> r.id().equals(backgroundId)).findFirst().orElseThrow();
        return new Profile(target.getProfileId(), target.getName(), target.getGeneration(), owner,
                row.headline(), row.bio(), interests, read(row.links(), LINKS),
                COLORS.contains(row.color()) ? row.color() : DEFAULT_COLOR, featured, badges, ctf(records.solves()), study(records.courses()),
                avatars.avatar(studentId, target.getProfileId()), new Background(background.id(), background.artKey(), background.imageUrl()));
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
    public Profile update(String studentId, UpdateRequest request, OptionalInt algo) {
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
        // Left out (null), the featured badges stay as they are: the form only sends them when they changed there,
        // so saving it never undoes a choice made on the rewards page in the meantime.
        List<String> featured = request.featuredBadges() == null ? null : MemberRewardService.featured(request.featuredBadges(),
                rewards.rewards(studentId, studentId, algo), rewards.storedFeatured(studentId));

        var params = Map.<String, Object>of("studentId", studentId, "headline", headline, "bio", bio,
                "interests", write(interests), "links", write(links), "color", color, "featured", write(featured == null ? List.of() : featured));
        int updated = jdbc.sql("""
                UPDATE member_profiles SET headline = :headline, bio = :bio, interests = :interests, links = :links,
                color = :color, """ + (featured == null ? "" : "featured_badges = :featured, ") + """
                updated_at = CURRENT_TIMESTAMP WHERE student_id = :studentId""")
                .params(params).update();
        if (updated == 0) {
            jdbc.sql("""
                    INSERT INTO member_profiles (student_id, headline, bio, interests, links, color, featured_badges)
                    VALUES (:studentId, :headline, :bio, :interests, :links, :color, :featured)""")
                    .params(params).update();
        }
        return get(studentId, studentId, algo);
    }

    /** {@code solves} oldest first (as MemberRewardService reads them); the summary lists the newest first. */
    private Ctf ctf(List<MemberRewardService.SolveRow> solves) {
        Map<String, Integer> byCategory = new LinkedHashMap<>();
        List<CtfSolve> recent = new ArrayList<>();
        int solved = 0;
        for (MemberRewardService.SolveRow solve : solves.reversed()) {
            CtfCatalog.Source item = catalog.get(solve.challengeId());
            if (item == null) continue; // a retired challenge no longer counts
            solved++;
            byCategory.merge(item.category(), 1, Integer::sum);
            if (recent.size() < RECENT_CTF) recent.add(new CtfSolve(item.id(), item.number(), item.title(), item.category(), solve.at()));
        }
        return new Ctf(solved, byCategory, recent);
    }

    private static Study study(List<CourseSummary> courses) {
        return new Study(courses.stream().mapToInt(CourseSummary::chaptersDone).sum(),
                courses.stream().mapToInt(CourseSummary::practicesDone).sum(),
                (int) courses.stream().filter(CourseSummary::completed).count(), courses);
    }

    static List<Link> links(List<LinkRequest> requested) {
        if (requested == null) return List.of();
        if (requested.size() > MAX_LINKS) throw badRequest("링크는 " + MAX_LINKS + "개까지 넣을 수 있습니다.");
        List<Link> links = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();
        for (LinkRequest link : requested) {
            // OTHER is the first version's catch-all: it is saved as WEBSITE.
            String type = link == null || link.type() == null ? "" : "OTHER".equals(link.type()) ? "WEBSITE" : link.type();
            if (!type.equals("EMAIL") && !LINK_HOSTS.containsKey(type)) throw badRequest("링크 종류를 골라 주세요.");
            String url = link.url() == null ? "" : link.url().strip();
            // new URI() takes a raw U+202E; a direction override in a link would make its label read backwards.
            if (CONTROL.matcher(url).find()) throw badRequest("링크 주소가 올바르지 않습니다.");
            if (type.equals("EMAIL")) url = mailto(url);
            else if (url.length() > MAX_URL) throw badRequest("링크 주소는 " + MAX_URL + "자 이내로 적어 주세요.");
            if (!seen.add(url)) throw badRequest("같은 링크를 두 번 넣을 수 없습니다.");
            if (type.equals("EMAIL")) {
                links.add(new Link(type, url));
                continue;
            }
            URI uri;
            try { uri = new URI(url); }
            catch (URISyntaxException e) { throw badRequest("링크 주소가 올바르지 않습니다."); }
            if (!"https".equals(uri.getScheme()) || uri.getRawAuthority() == null || uri.getHost() == null || uri.getRawUserInfo() != null
                    || uri.getPort() == 0 || uri.getPort() > 65535)
                throw badRequest("링크는 https:// 로 시작하는 주소만 넣을 수 있습니다.");
            Set<String> hosts = LINK_HOSTS.get(type);
            String host = uri.getHost().toLowerCase(Locale.ROOT);
            if (!hosts.isEmpty() && hosts.stream().noneMatch(allowed -> allowed.startsWith(".") ? host.endsWith(allowed) : host.equals(allowed)))
                throw badRequest(LINK_LABELS.get(type) + " 링크는 " + String.join(", ", hosts.stream().sorted()
                        .map(allowed -> allowed.startsWith(".") ? "*" + allowed : allowed).toList()) + " 주소여야 합니다.");
            links.add(new Link(type, url));
        }
        return links;
    }

    /** An address typed as is or with mailto: in front; stored as mailto: and the one address, nothing after it. */
    private static String mailto(String value) {
        String address = value.regionMatches(true, 0, "mailto:", 0, 7) ? value.substring(7) : value;
        if (address.length() > MAX_EMAIL) throw badRequest("이메일 주소는 " + MAX_EMAIL + "자 이내로 적어 주세요.");
        if (!EMAIL.matcher(address).matches()) throw badRequest("이메일 주소가 올바르지 않습니다.");
        return "mailto:" + address;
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
