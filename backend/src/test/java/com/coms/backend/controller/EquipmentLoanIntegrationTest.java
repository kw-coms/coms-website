package com.coms.backend.controller;

import com.coms.backend.config.StudyConcurrencyDatabase;
import com.coms.backend.domain.Equipment;
import com.coms.backend.domain.EquipmentLoan;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Notification;
import com.coms.backend.dto.BookingDto;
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
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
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
        "storage.location=./build/test-uploads/equipment"
})
@AutoConfigureMockMvc
class EquipmentLoanIntegrationTest extends StudyConcurrencyDatabase {
    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        StudyConcurrencyDatabase.configure(registry, "booking_equipment");
    }

    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String OFFICER = "2026000061";
    private static final String MEMBER = "2026000062";
    private static final String OTHER = "2026000063";
    private static final String ASSOCIATE = "2026000064";
    private static final String VICE = "2026000065";

    @Autowired private Clock clock;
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
        memberRepository.save(member(VICE, "부회장", Member.Role.VICE_PRESIDENT));
    }

    private LocalDate today() {
        return LocalDate.now(clock);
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
        LocalDate today = today();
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
    void officersAndAboveManageLoansAndAMemberWithoutThatRoleCannot() throws Exception {
        Long id = item(1);
        long loan = loanId(MEMBER, id, today().plusDays(1), today().plusDays(2));
        decide(MEMBER, loan, "approve").andExpect(status().isForbidden());
        decide(ASSOCIATE, loan, "approve").andExpect(status().isForbidden());
        post("/api/equipment", ASSOCIATE, "{\"name\":\"x\",\"quantity\":1}").andExpect(status().isForbidden());
        mockMvc.perform(get("/api/equipment/loans").cookie(cookie(MEMBER))).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/equipment/loans").cookie(cookie(VICE))).andExpect(status().isOk());
        decide(VICE, loan, "approve").andExpect(status().isOk());
    }

    @Test
    void startMustBeWithin14DaysAndAtMostThreeOpenRequestsPerMember() throws Exception {
        Long id = item(5);
        loan(MEMBER, id, today().plusDays(15), today().plusDays(16)).andExpect(status().isBadRequest());
        loan(MEMBER, id, today().plusDays(14), today().plusDays(14)).andExpect(status().isCreated());
        loanId(MEMBER, id, today(), today());
        loanId(MEMBER, id, today(), today());
        loan(MEMBER, id, today(), today()).andExpect(status().isConflict());
        loan(OTHER, id, today(), today()).andExpect(status().isCreated());
    }

    @Test
    void fourRequestsAtOnceFromOneMemberKeepTheCapOfThree() throws Exception {
        List<Long> items = List.of(item(1), item(1), item(1), item(1));
        List<Callable<Integer>> tasks = new ArrayList<>();
        for (Long item : items) tasks.add(() -> requestDirect(MEMBER, item));
        List<Integer> results = runTogether(tasks);
        assertThat(results.stream().filter(code -> code == 200)).hasSize(3);
        assertThat(results.stream().filter(code -> code == 409)).hasSize(1);
        assertThat(loanRepository.count()).isEqualTo(3);
    }

    @Test
    void approvalChecksTheBusiestDayNotTheSumOfOverlaps() throws Exception {
        Long id = item(2);
        LocalDate d1 = today().plusDays(1);
        LocalDate d2 = today().plusDays(2);
        decide(OFFICER, loanId(MEMBER, id, d1, d1), "approve").andExpect(status().isOk());
        decide(OFFICER, loanId(OTHER, id, d2, d2), "approve").andExpect(status().isOk());
        // One unit is free on each of the two days, so a loan spanning both fits.
        decide(OFFICER, loanId(MEMBER, id, d1, d2), "approve").andExpect(status().isOk());
        // Now both days are full.
        decide(OFFICER, loanId(OTHER, id, d1, d1), "approve").andExpect(status().isConflict());
    }

    @Test
    void approvalStopsAtTheStockForOverlappingDaysButNotForOtherDays() throws Exception {
        Long id = item(1);
        long first = loanId(MEMBER, id, today().plusDays(1), today().plusDays(3));
        long clash = loanId(OTHER, id, today().plusDays(3), today().plusDays(5));
        long later = loanId(OTHER, id, today().plusDays(4), today().plusDays(6));
        decide(OFFICER, first, "approve").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("APPROVED"));
        decide(OFFICER, clash, "approve").andExpect(status().isConflict());
        decide(OFFICER, first, "return").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("RETURNED"));
        decide(OFFICER, clash, "approve").andExpect(status().isOk());
        decide(OFFICER, later, "approve").andExpect(status().isConflict());
        decide(OFFICER, later, "reject").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("REJECTED"));
        assertThat(notificationRepository.findAll()).extracting(Notification::getRecipientStudentId).contains(MEMBER, OTHER);
    }

    @Test
    void twoApprovalsRacingForTheLastUnitLetExactlyOneThrough() throws Exception {
        Long id = item(1);
        long a = loanId(MEMBER, id, today().plusDays(1), today().plusDays(2));
        long b = loanId(OTHER, id, today().plusDays(1), today().plusDays(2));
        List<Integer> results = runTogether(List.of(() -> approve(a), () -> approve(b)));
        assertThat(results).containsExactlyInAnyOrder(200, 409);
        assertThat(loanRepository.findAll().stream().filter(l -> l.getStatus() == EquipmentLoan.Status.APPROVED)).hasSize(1);
    }

    @Test
    void cancelAndApproveRacingEndInOneConsistentState() throws Exception {
        Long id = item(1);
        long loan = loanId(MEMBER, id, today().plusDays(1), today().plusDays(2));
        List<Integer> results = runTogether(List.of(() -> approve(loan), () -> {
            try {
                service.cancel(MEMBER, loan);
                return 200;
            } catch (ResponseStatusException e) {
                return e.getStatusCode().value();
            }
        }));
        assertThat(results).containsExactlyInAnyOrder(200, 409);
        EquipmentLoan after = loanRepository.findById(loan).orElseThrow();
        assertThat(after.getStatus()).isIn(EquipmentLoan.Status.APPROVED, EquipmentLoan.Status.CANCELLED);
        // The 200 belongs to whichever status won.
        assertThat(results.get(0) == 200).isEqualTo(after.getStatus() == EquipmentLoan.Status.APPROVED);
    }

    @Test
    void rejectAndApproveRacingEndInOneConsistentState() throws Exception {
        Long id = item(1);
        long loan = loanId(MEMBER, id, today().plusDays(1), today().plusDays(2));
        List<Integer> results = runTogether(List.of(() -> approve(loan), () -> {
            try {
                service.reject(OFFICER, loan);
                return 200;
            } catch (ResponseStatusException e) {
                return e.getStatusCode().value();
            }
        }));
        assertThat(results).containsExactlyInAnyOrder(200, 409);
        EquipmentLoan after = loanRepository.findById(loan).orElseThrow();
        assertThat(results.get(0) == 200).isEqualTo(after.getStatus() == EquipmentLoan.Status.APPROVED);
    }

    @Test
    void anotherMembersLoanIdLooksLikeAMissingOne() throws Exception {
        Long id = item(1);
        long loan = loanId(MEMBER, id, today(), today());
        decide(OTHER, loan, "cancel").andExpect(status().isNotFound());
        decide(OTHER, loan + 1000, "cancel").andExpect(status().isNotFound());
        decide(MEMBER, loan, "cancel").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("CANCELLED"));
    }

    @Test
    void anOverdueLoanShowsAsLateAndIsRemindedOncePerDay() throws Exception {
        Long id = item(2);
        Member borrower = memberRepository.findByStudentId(MEMBER).orElseThrow();
        saveLoan(id, borrower.getId(), today().minusDays(10), today().minusDays(2), EquipmentLoan.Status.APPROVED, null);
        mockMvc.perform(get("/api/equipment/loans/mine").cookie(cookie(MEMBER))).andExpect(jsonPath("$[0].overdue").value(true));
        assertThat(service.notifyOverdue()).isEqualTo(1);
        assertThat(service.notifyOverdue()).isZero();
        assertThat(notificationRepository.findAll()).filteredOn(n -> MEMBER.equals(n.getRecipientStudentId())).hasSize(1);
        assertThat(service.list().get(0).freeNow()).isEqualTo(1);
    }

    @Test
    void theOverdueJobNeverRevertsAReturnAndTwoRunsSendOneNote() throws Exception {
        Long id = item(1);
        Member borrower = memberRepository.findByStudentId(MEMBER).orElseThrow();
        long loanId = saveLoan(id, borrower.getId(), today().minusDays(10), today().minusDays(2), EquipmentLoan.Status.APPROVED, null);
        // The job picks the loan up, then an officer returns it before the job claims it: the claim must find nothing to take.
        assertThat(loanRepository.findOverdueIds(today())).containsExactly(loanId);
        service.markReturned(OFFICER, loanId);
        assertThat(loanRepository.claimOverdueNotice(loanId, today())).isZero();
        EquipmentLoan after = loanRepository.findById(loanId).orElseThrow();
        assertThat(after.getStatus()).isEqualTo(EquipmentLoan.Status.RETURNED);
        assertThat(after.getReturnedAt()).isNotNull();
        assertThat(notificationRepository.findAll()).filteredOn(n -> MEMBER.equals(n.getRecipientStudentId())).isEmpty();

        long second = saveLoan(id, borrower.getId(), today().minusDays(10), today().minusDays(2), EquipmentLoan.Status.APPROVED, null);
        List<Integer> sent = runTogether(List.of(() -> service.notifyOverdue(), () -> service.notifyOverdue()));
        assertThat(sent.stream().mapToInt(Integer::intValue).sum()).isEqualTo(1);
        assertThat(loanRepository.findById(second).orElseThrow().getStatus()).isEqualTo(EquipmentLoan.Status.APPROVED);
        assertThat(notificationRepository.findAll()).filteredOn(n -> MEMBER.equals(n.getRecipientStudentId())).hasSize(1);
    }

    @Test
    void stockCannotBeLoweredBelowWhatApprovedLoansNeed() throws Exception {
        Long id = item(2);
        LocalDate d = today().plusDays(1);
        decide(OFFICER, loanId(MEMBER, id, d, d.plusDays(1)), "approve").andExpect(status().isOk());
        decide(OFFICER, loanId(OTHER, id, d, d.plusDays(1)), "approve").andExpect(status().isOk());
        putItem(id, "{\"quantity\":1}").andExpect(status().isConflict());
        assertThat(equipmentRepository.findById(id).orElseThrow().getQuantity()).isEqualTo(2);
        putItem(id, "{\"quantity\":3}").andExpect(status().isOk());
        // Sending only the changed field leaves the others as they are.
        putItem(id, "{\"available\":false}").andExpect(status().isOk()).andExpect(jsonPath("$.quantity").value(3)).andExpect(jsonPath("$.name").value("노트북"));
    }

    @Test
    void aWithdrawnMemberKeepsTheUnreturnedUnitInStockButLosesRequestsAndHistory() throws Exception {
        Long id = item(1);
        Member borrower = memberRepository.findByStudentId(MEMBER).orElseThrow();
        long out = saveLoan(id, borrower.getId(), today().minusDays(1), today().plusDays(3), EquipmentLoan.Status.APPROVED, null);
        saveLoan(id, borrower.getId(), today().plusDays(5), today().plusDays(6), EquipmentLoan.Status.REQUESTED, null);
        saveLoan(id, borrower.getId(), today().minusDays(30), today().minusDays(28), EquipmentLoan.Status.RETURNED, LocalDateTime.now(clock).minusDays(28));
        adminService.deleteByStudentId(MEMBER);
        assertThat(loanRepository.findAll()).hasSize(1);
        EquipmentLoan kept = loanRepository.findById(out).orElseThrow();
        assertThat(kept.getMemberId()).isNull();
        assertThat(service.list().get(0).freeNow()).isZero();
        mockMvc.perform(get("/api/equipment/loans").cookie(cookie(OFFICER))).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].memberName").value("탈퇴 회원 · 미반납"))
                // a withdrawn borrower has no profile to open
                .andExpect(jsonPath("$[0].memberProfileId").doesNotExist());
        decide(OFFICER, out, "return").andExpect(status().isOk());
        assertThat(service.list().get(0).freeNow()).isEqualTo(1);
    }

    @Test
    void retentionCountsFromWhenALoanEndedAndAnUnreturnedOneStays() {
        Long id = item(1);
        Member borrower = memberRepository.findByStudentId(MEMBER).orElseThrow();
        // Returned an hour ago after being 190 days overdue: kept. Ended 200 days ago: removed.
        long recent = saveLoan(id, borrower.getId(), today().minusDays(200), today().minusDays(190), EquipmentLoan.Status.RETURNED, LocalDateTime.now(clock).minusHours(1));
        saveLoan(id, borrower.getId(), today().minusDays(210), today().minusDays(205), EquipmentLoan.Status.RETURNED, LocalDateTime.now(clock).minusDays(200));
        saveLoan(id, borrower.getId(), today().minusDays(210), today().minusDays(205), EquipmentLoan.Status.REJECTED, LocalDateTime.now(clock).minusDays(200));
        long out = saveLoan(id, borrower.getId(), today().minusDays(200), today().minusDays(190), EquipmentLoan.Status.APPROVED, null);
        assertThat(service.purgeOld()).isEqualTo(2);
        assertThat(loanRepository.findAll()).extracting(EquipmentLoan::getId).containsExactlyInAnyOrder(recent, out);
    }

    @Test
    void equipmentWithAnyLoanRecordCannotBeDeletedButAnUnusedOneCan() throws Exception {
        Long used = item(1);
        Long unused = item(1);
        Member borrower = memberRepository.findByStudentId(MEMBER).orElseThrow();
        saveLoan(used, borrower.getId(), today().minusDays(5), today().minusDays(4), EquipmentLoan.Status.RETURNED, LocalDateTime.now(clock).minusDays(4));
        mockMvc.perform(delete("/api/equipment/{id}", used).cookie(cookie(OFFICER)).header("Origin", ORIGIN)).andExpect(status().isConflict());
        mockMvc.perform(delete("/api/equipment/{id}", unused).cookie(cookie(OFFICER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
    }

    @Test
    void theManagerListKeepsEveryOpenLoanAndOnlyTheLatestFinishedOnes() throws Exception {
        Long id = item(1);
        Member borrower = memberRepository.findByStudentId(MEMBER).orElseThrow();
        long oldOpen = saveLoan(id, borrower.getId(), today().minusDays(400), today().minusDays(390), EquipmentLoan.Status.APPROVED, null);
        List<EquipmentLoan> finished = new ArrayList<>();
        for (int i = 0; i < 60; i++) {
            EquipmentLoan l = new EquipmentLoan(id, borrower.getId(), today().minusDays(5), today().minusDays(4), "", LocalDateTime.now(clock).minusMinutes(i));
            l.setStatus(EquipmentLoan.Status.RETURNED);
            l.setClosedAt(LocalDateTime.now(clock).minusDays(1));
            finished.add(l);
        }
        loanRepository.saveAll(finished);
        // Requested long ago but returned just now: still among the latest finished.
        long justReturned = saveLoan(id, borrower.getId(), today().minusDays(300), today().minusDays(290), EquipmentLoan.Status.RETURNED, LocalDateTime.now(clock));
        String body = mockMvc.perform(get("/api/equipment/loans").cookie(cookie(OFFICER))).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        var rows = objectMapper.readTree(body);
        assertThat(rows.size()).isEqualTo(51);
        boolean found = false;
        for (var row : rows) if (row.get("id").asLong() == oldOpen) found = true;
        assertThat(found).isTrue();
        boolean returnedShown = false;
        for (var row : rows) if (row.get("id").asLong() == justReturned) returnedShown = true;
        assertThat(returnedShown).isTrue();
    }

    private long saveLoan(Long equipmentId, Long memberId, LocalDate start, LocalDate due, EquipmentLoan.Status status, LocalDateTime closedAt) {
        EquipmentLoan l = new EquipmentLoan(equipmentId, memberId, start, due, "", LocalDateTime.now(clock).minusDays(300));
        l.setStatus(status);
        l.setClosedAt(closedAt);
        if (status == EquipmentLoan.Status.RETURNED) l.setReturnedAt(closedAt);
        return loanRepository.save(l).getId();
    }

    private ResultActions putItem(Long id, String json) throws Exception {
        return mockMvc.perform(put("/api/equipment/{id}", id).cookie(cookie(OFFICER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private int requestDirect(String who, Long equipmentId) {
        try {
            service.request(who, new BookingDto.LoanRequest(equipmentId, today(), today(), ""));
            return 200;
        } catch (ResponseStatusException e) {
            return e.getStatusCode().value();
        }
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
        return equipmentRepository.save(new Equipment("노트북", "", quantity, true, LocalDateTime.now(clock))).getId();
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
