package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.StudyGroup;
import com.coms.backend.domain.StudyGroupMember;
import com.coms.backend.dto.StudyCourseProgressDto.*;
import com.coms.backend.repository.MemberRepository;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Service
@Transactional(readOnly = true)
public class StudyCourseProgressService {
    private static final Set<String> PRACTICE_IDS = loadPracticeIds();
    private static final Map<String, Set<String>> CHAPTERS = Map.ofEntries(
            Map.entry("java-advanced", Set.of("jvmmem", "classload", "erasure", "reflect", "concur", "jmm", "bench", "project")),
            Map.entry("web-advanced", Set.of("types", "render", "loop", "modules", "cache", "a11y", "secure", "capstone")),
            Map.entry("sql-advanced", Set.of("btree", "idxdesign", "txn", "locking", "wal", "readmodel", "tuning", "project")),
            Map.entry("algo-advanced", Set.of("rangeq", "advdp", "strings", "flow", "scc", "geom", "numth", "proj")),
            Map.entry("cpp-modern", Set.of("valcat", "rule5", "ownership", "templ", "iter", "threads", "ub", "proj")),
            Map.entry("linux-systems", Set.of("process", "fd", "pipe", "signal", "thread", "mmap", "socket", "minishell")),
            Map.entry("cpp", Set.of("cppstart", "streams", "refs", "classes", "containers", "algos", "raii", "eventproj")),
            Map.entry("crypto-math", Set.of("mod", "gcd", "fermat", "crtprime", "rsamath", "groups", "ecc", "prob")),
            Map.entry("algo-basics", Set.of("cost", "array", "sort", "bsearch", "recur", "stackq", "hash", "capstone")),
            Map.entry("algo-intermediate", Set.of("graph", "shortest", "unionfind", "dp", "dpseq", "range", "answer", "capstone")),
            Map.entry("algo-math", Set.of("induct", "greedy", "asymp", "amort", "count", "prob", "graph", "project")),
            Map.entry("python-advanced", Set.of("attr", "deco", "class", "coro", "async", "conc", "cpython", "proj")),
            Map.entry("java-intermediate", Set.of("collect", "generic", "abstract", "excdesign", "immutable", "stream", "filetest", "clubapp")),
            Map.entry("git-intermediate", Set.of("inside", "safety", "reshape", "parking", "remotes", "teamflow", "autogit", "drill")),
            Map.entry("app-intermediate", Set.of("arch", "machine", "paging", "cache", "session", "notify", "quality", "core")),
            Map.entry("network", Set.of("layers", "routing", "transport", "dns", "httptls", "attacks", "firewall", "project")),
            Map.entry("secure-coding", Set.of("trust", "inject", "encode", "authn", "authz", "files", "secrets", "review")),
            Map.entry("android", Set.of("setup", "project", "run", "compose", "state", "lists", "fix", "capstone")),
            Map.entry("web", Set.of("start", "html", "css", "js", "project", "next")),
            Map.entry("web-intermediate", Set.of("review", "async", "server", "forms", "state", "layout", "quality", "capstone")),
            Map.entry("arduino", Set.of("start", "basics", "input", "serial", "analog", "sensor", "modules", "project", "next")),
            Map.entry("c", Set.of("start", "anatomy", "types", "branch", "loop", "array", "func", "pointer", "struct", "project", "next")),
            Map.entry("c-intermediate", Set.of("ptrmore", "heap", "safestr", "design", "modules", "fileio", "ds", "capstone")),
            Map.entry("java", Set.of("start", "anatomy", "vars", "input", "flow", "array", "method", "class", "inherit", "exception", "project", "next")),
            Map.entry("python", Set.of("start", "values", "cond", "loop", "data", "str", "func", "module", "error", "class", "project", "next")),
            Map.entry("python-intermediate", Set.of("comp", "deepfn", "pkg", "oop", "exc", "iter", "test", "proj")),
            Map.entry("sql", Set.of("start", "read", "join", "practice", "analysis", "integrity")),
            Map.entry("sql-intermediate", Set.of("subq", "joins2", "sets", "winmore", "recurse", "design", "plan", "report")),
            Map.entry("app", Set.of("flow", "state", "data", "check", "navigation", "offline")),
            Map.entry("git", Set.of("start", "branch", "review", "recover", "conflict", "release", "review_flow", "conflict_lab", "history", "release_check", "team_handoff", "recovery_plan")),
            Map.entry("prompt", Set.of("task", "context", "verify", "privacy", "evaluation", "workflow", "schema", "examples", "revision", "sources", "evaluation_lab", "approval")),
            Map.entry("security", Set.of("scope", "web", "access", "operate", "account", "incident", "web_hacking", "app_hacking", "log_analysis", "network_records", "forensics", "crypto_basics", "misc")),
            Map.entry("crypto", Set.of("goals", "classic", "hash", "password", "mac", "block", "pubkey", "capstone")),
            Map.entry("web-hacking", Set.of("wh_scope", "wh_http", "wh_auth", "wh_access", "wh_inject", "wh_xss", "wh_server", "wh_defense", "wh_burp")),
            Map.entry("app-hacking", Set.of("scope", "apk", "static", "storage", "network", "dynamic", "obfus", "ios")),
            Map.entry("system-hacking", Set.of("sh_scope", "sh_linux_perm", "sh_misconfig", "sh_services", "sh_windows", "sh_kernel", "sh_detect", "sh_harden")),
            Map.entry("pwnable", Set.of("pw_scope", "pw_memory", "pw_stack", "pw_bugs", "pw_mitigation", "reversing", "pw_fix", "pw_ctf")),
            Map.entry("reversing", Set.of("rv_scope", "rv_x86", "rv_ghidra", "rv_ida", "rv_dynamic", "rv_crackme", "rv_patterns", "rv_checklist")),
            Map.entry("log-analysis", Set.of("purpose", "formats", "cli", "timeline", "authattack", "webattack", "pyagg", "detect")),
            Map.entry("forensics", Set.of("principles", "signatures", "metadata", "timeline", "artifacts", "memory", "network", "stego", "wireshark")),
            Map.entry("misc", Set.of("approach", "encoding", "cipher", "fileformat", "automate", "regex_tables", "vm_esolang", "symbols")),
            Map.entry("cs-basics", Set.of("cs_bits", "cs_hex", "cs_bitop", "cs_int", "cs_endian", "cs_text", "cs_memory", "cs_os", "cs_next")),
            Map.entry("linux-basics", Set.of("lx_env", "lx_shell", "lx_path", "lx_perm", "lx_text", "lx_tools", "lx_proc", "lx_vars", "lx_net"))
    );

