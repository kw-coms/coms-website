package com.coms.backend.service;

import com.coms.backend.domain.CustomReward;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.RewardGrant;
import com.coms.backend.dto.MemberProfileDto;
import com.coms.backend.dto.MemberRewardDto;
import com.coms.backend.dto.MemberRewardDto.RewardProgress;
import com.coms.backend.dto.MemberRewardDto.Reward;
import com.coms.backend.dto.StudyCourseProgressDto.CourseSummary;
import com.coms.backend.repository.CustomRewardRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.RewardGrantRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.OptionalInt;
import java.util.Set;
import java.util.TreeSet;

/**
 * Badges and profile backgrounds. The catalog lives here: built-in rewards unlock from the member's own records
 * (CTF solves, study progress, community reputation, attendance, hackathon teams) and are computed on read, so
 * nothing can drift; custom rewards are made and granted by operators for contests and events. A member equips up
 * to three unlocked badges and one unlocked background; anything locked again since (a revoked grant) drops out.
 */
@Service
@Transactional(readOnly = true)
public class MemberRewardService {
    private static final Logger log = LoggerFactory.getLogger(MemberRewardService.class);
    public static final int MAX_FEATURED = 3;
    public static final String DEFAULT_BACKGROUND = "bg:plain";
    static final String CUSTOM = "custom:";
    static final long MAX_ART_BYTES = 5L * 1024 * 1024;
    static final Set<String> RARITIES = Set.of("COMMON", "RARE", "EPIC", "LEGENDARY");
    /** The art the frontend draws (src/features/rewards/art); a custom reward picks one of these for its type. */
    static final Set<String> BADGE_ART = Set.of(
            "badge:ctf:bronze", "badge:ctf:silver", "badge:ctf:gold", "badge:ctf:platinum", "badge:ctf:diamond", "badge:ctf:ruby",
            "badge:algo:bronze", "badge:algo:silver", "badge:algo:gold", "badge:algo:platinum", "badge:algo:diamond", "badge:algo:ruby",
            "badge:algo-count:10", "badge:algo-count:50", "badge:algo-count:100", "badge:algo-count:300",
            "badge:streak:7", "badge:streak:30", "badge:streak:100", "badge:study:course", "badge:study-count:3", "badge:study-count:10",
            "badge:community:active", "badge:community:excellent", "badge:community:veteran", "badge:attendance:10", "badge:attendance:30",
            "badge:hackathon:participant", "badge:hackathon:winner",
            "badge:contest:gold", "badge:contest:silver", "badge:contest:bronze", "badge:contest:special");
    static final Set<String> BACKGROUND_ART = Set.of("bg:plain", "bg:grid", "bg:dots", "bg:circuit", "bg:topo", "bg:constellation",
            "bg:aurora", "bg:blueprint", "bg:pixel", "bg:contest-gold", "bg:contest-silver", "bg:contest-bronze",
            "bg:city-night", "bg:sunrise", "bg:nebula", "bg:wave", "bg:blossom", "bg:snow", "bg:desk-night",
            "bg:logo-blueprint", "bg:logo-hologram-desk", "bg:logo-monument-plaza", "bg:logo-neon-clubroom", "bg:logo-pattern-navy", "bg:logo-rooftop-sign",
            "bg:mascot-a-whiteboard", "bg:mascot-b-trophy", "bg:mascot-c-library", "bg:mascot-group-clubroom", "bg:mascot-trio-rooftop",
            "bg:char-allnighter", "bg:char-hardware-workbench", "bg:char-senior-seminar",
            "bg:campus-plaza-cartoon", "bg:campus-plaza-sunset", "bg:campus-plaza-pixel", "bg:campus-plaza-snow",
            "bg:campus-night", "bg:campus-diorama", "bg:campus-spring", "bg:campus-mascots-lawn");
    private static final String[] TIER_NAMES = {"브론즈", "실버", "골드", "플래티넘", "다이아몬드", "루비"};
    private static final String[] TIER_ART = {"bronze", "silver", "gold", "platinum", "diamond", "ruby"};
    private static final String[] TIER_RARITY = {"COMMON", "RARE", "EPIC", "LEGENDARY", "LEGENDARY", "LEGENDARY"};
    private static final String FILE_PREFIX = "reward-";
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final TypeReference<List<String>> STRINGS = new TypeReference<>() {};

    private enum Rule { FREE, CTF_TIER, STREAK, STUDY_COURSE, STUDY_COUNT, COMMUNITY, ATTENDANCE, HACKATHON, HACKATHON_WIN, ALGO_COUNT }

    private record Builtin(String id, String type, String kind, String name, String description, String rarity,
                           String artKey, Rule rule, int target) {}

    /**
     * The fixed catalog. CTF tiers stop at the highest family the CTF catalog can hold (CtfCatalog.MAX_TIER), so no
     * badge is listed that no challenge could unlock. Study course badges are added per course the member started.
     */
    private static final List<Builtin> BUILTINS = builtins();

