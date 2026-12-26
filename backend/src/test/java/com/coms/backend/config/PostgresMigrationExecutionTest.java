package com.coms.backend.config;

import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.output.MigrateResult;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import javax.sql.DataSource;
import java.sql.Timestamp;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Runs every Flyway migration from an empty database against a real Postgres.
 *
 * <p>The rest of the suite runs on H2 with {@code ddl-auto=create-drop}, so until now nothing
 * actually executed the migration scripts — a migration could be syntactically valid Postgres and
 * still fail on deploy (or, worse, disagree with the entity mapping) and CI would stay green.
 *
 * <p>Only the Postgres tests need a database; they are skipped unless {@code COMS_PG_TEST_URL} is
 * set, so local {@code ./gradlew test} keeps working with no external database. CI supplies it
 * from a {@code services: postgres} container.
 */
@EnabledIfEnvironmentVariable(named = "COMS_PG_TEST_URL", matches = ".+")
class PostgresMigrationExecutionTest {

    @Test
    void everyMigrationAppliesCleanlyFromAnEmptyDatabase() {
        DataSource dataSource = dataSource();

        Flyway flyway = Flyway.configure()
                .dataSource(dataSource)
                .locations("classpath:db/migration")
                .cleanDisabled(false)
                .load();
        flyway.clean();

        MigrateResult result = flyway.migrate();

        assertThat(result.success).isTrue();
        assertThat(result.migrationsExecuted).isGreaterThan(0);

        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        // A fresh installation must not publish or provision a fixed administrator
        // or a real member's roster record from source-controlled migrations.
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM members", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM eligible_members", Integer.class)).isZero();
        assertThat(columnExists(jdbc, "refresh_sessions", "family")).isTrue();
        assertThat(columnExists(jdbc, "eligible_members", "initial_role")).isTrue();
        assertThat(columnExists(jdbc, "rich_body_media", "attached_at")).isTrue();
        assertThat(columnExists(jdbc, "rich_body_media", "uploader_id")).isTrue();
        assertThat(columnExists(jdbc, "club_projects", "view_count")).isTrue();
        // Hibernate validates the schema on boot, so the entity defaults and the migration
        // defaults must agree — a mismatch here is exactly the kind of drift this test exists for.
        assertThat(jdbc.queryForObject(
                "SELECT column_default FROM information_schema.columns "
                        + "WHERE table_name = 'eligible_members' AND column_name = 'initial_role'",
                String.class)).contains("USER");
    }

    /**
     * V93 rewrites rows members already have, so it is checked against data rather than only for
     * syntax: the schema is built up to V92, filled the way production looks, then migrated.
     */
    @Test
    void anonymousBoardCommentNotificationsLoseTheCommenterAndNothingElseChanges() {
        DataSource dataSource = dataSource();
        Flyway before = Flyway.configure()
                .dataSource(dataSource)
                .locations("classpath:db/migration")
                .cleanDisabled(false)
                .target("92")
                .load();
        before.clean();
        before.migrate();
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);

        long anonymousPost = insertPost(jdbc, "ANONYMOUS");
        long generalPost = insertPost(jdbc, "GENERAL");
        long deletedAnonymousPost = 900_001L;
        long deletedGeneralPost = 900_002L;
        long vanishedPost = 900_003L;
        insertDeletedSnapshot(jdbc, deletedAnonymousPost, "ANONYMOUS");
        insertDeletedSnapshot(jdbc, deletedGeneralPost, "GENERAL");

        long anonymousComment = insertNotification(jdbc, "COMMENT_ON_POST", anonymousPost, "홍길동님이 내 글에 댓글을 남겼습니다.", true);
        long anonymousReply = insertNotification(jdbc, "REPLY_ON_COMMENT", anonymousPost, "홍길동님이 내 댓글에 답글을 남겼습니다.", false);
        long deletedAnonymousComment = insertNotification(jdbc, "COMMENT_ON_POST", deletedAnonymousPost, "홍길동님이 내 글에 댓글을 남겼습니다.", false);
        long generalComment = insertNotification(jdbc, "COMMENT_ON_POST", generalPost, "홍길동님이 내 글에 댓글을 남겼습니다.", false);
        long deletedGeneralReply = insertNotification(jdbc, "REPLY_ON_COMMENT", deletedGeneralPost, "홍길동님이 내 댓글에 답글을 남겼습니다.", false);
        // Its post is neither on the board nor in the archive, so nobody can say whether it was anonymous.
        long vanishedComment = insertNotification(jdbc, "COMMENT_ON_POST", vanishedPost, "홍길동님이 내 글에 댓글을 남겼습니다.", false);
        long vanishedReply = insertNotification(jdbc, "REPLY_ON_COMMENT", vanishedPost, "홍길동님이 내 댓글에 답글을 남겼습니다.", false);
        long vanishedModeration = insertNotification(jdbc, "COMMUNITY_POST_RESTORED", vanishedPost, "홍길동님이 글을 복원했습니다.", false);
        // A moderator's notice on an anonymous post names the moderator on purpose.
        long moderation = insertNotification(jdbc, "COMMUNITY_POST_DELETED", anonymousPost, "홍길동님이 글을 삭제했습니다.", false);
        Map<String, Object> readStateBefore = jdbc.queryForMap(
                "SELECT recipient_student_id, read_at, created_at, post_id, comment_id FROM notifications WHERE id = ?", anonymousComment);

        MigrateResult result = Flyway.configure()
                .dataSource(dataSource)
                .locations("classpath:db/migration")
                .load()
                .migrate();

        assertThat(result.success).isTrue();
        assertScrubbed(jdbc, anonymousComment, "내 익명 글에 새 댓글이 달렸습니다.");
        assertScrubbed(jdbc, anonymousReply, "익명 게시판의 내 댓글에 새 답글이 달렸습니다.");
        assertScrubbed(jdbc, deletedAnonymousComment, "내 익명 글에 새 댓글이 달렸습니다.");
        assertUntouched(jdbc, generalComment, "홍길동님이 내 글에 댓글을 남겼습니다.");
        assertUntouched(jdbc, deletedGeneralReply, "홍길동님이 내 댓글에 답글을 남겼습니다.");
        assertScrubbed(jdbc, vanishedComment, "삭제된 내 글에 댓글이 달렸습니다.");
        assertScrubbed(jdbc, vanishedReply, "삭제된 글의 내 댓글에 답글이 달렸습니다.");
        assertUntouched(jdbc, vanishedModeration, "홍길동님이 글을 복원했습니다.");
        assertUntouched(jdbc, moderation, "홍길동님이 글을 삭제했습니다.");
        // Only identity is removed: the row, its recipient, read state and link all stay.
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM notifications", Integer.class)).isEqualTo(9);
        assertThat(jdbc.queryForMap(
                "SELECT recipient_student_id, read_at, created_at, post_id, comment_id FROM notifications WHERE id = ?", anonymousComment))
                .isEqualTo(readStateBefore);
        assertThat((Timestamp) readStateBefore.get("read_at")).isNotNull();
    }

    /**
     * The group-room migration runs over a database that already holds a study group: the group becomes a STUDY
     * with room_seq 0, and the member-PK foreign keys behave as designed (notices cascade, messages keep their row).
     */
    @Test
    void groupRoomMigrationKeepsExistingGroupsAsStudyAndBindsAuthorsToTheMemberPk() {
        DataSource dataSource = dataSource();
        Flyway before = Flyway.configure().dataSource(dataSource).locations("classpath:db/migration")
                .cleanDisabled(false).target("144").load();
        before.clean();
        before.migrate();
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        Long groupId = jdbc.queryForObject(
                "INSERT INTO study_groups (name, leader_student_id, term, status, created_by) "
                        + "VALUES ('기존 스터디', '2025123456', '2026 1학기', 'ACTIVE', '2025123456') RETURNING id", Long.class);

        assertThat(Flyway.configure().dataSource(dataSource).locations("classpath:db/migration").load().migrate().success).isTrue();

        assertThat(jdbc.queryForObject("SELECT kind FROM study_groups WHERE id = ?", String.class, groupId)).isEqualTo("STUDY");
        assertThat(jdbc.queryForObject("SELECT room_seq FROM study_groups WHERE id = ?", Long.class, groupId)).isZero();
        Long memberId = jdbc.queryForObject(
                "INSERT INTO members (student_id, name, email, password, role, profile_id) VALUES ('2025123456', '작성자', 'a@example.com', 'x', 'USER', 'k7m2xq9p4d') RETURNING id", Long.class);
        jdbc.update("INSERT INTO group_notices (group_id, author_member_id, title, body) VALUES (?, ?, 't', 'b')", groupId, memberId);
        jdbc.update("INSERT INTO group_messages (group_id, author_member_id, body, changed_seq) VALUES (?, ?, 'hi', 1)", groupId, memberId);
        jdbc.update("INSERT INTO group_read_states (group_id, member_id, last_read_message_id) VALUES (?, ?, 1)", groupId, memberId);
        jdbc.update("DELETE FROM members WHERE id = ?", memberId);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM group_notices", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM group_read_states", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM group_messages WHERE author_member_id IS NULL", Integer.class)).isEqualTo(1);
        assertThat(columnExists(jdbc, "group_messages", "changed_seq")).isTrue();
    }

    /**
     * The study page migration runs over a running invite-only study whose files belong to no round: the files keep their
     * place and their visibility, nothing is opened to the club, and the round has no log yet.
     */
    @Test
    void studyPageMigrationKeepsTheFilesOfARunningStudyWhereTheyAreAndClosed() {
        DataSource dataSource = dataSource();
        Flyway before = Flyway.configure().dataSource(dataSource).locations("classpath:db/migration")
                .cleanDisabled(false).target("176").load();
        before.clean();
        before.migrate();
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        Long group = jdbc.queryForObject(
                "INSERT INTO study_groups (name, leader_student_id, term, status, created_by, join_mode) "
                        + "VALUES ('기존 스터디', '2025123456', '2026 겨울방학', 'ACTIVE', '2025123456', 'INVITE') RETURNING id", Long.class);
        jdbc.update("INSERT INTO study_sessions (group_id, round_no, session_date, topic) VALUES (?, 1, '2026-12-26', '1회차')", group);
        for (String title : new String[]{"자료 1", "자료 2"}) {
            jdbc.update("INSERT INTO archive_files (title, original_name, stored_name, mime_type, file_size, uploaded_by, uploaded_at, visibility, study_group_id) "
                    + "VALUES (?, 'a.pdf', ?, 'application/pdf', 1, '2025123456', now(), 'GROUP', ?)", title, title, group);
        }
        var files = jdbc.queryForList("SELECT * FROM archive_files ORDER BY id");

        assertThat(Flyway.configure().dataSource(dataSource).locations("classpath:db/migration").load().migrate().success).isTrue();

        assertThat(jdbc.queryForList("SELECT * FROM archive_files ORDER BY id")).hasSize(2).isEqualTo(files);
        Map<String, Object> study = jdbc.queryForMap("SELECT status, join_mode, materials_open, audience, preparation FROM study_groups WHERE id = ?", group);
        assertThat(study).containsEntry("status", "ACTIVE").containsEntry("join_mode", "INVITE").containsEntry("materials_open", false)
                .containsEntry("audience", null).containsEntry("preparation", null);
        assertThat(jdbc.queryForMap("SELECT log FROM study_sessions WHERE group_id = ?", group)).containsEntry("log", null);
    }

    /**
     * The group-custom migration runs over rows that predate it: old groups get the approval join mode and stay visible,
     * old polls stay personal, and the new foreign keys behave as designed when a poll, a round or a group is deleted.
     */
    @Test
    void groupCustomMigrationKeepsOldRowsAndItsKeysBehaveWhenParentsAreDeleted() {
        DataSource dataSource = dataSource();
        Flyway before = Flyway.configure().dataSource(dataSource).locations("classpath:db/migration")
                .cleanDisabled(false).target("146").load();
        before.clean();
        before.migrate();
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        Long oldGroup = jdbc.queryForObject(
                "INSERT INTO study_groups (name, leader_student_id, term, status, created_by) "
                        + "VALUES ('기존 모임', '2025123456', '2026 1학기', 'ACTIVE', '2025123456') RETURNING id", Long.class);
        jdbc.update("INSERT INTO study_group_members (group_id, student_id, role, status) VALUES (?, '2025123456', 'LEADER', 'APPROVED')", oldGroup);
        Long oldPoll = jdbc.queryForObject(
                "INSERT INTO meeting_polls (title, creator_student_id, creator_name, dates, start_minute, end_minute) "
                        + "VALUES ('기존 조율', '2025123456', '작성자', '2026-12-20', 600, 720) RETURNING id", Long.class);
        jdbc.update("INSERT INTO meeting_poll_availabilities (poll_id, student_id, member_name, slots) VALUES (?, '2025123456', '작성자', '1111')", oldPoll);

        assertThat(Flyway.configure().dataSource(dataSource).locations("classpath:db/migration").load().migrate().success).isTrue();

        assertThat(jdbc.queryForObject("SELECT join_mode FROM study_groups WHERE id = ?", String.class, oldGroup)).isEqualTo("APPROVAL");
        assertThat(jdbc.queryForObject("SELECT hidden FROM study_groups WHERE id = ?", Boolean.class, oldGroup)).isFalse();
        assertThat(jdbc.queryForObject("SELECT study_group_id FROM meeting_polls WHERE id = ?", Long.class, oldPoll)).isNull();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM meeting_poll_availabilities WHERE poll_id = ?", Integer.class, oldPoll)).isEqualTo(1);

        // One confirmed meeting per poll: a second row for the same poll is refused by the database itself.
        Long groupPoll = jdbc.queryForObject(
                "INSERT INTO meeting_polls (title, creator_student_id, creator_name, dates, start_minute, end_minute, study_group_id) "
                        + "VALUES ('모임 조율', '2025123456', '작성자', '2026-12-21', 600, 720, ?) RETURNING id", Long.class, oldGroup);
        Long round = jdbc.queryForObject(
                "INSERT INTO study_sessions (group_id, round_no, session_date, topic) VALUES (?, 1, '2026-12-21', '1회차') RETURNING id", Long.class, oldGroup);
        Long event = jdbc.queryForObject(
                "INSERT INTO group_events (group_id, title, starts_at, source_poll_id, study_session_id) "
                        + "VALUES (?, '확정', '2026-12-21 10:00', ?, ?) RETURNING id", Long.class, oldGroup, groupPoll, round);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO group_events (group_id, title, starts_at, source_poll_id) VALUES (?, '중복', '2026-12-21 11:00', ?)", oldGroup, groupPoll))
                .isInstanceOf(org.springframework.dao.DuplicateKeyException.class);

        // Deleting the round or the poll leaves the confirmed meeting standing, only unlinked.
        jdbc.update("DELETE FROM study_sessions WHERE id = ?", round);
        assertThat(jdbc.queryForObject("SELECT study_session_id FROM group_events WHERE id = ?", Long.class, event)).isNull();
        jdbc.update("DELETE FROM meeting_polls WHERE id = ?", groupPoll);
        assertThat(jdbc.queryForObject("SELECT source_poll_id FROM group_events WHERE id = ?", Long.class, event)).isNull();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM group_events WHERE id = ?", Integer.class, event)).isEqualTo(1);

        // Deleting the group takes its meetings and its polls (with the answers inside) with it.
        Long second = jdbc.queryForObject(
                "INSERT INTO meeting_polls (title, creator_student_id, creator_name, dates, start_minute, end_minute, study_group_id) "
                        + "VALUES ('둘째 조율', '2025123456', '작성자', '2026-12-22', 600, 720, ?) RETURNING id", Long.class, oldGroup);
        jdbc.update("INSERT INTO meeting_poll_availabilities (poll_id, student_id, member_name, slots) VALUES (?, '2025123456', '작성자', '1111')", second);
        jdbc.update("DELETE FROM study_groups WHERE id = ?", oldGroup);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM group_events WHERE group_id = ?", Integer.class, oldGroup)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM meeting_polls WHERE id = ?", Integer.class, second)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM meeting_poll_availabilities WHERE poll_id = ?", Integer.class, second)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM meeting_polls WHERE id = ?", Integer.class, oldPoll)).isEqualTo(1);
    }

    private static DataSource dataSource() {
        return new DriverManagerDataSource(
                System.getenv("COMS_PG_TEST_URL"),
                System.getenv().getOrDefault("COMS_PG_TEST_USER", "postgres"),
                System.getenv().getOrDefault("COMS_PG_TEST_PASSWORD", "postgres"));
    }

    private static long insertPost(JdbcTemplate jdbc, String category) {
        Long id = jdbc.queryForObject(
                "INSERT INTO community_posts (title, content, author_student_id, author_name, category) "
                        + "VALUES ('제목', '본문', '2025123456', '작성자', ?) RETURNING id",
                Long.class, category);
        return id == null ? -1 : id;
    }

    private static void insertDeletedSnapshot(JdbcTemplate jdbc, long originalPostId, String category) {
        jdbc.update(
                "INSERT INTO deleted_community_posts (original_post_id, title, content, author_student_id, author_name, category, "
                        + "original_created_at, original_updated_at, deleted_by_student_id, deleted_by_name, deleted_by_role, deletion_reason) "
                        + "VALUES (?, '제목', '본문', '2025123456', '작성자', ?, now(), now(), '2025123456', '작성자', 'USER', '직접 삭제')",
                originalPostId, category);
    }

    private static long insertNotification(JdbcTemplate jdbc, String type, long postId, String message, boolean read) {
        Long id = jdbc.queryForObject(
                "INSERT INTO notifications (recipient_student_id, actor_student_id, actor_label, type, post_id, comment_id, message, read_at) "
                        + "VALUES ('2025123456', '2026111111', '홍길동', ?, ?, 77, ?, CASE WHEN ? THEN now() ELSE NULL END) RETURNING id",
                Long.class, type, postId, message, read);
        return id == null ? -1 : id;
    }

    private static void assertScrubbed(JdbcTemplate jdbc, long id, String expectedMessage) {
        Map<String, Object> row = jdbc.queryForMap("SELECT actor_student_id, actor_label, message FROM notifications WHERE id = ?", id);
        assertThat(row.get("actor_student_id")).isNull();
        assertThat(row.get("actor_label")).isNull();
        assertThat(row.get("message")).isEqualTo(expectedMessage);
    }

    private static void assertUntouched(JdbcTemplate jdbc, long id, String expectedMessage) {
        Map<String, Object> row = jdbc.queryForMap("SELECT actor_student_id, actor_label, message FROM notifications WHERE id = ?", id);
        assertThat(row.get("actor_student_id")).isEqualTo("2026111111");
        assertThat(row.get("actor_label")).isEqualTo("홍길동");
        assertThat(row.get("message")).isEqualTo(expectedMessage);
    }

    /** V146 adds an opt-in switch and a keyed uniqueness to rows that already exist. */
    @Test
    void weeklyDigestMigrationKeepsExistingRowsOffAndUnkeyedAndEnforcesTheKey() {
        DataSource dataSource = dataSource();
        Flyway before = Flyway.configure()
                .dataSource(dataSource)
                .locations("classpath:db/migration")
                .cleanDisabled(false)
                .target("144")
                .load();
        before.clean();
        before.migrate();
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        jdbc.update("INSERT INTO notification_preferences (member_student_id) VALUES ('2026110001')");
        jdbc.update("INSERT INTO notification_email_outbox (recipient_student_id, category, subject, body, status, next_attempt_at, created_at)"
                + " VALUES ('2026110001', 'NOTICE', 's', 'b', 'PENDING', NOW(), NOW())");

        assertThat(Flyway.configure().dataSource(dataSource).locations("classpath:db/migration").load().migrate().success).isTrue();

        assertThat(jdbc.queryForObject("SELECT email_weekly_digest FROM notification_preferences", Boolean.class)).isFalse();
        assertThat(jdbc.queryForObject("SELECT dedupe_key FROM notification_email_outbox", String.class)).isNull();
        String insert = "INSERT INTO notification_email_outbox (recipient_student_id, category, subject, body, status,"
                + " next_attempt_at, created_at, dedupe_key) VALUES ('2026110001', 'WEEKLY_DIGEST', ?, 'b', 'PENDING', NOW(), NOW(), 'weekly:2026-12-07:2026110001')";
        jdbc.update(insert, "first");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> jdbc.update(insert, "second"))
                .isInstanceOf(org.springframework.dao.DuplicateKeyException.class);
        assertThat(jdbc.queryForObject("SELECT subject FROM notification_email_outbox WHERE dedupe_key IS NOT NULL", String.class))
                .isEqualTo("first");
    }

    /** V148: the room code row exists from the start and a member can hold only one open stay. */
    @Test
    void roomPresenceMigrationSeedsTheCodeRowAndAllowsOneOpenStayPerMember() {
        DataSource dataSource = dataSource();
        Flyway flyway = Flyway.configure().dataSource(dataSource).locations("classpath:db/migration").cleanDisabled(false).load();
        flyway.clean();
        flyway.migrate();
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);

        Map<String, Object> code = jdbc.queryForMap("SELECT id, code_hash, rotated_at FROM room_checkin_code");
        assertThat(((Number) code.get("id")).intValue()).isEqualTo(1);
        assertThat(code.get("code_hash")).isNull();
        assertThat(code.get("rotated_at")).isNull();
        assertThat(columnExists(jdbc, "room_checkin_code", "rotated_by_student_id")).isFalse();
        // The open-stay rule is a partial unique index: stays that are over do not count against it.
        assertThat(jdbc.queryForObject("SELECT indexdef FROM pg_indexes WHERE indexname = 'uq_room_presence_open'", String.class))
                .contains("UNIQUE", "left_at IS NULL");
    }

    private static boolean columnExists(JdbcTemplate jdbc, String table, String column) {
        Integer count = jdbc.queryForObject(
                "SELECT COUNT(*) FROM information_schema.columns WHERE table_name = ? AND column_name = ?",
                Integer.class, table, column);
        return count != null && count > 0;
    }
}
