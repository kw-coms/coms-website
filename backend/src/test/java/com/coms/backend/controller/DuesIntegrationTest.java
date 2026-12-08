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
import java.time.LocalDate;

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
class DuesIntegrationTest {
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
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"studentIds\":[\"" + ALICE + "\"],\"status\":\"PAID\",\"memo\":\"현금 수령\"}")).andExpect(status().isOk());
        String alice = mvc.perform(get("/api/dues/me").cookie(cookie(ALICE))).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].status").value("PAID"))
                .andExpect(jsonPath("$[0].amount").value(30000)).andExpect(jsonPath("$[0].guideText").value("국민 000-00"))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(alice).doesNotContain("현금").doesNotContain("memo").doesNotContain(BOB).doesNotContain("studentId");
        mvc.perform(get("/api/dues/me").cookie(cookie(BOB))).andExpect(jsonPath("$[0].status").value("UNPAID"));
        // 준회원 is not a default target
        mvc.perform(get("/api/dues/me").cookie(cookie(ASSOCIATE))).andExpect(jsonPath("$.length()").value(0));
        // no route exposes another member's record to a member
        mvc.perform(get("/api/admin/dues/periods/{id}", id).cookie(cookie(ALICE))).andExpect(status().isForbidden());
        mvc.perform(get("/api/dues/" + BOB).cookie(cookie(ALICE))).andExpect(status().is4xxClientError());
    }

    @Test void bulkUpdateValidatesTargetsAndLogsEveryChange() throws Exception {
        long id = createPeriod("2026 2학기");
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"studentIds\":[\"" + ALICE + "\",\"" + BOB + "\"],\"status\":\"EXEMPT\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.period.exempt").value(2));
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"studentIds\":[\"" + ASSOCIATE + "\"],\"status\":\"PAID\"}"))
                .andExpect(status().isNotFound());
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"studentIds\":[\"" + ALICE + "\"],\"status\":\"PAID\",\"paidOn\":\"" + LocalDate.now().plusDays(3) + "\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"studentIds\":[\"" + ALICE + "\"],\"status\":\"PAID\",\"paidOn\":\"2026-11-30\"}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/admin/dues/periods/{id}/history", id).cookie(cookie(ADMIN))).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].actorName").value("회장"))
                .andExpect(jsonPath("$[0].action").value("DUES_RECORD_UPDATE"))
                .andExpect(jsonPath("$[0].detail").value("student=" + ALICE + " EXEMPT->PAID paidOn=2026-11-30"));
        assertThat(audits.findAll().stream().filter(a -> "DUES_RECORD_UPDATE".equals(a.getAction()))).hasSize(3);
    }

    @Test void targetsCanBeAddedAndRemovedAndCandidatesListTheRest() throws Exception {
        long id = createPeriod("2026 2학기");
        mvc.perform(get("/api/admin/dues/periods/{id}/candidates", id).cookie(cookie(ADMIN)))
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].studentId").value(ASSOCIATE));
        mvc.perform(post("/api/admin/dues/periods/{id}/targets", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"studentIds\":[\"" + ASSOCIATE + "\"]}")).andExpect(status().isOk());
        mvc.perform(get("/api/dues/me").cookie(cookie(ASSOCIATE))).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(post("/api/admin/dues/periods/{id}/targets/remove", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"studentIds\":[\"" + ASSOCIATE + "\",\"" + ALICE + "\"]}")).andExpect(status().isOk());
        mvc.perform(get("/api/dues/me").cookie(cookie(ALICE))).andExpect(jsonPath("$.length()").value(0));
    }

    @Test void csvNeutralisesFormulaStarts() throws Exception {
        long id = createPeriod("2026 2학기");
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"studentIds\":[\"" + ALICE + "\"],\"status\":\"UNPAID\",\"memo\":\"@SUM(A1)\"}")).andExpect(status().isOk());
        String csv = mvc.perform(get("/api/admin/dues/periods/{id}/export.csv", id).cookie(cookie(ADMIN))).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(csv).contains("\"'=HYPERLINK(\"\"http://evil\"\")\"").contains("\"'@SUM(A1)\"").doesNotContain(",\"=HYPERLINK");
        assertThat(DuesService.cell("=1+1")).isEqualTo("\"'=1+1\"");
        for (String start : new String[] {"+1", "-1", "@a", "\tx", "\rx"}) assertThat(DuesService.cell(start)).startsWith("\"'");
        assertThat(DuesService.cell("plain")).isEqualTo("\"plain\"");
    }

    @Test void reminderGoesOnlyToTheUnpaidAndOnlyOncePerDay() throws Exception {
        long id = createPeriod("2026 2학기");
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"studentIds\":[\"" + ALICE + "\"],\"status\":\"PAID\"}")).andExpect(status().isOk());
        mvc.perform(post("/api/admin/dues/periods/{id}/remind", id).cookie(cookie(OFFICER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        mvc.perform(post("/api/admin/dues/periods/{id}/remind", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.sent").value(3)); // BOB, ADMIN, OFFICER: all USER+ and unpaid
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(BOB))
                .anyMatch(n -> n.getType() == Notification.Type.DUES_REMINDER && "/dues".equals(n.getAcceptUrl()));
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(ALICE)).isEmpty();
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(ASSOCIATE)).isEmpty();
        mvc.perform(post("/api/admin/dues/periods/{id}/remind", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)).andExpect(status().isTooManyRequests());
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(BOB).stream().filter(n -> n.getType() == Notification.Type.DUES_REMINDER)).hasSize(1);
        // the next day the claim works again
        assertThat(periods.claimReminder(id, LocalDate.now().plusDays(1))).isEqualTo(1);
        assertThat(periods.claimReminder(id, LocalDate.now().plusDays(1))).isZero();
    }

    @Test void nothingIsClaimedWhenNobodyIsUnpaid() throws Exception {
        long id = createPeriod("2026 2학기");
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"studentIds\":[\"" + ADMIN + "\",\"" + ALICE + "\",\"" + BOB + "\",\"" + OFFICER + "\"],\"status\":\"PAID\"}")).andExpect(status().isOk());
        mvc.perform(post("/api/admin/dues/periods/{id}/remind", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.sent").value(0));
        assertThat(periods.findById(id).orElseThrow().getLastRemindedOn()).isNull();
    }

    @Test void accountPurgeDeletesTheRowsAndAReusedStudentNumberInheritsNothing() throws Exception {
        long id = createPeriod("2026 2학기");
        mvc.perform(put("/api/admin/dues/periods/{id}/records", id).cookie(cookie(ADMIN)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"studentIds\":[\"" + ALICE + "\"],\"status\":\"PAID\"}")).andExpect(status().isOk());
        Long aliceId = members.findByStudentId(ALICE).orElseThrow().getId();
        assertThat(records.findByMemberId(aliceId)).hasSize(1);
        dues.deleteDataForMember(ALICE);
        assertThat(records.findByMemberId(aliceId)).isEmpty();
        members.delete(members.findByStudentId(ALICE).orElseThrow());
        members.flush();
        em.clear();
        save(ALICE, "새 앨리스", Member.Role.USER);
        mvc.perform(get("/api/dues/me").cookie(cookie(ALICE))).andExpect(jsonPath("$.length()").value(0));
        assertThat(records.findAll().stream().filter(r -> r.getStatus() == DuesRecord.Status.PAID)).isEmpty();
    }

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
    private void save(String id, String name, Member.Role role) {
        Member member = new Member();
        member.setStudentId(id);
        member.setName(name);
        member.setEmail(id + "@example.com");
        member.setPassword("test");
        member.setRole(role);
        members.saveAndFlush(member);
    }
}