    private static List<Builtin> builtins() {
        List<Builtin> list = new ArrayList<>();
        int families = (CtfCatalog.MAX_TIER - 1) / 5 + 1;
        for (int f = 0; f < families; f++)
            list.add(new Builtin("ctf:" + f, "BADGE", "CTF", "CTF " + TIER_NAMES[f], TIER_NAMES[f] + " 난이도 이상의 CTF 문제를 하나 풀면 받아요.",
                    TIER_RARITY[f], "badge:ctf:" + TIER_ART[f], Rule.CTF_TIER, f * 5 + 1));
        int[] streaks = {7, 30, 100};
        String[] streakRarity = {"COMMON", "EPIC", "LEGENDARY"};
        for (int i = 0; i < streaks.length; i++)
            list.add(new Builtin("streak:" + streaks[i], "BADGE", "STREAK", "연속 학습 " + streaks[i] + "일",
                    "CTF 문제를 풀거나 강의·실습을 마친 날이 " + streaks[i] + "일 이어지면 받아요.", streakRarity[i], "badge:streak:" + streaks[i], Rule.STREAK, streaks[i]));
        list.add(new Builtin("study-count:3", "BADGE", "STUDY", "강의 3과목 완주", "스터디 강의를 3과목 끝까지 들으면 받아요.", "EPIC", "badge:study-count:3", Rule.STUDY_COUNT, 3));
        list.add(new Builtin("study-count:10", "BADGE", "STUDY", "강의 10과목 완주", "스터디 강의를 10과목 끝까지 들으면 받아요.", "LEGENDARY", "badge:study-count:10", Rule.STUDY_COUNT, 10));
        String[] communityRarity = {"COMMON", "RARE", "EPIC"};
        CommunityReputation.Tier[] tiers = {CommunityReputation.Tier.ACTIVE, CommunityReputation.Tier.EXCELLENT, CommunityReputation.Tier.VETERAN};
        for (int i = 0; i < tiers.length; i++)
            list.add(new Builtin("community:" + tiers[i].name().toLowerCase(Locale.ROOT), "BADGE", "COMMUNITY", "커뮤니티 " + tiers[i].label(),
                    "커뮤니티 활동 점수가 " + tiers[i].minScore() + "점이 되면 받아요. 글 3점, 댓글 1점, 받은 추천 2점이에요.",
                    communityRarity[i], "badge:community:" + tiers[i].name().toLowerCase(Locale.ROOT), Rule.COMMUNITY, (int) tiers[i].minScore()));
        list.add(new Builtin("attendance:10", "BADGE", "ATTENDANCE", "출석 10회", "동아리 활동에 10번 출석하면 받아요.", "COMMON", "badge:attendance:10", Rule.ATTENDANCE, 10));
        list.add(new Builtin("attendance:30", "BADGE", "ATTENDANCE", "출석 30회", "동아리 활동에 30번 출석하면 받아요.", "RARE", "badge:attendance:30", Rule.ATTENDANCE, 30));
        int[] algoCounts = {10, 50, 100, 300};
        String[] algoRarity = {"COMMON", "RARE", "EPIC", "LEGENDARY"};
        for (int i = 0; i < algoCounts.length; i++)
            list.add(new Builtin("algo-count:" + algoCounts[i], "BADGE", "ALGO", "알고리즘 " + algoCounts[i] + "문제",
                    "동아리 채점기에서 알고리즘 문제를 " + algoCounts[i] + "개 풀면 받아요.", algoRarity[i], "badge:algo-count:" + algoCounts[i], Rule.ALGO_COUNT, algoCounts[i]));
        list.add(new Builtin("hackathon:participant", "BADGE", "HACKATHON", "해커톤 참가", "해커톤 작품 팀에 이름이 오르면 받아요.", "RARE", "badge:hackathon:participant", Rule.HACKATHON, 1));
        list.add(new Builtin("hackathon:winner", "BADGE", "HACKATHON", "해커톤 우승", "결과가 공개된 해커톤에서 1위 팀이면 받아요.", "LEGENDARY", "badge:hackathon:winner", Rule.HACKATHON_WIN, 1));

        list.add(new Builtin("bg:plain", "BACKGROUND", "FREE", "기본", "모든 회원이 쓸 수 있어요.", "COMMON", "bg:plain", Rule.FREE, 0));
        list.add(new Builtin("bg:grid", "BACKGROUND", "FREE", "모눈", "모든 회원이 쓸 수 있어요.", "COMMON", "bg:grid", Rule.FREE, 0));
        list.add(new Builtin("bg:dots", "BACKGROUND", "FREE", "점무늬", "모든 회원이 쓸 수 있어요.", "COMMON", "bg:dots", Rule.FREE, 0));
        list.add(new Builtin("bg:topo", "BACKGROUND", "ATTENDANCE", "등고선", "동아리 활동에 10번 출석하면 받아요.", "RARE", "bg:topo", Rule.ATTENDANCE, 10));
        list.add(new Builtin("bg:pixel", "BACKGROUND", "COMMUNITY", "픽셀", "커뮤니티 우수 등급(" + CommunityReputation.Tier.EXCELLENT.minScore() + "점)이 되면 받아요.", "RARE", "bg:pixel", Rule.COMMUNITY, (int) CommunityReputation.Tier.EXCELLENT.minScore()));
        list.add(new Builtin("bg:blueprint", "BACKGROUND", "HACKATHON", "청사진", "해커톤 작품 팀에 이름이 오르면 받아요.", "RARE", "bg:blueprint", Rule.HACKATHON, 1));
        list.add(new Builtin("bg:circuit", "BACKGROUND", "STUDY", "회로", "스터디 강의를 3과목 끝까지 들으면 받아요.", "EPIC", "bg:circuit", Rule.STUDY_COUNT, 3));
        list.add(new Builtin("bg:constellation", "BACKGROUND", "CTF", "별자리", "골드 난이도 이상의 CTF 문제를 하나 풀면 받아요.", "EPIC", "bg:constellation", Rule.CTF_TIER, 11));
        list.add(new Builtin("bg:aurora", "BACKGROUND", "STREAK", "오로라", "CTF 문제를 풀거나 강의·실습을 마친 날이 30일 이어지면 받아요.", "EPIC", "bg:aurora", Rule.STREAK, 30));
        // Free club art, then the art that unlocks with attendance, solved algorithm problems and the other activity.
        String[][] free = {
                {"city-night", "야경"}, {"sunrise", "일출"}, {"wave", "물결"}, {"blossom", "벚꽃"}, {"snow", "눈"},
                {"logo-pattern-navy", "COM's 남색 무늬"}, {"campus-plaza-cartoon", "광운대 광장 · 만화"}, {"campus-spring", "광운대 · 봄 수채화"}};
        for (String[] art : free)
            list.add(new Builtin("bg:" + art[0], "BACKGROUND", "FREE", art[1], "모든 회원이 쓸 수 있어요.", "COMMON", "bg:" + art[0], Rule.FREE, 0));
        for (Object[] art : new Object[][] {
                {"logo-monument-plaza", "COM's 광장 기념비", 3, "COMMON"}, {"campus-plaza-snow", "광운대 광장 · 눈", 5, "COMMON"},
                {"campus-plaza-sunset", "광운대 광장 · 노을", 20, "RARE"}, {"campus-night", "광운대 · 야경", 30, "RARE"},
                {"campus-mascots-lawn", "마스코트 셋 · 광운대 잔디밭", 50, "EPIC"}})
            list.add(new Builtin("bg:" + art[0], "BACKGROUND", "ATTENDANCE", (String) art[1], "동아리 활동에 " + art[2] + "번 출석하면 받아요.",
                    (String) art[3], "bg:" + art[0], Rule.ATTENDANCE, (int) art[2]));
        for (Object[] art : new Object[][] {
                {"campus-plaza-pixel", "광운대 광장 · 픽셀", 10, "COMMON"}, {"desk-night", "밤샘 책상", 30, "RARE"}, {"logo-blueprint", "COM's 청사진 로고", 50, "RARE"},
                {"char-allnighter", "캐릭터 · 밤샘러", 100, "EPIC"}, {"campus-diorama", "광운대 · 미니어처 캠퍼스", 200, "EPIC"},
                {"mascot-trio-rooftop", "마스코트 셋 · 옥상", 300, "LEGENDARY"}})
            list.add(new Builtin("bg:" + art[0], "BACKGROUND", "ALGO", (String) art[1], "동아리 채점기에서 알고리즘 문제를 " + art[2] + "개 풀면 받아요.",
                    (String) art[3], "bg:" + art[0], Rule.ALGO_COUNT, (int) art[2]));
        list.add(new Builtin("bg:nebula", "BACKGROUND", "STREAK", "성운", "CTF 문제를 풀거나 강의·실습을 마친 날이 3일 이어지면 받아요.", "COMMON", "bg:nebula", Rule.STREAK, 3));
        list.add(new Builtin("bg:logo-hologram-desk", "BACKGROUND", "STREAK", "COM's 홀로그램 책상", "CTF 문제를 풀거나 강의·실습을 마친 날이 7일 이어지면 받아요.", "RARE", "bg:logo-hologram-desk", Rule.STREAK, 7));
        list.add(new Builtin("bg:logo-neon-clubroom", "BACKGROUND", "CTF", "COM's 네온 간판", TIER_NAMES[0] + " 난이도 이상의 CTF 문제를 하나 풀면 받아요.", "COMMON", "bg:logo-neon-clubroom", Rule.CTF_TIER, 1));
        list.add(new Builtin("bg:mascot-b-trophy", "BACKGROUND", "CTF", "마스코트 B · 트로피", TIER_NAMES[3] + " 난이도 이상의 CTF 문제를 하나 풀면 받아요.", "LEGENDARY", "bg:mascot-b-trophy", Rule.CTF_TIER, 16));
        list.add(new Builtin("bg:mascot-c-library", "BACKGROUND", "STUDY", "마스코트 C · 도서관", "스터디 강의를 1과목 끝까지 들으면 받아요.", "RARE", "bg:mascot-c-library", Rule.STUDY_COUNT, 1));
        list.add(new Builtin("bg:char-senior-seminar", "BACKGROUND", "STUDY", "캐릭터 · 선배 세미나", "스터디 강의를 5과목 끝까지 들으면 받아요.", "EPIC", "bg:char-senior-seminar", Rule.STUDY_COUNT, 5));
        list.add(new Builtin("bg:mascot-a-whiteboard", "BACKGROUND", "COMMUNITY", "마스코트 A · 화이트보드",
                "커뮤니티 활동 등급(" + CommunityReputation.Tier.ACTIVE.minScore() + "점)이 되면 받아요.", "COMMON", "bg:mascot-a-whiteboard", Rule.COMMUNITY, (int) CommunityReputation.Tier.ACTIVE.minScore()));
        list.add(new Builtin("bg:mascot-group-clubroom", "BACKGROUND", "COMMUNITY", "마스코트 단체 · 동아리방",
                "커뮤니티 베테랑 등급(" + CommunityReputation.Tier.VETERAN.minScore() + "점)이 되면 받아요.", "EPIC", "bg:mascot-group-clubroom", Rule.COMMUNITY, (int) CommunityReputation.Tier.VETERAN.minScore()));
        list.add(new Builtin("bg:char-hardware-workbench", "BACKGROUND", "HACKATHON", "캐릭터 · 하드웨어 작업대", "해커톤 작품 팀에 이름이 오르면 받아요.", "RARE", "bg:char-hardware-workbench", Rule.HACKATHON, 1));
        list.add(new Builtin("bg:logo-rooftop-sign", "BACKGROUND", "HACKATHON", "COM's 옥상 간판", "결과가 공개된 해커톤에서 1위 팀이면 받아요.", "LEGENDARY", "bg:logo-rooftop-sign", Rule.HACKATHON_WIN, 1));
        return List.copyOf(list);
    }

