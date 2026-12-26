package com.coms.backend.config;

import com.coms.backend.domain.CommunityPost;
import com.coms.backend.domain.DeletedCommunityPostAppeal;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Notification;
import com.coms.backend.domain.StudyGroup;
import com.coms.backend.dto.CommunityCommentRequest;
import com.coms.backend.dto.CommunityPollVoteRequest;
import com.coms.backend.dto.CommunityPostRequest;
import com.coms.backend.dto.CommunityPostResponse;
import com.coms.backend.dto.DeletedCommunityPostAppealRequest;
import com.coms.backend.dto.NoticeRequest;
import com.coms.backend.dto.NoticeResponse;
import com.coms.backend.dto.StudyGroupDto;
import com.coms.backend.repository.CommunityCommentRepository;
import com.coms.backend.repository.CommunityPostRepository;
import com.coms.backend.repository.DeletedCommunityPostAppealRepository;
import com.coms.backend.repository.DeletedCommunityPostRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NotificationRepository;
import com.coms.backend.service.AdminService;
import com.coms.backend.service.CommunityDeletionArchiveService;
import com.coms.backend.service.CommunityService;
import com.coms.backend.service.CtfLabService;
import com.coms.backend.service.NoticeService;
import com.coms.backend.service.StudyGroupService;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Boots the application the way production does — the {@code prod} profile, PostgreSQL, Flyway
 * building the schema from an empty database, and Hibernate {@code ddl-auto=validate} — and then
 * uses it.
 *
 * <p>Every other Spring test runs on H2 with Hibernate creating the tables from the entities, so
 * two kinds of mistakes had nowhere to show up before a deploy: an entity that disagrees with the
 * migrations (the server then refuses to start), and code that the real schema's constraints
 * reject. The second kind already happened: deleting a post whose comments had replies worked on
 * H2 and failed on the production foreign keys.
 *
 * <p>Skipped unless {@code COMS_PG_TEST_URL} is set; CI sets it and fails if this class is skipped.
 */
@EnabledIfEnvironmentVariable(named = "COMS_PG_TEST_URL", matches = ".+")
@ActiveProfiles("prod")
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.jpa.hibernate.ddl-auto=validate",
        "spring.flyway.enabled=true",
        // The prod profile turns the catalogue link check on; a test makes no outside requests.
        "coms.project-links.enabled=false",
        // Lets the lab start path run its SQL against PostgreSQL; nothing here reaches a lab.
        "coms.ctf.labs.enabled=true",
        "storage.location=./build/test-uploads/postgres-production-schema"
})
@WithMockUser(roles = "ADMIN")
@org.springframework.context.annotation.Import(com.coms.backend.service.FakeLabdClient.Config.class)
class PostgresProductionSchemaTest {

    private static final String POLL_ID = "poll-pg-1";
    private static final String POLL_BODY = """
            [{"type":"text","content":"실제 스키마에서 도는 글"},
             {"type":"poll","pollId":"%s","question":"어느 쪽?","options":[{"label":"가"},{"label":"나"}]}]
            """.formatted(POLL_ID);

    @DynamicPropertySource
    static void postgres(DynamicPropertyRegistry registry) {
        String url = System.getenv("COMS_PG_TEST_URL");
        String user = System.getenv().getOrDefault("COMS_PG_TEST_USER", "postgres");
        String password = System.getenv().getOrDefault("COMS_PG_TEST_PASSWORD", "postgres");
        // Start from nothing, like a first deploy: the application's own Flyway then has to
        // build every table before Hibernate checks them.
        Flyway.configure().dataSource(url, user, password).cleanDisabled(false).load().clean();
        registry.add("spring.datasource.url", () -> url);
        registry.add("spring.datasource.username", () -> user);
        registry.add("spring.datasource.password", () -> password);
    }

    @Autowired private Environment environment;
    @Autowired private Flyway flyway;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private MemberRepository memberRepository;
    @Autowired private CommunityService communityService;
    @Autowired private CommunityDeletionArchiveService archiveService;
    @Autowired private CommunityPostRepository postRepository;
    @Autowired private CommunityCommentRepository commentRepository;
    @Autowired private DeletedCommunityPostRepository deletedPostRepository;
    @Autowired private DeletedCommunityPostAppealRepository appealRepository;
    @Autowired private NotificationRepository notificationRepository;
    @Autowired private NoticeService noticeService;
    @Autowired private AdminService adminService;
    @Autowired private CtfLabService ctfLabService;
    @Autowired private StudyGroupService studyGroupService;