    private final JdbcClient jdbc;
    private final MemberRepository accounts;
    private final StudyAccessService groups;

    public StudyCourseProgressService(JdbcClient jdbc, MemberRepository accounts, StudyAccessService groups) {
        this.jdbc = jdbc;
        this.accounts = accounts;
        this.groups = groups;
    }

    /** Every course the student has started, the one worked on most recently first ("강의 이어가기" takes the first). */
    public List<Progress> list(String studentId) {
        groups.requireMember(studentId);
        record Row(String courseId, String type, String itemId, Timestamp at, long id) {}
        List<Row> rows = jdbc.sql("SELECT course_id, item_type, item_id, completed_at, id FROM study_course_progress WHERE student_id = :studentId ORDER BY completed_at, id")
                .param("studentId", studentId)
                .query((rs, n) -> new Row(rs.getString(1), rs.getString(2), rs.getString(3), rs.getTimestamp(4), rs.getLong(5))).list();
        Map<String, List<Row>> byCourse = new LinkedHashMap<>();
        for (Row row : rows) byCourse.computeIfAbsent(row.courseId(), ignored -> new ArrayList<>()).add(row);
        return byCourse.entrySet().stream()
                // Rows are ordered by completion, so the last one of a course is its latest activity.
                .sorted(Comparator.<Map.Entry<String, List<Row>>, Timestamp>comparing(e -> e.getValue().getLast().at()).reversed()
                        .thenComparing(Comparator.<Map.Entry<String, List<Row>>, Long>comparing(e -> e.getValue().getLast().id()).reversed())
                        .thenComparing(Map.Entry::getKey))
                .map(e -> toProgress(e.getKey(), e.getValue().stream().map(r -> new String[]{r.type(), r.itemId()}).toList()))
                .toList();
    }