    /** The member's own records, read once for every rule. CTF solves are in time order with their catalog tier. */
    private record Activity(List<Solve> ctf, TreeSet<LocalDate> days, List<CourseSummary> courses, long community,
                            List<LocalDateTime> attendance, int hackathons, int wins, OptionalInt algo) {}

    private record Solve(int tier, LocalDateTime at) {}

    private record State(boolean unlocked, LocalDateTime at, RewardProgress progress) {}

    /** Uploaded art and its stored name, which is new with every upload and so serves as the ETag. */
    public record ImageFile(Resource resource, String name) {}

    /**
     * The records both the rewards and the profile page read: CTF solves oldest first, and the study courses. Read once
     * per profile view and handed to {@link #rewards(String, Member, Records, OptionalInt)}.
     */
    public record Records(List<SolveRow> solves, List<CourseSummary> courses) {}

    public record SolveRow(String challengeId, LocalDateTime at) {}

    private final JdbcClient jdbc;
    private final MemberRepository members;
    private final CustomRewardRepository customs;
    private final RewardGrantRepository grants;
    private final CommunityReputationService reputations;
    private final StudyCourseProgressService study;
    private final CtfCatalog catalog;
    private final HackathonEventService hackathons;
    private final NotificationService notifications;
    private final StorageService storage;
    private final AlbumImageProcessor images;
    private final Clock clock;
    private final JudgeSolveClient judge;
    private final TransactionTemplate transaction;

