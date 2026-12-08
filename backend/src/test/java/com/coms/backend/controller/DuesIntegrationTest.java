package com.coms.backend.controller;

import com.coms.backend.domain.DuesRecord;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Notification;
import com.coms.backend.repository.*;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.DuesService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.*;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:dues-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/dues"
})
@AutoConfigureMockMvc
@Transactional
@Import(DuesIntegrationTest.ClockConfig.class)
class DuesIntegrationTest {
    /** Real time unless a test pins it; the day boundary is Seoul midnight whatever the runner's zone is. */
    static final class MutableClock extends Clock {
        private volatile Instant fixed;
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) {
            MutableClock self = this;
            return new Clock() {
                @Override public ZoneId getZone() { return zone; }
                @Override public Clock withZone(ZoneId other) { return self.withZone(other); }
                @Override public Instant instant() { return self.instant(); }
            };
        }
        @Override public Instant instant() { return fixed != null ? fixed : Instant.now(); }
        void at(String isoWithOffset) { fixed = OffsetDateTime.parse(isoWithOffset).toInstant(); }
        void useRealTime() { fixed = null; }
    }

    @TestConfiguration
    static class ClockConfig {
        @Bean @Primary MutableClock duesTestClock() { return new MutableClock(); }
    }

    @Autowired MutableClock clock;
    @Autowired com.coms.backend.service.AdminService adminService;
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String ADMIN = "2026120001";
    private static final String ALICE = "2026120002";
    private static final String BOB = "2026120003";
    private static final String ASSOCIATE = "2026120004";
    private static final String OFFICER = "2026120005";
    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider tokens;
    @Autowired MemberRepository members;
    @Autowired NotificationRepository notifications;
    @Autowired DuesRecordRepository records;
    @Autowired DuesPeriodRepository periods;
    @Autowired AuditLogRepository audits;
    @Autowired DuesService dues;
    @jakarta.persistence.PersistenceContext jakarta.persistence.EntityManager em;
    private final ObjectMapper json = new ObjectMapper();

    @org.junit.jupiter.api.AfterEach void realTime() { clock.useRealTime(); }

    @BeforeEach void setUp() {
        save(ADMIN, "회장", Member.Role.ADMIN);
        save(ALICE, "앨리스", Member.Role.USER);
        save(BOB, "=HYPERLINK(\"http://evil\")", Member.Role.USER);
        save(ASSOCIATE, "준회원", Member.Role.ASSOCIATE);
        save(OFFICER, "임원", Member.Role.OFFICER);
    }

    @Test void onlyTheAdminGateOpensStaffRoutesAndVisitorsAreRejected() throws Exception {
        mvc.perform(get("/api/dues/me")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/admin/dues/periods")).andExpect(status().isUnauthorized());
        for (String who : new String[] {ASSOCIATE, ALICE, OFFICER}) {
            mvc.perform(get("/api/admin/dues/periods").cookie(cookie(who))).andExpect(status().isForbidden());
            mvc.perform(post("/api/admin/dues/periods").cookie(cookie(who)).header("Origin", ORIGIN)
                    .contentType(MediaType.APPLICATION_JSON).content(period("x"))).andExpect(status().isForbidden());
        }
        mvc.perform(get("/api/admin/dues/periods").cookie(cookie(ADMIN))).andExpect(status().isOk());
    }

    @Test void membersSeeOnlyTheirOwnRowsAndNeverTheMemoOrOthers() throws Exception {
        long id = createPeriod("2026 2학기");
        bulk(id, "PAID", ",\"memo\":\"현금 수령\"", ALICE).andExpect(status().isOk());
        String alice = mvc.perform(get("/api/dues/me").cookie(cookie(ALICE))).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].status").value("PAID"))
                .andExpect(jsonPath("$[0].amount").value(30000)).andExpect(jsonPath("$[0].guideText").value("국민 000-00"))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(alice).doesNotContain("현금").doesNotContain("memo").doesNotContain(BOB).doesNotContain("studentId");
        mvc.perform(get("/api/dues/me").cookie(cookie(BOB))).andExpect(jsonPath("$[0].status").value("UNPAID"));
        mvc.perform(get("/api/dues/me").cookie(cookie(ASSOCIATE))).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/admin/dues/periods/{id}", id).cookie(cookie(ALICE))).andExpect(status().isForbidden());
        mvc.perform(get("/api/dues/" + BOB).cookie(cookie(ALICE))).andExpect(status().is4xxClientError());
    }

    @Test void bulkUpdateTakesRecordIdsKeepsDatesAndMemosAndLogsByMemberPk() throws Exception {
        long id = createPeriod("2026 2학기");
        bulk(id, "EXEMPT", "", ALICE, BOB).andExpect(status().isOk()).andExpect(jsonPath("$.period.exempt").value(2));
        // a record of another period / a made-up id is rejected, nothing changes
        long other = createPeriod("2026 1학기");
        long foreign = recordId(other, ALICE);
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"recordIds\":[" + recordId(id, ALICE) + "," + foreign + "],\"status\":\"PAID\"}")).andExpect(status().isConflict());
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"recordIds\":[999999],\"status\":\"PAID\"}")).andExpect(status().isConflict());
        assertThat(records.findByPeriodIdAndMemberId(id, memberId(ALICE)).orElseThrow().getStatus()).isEqualTo(DuesRecord.Status.EXEMPT);
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"recordIds\":[" + recordId(id, ALICE) + "],\"status\":\"PAID\",\"paidOn\":\"" + LocalDate.now().plusDays(3) + "\"}")).andExpect(status().isBadRequest());
        bulk(id, "PAID", ",\"paidOn\":\"2026-11-30\",\"memo\":\"계좌 이체\"", ALICE).andExpect(status().isOk());
        // paying again with a blank date keeps 2026-11-30 and a blank memo keeps the memo
        bulk(id, "PAID", "", ALICE).andExpect(status().isOk());
        DuesRecord row = records.findByPeriodIdAndMemberId(id, memberId(ALICE)).orElseThrow();
        assertThat(row.getPaidOn()).isEqualTo(LocalDate.parse("2026-11-30"));
        assertThat(row.getMemo()).isEqualTo("계좌 이체");
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"recordIds\":[" + recordId(id, ALICE) + "],\"status\":\"PAID\",\"clearMemo\":true}")).andExpect(status().isOk());
        assertThat(records.findByPeriodIdAndMemberId(id, memberId(ALICE)).orElseThrow().getMemo()).isNull();
        mvc.perform(get("/api/admin/dues/periods/{id}/history", id).cookie(cookie(ADMIN))).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].actorName").value("회장"))
                .andExpect(jsonPath("$[0].action").value("DUES_RECORD_UPDATE"))
                .andExpect(jsonPath("$[0].detail").value("앨리스(" + ALICE + "); PAID->PAID; paidOn=2026-11-30->2026-11-30; memo=cleared"));
        assertThat(audits.findAll().stream().filter(a -> "DUES_RECORD_UPDATE".equals(a.getAction()) && a.getDetail().startsWith("member=" + memberId(ALICE) + ";"))).isNotEmpty();
        assertThat(audits.findAll().stream().filter(a -> a.getDetail() != null && a.getDetail().contains(ALICE))).isEmpty();
    }

    @Test void targetsUseMemberPkAndRecordIdsAndCandidatesMarkTheEligible() throws Exception {
        long id = createPeriod("2026 2학기");
        Member lateJoiner = save("2026120009", "승급자", Member.Role.USER);
        mvc.perform(get("/api/admin/dues/periods/{id}/candidates", id).cookie(cookie(ADMIN)))
                .andExpect(jsonPath("$.length()").value(2)).andExpect(jsonPath("$[0].studentId").value("2026120009")).andExpect(jsonPath("$[0].eligible").value(true))
                .andExpect(jsonPath("$[1].studentId").value(ASSOCIATE)).andExpect(jsonPath("$[1].eligible").value(false));
        // the period was made earlier, so remove then re-add the late joiner via the candidates path
        records.findByPeriodIdAndMemberId(id, lateJoiner.getId()).ifPresent(records::delete);
        records.flush();
        mvc.perform(post("/api/admin/dues/periods/{id}/targets", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"memberIds\":[" + memberId(ASSOCIATE) + "]}")).andExpect(status().isOk());
        mvc.perform(get("/api/dues/me").cookie(cookie(ASSOCIATE))).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(post("/api/admin/dues/periods/{id}/targets", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"memberIds\":[999999]}")).andExpect(status().isNotFound());
        mvc.perform(post("/api/admin/dues/periods/{id}/targets/remove", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"recordIds\":[" + recordId(id, ASSOCIATE) + "," + recordId(id, ALICE) + "]}")).andExpect(status().isOk());
        mvc.perform(get("/api/dues/me").cookie(cookie(ALICE))).andExpect(jsonPath("$.length()").value(0));
        // a removal that names a record from another period is rejected as a whole
        long other = createPeriod("다른 기간");
        mvc.perform(post("/api/admin/dues/periods/{id}/targets/remove", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"recordIds\":[" + recordId(id, BOB) + "," + recordId(other, BOB) + "]}")).andExpect(status().isConflict());
        assertThat(records.findByPeriodIdAndMemberId(id, memberId(BOB))).isPresent();
    }

    @Test void aRecordIdOfADeletedAccountNeverReachesAReplacementWithTheSameStudentNumber() throws Exception {
        long id = createPeriod("2026 2학기");
        long staleId = recordId(id, ALICE);
        adminService.deleteByStudentId(ALICE);
        em.flush();
        em.clear();
        save(ALICE, "새 앨리스", Member.Role.USER);
        mvc.perform(post("/api/admin/dues/periods/{id}/targets", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"memberIds\":[" + memberId(ALICE) + "]}")).andExpect(status().isOk());
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"recordIds\":[" + staleId + "],\"status\":\"PAID\",\"memo\":\"낡은 선택\"}")).andExpect(status().isConflict());
        assertThat(records.findByPeriodIdAndMemberId(id, memberId(ALICE)).orElseThrow().getStatus()).isEqualTo(DuesRecord.Status.UNPAID);
    }

    @Test void csvNeutralisesFormulaStartsAndExportIsLogged() throws Exception {
        long id = createPeriod("2026 2학기");
        bulk(id, "UNPAID", ",\"memo\":\"@SUM(A1)\"", ALICE).andExpect(status().isOk());
        String csv = mvc.perform(get("/api/admin/dues/periods/{id}/export.csv", id).cookie(cookie(ADMIN))).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(csv).contains("\"'=HYPERLINK(\"\"http://evil\"\")\"").contains("\"'@SUM(A1)\"").doesNotContain(",\"=HYPERLINK");
        assertThat(audits.findAll()).anyMatch(a -> "DUES_EXPORT".equals(a.getAction()) && ADMIN.equals(a.getActorStudentId()));
        assertThat(DuesService.cell("=1+1")).isEqualTo("\"'=1+1\"");
        assertThat(DuesService.cell(" =1+1")).isEqualTo("\"' =1+1\"");
        assertThat(DuesService.cell("\n=1")).isEqualTo("\"' =1\"");
        assertThat(DuesService.cell("＝1")).isEqualTo("\"'＝1\"");
        assertThat(DuesService.cell("＋1")).startsWith("\"'");
        assertThat(DuesService.cell("\"=1")).isEqualTo("\"\"\"=1\"");
        for (String start : new String[] {"+1", "-1", "@a", "\tx", "\rx"}) assertThat(DuesService.cell(start)).startsWith("\"'");
        assertThat(DuesService.cell("plain")).isEqualTo("\"plain\"");
        assertThat(DuesService.cell("a\"b")).isEqualTo("\"a\"\"b\"");
    }

    @Test void reminderGoesOnlyToTheUnpaidUserRankOnceADayAcrossSeoulMidnight() throws Exception {
        long id = createPeriod("2026 2학기");
        bulk(id, "PAID", "", ALICE).andExpect(status().isOk());
        Member demoted = members.findByStudentId(OFFICER).orElseThrow();
        demoted.setRole(Member.Role.ASSOCIATE);
        members.saveAndFlush(demoted);
        clock.at("2026-12-08T23:59:59+09:00");
        mvc.perform(post("/api/admin/dues/periods/{id}/remind", id).cookie(cookie(OFFICER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        mvc.perform(post("/api/admin/dues/periods/{id}/remind", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.sent").value(2)); // BOB and ADMIN; the demoted officer is skipped
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(BOB))
                .anyMatch(n -> n.getType() == Notification.Type.DUES_REMINDER && "/dues".equals(n.getAcceptUrl()));
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(ALICE)).isEmpty();
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(ASSOCIATE)).isEmpty();
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(OFFICER)).isEmpty();
        mvc.perform(post("/api/admin/dues/periods/{id}/remind", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)).andExpect(status().isTooManyRequests());
        clock.at("2026-12-09T00:00:00+09:00");
        mvc.perform(post("/api/admin/dues/periods/{id}/remind", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)).andExpect(status().isOk());
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(BOB).stream().filter(n -> n.getType() == Notification.Type.DUES_REMINDER)).hasSize(2);
    }

    @Test void editingThePeriodAfterAReminderDoesNotReopenTheDay() throws Exception {
        long id = createPeriod("2026 2학기");
        clock.at("2026-12-08T10:00:00+09:00");
        mvc.perform(post("/api/admin/dues/periods/{id}/remind", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)).andExpect(status().isOk());
        mvc.perform(put("/api/admin/dues/periods/{id}", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(period("이름 변경"))).andExpect(status().isOk());
        assertThat(periods.findById(id).orElseThrow().getLastRemindedOn()).isEqualTo(LocalDate.parse("2026-12-08"));
        mvc.perform(post("/api/admin/dues/periods/{id}/remind", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)).andExpect(status().isTooManyRequests());
    }

    @Test void nothingIsClaimedWhenNobodyIsUnpaid() throws Exception {
        long id = createPeriod("2026 2학기");
        bulk(id, "PAID", "", ADMIN, ALICE, BOB, OFFICER).andExpect(status().isOk());
        mvc.perform(post("/api/admin/dues/periods/{id}/remind", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.sent").value(0));
        assertThat(periods.findById(id).orElseThrow().getLastRemindedOn()).isNull();
    }

    @Test void aMemberRemovedBeforeTheReminderIsSkippedAndNoDayIsClaimedForNobody() throws Exception {
        long id = createPeriod("2026 2학기");
        bulk(id, "PAID", "", ADMIN, ALICE, OFFICER).andExpect(status().isOk());
        adminService.deleteByStudentId(BOB);
        em.flush();
        em.clear();
        save(BOB, "새 밥", Member.Role.USER); // same student number, a different account
        mvc.perform(post("/api/admin/dues/periods/{id}/remind", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.sent").value(0));
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(BOB)).isEmpty();
        assertThat(periods.findById(id).orElseThrow().getLastRemindedOn()).isNull();
    }

    @Test void accountDeletionRemovesRowsAndRedactsAuditLinesAndReusedNumbersInheritNothing() throws Exception {
        long id = createPeriod("2026 2학기");
        bulk(id, "PAID", ",\"paidOn\":\"2026-12-01\",\"memo\":\"현금\"", ALICE).andExpect(status().isOk());
        long aliceId = memberId(ALICE);
        assertThat(records.findByMemberId(aliceId)).hasSize(1);
        adminService.deleteByStudentId(ALICE);
        em.flush();
        em.clear();
        assertThat(records.findByMemberId(aliceId)).isEmpty();
        var lines = audits.findAll().stream().filter(a -> "DUES_RECORD_UPDATE".equals(a.getAction())).toList();
        assertThat(lines).hasSize(1);
        assertThat(lines.get(0).getDetail()).doesNotContain("PAID").doesNotContain("2026-12-01").doesNotContain(String.valueOf(aliceId)).doesNotContain(ALICE);
        assertThat(lines.get(0).getActorStudentId()).isEqualTo(ADMIN);
        mvc.perform(get("/api/admin/dues/periods/{id}/history", id).cookie(cookie(ADMIN))).andExpect(status().isOk());
        save(ALICE, "새 앨리스", Member.Role.USER);
        mvc.perform(get("/api/dues/me").cookie(cookie(ALICE))).andExpect(jsonPath("$.length()").value(0));
        assertThat(records.findAll().stream().filter(r -> r.getStatus() == DuesRecord.Status.PAID)).isEmpty();
    }

    @Test void periodKeepsThePaymentGuideAndOnlyMembersSeeIt() throws Exception {
        long id = createPeriod("2026 2학기");
        mvc.perform(put("/api/admin/dues/periods/{id}", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"2026 2학기\",\"amount\":30000,\"dueDate\":\"2026-12-31\",\"bankName\":\" 국민 \",\"accountNumber\":\"000-00-0000\","
                        + "\"accountHolder\":\"동아리\",\"depositFormat\":\"학번 이름\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.bankName").value("국민")).andExpect(jsonPath("$.guideText").value("국민 000-00"));
        mvc.perform(get("/api/dues/me").cookie(cookie(ALICE))).andExpect(jsonPath("$[0].accountNumber").value("000-00-0000"))
                .andExpect(jsonPath("$[0].accountHolder").value("동아리")).andExpect(jsonPath("$[0].depositFormat").value("학번 이름"));
        mvc.perform(get("/api/dues/me")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/dues/me/{id}/report", id).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isUnauthorized());
    }

    @Test void aMemberReportsOnlyTheirOwnRowAndStaffConfirmIt() throws Exception {
        long id = createPeriod("2026 2학기");
        report(id, ALICE, "{\"note\":\"앨리스가 보낸 메모\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REPORTED")).andExpect(jsonPath("$.reportNote").value("앨리스가 보낸 메모"));
        // member B neither sees nor changes A's report
        String bob = mvc.perform(get("/api/dues/me").cookie(cookie(BOB))).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].status").value("UNPAID")).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(bob).doesNotContain("앨리스");
        String alice = mvc.perform(get("/api/dues/me").cookie(cookie(ALICE))).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(alice).doesNotContain(BOB).doesNotContain("memo\"").doesNotContain("studentId");
        report(id, BOB, "{}").andExpect(status().isOk());
        assertThat(records.findByPeriodIdAndMemberId(id, memberId(ALICE)).orElseThrow().getReportNote()).isEqualTo("앨리스가 보낸 메모");
        // a member with no row in the period cannot report into it; a bad body is rejected
        report(id, ASSOCIATE, "{}").andExpect(status().isNotFound());
        report(id, ALICE, "{\"note\":\"" + "가".repeat(201) + "\"}").andExpect(status().isBadRequest());
        // staff cannot fake a report, and the reported row is not nagged
        bulk(id, "REPORTED", "", BOB).andExpect(status().isBadRequest());
        mvc.perform(get("/api/admin/dues/periods/{id}", id).cookie(cookie(ADMIN))).andExpect(jsonPath("$.period.reported").value(2))
                .andExpect(jsonPath("$.records[?(@.studentId=='" + ALICE + "')].reportNote").value("앨리스가 보낸 메모"));
        mvc.perform(post("/api/admin/dues/periods/{id}/remind", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.sent").value(2)); // ADMIN and OFFICER only
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(ALICE)).isEmpty();
        // confirming keeps the report, records who confirmed, and a paid row cannot be reported again
        bulk(id, "PAID", "", ALICE).andExpect(status().isOk());
        mvc.perform(get("/api/admin/dues/periods/{id}", id).cookie(cookie(ADMIN)))
                .andExpect(jsonPath("$.records[?(@.studentId=='" + ALICE + "')].confirmedByName").value("회장"))
                .andExpect(jsonPath("$.records[?(@.studentId=='" + ALICE + "')].reportNote").value("앨리스가 보낸 메모"));
        report(id, ALICE, "{}").andExpect(status().isConflict());
        // sending the report back to unpaid closes it
        bulk(id, "UNPAID", "", BOB).andExpect(status().isOk());
        DuesRecord bobRow = records.findByPeriodIdAndMemberId(id, memberId(BOB)).orElseThrow();
        assertThat(bobRow.getStatus()).isEqualTo(DuesRecord.Status.UNPAID);
        assertThat(bobRow.getReportedAt()).isNull();
        bulk(id, "EXEMPT", "", OFFICER).andExpect(status().isOk());
        report(id, OFFICER, "{}").andExpect(status().isConflict());
    }

    @Test void staffRoutesStayClosedToMembersIncludingTheNewOnes() throws Exception {
        long id = createPeriod("2026 2학기");
        mvc.perform(post("/api/admin/dues/periods/{id}/remind", id).cookie(cookie(ALICE)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ALICE)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"recordIds\":[" + recordId(id, ALICE) + "],\"status\":\"PAID\"}")).andExpect(status().isForbidden());
        mvc.perform(get("/api/admin/dues/periods/{id}/export.csv", id).cookie(cookie(ALICE))).andExpect(status().isForbidden());
        mvc.perform(delete("/api/admin/dues/periods/{id}", id).cookie(cookie(ALICE)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        assertThat(records.findByPeriodIdAndMemberId(id, memberId(ALICE)).orElseThrow().getStatus()).isEqualTo(DuesRecord.Status.UNPAID);
    }

    @Test void deadlineRemindersGoOutOnceAt3DaysAndOnceAt1DayToTheUnpaidOnly() throws Exception {
        long id = createPeriod("2026 2학기"); // due 2026-12-31
        bulk(id, "PAID", "", ALICE).andExpect(status().isOk());
        report(id, BOB, "{}").andExpect(status().isOk());
        clock.at("2026-12-26T09:00:00+09:00");
        assertThat(dues.periodsNearDeadline()).isEmpty();
        assertThat(dues.remindBeforeDeadline(id)).isZero();
        clock.at("2026-12-28T09:00:00+09:00");
        assertThat(dues.periodsNearDeadline()).containsExactly(id);
        assertThat(dues.remindBeforeDeadline(id)).isEqualTo(2); // ADMIN and OFFICER: paid and reported members are left alone
        assertThat(dues.remindBeforeDeadline(id)).isZero();
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(OFFICER))
                .anyMatch(n -> n.getType() == Notification.Type.DUES_REMINDER && n.getMessage().contains("3일 남았습니다"));
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(BOB)).isEmpty();
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(ALICE)).isEmpty();
        clock.at("2026-12-29T09:00:00+09:00");
        assertThat(dues.remindBeforeDeadline(id)).isZero(); // 2 days left: the 3-day notice was already sent
        clock.at("2026-12-30T09:00:00+09:00");
        assertThat(dues.remindBeforeDeadline(id)).isEqualTo(2);
        assertThat(dues.remindBeforeDeadline(id)).isZero();
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(OFFICER).stream().filter(n -> n.getType() == Notification.Type.DUES_REMINDER)).hasSize(2);
        clock.at("2026-12-31T09:00:00+09:00");
        assertThat(dues.periodsNearDeadline()).isEmpty();
        // the manual daily reminder is a separate allowance
        mvc.perform(post("/api/admin/dues/periods/{id}/remind", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)).andExpect(status().isOk());
    }

    @Test void accountDeletionAlsoRemovesTheReportAndItsAuditTrail() throws Exception {
        long id = createPeriod("2026 2학기");
        report(id, ALICE, "{\"note\":\"비밀 메모\"}").andExpect(status().isOk());
        long aliceId = memberId(ALICE);
        assertThat(audits.findAll()).anyMatch(a -> "DUES_REPORT".equals(a.getAction()) && a.getDetail().startsWith("member=" + aliceId + ";"));
        adminService.deleteByStudentId(ALICE);
        em.flush();
        em.clear();
        assertThat(records.findByMemberId(aliceId)).isEmpty();
        assertThat(records.findAll()).noneMatch(r -> "비밀 메모".equals(r.getReportNote()));
        var lines = audits.findAll().stream().filter(a -> "DUES_REPORT".equals(a.getAction())).toList();
        assertThat(lines).hasSize(1);
        assertThat(lines.get(0).getDetail()).doesNotContain(String.valueOf(aliceId)).doesNotContain("REPORTED");
        assertThat(lines.get(0).getActorStudentId()).isNull();
    }

    @Test void aPeriodUpdateThatOmitsGuideFieldsKeepsThemAndOnlyAnEmptyStringClears() throws Exception {
        long id = createPeriod("2026 2학기");
        String head = "{\"name\":\"2026 2학기\",\"amount\":30000,\"dueDate\":\"2026-12-31\"";
        mvc.perform(put("/api/admin/dues/periods/{id}", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(head + ",\"bankName\":\"국민\",\"accountNumber\":\"111\"}")).andExpect(status().isOk());
        mvc.perform(put("/api/admin/dues/periods/{id}", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(head + "}")).andExpect(status().isOk()).andExpect(jsonPath("$.bankName").value("국민"))
                .andExpect(jsonPath("$.accountNumber").value("111")).andExpect(jsonPath("$.guideText").value("국민 000-00"));
        mvc.perform(put("/api/admin/dues/periods/{id}", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(head + ",\"accountNumber\":\"  \"}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.accountNumber").doesNotExist()).andExpect(jsonPath("$.bankName").value("국민"));
    }

    @Test void movingTheDeadlineReopensTheAutomaticReminders() throws Exception {
        long id = createPeriod("2026 2학기"); // due 2026-12-31
        clock.at("2026-12-28T09:00:00+09:00");
        assertThat(dues.remindBeforeDeadline(id)).isPositive();
        assertThat(dues.remindBeforeDeadline(id)).isZero();
        mvc.perform(put("/api/admin/dues/periods/{id}", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"2026 2학기\",\"amount\":30000,\"dueDate\":\"2027-01-01\"}")).andExpect(status().isOk());
        assertThat(dues.remindBeforeDeadline(id)).isZero(); // 4 days left
        clock.at("2026-12-29T09:00:00+09:00");
        assertThat(dues.remindBeforeDeadline(id)).isPositive(); // the new deadline's 3-day notice
        // an edit that keeps the deadline does not reopen anything
        mvc.perform(put("/api/admin/dues/periods/{id}", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"이름만\",\"amount\":30000,\"dueDate\":\"2027-01-01\"}")).andExpect(status().isOk());
        assertThat(dues.remindBeforeDeadline(id)).isZero();
    }

    @Test void aSecondReportOnAReportedRowIsRefused() throws Exception {
        long id = createPeriod("2026 2학기");
        report(id, ALICE, "{\"note\":\"첫 신고\"}").andExpect(status().isOk());
        report(id, ALICE, "{\"note\":\"덮어쓰기\"}").andExpect(status().isConflict());
        assertThat(records.findByPeriodIdAndMemberId(id, memberId(ALICE)).orElseThrow().getReportNote()).isEqualTo("첫 신고");
    }

    @Test void confirmerAndPaidAmountAreFixedWhenTheRowBecomesPaidAndOneClickConfirmChecksTheReport() throws Exception {
        long id = createPeriod("2026 2학기");
        Member second = save("2026120010", "부회장", Member.Role.ADMIN);
        report(id, ALICE, "{}").andExpect(status().isOk());
        String reportedAt = json.readTree(mvc.perform(get("/api/admin/dues/periods/{id}", id).cookie(cookie(ADMIN))).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8))
                .get("records").findValuesAsText("reportedAt").stream().filter(v -> v != null && !v.equals("null")).findFirst().orElseThrow();
        long aliceRow = recordId(id, ALICE);
        String wrong = "{\"recordIds\":[" + aliceRow + "],\"status\":\"PAID\",\"expectedReportedAt\":\"2020-01-01T00:00:00\"}";
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content(wrong))
                .andExpect(status().isConflict());
        String confirm = "{\"recordIds\":[" + aliceRow + "],\"status\":\"PAID\",\"expectedReportedAt\":\"" + reportedAt + "\"}";
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content(confirm))
                .andExpect(status().isOk());
        // a second officer clicking the same stale button is told someone else got there first
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(second.getStudentId())).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content(confirm))
                .andExpect(status().isConflict());
        // editing the paid row later, by someone else and after the fee changed, keeps confirmer and amount
        mvc.perform(put("/api/admin/dues/periods/{id}", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"2026 2학기\",\"amount\":50000,\"dueDate\":\"2026-12-31\"}")).andExpect(status().isOk());
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(second.getStudentId())).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"recordIds\":[" + aliceRow + "],\"status\":\"PAID\",\"memo\":\"메모만\"}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.period.collected").value(30000));
        DuesRecord row = records.findById(aliceRow).orElseThrow();
        assertThat(row.getConfirmedBy()).isEqualTo(memberId(ADMIN));
        assertThat(row.getPaidAmount()).isEqualTo(30000);
        // a row marked paid after the fee change records the new fee
        bulk(id, "PAID", "", BOB).andExpect(status().isOk()).andExpect(jsonPath("$.period.collected").value(80000));
        bulk(id, "UNPAID", "", BOB).andExpect(status().isOk()).andExpect(jsonPath("$.period.collected").value(30000));
        assertThat(records.findById(recordId(id, BOB)).orElseThrow().getPaidAmount()).isNull();
    }

    private ResultActions report(long period, String studentId, String body) throws Exception {
        return mvc.perform(post("/api/dues/me/{id}/report", period).cookie(cookie(studentId)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions bulk(long period, String status, String extra, String... students) throws Exception {
        StringBuilder ids = new StringBuilder();
        for (String student : students) ids.append(ids.length() == 0 ? "" : ",").append(recordId(period, student));
        return mvc.perform(put("/api/admin/dues/periods/{id}/records", period).cookie(cookie(ADMIN)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"recordIds\":[" + ids + "],\"status\":\"" + status + "\"" + extra + "}"));
    }

    private long recordId(long period, String studentId) { return records.findByPeriodIdAndMemberId(period, memberId(studentId)).orElseThrow().getId(); }
    private long memberId(String studentId) { return members.findByStudentId(studentId).orElseThrow().getId(); }

    private long createPeriod(String name) throws Exception {
        ResultActions result = mvc.perform(post("/api/admin/dues/periods").cookie(cookie(ADMIN)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(period(name))).andExpect(status().isCreated());
        JsonNode body = json.readTree(result.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
        return body.get("id").asLong();
    }

    private static String period(String name) {
        return "{\"name\":\"" + name + "\",\"amount\":30000,\"dueDate\":\"2026-12-31\",\"guideText\":\"국민 000-00\"}";
    }

    private Cookie cookie(String studentId) { return new Cookie("token", tokens.generateToken(studentId, 0)); }
    private Member save(String id, String name, Member.Role role) {
        Member member = new Member();
        member.setStudentId(id);
        member.setName(name);
        member.setEmail(id + "@example.com");
        member.setPassword("test");
        member.setRole(role);
        return members.saveAndFlush(member);
    }
}