    /**
     * Per-course counts for a member profile, the course worked on most recently first. Only lessons and practices
     * the course still offers count, so a retired chapter cannot push a course past complete.
     */
    public List<CourseSummary> summary(String studentId) {
        Map<String, int[]> counts = new LinkedHashMap<>();
        jdbc.sql("SELECT course_id, item_type, item_id FROM study_course_progress WHERE student_id = :studentId ORDER BY completed_at DESC, id DESC")
                .param("studentId", studentId)
                .query((rs, row) -> {
                    String courseId = rs.getString(1);
                    Set<String> chapters = CHAPTERS.get(courseId);
                    if (chapters == null) return row;
                    String type = rs.getString(2);
                    String itemId = rs.getString(3);
                    // A course whose rows are all retired items is not listed (nor ordered by them) at all.
                    if ("CHAPTER".equals(type) && chapters.contains(itemId)) counts.computeIfAbsent(courseId, ignored -> new int[2])[0]++;
                    else if ("PRACTICE".equals(type) && itemId.startsWith(courseId + "-") && PRACTICE_IDS.contains(itemId))
                        counts.computeIfAbsent(courseId, ignored -> new int[2])[1]++;
                    return row;
                }).list();
        return counts.entrySet().stream().map(e -> {
            int total = CHAPTERS.get(e.getKey()).size();
            return new CourseSummary(e.getKey(), e.getValue()[0], total, e.getValue()[1], e.getValue()[0] >= total);
        }).toList();
    }

    /** Chapters the course offers now, or 0 for an unknown course. */
    public int chapterTotal(String courseId) {
        Set<String> chapters = CHAPTERS.get(courseId);
        return chapters == null ? 0 : chapters.size();
    }

    /** Chapters of the course the student finished; retired chapter ids do not count. */
    public int chaptersDone(String studentId, String courseId) {
        Set<String> chapters = CHAPTERS.get(courseId);
        if (chapters == null) return 0;
        return (int) jdbc.sql("SELECT item_id FROM study_course_progress WHERE student_id = :studentId AND course_id = :courseId AND item_type = 'CHAPTER'")
                .param("studentId", studentId).param("courseId", courseId)
                .query(String.class).list().stream().filter(chapters::contains).count();
    }

    public Progress get(String studentId, String courseId) {
        groups.requireMember(studentId);
        requireCourse(courseId);
        return read(studentId, courseId);
    }

    @Transactional
    public Progress setChapter(String studentId, String courseId, String chapterId, Completion request) {
        requireChapter(courseId, chapterId);
        if (request == null || request.completed() == null) throw badRequest("완료 상태를 선택해 주세요.");
        lockAccount(studentId);
        setItem(studentId, courseId, "CHAPTER", chapterId, request.completed());
        return read(studentId, courseId);
    }

    @Transactional
    public Progress completePractice(String studentId, String courseId, String exerciseId, Completion request) {
        requirePractice(courseId, exerciseId);
        if (request == null || !Boolean.TRUE.equals(request.completed())) throw badRequest("완료한 실습만 기록할 수 있습니다.");
        lockAccount(studentId);
        setItem(studentId, courseId, "PRACTICE", exerciseId, true);
        return read(studentId, courseId);
    }

    @Transactional
    public Progress merge(String studentId, String courseId, Merge request) {
        requireCourse(courseId);
        if (request == null || request.chapters() == null || request.practices() == null
                || request.chapters().size() + request.practices().size() > 100) throw badRequest("진도 목록이 올바르지 않습니다.");
        for (String chapter : request.chapters()) requireChapter(courseId, chapter);
        for (String exercise : request.practices()) requirePractice(courseId, exercise);
        lockAccount(studentId);
        for (String chapter : new LinkedHashSet<>(request.chapters())) setItem(studentId, courseId, "CHAPTER", chapter, true);
        for (String exercise : new LinkedHashSet<>(request.practices())) setItem(studentId, courseId, "PRACTICE", exercise, true);
        return read(studentId, courseId);
    }

