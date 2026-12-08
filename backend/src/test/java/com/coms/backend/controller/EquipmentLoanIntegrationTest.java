package com.coms.backend.controller;

import com.coms.backend.domain.Equipment;
import com.coms.backend.domain.EquipmentLoan;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Notification;
import com.coms.backend.repository.EquipmentLoanRepository;
import com.coms.backend.repository.EquipmentRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NotificationRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.AdminService;
import com.coms.backend.service.EquipmentService;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Equipment loans end to end: who may do what, the stock limit (also under a race), overdue notes, member removal. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:equipment-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/equipment"
})
@AutoConfigureMockMvc
class EquipmentLoanIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String OFFICER = "2026000061";
    private static final String MEMBER = "2026000062";
    private static final String OTHER = "2026000063";
    private static final String ASSOCIATE = "2026000064";

    @Autowired private MockMvc mockMvc;
    @Autowired private MemberRepository memberRepository;
    @Autowired private EquipmentRepository equipmentRepository;
    @Autowired private EquipmentLoanRepository loanRepository;
    @Autowired private NotificationRepository notificationRepository;
    @Autowired private EquipmentService service;
    @Autowired private AdminService adminService;
    @Autowired private JwtTokenProvider jwtTokenProvider;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @BeforeEach
    void setUp() {
        clean();
        memberRepository.save(member(OFFICER, "운영진", Member.Role.OFFICER));
        memberRepository.save(member(MEMBER, "부원", Member.Role.USER));
        memberRepository.save(member(OTHER, "다른부원", Member.Role.USER));
        memberRepository.save(member(ASSOCIATE, "준회원", Member.Role.ASSOCIATE));
    }

    @AfterEach
    void clean() {
        loanRepository.deleteAll();
        equipmentRepository.deleteAll();
        notificationRepository.deleteAll();
        memberRepository.deleteAll();
    }

    @Test
    void visitorsAreRefusedAndOnlyManagersRegisterEquipment() throws Exception {
        mockMvc.perform(get("/api/equipment")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/equipment/loans/mine")).andExpect(status().isUnauthorized());
        post("/api/equipment", MEMBER, "{\"name\":\"노트북\",\"quantity\":2}").andExpect(status().isForbidden());
        post("/api/equipment", OFFICER, "{\"name\":\"노트북\",\"description\":\"맥북\",\"quantity\":2}").andExpect(status().isCreated())
                .andExpect(jsonPath("$.freeNow").value(2));
        mockMvc.perform(get("/api/equipment").cookie(cookie(ASSOCIATE))).andExpect(status().isOk()).andExpect(jsonPath("$[0].name").value("노트북"));
        mockMvc.perform(get("/api/equipment/loans").cookie(cookie(MEMBER))).andExpect(status().isForbidden());
    }

    @Test
    void onlyFullMembersMayAskAndTheRulesOnDatesHold() throws Exception {
        Long id = item(1);
        LocalDate today = LocalDate.now();
        loan(ASSOCIATE, id, today, today.plusDays(1)).andExpect(status().isForbidden());
        loan(MEMBER, id, today.minusDays(1), today).andExpect(status().isBadRequest());
        loan(MEMBER, id, today.plusDays(3), today.plusDays(2)).andExpect(status().isBadRequest());
        loan(MEMBER, id, today, today.plusDays(14)).andExpect(status().isBadRequest());
        loan(MEMBER, id, today, today.plusDays(13)).andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("REQUESTED"));
        Equipment off = equipmentRepository.findById(id).orElseThrow();
        off.setAvailable(false);
        equipmentRepository.save(off);
        loan(OTHER, id, today, today.plusDays(1)).andExpect(status().isConflict());
    }

    @Test
    void approvalStopsAtTheStockForOverlappingDaysButNotForOtherDays() throws Exception {
        Long id = item(1);
        LocalDate today = LocalDate.now();
        long first = loanId(MEMBER, id, today.plusDays(1), today.plusDays(3));
        long clash = loanId(OTHER, id, today.plusDays(3), today.plusDays(5));
        long later = loanId(OTHER, id, today.plusDays(4), today.plusDays(6));
        decide(MEMBER, first, "approve").andExpect(status().isForbidden());
        decide(OFFICER, first, "approve").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("APPROVED"));
        decide(OFFICER, clash, "approve").andExpect(status().isConflict());
        decide(OFFICER, first, "return").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("RETURNED"));
        decide(OFFICER, clash, "approve").andExpect(status().isOk());
        decide(OFFICER, later, "approve").andExpect(status().isConflict());
        decide(OFFICER, later, "reject").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("REJECTED"));
        // The borrower hears about decisions.
        assertThat(notificationRepository.findAll()).extracting(Notification::getRecipientStudentId).contains(MEMBER, OTHER);
    }

    @Test
    void twoApprovalsRacingForTheLastUnitLetExactlyOneThrough() throws Exception {
        Long id = item(1);
        LocalDate today = LocalDate.now();
        long a = loanId(MEMBER, id, today.plusDays(1), today.plusDays(2));
        long b = loanId(OTHER, id, today.plusDays(1), today.plusDays(2));
        List<Callable<Integer>> tasks = List.of(() -> approve(a), () -> approve(b));
        List<Integer> results = runTogether(tasks);
        assertThat(results).containsExactlyInAnyOrder(200, 409);
        assertThat(loanRepository.findAll().stream().filter(l -> l.getStatus() == EquipmentLoan.Status.APPROVED)).hasSize(1);
    }

    @Test
    void anOverdueLoanShowsAsLateAndIsRemindedOncePerDay() throws Exception {
        Long id = item(2);
        Member borrower = memberRepository.findByStudentId(MEMBER).orElseThrow();
        EquipmentLoan late = new EquipmentLoan(id, borrower.getId(), LocalDate.now().minusDays(10), LocalDate.now().minusDays(2), "", LocalDateTime.now().minusDays(11));
        late.setStatus(EquipmentLoan.Status.APPROVED);
        loanRepository.save(late);
        mockMvc.perform(get("/api/equipment/loans/mine").cookie(cookie(MEMBER))).andExpect(jsonPath("$[0].overdue").value(true));
        assertThat(service.notifyOverdue()).isEqualTo(1);
        assertThat(service.notifyOverdue()).isZero();
        assertThat(notificationRepository.findAll()).filteredOn(n -> MEMBER.equals(n.getRecipientStudentId())).hasSize(1);
        // The late unit still counts against the stock for new days.
        assertThat(service.list().get(0).freeNow()).isEqualTo(1);
    }

    @Test
    void removingAMemberDeletesTheirLoanRequests() throws Exception {
        Long id = item(3);
        LocalDate today = LocalDate.now();
        loanId(MEMBER, id, today, today.plusDays(1));
        loanId(OTHER, id, today, today.plusDays(1));
        adminService.deleteByStudentId(MEMBER);
        assertThat(loanRepository.findAll()).hasSize(1);
        assertThat(memberRepository.findByStudentId(OTHER).orElseThrow().getId()).isEqualTo(loanRepository.findAll().get(0).getMemberId());
    }

    @Test
    void finishedLoansPastRetentionAreDeletedButAnUnreturnedOneStays() {
        Long id = item(1);
        Member borrower = memberRepository.findByStudentId(MEMBER).orElseThrow();
        EquipmentLoan old = new EquipmentLoan(id, borrower.getId(), LocalDate.now().minusDays(200), LocalDate.now().minusDays(190), "", LocalDateTime.now().minusDays(201));
        old.setStatus(EquipmentLoan.Status.RETURNED);
        EquipmentLoan out = new EquipmentLoan(id, borrower.getId(), LocalDate.now().minusDays(200), LocalDate.now().minusDays(190), "", LocalDateTime.now().minusDays(201));
        out.setStatus(EquipmentLoan.Status.APPROVED);
        loanRepository.saveAll(List.of(old, out));
        assertThat(service.purgeOld()).isEqualTo(1);
        assertThat(loanRepository.findAll()).extracting(EquipmentLoan::getStatus).containsExactly(EquipmentLoan.Status.APPROVED);
    }

    @Test
    void equipmentWithOpenLoansCannotBeDeleted() throws Exception {
        Long id = item(1);
        loanId(MEMBER, id, LocalDate.now(), LocalDate.now().plusDays(1));
        mockMvc.perform(delete("/api/equipment/{id}", id).cookie(cookie(OFFICER)).header("Origin", ORIGIN)).andExpect(status().isConflict());
        mockMvc.perform(put("/api/equipment/{id}", id).cookie(cookie(OFFICER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"노트북2\",\"quantity\":3,\"available\":true}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.quantity").value(3));
    }

    private int approve(long loanId) {
        try {
            service.approve(OFFICER, loanId);
            return 200;
        } catch (ResponseStatusException e) {
            return e.getStatusCode().value();
        }
    }

    private <T> List<T> runTogether(List<Callable<T>> tasks) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(tasks.size());
        java.util.concurrent.CountDownLatch go = new java.util.concurrent.CountDownLatch(1);
        List<Future<T>> futures = new ArrayList<>();
        for (Callable<T> task : tasks) futures.add(pool.submit(() -> { go.await(); return task.call(); }));
        go.countDown();
        List<T> results = new ArrayList<>();
        for (Future<T> f : futures) results.add(f.get());
        pool.shutdown();
        return results;
    }

    private Long item(int quantity) {
        return equipmentRepository.save(new Equipment("노트북", "", quantity, true, LocalDateTime.now())).getId();
    }

    private ResultActions loan(String who, Long equipmentId, LocalDate start, LocalDate due) throws Exception {
        return post("/api/equipment/loans", who, "{\"equipmentId\":" + equipmentId + ",\"startDate\":\"" + start + "\",\"dueDate\":\"" + due + "\"}");
    }

    private long loanId(String who, Long equipmentId, LocalDate start, LocalDate due) throws Exception {
        String body = loan(who, equipmentId, start, due).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return objectMapper.readTree(body).get("id").asLong();
    }

    private ResultActions decide(String who, long loanId, String action) throws Exception {
        return post("/api/equipment/loans/" + loanId + "/" + action, who, null);
    }

    private ResultActions post(String url, String who, String json) throws Exception {
        var request = org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(url).cookie(cookie(who)).header("Origin", ORIGIN);
        if (json != null) request.contentType(MediaType.APPLICATION_JSON).content(json);
        return mockMvc.perform(request);
    }

    private Cookie cookie(String studentId) {
        return new Cookie("token", jwtTokenProvider.generateToken(studentId, 0));
    }

    private Member member(String studentId, String name, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName(name);
        member.setEmail(studentId + "@example.com");
        member.setPassword("unused");
        member.setRole(role);
        member.setEmailVerified(true);
        return member;
    }
}
