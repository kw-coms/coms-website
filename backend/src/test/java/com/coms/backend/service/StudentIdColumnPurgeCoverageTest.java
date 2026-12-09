package com.coms.backend.service;

import com.coms.backend.config.StudyConcurrencyDatabase;
import com.coms.backend.domain.HackathonReview;
import com.coms.backend.domain.Member;
import com.coms.backend.repository.HackathonReviewRepository;
import com.coms.backend.repository.MemberRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.ResultSet;
import java.util.Set;
import java.util.TreeSet;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Older tables point at a member by a student-id string with no foreign key, so
 * {@code AdminService#purgePersonalDataForMember} carries a hand-written list of what to clean. A new
 * such column that nobody adds to that list silently survives member deletion. This test makes the
 * omission loud: every column whose name ends in {@code student_id} must be classified below.
 *
 * Adding a column here is the decision, not the fix: put it in HANDLED only after the purge covers it.
 * On H2 the schema is built from the JPA entities; on PostgreSQL (COMS_PG_TEST_URL) it is the real
 * Flyway schema, which also includes tables with no entity.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "storage.location=./build/test-uploads/student-id-purge-coverage"
})
class StudentIdColumnPurgeCoverageTest extends StudyConcurrencyDatabase {
    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        StudyConcurrencyDatabase.configure(registry, "dup_student_id_coverage");
    }

    /** Cleaned or anonymized by the purge (directly, or through a service it calls). */
    private static final Set<String> HANDLED = Set.of(
            // Deleted by AdminService itself.
            "archive_file_votes.student_id",
            "club_activity_votes.student_id",
            "club_event_rsvps.student_id",
            "club_event_votes.student_id",
            "hackathon_reviews.reviewer_student_id", // anonymized: scores stay, identity goes
            "login_failures.student_id",
            "mini_app_documents.owner_student_id",
            "mobile_push_tokens.member_student_id",
            "notice_votes.student_id",
            "notification_email_outbox.recipient_student_id",
            "notification_preferences.member_student_id",
            "notifications.recipient_student_id",
            "recruit_applications.student_id",
            "refresh_sessions.student_id",
            "team_randomizer_rooms.owner_student_id",
            // Deleted or detached by a service the purge calls.
            "attendance_records.student_id",
            "attendance_sessions.opened_by_student_id",
            "club_project_comments.student_id",
            "club_project_likes.student_id",
            "club_projects.owner_student_id",
            "community_comments.student_id",
            "community_poll_votes.student_id",
            "community_post_bookmarks.student_id",
            "community_post_votes.student_id",
            "community_posts.author_student_id",
            "gathering_signups.student_id",
            "gatherings.creator_student_id",
            "meeting_poll_availabilities.student_id",
            "meeting_polls.creator_student_id",
            "member_avatars.student_id",
            "reward_grants.student_id",
            "study_group_members.student_id",
            "study_groups.leader_student_id",
            "study_interests.student_id",
            // The member row itself, and tables whose foreign key to members(student_id) is ON DELETE CASCADE.
            "members.student_id",
            "archive_file_selected_members.student_id",
            "content_ratings.student_id",
            "ctf_comments.student_id",
            "ctf_solves.student_id",
            "ctf_tier_votes.student_id",
            "member_permission_overrides.student_id",
            "member_profiles.student_id",
            "study_course_progress.student_id",
            "team_project_members.student_id"
    );

    /** Deliberately survive member deletion. Reason on each line. */
    private static final Set<String> INTENTIONALLY_KEPT = Set.of(
            // AdminService#purgePersonalDataForMember: "Moderation/audit records (audit logs, promotion logs,
            // deleted-post archive, bans) are intentionally kept."
            "audit_logs.actor_student_id",
            "banned_students.student_id",
            "recruit_promotion_logs.student_id",
            "deleted_community_posts.author_student_id",
            "deleted_community_posts.deleted_by_student_id",
            "deleted_community_posts.restored_by_student_id",
            "deleted_community_post_comments.student_id",
            "deleted_community_post_appeals.requester_student_id",
            "deleted_community_post_appeals.resolved_by_student_id"
    );

    /** Found by this test and not yet decided; named here so the test passes while they are visible. */
    private static final Set<String> KNOWN_GAPS = Set.of(
            "community_post_reports.reporter_student_id",      // who reported a post; the post's own reports go with the post
            "community_post_reports.post_author_student_id",   // author of the reported post, copied into the report
            "community_post_reports.resolved_by_student_id",   // moderator who closed the report
            "custom_rewards.created_by_student_id",            // staff who made a club-owned reward (the reward itself stays)
            "eligible_members.student_id",                     // the roster that decides who may sign up
            "notices.author_student_id",                       // author of an official notice
            "notifications.actor_student_id",                  // who triggered a notification someone else received
            "pending_signups.student_id",                      // sign-up attempts waiting for e-mail verification
            "reward_grants.granted_by_student_id"              // staff who granted a reward to another member
    );

    @Autowired DataSource dataSource;
    @Autowired AdminService adminService;
    @Autowired MemberRepository members;
    @Autowired HackathonReviewRepository reviews;

    @AfterEach
    void cleanUp() {
        reviews.deleteAll();
        members.deleteAll();
    }

    @Test
    void deletingAMemberKeepsTheirHackathonScoresButNotWhoGaveThem() {
        Member member = new Member();
        member.setStudentId("2026000801");
        member.setName("평가자");
        member.setEmail("2026000801@example.test");
        member.setPassword("unused");
        member.setRole(Member.Role.USER);
        member.setEmailVerified(true);
        members.saveAndFlush(member);
        HackathonReview own = reviews.saveAndFlush(review("평가자", "평가자", null, "2026000801", 7));
        HackathonReview guest = reviews.saveAndFlush(review("손님", "손님", "10.0.0.1", null, 9));

        adminService.deleteByStudentId("2026000801");

        HackathonReview kept = reviews.findById(own.getId()).orElseThrow();
        assertThat(kept.getReviewerStudentId()).isNull();
        assertThat(kept.getName()).isNotEqualTo("평가자");
        assertThat(kept.getNameKey()).isNotEqualTo("평가자");
        assertThat(kept.getIpKey()).isNull();
        assertThat(kept.getThemeFit()).isEqualTo(7);
        HackathonReview untouched = reviews.findById(guest.getId()).orElseThrow();
        assertThat(untouched.getName()).isEqualTo("손님");
        assertThat(untouched.getIpKey()).isEqualTo("10.0.0.1");
    }

    private static HackathonReview review(String name, String nameKey, String ipKey, String reviewer, int score) {
        HackathonReview row = new HackathonReview();
        row.setEventId(1L);
        row.setProjectId("still");
        row.setGeneration(10);
        row.setName(name);
        row.setNameKey(nameKey);
        row.setIpKey(ipKey);
        row.setReviewerStudentId(reviewer);
        row.setThemeFit(score);
        row.setCreativity(score);
        row.setTechnology(score);
        row.setCompleteness(score);
        row.setPracticality(score);
        return row;
    }

    @Test
    void everyStudentIdColumnIsHandledByThePurgeOrDeliberatelyKept() throws Exception {
        Set<String> found = studentIdColumns();

        Set<String> unclassified = new TreeSet<>(found);
        unclassified.removeAll(HANDLED);
        unclassified.removeAll(INTENTIONALLY_KEPT);
        unclassified.removeAll(KNOWN_GAPS);

        assertThat(unclassified)
                .as("student_id columns the member purge neither handles nor lists as kept: "
                        + "clean them in AdminService#purgePersonalDataForMember or classify them in this test")
                .isEmpty();
    }

    @Test
    void classificationHasNoStaleEntriesOnTheRealSchema() throws Exception {
        try (Connection connection = dataSource.getConnection()) {
            // The H2 schema only has the JPA tables, so a missing column proves nothing there.
            if (!connection.getMetaData().getDatabaseProductName().toLowerCase().contains("postgres")) return;
        }
        Set<String> found = studentIdColumns();

        Set<String> stale = new TreeSet<>();
        for (Set<String> group : java.util.List.of(HANDLED, INTENTIONALLY_KEPT, KNOWN_GAPS)) {
            for (String column : group) if (!found.contains(column)) stale.add(column);
        }

        assertThat(stale).as("classified columns that no longer exist in the schema").isEmpty();
    }

    private Set<String> studentIdColumns() throws Exception {
        Set<String> found = new TreeSet<>();
        try (Connection connection = dataSource.getConnection();
             var statement = connection.prepareStatement(
                     "select table_name, column_name from information_schema.columns where lower(table_schema) = lower(?)")) {
            statement.setString(1, connection.getSchema());
            try (ResultSet rows = statement.executeQuery()) {
                while (rows.next()) {
                    String table = rows.getString(1).toLowerCase();
                    String column = rows.getString(2).toLowerCase();
                    if (column.endsWith("student_id") && !table.equals("flyway_schema_history")) {
                        found.add(table + "." + column);
                    }
                }
            }
        }
        return found;
    }
}
