package com.coms.backend.controller;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** V151 and the V154 approval step on a real PostgreSQL schema: the seeded lock row, the row checks, and what member removal does to loans. */
@EnabledIfEnvironmentVariable(named = "COMS_PG_TEST_URL", matches = ".+")
class PostgresBookingMigrationTest {
    @Test
    void migrationSeedsTheGateRejectsBadRowsAndKeepsAnOutstandingLoanWhenTheMemberGoes() {
        var data = new DriverManagerDataSource(System.getenv("COMS_PG_TEST_URL"), System.getenv("COMS_PG_TEST_USER"), System.getenv("COMS_PG_TEST_PASSWORD"));
        var flyway = Flyway.configure().dataSource(data).locations("classpath:db/migration").cleanDisabled(false).load();
        flyway.clean();
        // Rows that exist before the approval step are already-booked, so they become APPROVED.
        assertThat(Flyway.configure().dataSource(data).locations("classpath:db/migration").target("153").load().migrate().success).isTrue();
        new JdbcTemplate(data).update("INSERT INTO members(student_id,name,email,password,role,email_verified,created_at) VALUES ('2026000998','기존','old@example.com','x','USER',TRUE,now())");
        new JdbcTemplate(data).update("INSERT INTO room_bookings(member_id,start_at,end_at,created_at) SELECT id,TIMESTAMP '2030-01-01 10:00',TIMESTAMP '2030-01-01 11:00',now() FROM members WHERE student_id = '2026000998'");
        assertThat(flyway.migrate().success).isTrue();
        assertThat(new JdbcTemplate(data).queryForObject("SELECT status FROM room_bookings", String.class)).isEqualTo("APPROVED");
        var jdbc = new JdbcTemplate(data);

        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM room_booking_gate WHERE id = 1", Integer.class)).isEqualTo(1);

        assertThatThrownBy(() -> jdbc.update("INSERT INTO equipment(name,quantity,created_at) VALUES ('음수',-1,now())")).hasMessageContaining("equipment_quantity_check");
        jdbc.update("INSERT INTO equipment(name,quantity,created_at) VALUES ('노트북',1,now())");
        jdbc.update("INSERT INTO members(student_id,name,email,password,role,email_verified,created_at,profile_id) VALUES ('2026000999','탈퇴예정','gone@example.com','x','USER',TRUE,now(),'t3st4bcdef')");
        Long memberId = jdbc.queryForObject("SELECT id FROM members WHERE student_id = '2026000999'", Long.class);
        Long equipmentId = jdbc.queryForObject("SELECT id FROM equipment WHERE name = '노트북'", Long.class);

        assertThatThrownBy(() -> jdbc.update("INSERT INTO equipment_loans(equipment_id,member_id,start_date,due_date,status,requested_at) VALUES (?,?,CURRENT_DATE,CURRENT_DATE,'LOST',now())", equipmentId, memberId))
                .hasMessageContaining("equipment_loans_status_check");
        assertThatThrownBy(() -> jdbc.update("INSERT INTO equipment_loans(equipment_id,member_id,start_date,due_date,status,requested_at) VALUES (?,?,CURRENT_DATE,CURRENT_DATE - 1,'REQUESTED',now())", equipmentId, memberId))
                .hasMessageContaining("ck_equipment_loans_dates");
        assertThatThrownBy(() -> jdbc.update("INSERT INTO room_bookings(member_id,start_at,end_at,created_at,status) VALUES (?,TIMESTAMP '2030-01-01 10:00',TIMESTAMP '2030-01-01 10:00',now(),'REQUESTED')", memberId))
                .hasMessageContaining("ck_room_bookings_interval");
        // The default stays so that older app images, which insert without a status, keep working after a rollback.
        jdbc.update("INSERT INTO room_bookings(member_id,start_at,end_at,created_at) VALUES (?,TIMESTAMP '2030-03-01 10:00',TIMESTAMP '2030-03-01 11:00',now())", memberId);
        assertThat(jdbc.queryForObject("SELECT status FROM room_bookings WHERE start_at = TIMESTAMP '2030-03-01 10:00'", String.class)).isEqualTo("APPROVED");
        jdbc.update("DELETE FROM room_bookings WHERE start_at = TIMESTAMP '2030-03-01 10:00'");
        assertThatThrownBy(() -> jdbc.update("INSERT INTO room_bookings(member_id,start_at,end_at,created_at,status) VALUES (?,TIMESTAMP '2030-01-01 10:00',TIMESTAMP '2030-01-01 10:00',now(),'REQUESTED')", memberId))
                .hasMessageContaining("ck_room_bookings_interval");
        assertThatThrownBy(() -> jdbc.update("INSERT INTO room_bookings(member_id,start_at,end_at,created_at,status) VALUES (?,TIMESTAMP '2030-01-01 10:00',TIMESTAMP '2030-01-01 11:00',now(),NULL)", memberId))
                .hasMessageContaining("status");
        assertThatThrownBy(() -> jdbc.update("INSERT INTO room_bookings(member_id,start_at,end_at,created_at,status) VALUES (?,TIMESTAMP '2030-01-01 10:00',TIMESTAMP '2030-01-01 11:00',now(),'DONE')", memberId))
                .hasMessageContaining("ck_room_bookings_status");
        assertThatThrownBy(() -> jdbc.update("INSERT INTO room_blocks(start_at,end_at,created_at) VALUES (TIMESTAMP '2030-01-01 11:00',TIMESTAMP '2030-01-01 10:00',now())"))
                .hasMessageContaining("ck_room_blocks_interval");

        jdbc.update("INSERT INTO equipment_loans(equipment_id,member_id,start_date,due_date,status,requested_at) VALUES (?,?,CURRENT_DATE,CURRENT_DATE + 3,'APPROVED',now())", equipmentId, memberId);
        // A loan record blocks deleting the item; deleting the member leaves the unreturned loan with no member.
        assertThatThrownBy(() -> jdbc.update("DELETE FROM equipment WHERE id = ?", equipmentId)).hasMessageContaining("equipment_loans");
        jdbc.update("DELETE FROM members WHERE id = ?", memberId);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM equipment_loans WHERE member_id IS NULL AND status = 'APPROVED'", Integer.class)).isEqualTo(1);
        // Deleting the officer who decided leaves the decision on record with no one attached.
        jdbc.update("INSERT INTO members(student_id,name,email,password,role,email_verified,created_at,profile_id) VALUES ('2026000997','결정자','dec@example.com','x','OFFICER',TRUE,now(),'t3st4bcdeg')");
        Long officerId = jdbc.queryForObject("SELECT id FROM members WHERE student_id = '2026000997'", Long.class);
        Long ownerId = jdbc.queryForObject("SELECT id FROM members WHERE student_id = '2026000998'", Long.class);
        jdbc.update("INSERT INTO room_bookings(member_id,start_at,end_at,created_at,status,decided_by,decided_at) VALUES (?,TIMESTAMP '2030-02-01 10:00',TIMESTAMP '2030-02-01 11:00',now(),'APPROVED',?,now())", ownerId, officerId);
        jdbc.update("DELETE FROM members WHERE id = ?", officerId);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM room_bookings WHERE status = 'APPROVED' AND decided_by IS NULL AND decided_at IS NOT NULL", Integer.class)).isEqualTo(1);
    }
}