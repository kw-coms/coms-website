package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.RoomBooking;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NotificationRepository;
import com.coms.backend.repository.RoomBlockRepository;
import com.coms.backend.repository.RoomBookingRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.AdminService;
import com.coms.backend.service.RoomBookingService;
import com.coms.backend.dto.BookingDto;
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
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Club-room bookings: who may book, the 30-minute/3-hour/14-day/3-booking limits, blocked times, cancelling, races, removal. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:booking-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/booking"
})
@AutoConfigureMockMvc
class RoomBookingIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String OFFICER = "2026000071";
    private static final String MEMBER = "2026000072";
    private static final String OTHER = "2026000073";
    private static final String ASSOCIATE = "2026000074";

    @Autowired private MockMvc mockMvc;
    @Autowired private MemberRepository memberRepository;
    @Autowired private RoomBookingRepository bookingRepository;
    @Autowired private RoomBlockRepository blockRepository;
    @Autowired private NotificationRepository notificationRepository;
    @Autowired private RoomBookingService service;
    @Autowired private AdminService adminService;
    @Autowired private JwtTokenProvider jwtTokenProvider;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final LocalDate day = LocalDate.now().plusDays(2);

    @BeforeEach
    void setUp() {
        service.ensureGate();
        clean();
        memberRepository.save(member(OFFICER, "운영진", Member.Role.OFFICER));
        memberRepository.save(member(MEMBER, "부원", Member.Role.USER));
        memberRepository.save(member(OTHER, "다른부원", Member.Role.USER));
        memberRepository.save(member(ASSOCIATE, "준회원", Member.Role.ASSOCIATE));
    }

    @AfterEach
    void clean() {
        bookingRepository.deleteAll();
        blockRepository.deleteAll();
        notificationRepository.deleteAll();
        memberRepository.deleteAll();
    }

    @Test
    void visitorsAreRefusedAndAssociatesCanLookButNotBook() throws Exception {
        mockMvc.perform(get("/api/room-bookings").param("from", day.toString())).andExpect(status().isUnauthorized());
        book(ASSOCIATE, at(10, 0), at(11, 0), "").andExpect(status().isForbidden());
        mockMvc.perform(get("/api/room-bookings").param("from", day.toString()).cookie(cookie(ASSOCIATE)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.canBook").value(false));
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/room-blocks").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isForbidden());
    }

    @Test
    void aBookingShowsOthersOnlyAnameAndPurpose() throws Exception {
        book(MEMBER, at(10, 0), at(11, 30), "스터디 준비").andExpect(status().isCreated());
        String body = mockMvc.perform(get("/api/room-bookings").param("from", day.toString()).cookie(cookie(OTHER)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        var first = objectMapper.readTree(body).get("bookings").get(0);
        assertThat(first.get("name").asText()).isEqualTo("부원");
        assertThat(first.get("purpose").asText()).isEqualTo("스터디 준비");
        assertThat(first.get("mine").asBoolean()).isFalse();
        assertThat(first.has("memberId")).isFalse();
        assertThat(first.has("studentId")).isFalse();
    }

    @Test
    void theLimitsOnLengthStepsReachAndCountHold() throws Exception {
        book(MEMBER, at(10, 15), at(11, 0), "").andExpect(status().isBadRequest());
        book(MEMBER, at(10, 0), at(10, 0), "").andExpect(status().isBadRequest());
        book(MEMBER, at(10, 0), at(13, 30), "").andExpect(status().isBadRequest());
        book(MEMBER, at(10, 0), at(13, 0), "").andExpect(status().isCreated());
        book(MEMBER, LocalDateTime.now().minusDays(1).withMinute(0).withSecond(0).withNano(0), LocalDateTime.now().minusDays(1).plusHours(1).withMinute(0).withSecond(0).withNano(0), "")
                .andExpect(status().isBadRequest());
        LocalDateTime far = LocalDate.now().plusDays(15).atTime(10, 0);
        book(MEMBER, far, far.plusHours(1), "").andExpect(status().isBadRequest());
        book(MEMBER, "x".repeat(61)).andExpect(status().isBadRequest());
        // Three upcoming at most.
        book(MEMBER, day.plusDays(1).atTime(10, 0), day.plusDays(1).atTime(11, 0), "").andExpect(status().isCreated());
        book(MEMBER, day.plusDays(2).atTime(10, 0), day.plusDays(2).atTime(11, 0), "").andExpect(status().isCreated());
        book(MEMBER, day.plusDays(3).atTime(10, 0), day.plusDays(3).atTime(11, 0), "").andExpect(status().isBadRequest());
        // Another member is not held back by it.
        book(OTHER, day.plusDays(3).atTime(10, 0), day.plusDays(3).atTime(11, 0), "").andExpect(status().isCreated());
    }

    @Test
    void overlappingBookingsAreRefusedButNeighboursAreFine() throws Exception {
        book(MEMBER, at(10, 0), at(12, 0), "").andExpect(status().isCreated());
        book(OTHER, at(11, 30), at(12, 30), "").andExpect(status().isConflict());
        book(OTHER, at(9, 0), at(10, 30), "").andExpect(status().isConflict());
        book(OTHER, at(10, 30), at(11, 0), "").andExpect(status().isConflict());
        book(OTHER, at(12, 0), at(13, 0), "").andExpect(status().isCreated());
        book(OTHER, at(9, 0), at(10, 0), "").andExpect(status().isCreated());
    }

    @Test
    void twoMembersRacingForTheSameSlotGetExactlyOne() throws Exception {
        List<Callable<Integer>> tasks = new ArrayList<>();
        for (String who : List.of(MEMBER, OTHER, OFFICER)) tasks.add(() -> bookDirect(who, at(14, 0), at(15, 0)));
        List<Integer> results = runTogether(tasks);
        assertThat(results.stream().filter(code -> code == 201)).hasSize(1);
        assertThat(results.stream().filter(code -> code == 409)).hasSize(2);
        assertThat(bookingRepository.count()).isEqualTo(1);
    }

    @Test
    void blockedTimesRefuseBookingsAndManagersMayCancelOthers() throws Exception {
        blockPost(MEMBER, at(18, 0), at(20, 0), "정기 모임").andExpect(status().isForbidden());
        blockPost(OFFICER, at(18, 0), at(20, 0), "정기 모임").andExpect(status().isCreated());
        book(MEMBER, at(19, 0), at(20, 0), "").andExpect(status().isConflict());
        book(MEMBER, at(20, 0), at(21, 0), "").andExpect(status().isCreated());
        // A block over an existing booking is refused until the booking is cancelled.
        blockPost(OFFICER, at(20, 30), at(21, 30), "").andExpect(status().isConflict());
        Long id = bookingRepository.findAll().get(0).getId();
        mockMvc.perform(delete("/api/room-bookings/{id}", id).cookie(cookie(OTHER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/room-bookings/{id}", id).cookie(cookie(OFFICER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        assertThat(bookingRepository.count()).isZero();
        assertThat(notificationRepository.findAll()).extracting(n -> n.getRecipientStudentId()).contains(MEMBER);
        blockPost(OFFICER, at(20, 30), at(21, 30), "").andExpect(status().isCreated());
    }

    @Test
    void aMemberCancelsTheirOwnBooking() throws Exception {
        book(MEMBER, at(10, 0), at(11, 0), "").andExpect(status().isCreated());
        Long id = bookingRepository.findAll().get(0).getId();
        mockMvc.perform(delete("/api/room-bookings/{id}", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        assertThat(bookingRepository.count()).isZero();
    }

    @Test
    void removingAMemberDeletesTheirBookingsAndOldOnesAreCleaned() throws Exception {
        book(MEMBER, at(10, 0), at(11, 0), "").andExpect(status().isCreated());
        book(OTHER, at(12, 0), at(13, 0), "").andExpect(status().isCreated());
        adminService.deleteByStudentId(MEMBER);
        assertThat(bookingRepository.findAll()).hasSize(1);
        Long other = memberRepository.findByStudentId(OTHER).orElseThrow().getId();
        bookingRepository.save(new RoomBooking(other, LocalDateTime.now().minusDays(200), LocalDateTime.now().minusDays(200).plusHours(1), "", LocalDateTime.now().minusDays(201)));
        assertThat(service.purgeOld()).isEqualTo(1);
        assertThat(bookingRepository.count()).isEqualTo(1);
    }

    private int bookDirect(String who, LocalDateTime start, LocalDateTime end) {
        try {
            service.book(who, new BookingDto.BookingRequest(start, end, ""));
            return 201;
        } catch (ResponseStatusException e) {
            return e.getStatusCode().value();
        }
    }

    private <T> List<T> runTogether(List<Callable<T>> tasks) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(tasks.size());
        CountDownLatch go = new CountDownLatch(1);
        List<Future<T>> futures = new ArrayList<>();
        for (Callable<T> task : tasks) futures.add(pool.submit(() -> { go.await(); return task.call(); }));
        go.countDown();
        List<T> results = new ArrayList<>();
        for (Future<T> f : futures) results.add(f.get());
        pool.shutdown();
        return results;
    }

    private LocalDateTime at(int hour, int minute) {
        return day.atTime(LocalTime.of(hour, minute));
    }

    private ResultActions book(String who, LocalDateTime start, LocalDateTime end, String purpose) throws Exception {
        return post("/api/room-bookings", who, "{\"startAt\":\"" + start + "\",\"endAt\":\"" + end + "\",\"purpose\":\"" + purpose + "\"}");
    }

    private ResultActions book(String who, String purpose) throws Exception {
        return book(who, at(16, 0), at(17, 0), purpose);
    }

    private ResultActions blockPost(String who, LocalDateTime start, LocalDateTime end, String reason) throws Exception {
        return post("/api/room-blocks", who, "{\"startAt\":\"" + start + "\",\"endAt\":\"" + end + "\",\"reason\":\"" + reason + "\"}");
    }

    private ResultActions post(String url, String who, String json) throws Exception {
        return mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(url).cookie(cookie(who)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(json));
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