    @Test
    void theApplicationStartsOnAFlywayBuiltSchemaWithValidation() {
        assertThat(environment.getActiveProfiles()).containsExactly("prod");
        assertThat(environment.getProperty("spring.jpa.hibernate.ddl-auto")).isEqualTo("validate");
        assertThat(jdbc.queryForObject("SELECT version()", String.class)).startsWith("PostgreSQL");
        assertThat(flyway.info().pending()).isEmpty();
        assertThat(flyway.info().applied().length).isGreaterThan(90);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM flyway_schema_history WHERE NOT success", Integer.class)).isZero();
    }

    @Test
    void theStudyListLeavesOutAProposalTakenBack() {
        Long memberId = memberRepository.save(member("2026100076", "스터디 목록 회원", Member.Role.USER)).getId();
        String insert = "INSERT INTO study_groups (name, term, kind, status, created_by, created_at, updated_at, version) VALUES (?, '2026-2', 'STUDY', ?, '2026100075', now(), now(), 0)";
        for (String status : java.util.List.of("ACTIVE", "ENDED")) jdbc.update(insert, "목록 " + status, status);
        assertThat(studyGroupService.list("2026100076", null, StudyGroup.Kind.STUDY)).extracting(StudyGroupDto.Card::name)
                .contains("목록 ACTIVE").doesNotContain("목록 ENDED");
        jdbc.update("DELETE FROM study_groups WHERE created_by = '2026100075'");
        jdbc.update("DELETE FROM members WHERE id = ?", memberId);
    }