    public List<GroupMember> groupProgress(Long groupId, String courseId, String actorId) {
        requireCourse(courseId);
        StudyGroup group = groups.requireStudy(groupId);
        Member actor = groups.requireMember(actorId);
        if (!actor.getRole().isAtLeast(Member.Role.USER) || !actorId.equals(group.getLeaderStudentId())
                || !groups.isApprovedMember(groupId, actorId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "스터디장만 수강 현황을 볼 수 있습니다.");
        }

        List<StudyGroupMember> approved = groups.approvedMembers(groupId);
        List<Member> roster = accounts.findByStudentIdIn(approved.stream().map(StudyGroupMember::getStudentId).toList());
        Map<String, Member> activeMembers = new LinkedHashMap<>();
        for (Member member : roster) {
            if (member.getRole().isAtLeast(Member.Role.USER)) activeMembers.put(member.getStudentId(), member);
        }
        if (activeMembers.isEmpty()) return List.of();

        Map<String, int[]> counts = new LinkedHashMap<>();
        jdbc.sql("SELECT student_id, item_type FROM study_course_progress WHERE course_id = :courseId AND student_id IN (:studentIds)")
                .param("courseId", courseId).param("studentIds", activeMembers.keySet())
                .query((rs, row) -> {
                    int[] done = counts.computeIfAbsent(rs.getString(1), ignored -> new int[2]);
                    done["CHAPTER".equals(rs.getString(2)) ? 0 : 1]++;
                    return row;
                }).list();
        List<GroupMember> result = new ArrayList<>();
        for (StudyGroupMember entry : approved) {
            Member member = activeMembers.get(entry.getStudentId());
            if (member == null) continue;
            int[] done = counts.getOrDefault(member.getStudentId(), new int[2]);
            result.add(new GroupMember(member.getProfileId(), member.getName(), done[0], done[1],
                    CommunityDisplayNames.generationNumber(member.getGeneration(), member.getStudentId())));
        }
        return result;
    }

    private Progress read(String studentId, String courseId) {
        List<String[]> items = jdbc.sql("SELECT item_type, item_id FROM study_course_progress WHERE student_id = :studentId AND course_id = :courseId ORDER BY completed_at, id")
                .param("studentId", studentId).param("courseId", courseId)
                .query((rs, row) -> new String[]{rs.getString(1), rs.getString(2)}).list();
        return toProgress(courseId, items);
    }

    private static Progress toProgress(String courseId, List<String[]> items) {
        List<String> chapters = new ArrayList<>();
        List<String> practices = new ArrayList<>();
        for (String[] item : items) ("CHAPTER".equals(item[0]) ? chapters : practices).add(item[1]);
        return new Progress(courseId, List.copyOf(chapters), List.copyOf(practices));
    }

    private void setItem(String studentId, String courseId, String type, String itemId, boolean completed) {
        int exists = jdbc.sql("SELECT COUNT(*) FROM study_course_progress WHERE student_id = :studentId AND course_id = :courseId AND item_type = :type AND item_id = :itemId")
                .param("studentId", studentId).param("courseId", courseId).param("type", type).param("itemId", itemId)
                .query(Integer.class).single();
        if (completed && exists == 0) {
            jdbc.sql("INSERT INTO study_course_progress (student_id, course_id, item_type, item_id, completed_at) VALUES (:studentId, :courseId, :type, :itemId, CURRENT_TIMESTAMP)")
                    .param("studentId", studentId).param("courseId", courseId).param("type", type).param("itemId", itemId).update();
        } else if (!completed && exists != 0) {
            jdbc.sql("DELETE FROM study_course_progress WHERE student_id = :studentId AND course_id = :courseId AND item_type = :type AND item_id = :itemId")
                    .param("studentId", studentId).param("courseId", courseId).param("type", type).param("itemId", itemId).update();
        }
    }

    private void lockAccount(String studentId) {
        accounts.findWithLockByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."));
    }

    static void requireCourse(String courseId) {
        if (!CHAPTERS.containsKey(courseId)) throw badRequest("지원하지 않는 스터디 과목입니다.");
    }

    private static void requireChapter(String courseId, String chapterId) {
        requireCourse(courseId);
        if (!CHAPTERS.get(courseId).contains(chapterId)) throw badRequest("지원하지 않는 강의 장입니다.");
    }

    private static void requirePractice(String courseId, String exerciseId) {
        requireCourse(courseId);
        if (exerciseId == null || !exerciseId.startsWith(courseId + "-") || !PRACTICE_IDS.contains(exerciseId))
            throw badRequest("지원하지 않는 실습입니다.");
    }

    private static Set<String> loadPracticeIds() {
        try (var source = StudyCourseProgressService.class.getResourceAsStream("/study-practice-ids.txt")) {
            if (source == null) throw new IllegalStateException("Study practice IDs are missing");
            return Set.of(new String(source.readAllBytes(), StandardCharsets.UTF_8).strip().split("\\R"));
        } catch (IOException exception) {
            throw new IllegalStateException("Study practice IDs cannot be read", exception);
        }
    }

    private static ResponseStatusException badRequest(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