    public MemberRewardService(JdbcClient jdbc, MemberRepository members, CustomRewardRepository customs, RewardGrantRepository grants,
                               CommunityReputationService reputations, StudyCourseProgressService study, CtfCatalog catalog,
                               HackathonEventService hackathons, NotificationService notifications, StorageService storage,
                               AlbumImageProcessor images, Clock clock, JudgeSolveClient judge, PlatformTransactionManager transactionManager) {
        this.jdbc = jdbc;
        this.members = members;
        this.customs = customs;
        this.grants = grants;
        this.reputations = reputations;
        this.study = study;
        this.catalog = catalog;
        this.hackathons = hackathons;
        this.notifications = notifications;
        this.storage = storage;
        this.images = images;
        this.clock = clock;
        this.judge = judge;
        this.transaction = new TransactionTemplate(transactionManager);
    }

    /** Every reward with its state for {@code studentId}: badges first, then backgrounds, each built-in before custom. */
    public List<Reward> rewards(String viewerId, String studentId, OptionalInt algo) {
        Member member = members.findByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "회원을 찾을 수 없습니다."));
        return rewards(viewerId, member, records(studentId), algo);
    }

    /**
     * How many algorithm problems the member solved, empty when the runner gave no answer (unknown, not 0). It may wait
     * on the runner for a second, so callers read it BEFORE opening a transaction or taking a row lock and pass it in.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED) // never hold a DB connection while the runner answers
    public OptionalInt algoCount(String studentId) {
        return judge.solvedCount(studentId);
    }

    public Records records(String studentId) {
        List<SolveRow> solves = jdbc.sql("SELECT challenge_id, solved_at FROM ctf_solves WHERE student_id = :studentId ORDER BY solved_at, id")
                .param("studentId", studentId)
                .query((rs, n) -> new SolveRow(rs.getString(1), rs.getTimestamp(2).toLocalDateTime())).list();
        return new Records(solves, study.summary(studentId));
    }

    /** The same as {@link #rewards(String, String, OptionalInt)}, from records the caller has already read. */
    public List<Reward> rewards(String viewerId, Member member, Records records, OptionalInt algo) {
        Activity activity = activity(viewerId, member, records, algo);
        List<Builtin> builtins = new ArrayList<>(BUILTINS);
        // One badge per course the member has started, just before the course-count badges; the frontend names it.
        int at = 0;
        while (!builtins.get(at).id().equals("study-count:3")) at++;
        for (CourseSummary course : activity.courses())
            builtins.add(at++, new Builtin("study:" + course.courseId(), "BADGE", "STUDY", "강의 완주", "이 강의의 모든 장을 마치면 받아요.",
                    "RARE", "badge:study:course", Rule.STUDY_COURSE, course.chapterTotal()));

        Map<Long, RewardGrant> held = new HashMap<>();
        for (RewardGrant grant : grants.findByStudentIdOrderByGrantedAtDescIdDesc(member.getStudentId())) held.put(grant.getRewardId(), grant);
        List<CustomReward> custom = customs.findAllByOrderByCreatedAtDescIdDesc();
        List<Reward> out = new ArrayList<>();
        for (String type : List.of("BADGE", "BACKGROUND")) {
            for (Builtin b : builtins) {
                if (!b.type().equals(type)) continue;
                State state = state(b, activity);
                out.add(new Reward(b.id(), b.type(), b.kind(), b.name(), b.description(), b.rarity(), b.artKey(), null,
                        b.rule() == Rule.FREE ? "FREE" : "AUTO", state.unlocked(), state.at(), null, state.progress()));
            }
            for (CustomReward reward : custom) {
                if (!reward.getType().equals(type)) continue;
                RewardGrant grant = held.get(reward.getId());
                out.add(new Reward(CUSTOM + reward.getId(), reward.getType(), "GRANT", reward.getName(), reward.getDescription(),
                        reward.getRarity(), reward.getArtKey(), imageUrl(reward), "GRANT", grant != null,
                        grant == null ? null : grant.getGrantedAt(), grant == null ? null : grant.getReason(), null));
            }
        }
        return out;
    }

    public MemberRewardDto.Rewards mine(String studentId, OptionalInt algo) {
        List<Reward> all = rewards(studentId, studentId, algo);
        Equipped equipped = equipped(studentId, all);
        return new MemberRewardDto.Rewards(all, equipped.featured(), equipped.background());
    }

    /** What the member has equipped, as shown: anything no longer unlocked is left out (a background falls back to the plain one). */
    public record Equipped(List<String> featured, String background) {}

    private record Stored(List<String> featured, String background) {}

    private Stored stored(String studentId) {
        record Row(String featured, String background) {}
        Row row = jdbc.sql("SELECT featured_badges, background FROM member_profiles WHERE student_id = :studentId")
                .param("studentId", studentId)
                .query((rs, n) -> new Row(rs.getString(1), rs.getString(2))).optional().orElse(new Row("[]", DEFAULT_BACKGROUND));
        return new Stored(read(row.featured()), row.background());
    }

    public List<String> storedFeatured(String studentId) {
        return stored(studentId).featured();
    }

    public Equipped equipped(String studentId, List<Reward> all) {
        Stored row = stored(studentId);
        return display(row, all);
    }

    /** The response view of what is stored: locked items are filtered out here only, never from the stored row. */
    private static Equipped display(Stored row, List<Reward> all) {
        Set<String> badges = shown(all, "BADGE");
        String background = shown(all, "BACKGROUND").contains(row.background()) ? row.background() : DEFAULT_BACKGROUND;
        return new Equipped(row.featured().stream().filter(badges::contains).toList(), background);
    }

    @Transactional
    public MemberRewardDto.Rewards equip(String studentId, MemberRewardDto.EquipRequest request, OptionalInt algo) {
        Member member = members.findWithLockByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."));
        if (request == null) throw badRequest("고를 배지와 배경을 보내 주세요.");
        List<Reward> all = rewards(studentId, studentId, algo);
        // A field left out (null) keeps what is STORED: the badge and background controls each send only their own, so two
        // quick changes never undo each other (the member row lock above orders them), and a display fallback (plain
        // background, hidden badges) is never written back.
        Stored current = stored(studentId);
        List<String> featured = request.featuredBadges() == null ? current.featured() : featured(request.featuredBadges(), all, current.featured());
        String background = request.background() == null ? current.background()
                : request.background().isBlank() ? DEFAULT_BACKGROUND : request.background();
        if (request.background() != null) requireOwned(all, background, current.background());
        // A first profile row starts from the interests picked at signup, as the profile shows them until one is saved.
        var params = Map.<String, Object>of("studentId", studentId, "featured", write(featured), "background", background,
                "interests", write(MemberProfileService.signupInterests(member.getInterests())));
        int updated = jdbc.sql("UPDATE member_profiles SET featured_badges = :featured, background = :background, updated_at = CURRENT_TIMESTAMP WHERE student_id = :studentId")
                .params(params).update();
        if (updated == 0)
            jdbc.sql("INSERT INTO member_profiles (student_id, interests, featured_badges, background) VALUES (:studentId, :interests, :featured, :background)")
                    .params(params).update();
        Equipped shown = display(new Stored(featured, background), all);
        return new MemberRewardDto.Rewards(all, shown.featured(), shown.background());
    }

    /**
     * The equipped backgrounds another member may see in a list, by student id ({@code equipped}: student id to stored
     * background id), in a fixed number of queries. Only what needs no activity check is proven here: a free one, or a
     * custom one the member still holds. Everything else is left out (the card shows the plain one), so an
     * attendance background or one no longer held never shows.
     */
    public Map<String, MemberProfileDto.Background> listBackgrounds(Map<String, String> equipped) {
        Map<String, MemberProfileDto.Background> out = new HashMap<>();
        Map<String, Long> custom = new HashMap<>();
        for (var entry : equipped.entrySet()) {
            String id = entry.getValue();
            if (id.startsWith(CUSTOM)) {
                try { custom.put(entry.getKey(), Long.valueOf(id.substring(CUSTOM.length()))); }
                catch (NumberFormatException ignored) { /* not a reward id: the plain one */ }
            } else {
                BUILTINS.stream().filter(b -> b.id().equals(id) && b.type().equals("BACKGROUND") && b.rule() == Rule.FREE).findFirst()
                        .ifPresent(b -> out.put(entry.getKey(), new MemberProfileDto.Background(b.id(), b.artKey(), null)));
            }
        }
        if (custom.isEmpty()) return out;
        Map<Long, CustomReward> rewards = new HashMap<>();
        for (CustomReward reward : customs.findAllById(custom.values()))
            if (reward.getType().equals("BACKGROUND")) rewards.put(reward.getId(), reward);
        Set<String> held = new HashSet<>();
        for (RewardGrant grant : grants.findByStudentIdIn(custom.keySet())) held.add(grant.getStudentId() + " " + grant.getRewardId());
        custom.forEach((studentId, rewardId) -> {
            CustomReward reward = rewards.get(rewardId);
            if (reward != null && held.contains(studentId + " " + rewardId))
                out.put(studentId, new MemberProfileDto.Background(CUSTOM + rewardId, reward.getArtKey(), imageUrl(reward)));
        });
        return out;
    }

    /** The background must be unlocked; a still-unknown algorithm one is allowed only when it is already the stored one. */
    private static void requireOwned(List<Reward> all, String background, String stored) {
        if (unlocked(all, "BACKGROUND").contains(background)) return;
        Reward reward = all.stream().filter(r -> r.id().equals(background) && r.type().equals("BACKGROUND")).findFirst().orElse(null);
        if (reward != null && isUnknown(reward)) {
            if (background.equals(stored)) return;
            throw runnerUnknown();
        }
        throw badRequest("가지고 있는 배경만 고를 수 있습니다.");
    }

    /**
     * Validates a featured-badge choice: distinct, at most three, each one an unlocked badge. An algorithm badge whose
     * count is still unknown is kept if it was already featured; a new one cannot be checked yet (503).
     */
    static List<String> featured(List<String> requested, List<Reward> all, List<String> stored) {
        if (requested == null) return List.of();
        List<String> unique = List.copyOf(new LinkedHashSet<>(requested));
        if (unique.size() != requested.size()) throw badRequest("대표 배지에 같은 항목이 두 번 있습니다.");
        if (unique.size() > MAX_FEATURED) throw badRequest("대표 배지는 " + MAX_FEATURED + "개까지 고를 수 있습니다.");
        Set<String> unlocked = unlocked(all, "BADGE");
        Set<String> unknown = new HashSet<>();
        for (Reward reward : all) if (reward.type().equals("BADGE") && isUnknown(reward)) unknown.add(reward.id());
        for (String id : unique) {
            if (unlocked.contains(id)) continue;
            if (!unknown.contains(id)) throw badRequest("가지고 있는 배지만 대표 배지로 고를 수 있습니다.");
            if (!stored.contains(id)) throw runnerUnknown();
        }
        return unique;
    }

    /** A reward the member may have but cannot be checked now: the algorithm count is unknown (no answer from the runner). */
    static boolean isUnknown(Reward reward) {
        return reward.kind().equals("ALGO") && !reward.unlocked() && reward.progress() == null;
    }

    /** What is shown as the member's: unlocked, plus the algorithm rewards that cannot be checked right now. */
    static Set<String> shown(List<Reward> all, String type) {
        Set<String> ids = unlocked(all, type);
        for (Reward reward : all) if (reward.type().equals(type) && isUnknown(reward)) ids.add(reward.id());
        return ids;
    }

    private static ResponseStatusException runnerUnknown() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "알고리즘 풀이 기록을 지금 확인할 수 없어요. 잠시 후 다시 시도해 주세요.");
    }

    static Set<String> unlocked(List<Reward> all, String type) {
        Set<String> ids = new HashSet<>();
        for (Reward reward : all) if (reward.unlocked() && reward.type().equals(type)) ids.add(reward.id());
        return ids;
    }

    private State state(Builtin b, Activity a) {
        return switch (b.rule()) {
            case FREE -> new State(true, null, null);
            case CTF_TIER -> {
                List<Solve> reached = a.ctf().stream().filter(s -> s.tier() >= b.target()).toList();
                yield new State(!reached.isEmpty(), reached.isEmpty() ? null : reached.getFirst().at(), progress(reached.size(), 1));
            }
            case STREAK -> {
                LocalDate reachedOn = null;
                int longest = 0;
                int run = 0;
                LocalDate previous = null;
                for (LocalDate day : a.days()) {
                    run = previous != null && previous.plusDays(1).equals(day) ? run + 1 : 1;
                    longest = Math.max(longest, run);
                    if (reachedOn == null && run >= b.target()) reachedOn = day;
                    previous = day;
                }
                yield new State(reachedOn != null, reachedOn == null ? null : reachedOn.atStartOfDay(), progress(longest, b.target()));
            }
            case STUDY_COURSE -> {
                CourseSummary course = a.courses().stream().filter(c -> b.id().equals("study:" + c.courseId())).findFirst().orElseThrow();
                yield new State(course.completed(), null, progress(course.chaptersDone(), course.chapterTotal()));
            }
            case STUDY_COUNT -> {
                long done = a.courses().stream().filter(CourseSummary::completed).count();
                yield new State(done >= b.target(), null, progress(done, b.target()));
            }
            case COMMUNITY -> new State(a.community() >= b.target(), null, progress(a.community(), b.target()));
            case ATTENDANCE -> new State(a.attendance().size() >= b.target(),
                    a.attendance().size() >= b.target() ? a.attendance().get(b.target() - 1) : null, progress(a.attendance().size(), b.target()));
            case HACKATHON -> new State(a.hackathons() >= b.target(), null, progress(a.hackathons(), b.target()));
            case HACKATHON_WIN -> new State(a.wins() >= b.target(), null, progress(a.wins(), b.target()));
            case ALGO_COUNT -> a.algo().isEmpty() ? new State(false, null, null)
                    : new State(a.algo().getAsInt() >= b.target(), null, progress(a.algo().getAsInt(), b.target()));
        };
    }

    private static RewardProgress progress(long current, long target) {
        return new RewardProgress(Math.min(current, target), target);
    }

    private Activity activity(String viewerId, Member member, Records records, OptionalInt algo) {
        String studentId = member.getStudentId();
        TreeSet<LocalDate> days = new TreeSet<>();
        List<Solve> ctf = new ArrayList<>();
        for (SolveRow solve : records.solves()) {
            CtfCatalog.Source item = catalog.get(solve.challengeId());
            if (item == null) continue; // a retired challenge no longer counts
            ctf.add(new Solve(item.tier(), solve.at()));
            days.add(solve.at().toLocalDate());
        }
        jdbc.sql("SELECT completed_at FROM study_course_progress WHERE student_id = :studentId")
                .param("studentId", studentId)
                .query((rs, n) -> days.add(rs.getTimestamp(1).toLocalDateTime().toLocalDate())).list();
        List<LocalDateTime> attendance = jdbc.sql("""
                        SELECT checked_at FROM attendance_records WHERE student_id = :studentId AND status IN ('PRESENT', 'LATE')
                        ORDER BY checked_at, id""")
                .param("studentId", studentId)
                .query((rs, n) -> rs.getTimestamp(1).toLocalDateTime()).list();
        long community = reputations.reputation(viewerId, studentId).score();

        // Hackathon teams: published projects of published events. A win is rank 1 in an event whose results are out.
        record Team(long eventId, String projectId, boolean resultsOut) {}
        List<Team> teams = jdbc.sql("""
                        SELECT p.event_id, p.id, e.results_published FROM hackathon_project_members m
                        JOIN hackathon_projects p ON p.id = m.project_id JOIN hackathon_events e ON e.id = p.event_id
                        WHERE m.member_id = :memberId AND p.published = TRUE AND e.published = TRUE""")
                .param("memberId", member.getId())
                .query((rs, n) -> new Team(rs.getLong(1), rs.getString(2), rs.getBoolean(3))).list();
        Set<Long> events = new HashSet<>();
        Map<Long, Set<String>> firstPlace = new HashMap<>();
        Set<Long> won = new HashSet<>();
        for (Team team : teams) {
            events.add(team.eventId());
            if (!team.resultsOut() || won.contains(team.eventId())) continue;
            if (firstPlace.computeIfAbsent(team.eventId(), hackathons::firstPlace).contains(team.projectId())) won.add(team.eventId());
        }
        return new Activity(ctf, days, records.courses(), community, attendance, events.size(), won.size(), algo);
    }

    // ---- Operators: custom rewards for contests and events ----

    public List<MemberRewardDto.CustomReward> listCustom() {
        Map<Long, Long> holders = new HashMap<>();
        for (Object[] row : grants.counts()) holders.put((Long) row[0], (Long) row[1]);
        return customs.findAllByOrderByCreatedAtDescIdDesc().stream()
                .map(custom -> view(custom, holders.getOrDefault(custom.getId(), 0L))).toList();
    }

    @Transactional
    public MemberRewardDto.CustomReward create(String actorId, MemberRewardDto.RewardCreateRequest request) {
        if (request == null) throw badRequest("보상 내용을 보내 주세요.");
        String type = request.type() == null ? "" : request.type();
        if (!type.equals("BADGE") && !type.equals("BACKGROUND")) throw badRequest("보상 종류는 배지나 배경이어야 합니다.");
        if (!RARITIES.contains(request.rarity())) throw badRequest("등급을 목록에서 골라 주세요.");
        if (!(type.equals("BADGE") ? BADGE_ART : BACKGROUND_ART).contains(request.artKey())) throw badRequest("그림을 목록에서 골라 주세요.");
        String name = clean(request.name());
        String description = clean(request.description());
        if (name.isEmpty()) throw badRequest("보상 이름을 적어 주세요.");
        if (name.length() > 40) throw badRequest("보상 이름은 40자 이내로 적어 주세요.");
        if (description.length() > 200) throw badRequest("설명은 200자 이내로 적어 주세요.");
        CustomReward custom = new CustomReward();
        custom.setType(type);
        custom.setName(name);
        custom.setDescription(description);
        custom.setRarity(request.rarity());
        custom.setArtKey(request.artKey());
        custom.setCreatedByStudentId(actorId);
        custom.setCreatedAt(LocalDateTime.now(clock));
        return view(customs.saveAndFlush(custom), 0);
    }

    /**
     * Uploaded art replaces the built-in one: a badge keeps its centre square (256 px), a background its whole frame.
     * The image is processed before the transaction (the processor may wait for a slot); then the reward row is locked
     * before the old name is read, so two replacements or a replacement and a delete cannot lose a file.
     */
    @Transactional(propagation = Propagation.SUPPORTS)
    public MemberRewardDto.CustomReward setImage(Long id, MultipartFile file) {
        String type = customs.findById(id).orElseThrow(MemberRewardService::notFound).getType();
        String tooBig = "그림은 5MB 이하만 올릴 수 있습니다.";
        byte[] jpeg = type.equals("BADGE")
                ? images.squares(file, MAX_ART_BYTES, tooBig, 256).getFirst()
                : images.fitted(file, MAX_ART_BYTES, tooBig, 1600);
        return transaction.execute(status -> {
            CustomReward custom = customs.findWithLockById(id).orElseThrow(MemberRewardService::notFound);
            String old = custom.getImageName();
            custom.setImageName(StoredFiles.store(storage, FILE_PREFIX, List.of(jpeg)).getFirst());
            if (old != null) StoredFiles.deleteAfterCommit(storage, List.of(old));
            return view(customs.saveAndFlush(custom), grants.findByRewardIdOrderByGrantedAtDescIdDesc(id).size());
        });
    }

    /** The reward and every grant of it go; members who equipped it fall back on read. */
    @Transactional
    public void delete(Long id) {
        CustomReward custom = customs.findWithLockById(id).orElseThrow(MemberRewardService::notFound);
        grants.deleteByRewardId(id);
        customs.delete(custom);
        if (custom.getImageName() != null) StoredFiles.deleteAfterCommit(storage, List.of(custom.getImageName()));
    }

    public List<MemberRewardDto.Grant> grants(Long id) {
        customs.findById(id).orElseThrow(MemberRewardService::notFound);
        List<RewardGrant> rows = grants.findByRewardIdOrderByGrantedAtDescIdDesc(id);
        Map<String, String> names = new HashMap<>();
        for (Member member : members.findByStudentIdIn(rows.stream().map(RewardGrant::getStudentId).toList()))
            names.put(member.getStudentId(), member.getName());
        return rows.stream().map(g -> new MemberRewardDto.Grant(g.getStudentId(), names.getOrDefault(g.getStudentId(), ""),
                g.getReason(), g.getGrantedAt())).toList();
    }

    /**
     * Gives the reward to each listed member who does not hold it yet, and tells them (in-app and push) once the grant
     * has committed. Grants of one reward go one at a time under its row lock, so a repeated or concurrent request
     * reports the member as already holding it instead of tripping the unique key.
     */
    @Transactional
    public MemberRewardDto.GrantResult grant(String actorId, Long id, MemberRewardDto.GrantRequest request) {
        CustomReward custom = customs.findWithLockById(id).orElseThrow(MemberRewardService::notFound);
        if (request == null || request.studentIds() == null || request.studentIds().isEmpty()) throw badRequest("받을 회원의 학번을 적어 주세요.");
        String reason = clean(request.reason());
        if (reason.length() > 200) throw badRequest("사유는 200자 이내로 적어 주세요.");
        List<String> ids = request.studentIds().stream().map(MemberRewardService::clean).filter(s -> !s.isEmpty()).distinct().toList();
        Set<String> known = new HashSet<>();
        for (Member member : members.findByStudentIdIn(ids)) known.add(member.getStudentId());
        Set<String> held = new HashSet<>();
        for (RewardGrant grant : grants.findByRewardIdAndStudentIdIn(id, ids)) held.add(grant.getStudentId());
        List<String> granted = new ArrayList<>();
        List<String> alreadyHeld = new ArrayList<>();
        List<String> unknown = new ArrayList<>();
        LocalDateTime now = LocalDateTime.now(clock);
        for (String studentId : ids) {
            if (!known.contains(studentId)) { unknown.add(studentId); continue; }
            if (held.contains(studentId)) { alreadyHeld.add(studentId); continue; }
            RewardGrant grant = new RewardGrant();
            grant.setRewardId(id);
            grant.setStudentId(studentId);
            grant.setReason(reason);
            grant.setGrantedByStudentId(actorId);
            grant.setGrantedAt(now);
            grants.save(grant);
            granted.add(studentId);
        }
        grants.flush();
        String name = custom.getName();
        List<String> recipients = List.copyOf(granted);
        AfterCommit.run(() -> {
            for (String recipient : recipients) {
                try {
                    notifications.notifyRewardGranted(recipient, actorId, name, reason);
                } catch (RuntimeException e) {
                    log.warn("Reward notification failed for {}", recipient, e);
                }
            }
        });
        return new MemberRewardDto.GrantResult(granted, alreadyHeld, unknown);
    }

    @Transactional
    public void revoke(Long id, String studentId) {
        RewardGrant grant = grants.findByRewardIdAndStudentId(id, studentId).orElseThrow(MemberRewardService::notFound);
        grants.delete(grant);
    }

    public ImageFile image(Long id) {
        CustomReward custom = customs.findById(id).orElseThrow(MemberRewardService::notFound);
        if (custom.getImageName() == null) throw notFound();
        return new ImageFile(storage.load(custom.getImageName()), custom.getImageName());
    }

    /** Art files no reward row points at, once a day old. */
    @Scheduled(cron = "${coms.retention.profile-orphans-cron:0 40 4 * * *}", zone = "Asia/Seoul")
    public int sweepOrphanFiles() {
        return StoredFiles.sweepOrphans(storage, FILE_PREFIX, new HashSet<>(customs.allImageNames()));
    }

    /** Withdrawal: the member's grants go (custom rewards they made stay, they belong to the club). */
    @Transactional
    public void deleteDataForMember(String studentId) {
        grants.deleteByStudentId(studentId);
    }

    private static MemberRewardDto.CustomReward view(CustomReward custom, long holders) {
        return new MemberRewardDto.CustomReward(custom.getId(), CUSTOM + custom.getId(), custom.getType(), custom.getName(),
                custom.getDescription(), custom.getRarity(), custom.getArtKey(), imageUrl(custom), holders, custom.getCreatedAt());
    }

    /** Versioned by the stored name, so replaced art is fetched again. */
    private static String imageUrl(CustomReward custom) {
        if (custom.getImageName() == null) return null;
        String name = custom.getImageName();
        return "/api/rewards/" + custom.getId() + "/image?v=" + name.substring(FILE_PREFIX.length(), Math.min(name.length(), FILE_PREFIX.length() + 8));
    }

    private static String clean(String value) {
        return value == null ? "" : value.replaceAll("[\\p{Cc}\\u061C\\u200E\\u200F\\u2028\\u2029\\u202A-\\u202E\\u2066-\\u2069]", "").strip();
    }

    private static List<String> read(String json) {
        try { return json == null ? List.of() : JSON.readValue(json, STRINGS); }
        catch (JsonProcessingException e) { return List.of(); }
    }

    private static String write(Object value) {
        try { return JSON.writeValueAsString(value); }
        catch (JsonProcessingException e) { throw new IllegalStateException(e); }
    }

    private static ResponseStatusException badRequest(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "보상을 찾을 수 없습니다.");
    }
}