    @Test
    void duesRowsKeepPaymentDateTiedToStatusAndCascadeWithTheirOwners() {
        Long memberId = memberRepository.save(member("2026100077", "회비 회원", Member.Role.USER)).getId();
        Long periodId = jdbc.queryForObject("INSERT INTO dues_periods (name, amount, due_date, created_at, updated_at) VALUES ('p', 1000, DATE '2026-12-31', now(), now()) RETURNING id", Long.class);
        String insert = "INSERT INTO dues_records (period_id, member_id, status, paid_on, updated_at) VALUES (?, ?, ?, ?, now())";
        org.junit.jupiter.api.Assertions.assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                () -> jdbc.update(insert, periodId, memberId, "PAID", null));
        org.junit.jupiter.api.Assertions.assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                () -> jdbc.update(insert, periodId, memberId, "UNPAID", java.sql.Date.valueOf("2026-12-01")));
        org.junit.jupiter.api.Assertions.assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                () -> jdbc.update(insert, periodId, memberId, "EXEMPT", java.sql.Date.valueOf("2026-12-01")));
        assertThat(jdbc.update(insert, periodId, memberId, "PAID", java.sql.Date.valueOf("2026-12-01"))).isEqualTo(1);
        org.junit.jupiter.api.Assertions.assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                () -> jdbc.update(insert, periodId, memberId, "UNPAID", null)); // one row per (period, member)
        jdbc.update("DELETE FROM members WHERE id = ?", memberId);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM dues_records WHERE period_id = ?", Integer.class, periodId)).isZero();
        jdbc.update("DELETE FROM dues_periods WHERE id = ?", periodId);
    }

    @Test
    void duesReportsAndGuideColumnsWorkOnTheRealSchema() {
        Long memberId = memberRepository.save(member("2026100078", "회비 신고 회원", Member.Role.USER)).getId();
        Long confirmerId = memberRepository.save(member("2026100079", "회비 확인 운영진", Member.Role.ADMIN)).getId();
        Long periodId = jdbc.queryForObject("INSERT INTO dues_periods (name, amount, due_date, bank_name, account_number, account_holder, deposit_format, created_at, updated_at) "
                + "VALUES ('p2', 1000, DATE '2026-12-31', '국민', '000-00', '동아리', '학번 이름', now(), now()) RETURNING id", Long.class);
        String insert = "INSERT INTO dues_records (period_id, member_id, status, paid_on, report_note, reported_at, updated_at) VALUES (?, ?, ?, ?, ?, now(), now())";
        // REPORTED is a state without a payment date; an unknown state is still refused
        org.junit.jupiter.api.Assertions.assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                () -> jdbc.update(insert, periodId, memberId, "BOGUS", null, "x"));
        org.junit.jupiter.api.Assertions.assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                () -> jdbc.update(insert, periodId, memberId, "REPORTED", java.sql.Date.valueOf("2026-12-01"), "x"));
        assertThat(jdbc.update(insert, periodId, memberId, "REPORTED", null, "입금했어요")).isEqualTo(1);
        // the confirmer is cleared, not the record, when that account goes away
        jdbc.update("UPDATE dues_records SET status = 'PAID', paid_on = DATE '2026-12-02', paid_amount = 1000, confirmed_by = ? WHERE period_id = ?", confirmerId, periodId);
        jdbc.update("DELETE FROM members WHERE id = ?", confirmerId);
        assertThat(jdbc.queryForObject("SELECT confirmed_by FROM dues_records WHERE period_id = ?", Long.class, periodId)).isNull();
        assertThat(jdbc.queryForObject("SELECT report_note FROM dues_records WHERE period_id = ?", String.class, periodId)).isEqualTo("입금했어요");
        assertThat(jdbc.queryForObject("SELECT paid_amount FROM dues_records WHERE period_id = ?", Integer.class, periodId)).isEqualTo(1000);
        jdbc.update("UPDATE dues_periods SET reminder_3d_sent_on = DATE '2026-12-28', reminder_1d_sent_on = DATE '2026-12-30' WHERE id = ?", periodId);
        assertThat(jdbc.queryForObject("SELECT reminder_1d_sent_on FROM dues_periods WHERE id = ?", java.sql.Date.class, periodId)).isEqualTo(java.sql.Date.valueOf("2026-12-30"));
        jdbc.update("DELETE FROM members WHERE id = ?", memberId);
        jdbc.update("DELETE FROM dues_periods WHERE id = ?", periodId);
    }

    @Test
    void aCommunityPostLivesItsWholeLifeOnTheRealSchema() {
        String author = "2025100001";
        String memberA = "2026100002";
        String memberB = "2026100003";
        String admin = "2024100009";
        memberRepository.save(member(author, "작성자", Member.Role.USER));
        memberRepository.save(member(memberA, "회원A", Member.Role.USER));
        memberRepository.save(member(memberB, "회원B", Member.Role.USER));
        memberRepository.save(member(admin, "회장", Member.Role.ADMIN));

        Long id = communityService.create(author,
                new CommunityPostRequest("실제 스키마 점검", POLL_BODY, "ANONYMOUS", false, "반고닉"), null, "118.235.10.20").id();
        communityService.setPinned(admin, id, true);
        communityService.vote(memberA, id, 1);
        communityService.vote(memberB, id, -1);
        communityService.toggleBookmark(id, memberA);
        communityService.votePoll(memberA, id, new CommunityPollVoteRequest(POLL_ID, 0));
        communityService.votePoll(memberB, id, new CommunityPollVoteRequest(POLL_ID, 1));
        Long comment = communityService.addComment(id, memberA, new CommunityCommentRequest("첫 댓글", null), "10.0.0.7").id();
        Long reply = communityService.addComment(id, author, new CommunityCommentRequest("답글", comment), "118.235.10.20").id();
        communityService.addComment(id, memberA, new CommunityCommentRequest("답글의 답글", reply), "10.0.0.7");
        communityService.update(author, id, new CommunityPostRequest("실제 스키마 점검", POLL_BODY, "ANONYMOUS", false, "반고닉"), null);

        // The post's author is told about the comment without being told who wrote it.
        assertThat(notificationRepository.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(author))
                .filteredOn(notification -> notification.getType() == Notification.Type.COMMENT_ON_POST)
                .isNotEmpty()
                .allSatisfy(notification -> {
                    assertThat(notification.getActorStudentId()).isNull();
                    assertThat(notification.getMessage()).isEqualTo("내 익명 글에 새 댓글이 달렸습니다.");
                });
        assertThat(communityService.listPaged(memberB, 0, 20).items()).extracting(CommunityPostResponse::id).contains(id);
        assertThat(communityService.searchPaged(memberB, "스키마", 0, 20).items()).extracting(CommunityPostResponse::id).contains(id);
        assertThat(communityService.listBookmarked(memberA)).extracting(CommunityPostResponse::id).contains(id);
        assertThat(communityService.reputation(memberB, memberA)).isNotNull();

        // Comments with replies: the production foreign keys used to reject this delete.
        communityService.delete(admin, id, "운영 방침 확인");

        assertThat(postRepository.findById(id)).isEmpty();
        assertThat(commentRepository.findByPostIdOrderByCreatedAtAsc(id)).isEmpty();
        Long snapshotId = deletedPostRepository.findByAuthorStudentIdOrderByDeletedAtDesc(author).get(0).getId();
        assertThat(archiveService.mine(author)).hasSize(1);
        assertThat(archiveService.recent(10)).isNotEmpty();
        archiveService.requestRestore(snapshotId, author, new DeletedCommunityPostAppealRequest("복원을 요청합니다."));

        Long restoredId = archiveService.restore(snapshotId, admin).restoredPostId();

        CommunityPost restored = postRepository.findById(restoredId).orElseThrow();
        assertThat(restored.getAnonymousName()).isEqualTo("반고닉");
        assertThat(restored.isPinned()).isTrue();
        CommunityPostResponse seenByA = communityService.get(memberA, restoredId);
        assertThat(seenByA.upvotes()).isEqualTo(1);
        assertThat(seenByA.downvotes()).isEqualTo(1);
        assertThat(seenByA.myVote()).isEqualTo(1);
        assertThat(seenByA.bookmarked()).isTrue();
        assertThat(seenByA.pollResults()).singleElement()
                .satisfies(poll -> assertThat(poll.optionCounts()).containsExactly(1L, 1L));
        assertThat(communityService.listComments(restoredId, memberB)).hasSize(3);
        assertThat(appealRepository.findByDeletedPostIdAndStatus(snapshotId, DeletedCommunityPostAppeal.Status.OPEN)).isEmpty();

        // The display-name override writes the column V94 adds.
        assertThat(communityService.updateAuthor(admin, restoredId, null, "표시 이름").editable()).isTrue();
        assertThat(postRepository.findById(restoredId).orElseThrow().isAuthorNameOverridden()).isTrue();

        // Removing a member walks every table that is keyed by 학번.
        adminService.deleteByStudentId(memberA);

        assertThat(memberRepository.findByStudentId(memberA)).isEmpty();
        assertThat(communityService.get(memberB, restoredId).upvotes()).isZero();
        communityService.delete(author, restoredId);
        assertThat(postRepository.findById(restoredId)).isEmpty();
    }

    /** A real withdrawal (the admin purge entry point) over a group that has a poll, answers and a confirmed meeting. */
    @Test
    void purgingAMemberLeavesTheGroupsConfirmedMeetingAndRemovesTheirPollsAndAnswers() {
        String leader = "2026100021";
        String other = "2026100022";
        memberRepository.save(member(leader, "리더", Member.Role.USER));
        memberRepository.save(member(other, "참여자", Member.Role.USER));
        Long group = jdbc.queryForObject(
                "INSERT INTO study_groups (name, leader_student_id, term, status, created_by, kind) "
                        + "VALUES ('탈퇴 점검 모임', ?, '2026 2학기', 'ACTIVE', ?, 'CLUB') RETURNING id", Long.class, leader, leader);
        jdbc.update("INSERT INTO study_group_members (group_id, student_id, role, status) VALUES (?, ?, 'LEADER', 'APPROVED')", group, leader);
        jdbc.update("INSERT INTO study_group_members (group_id, student_id, role, status) VALUES (?, ?, 'MEMBER', 'APPROVED')", group, other);
        Long poll = jdbc.queryForObject(
                "INSERT INTO meeting_polls (title, creator_student_id, creator_name, dates, start_minute, end_minute, study_group_id) "
                        + "VALUES ('모임 조율', ?, '리더', '2026-12-21', 600, 720, ?) RETURNING id", Long.class, leader, group);
        jdbc.update("INSERT INTO meeting_poll_availabilities (poll_id, student_id, member_name, slots) VALUES (?, ?, '참여자', '1111')", poll, other);
        Long event = jdbc.queryForObject(
                "INSERT INTO group_events (group_id, title, starts_at, source_poll_id) VALUES (?, '확정', '2026-12-21 10:00', ?) RETURNING id", Long.class, group, poll);

        adminService.deleteByStudentId(other);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM meeting_poll_availabilities WHERE poll_id = ?", Integer.class, poll)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM study_group_members WHERE student_id = ?", Integer.class, other)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM meeting_polls WHERE id = ?", Integer.class, poll)).isEqualTo(1);

        adminService.deleteByStudentId(leader);
        // The leader's polls go with them; the confirmed meeting stays on the group's schedule, unlinked.
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM meeting_polls WHERE id = ?", Integer.class, poll)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM group_events WHERE id = ?", Integer.class, event)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT source_poll_id FROM group_events WHERE id = ?", Long.class, event)).isNull();
    }

    @Test
    void readingANoticeCountsTheViewWithoutTouchingTheRow() throws InterruptedException {
        String writer = "2024100010";
        String reader = "2026100011";
        memberRepository.save(member(writer, "공지 작성자", Member.Role.ADMIN));
        memberRepository.save(member(reader, "독자", Member.Role.USER));
        NoticeResponse created = noticeService.create(writer, new NoticeRequest("실제 스키마 공지", "<p>내용</p>", null, false, "GENERAL"));
        // As stored (the database keeps microseconds), and late enough that a touch would show.
        LocalDateTime storedUpdatedAt = noticeService.get(created.id()).updatedAt();
        Thread.sleep(20);

        noticeService.getAndIncrementView(created.id(), reader);
        NoticeResponse read = noticeService.getAndIncrementView(created.id(), reader);

        assertThat(read.viewCount()).isEqualTo(2);
        assertThat(read.updatedAt()).isEqualTo(storedUpdatedAt);
        assertThat(noticeService.vote(reader, created.id(), 1).upvotes()).isEqualTo(1);
        assertThat(notificationRepository.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(reader))
                .extracting(Notification::getType).contains(Notification.Type.NOTICE_CREATED);
        assertThat(noticeService.listPaged(reader, 0, 10).items()).extracting(NoticeResponse::id).contains(created.id());
    }

    /** V170/V171: one running lab instance per member, the start lock, and the start path's SQL on PostgreSQL. */
    @Test
    void ctfLabInstancesKeepOneRunningInstancePerMember() {
        Long memberId = memberRepository.save(member("2026100090", "실습 회원", Member.Role.ASSOCIATE)).getId();
        var first = ctfLabService.start("2026100090", "sample");
        var second = ctfLabService.start("2026100090", "sample");
        assertThat(jdbc.queryForObject("SELECT state FROM ctf_lab_instance WHERE id = ?", String.class, first.id())).isEqualTo("stopped");
        assertThat(jdbc.queryForObject("SELECT state FROM ctf_lab_instance WHERE id = ?", String.class, second.id())).isEqualTo("running");
        String insert = "INSERT INTO ctf_lab_instance (id, member_id, lab_id, state, running_member_id, created_at, expires_at, last_seen_at) "
                + "VALUES ('%s', %d, 'sample', '%s', %s, now(), now(), now())";
        for (String refused : new String[]{insert.formatted("00000000000000f1", memberId, "running", memberId),
                insert.formatted("00000000000000f2", memberId, "running", "NULL"), insert.formatted("00000000000000f3", memberId, "stopped", memberId)})
            org.junit.jupiter.api.Assertions.assertThrows(org.springframework.dao.DataIntegrityViolationException.class, () -> jdbc.update(refused));
        jdbc.update(insert.formatted("00000000000000f4", memberId, "stopped", "NULL"));
        // The access check and the stop, on the real schema.
        jdbc.update("UPDATE ctf_lab_instance SET last_seen_at = now() - INTERVAL '1 minute' WHERE id = ?", second.id());
        ctfLabService.authorize("2026100090", second.id());
        assertThat(jdbc.queryForObject("SELECT last_seen_at > now() - INTERVAL '30 seconds' FROM ctf_lab_instance WHERE id = ?", Boolean.class, second.id())).isTrue();
        ctfLabService.stop("2026100090", "sample", second.id());
        org.junit.jupiter.api.Assertions.assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> ctfLabService.authorize("2026100090", second.id()));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM ctf_lab_instance WHERE state = 'running' AND member_id = ?", Integer.class, memberId)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM ctf_lab_start_lock WHERE id = 1", Integer.class)).isEqualTo(1);
        jdbc.update("DELETE FROM members WHERE id = ?", memberId);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM ctf_lab_instance WHERE member_id = ?", Integer.class, memberId)).isZero();
    }

    private static Member member(String studentId, String name, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName(name);
        member.setEmail(studentId + "@example.com");
        member.setPassword("encoded-password");
        member.setRole(role);
        return member;
    }
}
