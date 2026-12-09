package com.coms.backend.controller;

import com.coms.backend.config.StudyConcurrencyDatabase;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.BannedStudent;
import com.coms.backend.domain.RoomBooking;
import com.coms.backend.domain.StudyGroup;
import com.coms.backend.domain.StudyGroupMember;
import com.coms.backend.repository.BannedStudentRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NotificationRepository;
import com.coms.backend.repository.RoomBlockRepository;
import com.coms.backend.repository.RoomBookingRepository;
import com.coms.backend.repository.StudyGroupMemberRepository;
import com.coms.backend.repository.StudyGroupRepository;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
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
        "storage.location=./build/test-uploads/booking",
        "coms.booking.expire-cron=-"
})
@AutoConfigureMockMvc
class RoomBookingIntegrationTest extends StudyConcurrencyDatabase {
    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        StudyConcurrencyDatabase.configure(registry, "booking_room");
    }

    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String OFFICER = "2026000071";
    private static final String MEMBER = "2026000072";
    private static final String OTHER = "2026000073";
    private static final String ASSOCIATE = "2026000074";
    private static final String VICE = "2026000075";
    private static final String LEADER = "2026000076";
    private static final String PEER = "2026000077";
    private static final String STRANGER = "2026000078";

    @Autowired private BannedStudentRepository bannedRepository;
    @Autowired private StudyGroupRepository groupRepository;
    @Autowired private StudyGroupMemberRepository groupMemberRepository;
    @Autowired private Clock clock;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private MockMvc mockMvc;
    @Autowired private MemberRepository memberRepository;
    @Autowired private RoomBookingRepository bookingRepository;
    @Autowired private RoomBlockRepository blockRepository;
    @Autowired private NotificationRepository notificationRepository;
    @Autowired private RoomBookingService service;
    @Autowired private AdminService adminService;
    @Autowired private JwtTokenProvider jwtTokenProvider;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private LocalDate day;

    @BeforeEach
    void setUp() {
        day = LocalDate.now(clock).plusDays(2);
        clean();
        memberRepository.save(member(OFFICER, "운영진", Member.Role.OFFICER));
        memberRepository.save(member(MEMBER, "부원", Member.Role.USER));
        memberRepository.save(member(OTHER, "다른부원", Member.Role.USER));
        memberRepository.save(member(ASSOCIATE, "준회원", Member.Role.ASSOCIATE));
        memberRepository.save(member(VICE, "부회장", Member.Role.VICE_PRESIDENT));
        memberRepository.save(member(LEADER, "리더", Member.Role.USER));
        memberRepository.save(member(PEER, "팀원", Member.Role.USER));
        memberRepository.save(member(STRANGER, "외부인", Member.Role.USER));
    }

    @AfterEach
    void clean() {
        bookingRepository.deleteAll();
        blockRepository.deleteAll();
        notificationRepository.deleteAll();
        bannedRepository.deleteAll();
        groupMemberRepository.deleteAll();
        groupRepository.deleteAll();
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
        assertThat(first.get("requestedAt").isNull()).isTrue();
        assertThat(schedule(MEMBER, day.toString(), 1).get("bookings").get(0).get("requestedAt").isNull()).isFalse();
        assertThat(schedule(OFFICER, day.toString(), 1).get("bookings").get(0).get("requestedAt").isNull()).isFalse();
        assertThat(first.has("memberId")).isFalse();
        assertThat(first.has("studentId")).isFalse();
    }

    @Test
    void theLimitsOnLengthStepsReachAndCountHold() throws Exception {
        book(MEMBER, at(10, 15), at(11, 0), "").andExpect(status().isBadRequest());
        book(MEMBER, at(10, 0), at(10, 0), "").andExpect(status().isBadRequest());
        book(MEMBER, at(10, 0), at(13, 30), "").andExpect(status().isBadRequest());
        book(MEMBER, at(10, 0), at(13, 0), "").andExpect(status().isCreated());
        book(MEMBER, LocalDate.now(clock).minusDays(1).atTime(10, 0), LocalDate.now(clock).minusDays(1).atTime(11, 0), "")
                .andExpect(status().isBadRequest());
        LocalDateTime far = LocalDate.now(clock).plusDays(15).atTime(10, 0);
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
        assertThat(holding()).isZero();
        assertThat(notificationRepository.findAll()).extracting(n -> n.getRecipientStudentId()).contains(MEMBER);
        blockPost(OFFICER, at(20, 30), at(21, 30), "").andExpect(status().isCreated());
    }

    @Test
    void aMemberCancelsTheirOwnBooking() throws Exception {
        book(MEMBER, at(10, 0), at(11, 0), "").andExpect(status().isCreated());
        Long id = bookingRepository.findAll().get(0).getId();
        mockMvc.perform(delete("/api/room-bookings/{id}", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        assertThat(holding()).isZero();
        assertThat(bookingRepository.findById(id).orElseThrow().getStatus()).isEqualTo(RoomBooking.Status.CANCELLED);
    }

    @Test
    void removingAMemberDeletesTheirBookingsAndOldOnesAreCleaned() throws Exception {
        book(MEMBER, at(10, 0), at(11, 0), "").andExpect(status().isCreated());
        book(OTHER, at(12, 0), at(13, 0), "").andExpect(status().isCreated());
        adminService.deleteByStudentId(MEMBER);
        assertThat(bookingRepository.findAll()).hasSize(1);
        Long other = memberRepository.findByStudentId(OTHER).orElseThrow().getId();
        bookingRepository.save(new RoomBooking(other, LocalDateTime.now(clock).minusDays(200), LocalDateTime.now(clock).minusDays(200).plusHours(1), "", LocalDateTime.now(clock).minusDays(201)));
        assertThat(service.purgeOld()).isEqualTo(1);
        assertThat(bookingRepository.count()).isEqualTo(1);
    }

    @Test
    void theMigrationSeedsTheGateRowBeforeAnyServiceCodeRuns() {
        // The test schema is built by Hibernate on H2 and by Flyway on PostgreSQL; the row must exist either way.
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM room_booking_gate", Integer.class)).isEqualTo(1);
    }

    @Test
    void bookingsAndBlocksStayInsideOperatingHoursOnOneDay() throws Exception {
        book(MEMBER, at(8, 30), at(9, 30), "").andExpect(status().isBadRequest());
        book(MEMBER, at(21, 30), at(22, 30), "").andExpect(status().isBadRequest());
        book(MEMBER, at(21, 30), day.plusDays(1).atTime(0, 30), "").andExpect(status().isBadRequest());
        book(MEMBER, at(21, 30), at(22, 0), "").andExpect(status().isCreated());
        book(OTHER, at(9, 0), at(12, 0), "").andExpect(status().isCreated());
        blockPost(OFFICER, at(8, 0), at(10, 0), "").andExpect(status().isBadRequest());
        blockPost(OFFICER, at(21, 0), at(22, 30), "").andExpect(status().isBadRequest());
        blockPost(OFFICER, at(21, 0), day.plusDays(1).atTime(9, 0), "").andExpect(status().isBadRequest());
        blockPost(OFFICER, at(12, 0), at(15, 30), "").andExpect(status().isBadRequest());
        blockPost(OFFICER, at(12, 0), at(15, 0), "").andExpect(status().isCreated());
    }

    @Test
    void officersAndAboveManageTheRoomAndOtherRolesCannot() throws Exception {
        blockPost(MEMBER, at(18, 0), at(19, 0), "").andExpect(status().isForbidden());
        blockPost(ASSOCIATE, at(18, 0), at(19, 0), "").andExpect(status().isForbidden());
        blockPost(VICE, at(18, 0), at(19, 0), "").andExpect(status().isCreated());
        book(MEMBER, at(10, 0), at(11, 0), "").andExpect(status().isCreated());
        Long id = bookingRepository.findAll().get(0).getId();
        mockMvc.perform(delete("/api/room-bookings/{id}", id).cookie(cookie(VICE)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
    }

    @Test
    void pastBookingsShowNamesOnlyToTheOwnerAndManagersAndAssociatesNeverSeeNames() throws Exception {
        LocalDate past = LocalDate.now(clock).minusDays(2);
        Long owner = memberRepository.findByStudentId(MEMBER).orElseThrow().getId();
        RoomBooking happened = new RoomBooking(owner, past.atTime(10, 0), past.atTime(11, 0), "지난 스터디", LocalDateTime.now(clock).minusDays(5));
        happened.approve(officerId(), LocalDateTime.now(clock).minusDays(4));
        bookingRepository.save(happened);
        book(MEMBER, at(10, 0), at(11, 0), "다음 스터디").andExpect(status().isCreated());
        String from = past.toString();
        var asOther = schedule(OTHER, from, 7);
        assertThat(asOther.get("bookings").get(0).get("name").isNull()).isTrue();
        assertThat(asOther.get("bookings").get(0).get("purpose").asText()).isEmpty();
        assertThat(asOther.get("bookings").get(1).get("name").asText()).isEqualTo("부원");
        assertThat(asOther.get("bookings").get(1).get("purpose").asText()).isEqualTo("다음 스터디");
        assertThat(schedule(MEMBER, from, 7).get("bookings").get(0).get("name").asText()).isEqualTo("부원");
        assertThat(schedule(OFFICER, from, 7).get("bookings").get(0).get("purpose").asText()).isEqualTo("지난 스터디");
        var asAssociate = schedule(ASSOCIATE, from, 7);
        assertThat(asAssociate.get("bookings").size()).isEqualTo(2);
        for (var b : asAssociate.get("bookings")) {
            assertThat(b.get("name").isNull()).isTrue();
            assertThat(b.get("purpose").asText()).isEmpty();
        }
    }

    @Test
    void theViewRangeIsBoundedForMembersAndEverythingOutOfRangeIs400() throws Exception {
        LocalDate today = LocalDate.now(clock);
        mockMvc.perform(get("/api/room-bookings").param("from", today.minusDays(7).toString()).cookie(cookie(MEMBER))).andExpect(status().isOk());
        mockMvc.perform(get("/api/room-bookings").param("from", today.minusDays(8).toString()).cookie(cookie(MEMBER))).andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/room-bookings").param("from", today.minusDays(60).toString()).cookie(cookie(OFFICER))).andExpect(status().isOk());
        mockMvc.perform(get("/api/room-bookings").param("from", "9999-12-31").cookie(cookie(OFFICER))).andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/room-bookings").param("from", "0001-01-01").cookie(cookie(OFFICER))).andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/room-bookings").param("from", today.toString()).param("days", "0").cookie(cookie(MEMBER))).andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/room-bookings").param("from", today.toString()).param("days", "2147483647").cookie(cookie(MEMBER))).andExpect(status().isBadRequest());
    }

    @Test
    void aMemberCannotCancelABookingThatHasStartedButAnOfficerCan() throws Exception {
        Long owner = memberRepository.findByStudentId(MEMBER).orElseThrow().getId();
        LocalDateTime now = LocalDateTime.now(clock);
        Long started = bookingRepository.save(new RoomBooking(owner, now.minusMinutes(30), now.plusMinutes(30), "", now.minusHours(2))).getId();
        mockMvc.perform(delete("/api/room-bookings/{id}", started).cookie(cookie(MEMBER)).header("Origin", ORIGIN)).andExpect(status().isConflict());
        assertThat(bookingRepository.findById(started)).isPresent();
        mockMvc.perform(delete("/api/room-bookings/{id}", started).cookie(cookie(OFFICER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        assertThat(bookingRepository.findById(started).orElseThrow().getStatus()).isEqualTo(RoomBooking.Status.CANCELLED);
    }

    @Test
    void fourBookingsAtOnceFromOneMemberKeepTheCapOfThree() throws Exception {
        List<Callable<Integer>> tasks = new ArrayList<>();
        for (int i = 1; i <= 4; i++) {
            LocalDateTime start = day.plusDays(i).atTime(10, 0);
            tasks.add(() -> bookDirect(MEMBER, start, start.plusHours(1)));
        }
        List<Integer> results = runTogether(tasks);
        assertThat(results.stream().filter(code -> code == 201)).hasSize(3);
        assertThat(results.stream().filter(code -> code == 400)).hasSize(1);
        assertThat(bookingRepository.count()).isEqualTo(3);
    }

    @Test
    void aBlockAndABookingForTheSameTimeLetExactlyOneThrough() throws Exception {
        List<Integer> results = runTogether(List.of(() -> bookDirect(MEMBER, at(14, 0), at(15, 0)), () -> {
            try {
                service.block(OFFICER, new BookingDto.BlockRequest(at(14, 0), at(15, 0), "행사"));
                return 201;
            } catch (ResponseStatusException e) {
                return e.getStatusCode().value();
            }
        }));
        assertThat(results).containsExactlyInAnyOrder(201, 409);
        assertThat(bookingRepository.count() + blockRepository.count()).isEqualTo(1);
    }

    @Test
    void aNewRequestIsPendingHoldsItsSlotAndTellsTheOfficers() throws Exception {
        book(MEMBER, at(10, 0), at(11, 0), "스터디").andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("REQUESTED"));
        assertThat(bookingRepository.findAll().get(0).getStatus()).isEqualTo(RoomBooking.Status.REQUESTED);
        assertThat(jdbc.queryForObject("SELECT status FROM room_bookings", String.class)).isEqualTo("REQUESTED");
        book(OTHER, at(10, 30), at(11, 30), "").andExpect(status().isConflict());
        assertThat(notificationRepository.findAll()).extracting(n -> n.getRecipientStudentId()).contains(OFFICER, VICE).doesNotContain(MEMBER);
        var shown = schedule(OTHER, day.toString(), 1).get("bookings");
        assertThat(shown.get(0).get("status").asText()).isEqualTo("REQUESTED");
    }

    @Test
    void anOfficerApprovesTheOldestFirstAndTheMemberIsToldAndOnlyOfficersMayDecide() throws Exception {
        book(MEMBER, at(12, 0), at(13, 0), "나중").andExpect(status().isCreated());
        book(OTHER, at(10, 0), at(11, 0), "먼저 요청").andExpect(status().isCreated());
        var queue = pendingQueue(OFFICER);
        assertThat(queue.size()).isEqualTo(2);
        assertThat(queue.get(0).get("purpose").asText()).isEqualTo("나중");
        assertThat(queue.get(0).get("name").asText()).isEqualTo("부원");
        mockMvc.perform(get("/api/room-bookings/pending").cookie(cookie(MEMBER))).andExpect(status().isForbidden());
        Long id = queue.get(0).get("id").asLong();
        post("/api/room-bookings/" + id + "/approve", MEMBER, "{}").andExpect(status().isForbidden());
        post("/api/room-bookings/" + id + "/approve", OFFICER, "{}").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("APPROVED"));
        post("/api/room-bookings/" + id + "/approve", OFFICER, "{}").andExpect(status().isConflict());
        assertThat(pendingQueue(OFFICER).size()).isEqualTo(1);
        assertThat(notificationRepository.findAll()).anyMatch(n -> n.getRecipientStudentId().equals(MEMBER) && n.getMessage().contains("승인"));
        // An approved booking still holds the slot and the owner may cancel it.
        book(OTHER, at(12, 30), at(13, 30), "").andExpect(status().isConflict());
        mockMvc.perform(delete("/api/room-bookings/{id}", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
    }

    @Test
    void aRejectionKeepsTheReasonFreesTheSlotAndShowsOnlyToTheOwner() throws Exception {
        book(MEMBER, at(10, 0), at(11, 0), "").andExpect(status().isCreated());
        Long id = bookingRepository.findAll().get(0).getId();
        post("/api/room-bookings/" + id + "/reject", OFFICER, "{\"reason\":\"행사 준비\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REJECTED")).andExpect(jsonPath("$.rejectReason").value("행사 준비"));
        assertThat(notificationRepository.findAll()).anyMatch(n -> n.getRecipientStudentId().equals(MEMBER) && n.getMessage().contains("행사 준비"));
        post("/api/room-bookings/" + id + "/reject", OFFICER, "{}").andExpect(status().isConflict());
        post("/api/room-bookings/" + id + "/reject", OFFICER, "{\"reason\":\"" + "x".repeat(201) + "\"}").andExpect(status().isBadRequest());
        var own = schedule(MEMBER, day.toString(), 1).get("bookings");
        assertThat(own.size()).isEqualTo(1);
        assertThat(own.get(0).get("status").asText()).isEqualTo("REJECTED");
        assertThat(schedule(OTHER, day.toString(), 1).get("bookings").size()).isZero();
        book(OTHER, at(10, 0), at(11, 0), "").andExpect(status().isCreated());
        // Rejected requests no longer count toward the member's cap.
        for (int i = 1; i <= 3; i++) book(MEMBER, day.plusDays(i).atTime(10, 0), day.plusDays(i).atTime(11, 0), "").andExpect(status().isCreated());
    }

    @Test
    void undecidedRequestsExpireOnceTheirStartPassesAndFreeTheSlot() throws Exception {
        Long owner = memberRepository.findByStudentId(MEMBER).orElseThrow().getId();
        LocalDateTime now = LocalDateTime.now(clock);
        Long stale = bookingRepository.save(new RoomBooking(owner, now.minusMinutes(30), now.plusMinutes(30), "", now.minusHours(2))).getId();
        Long upcoming = bookingRepository.save(new RoomBooking(owner, now.plusHours(2), now.plusHours(3), "", now.minusHours(1))).getId();
        post("/api/room-bookings/" + stale + "/approve", OFFICER, "{}").andExpect(status().isConflict());
        assertThat(service.expirePending()).isEqualTo(1);
        assertThat(bookingRepository.findById(stale).orElseThrow().getStatus()).isEqualTo(RoomBooking.Status.EXPIRED);
        assertThat(bookingRepository.findById(upcoming).orElseThrow().getStatus()).isEqualTo(RoomBooking.Status.REQUESTED);
        assertThat(notificationRepository.findAll()).anyMatch(n -> n.getRecipientStudentId().equals(MEMBER) && n.getMessage().contains("만료"));
        assertThat(service.expirePending()).isZero();
    }

    @Test
    void decisionsOnRowsThatAreNotUndecidedOrAlreadyStartedAreConflictsAndPlainMembersCannotDecide() throws Exception {
        Long owner = memberRepository.findByStudentId(MEMBER).orElseThrow().getId();
        LocalDateTime now = LocalDateTime.now(clock);
        RoomBooking cancelled = new RoomBooking(owner, now.plusHours(5), now.plusHours(6), "", now);
        cancelled.cancel();
        RoomBooking expired = new RoomBooking(owner, now.minusHours(2), now.minusHours(1), "", now.minusHours(3));
        expired.expire();
        Long cancelledId = bookingRepository.save(cancelled).getId();
        Long expiredId = bookingRepository.save(expired).getId();
        Long startedId = bookingRepository.save(new RoomBooking(owner, now.minusMinutes(10), now.plusMinutes(50), "", now.minusHours(1))).getId();
        for (Long id : List.of(cancelledId, expiredId, startedId)) {
            post("/api/room-bookings/" + id + "/approve", OFFICER, "{}").andExpect(status().isConflict());
            post("/api/room-bookings/" + id + "/reject", OFFICER, "{}").andExpect(status().isConflict());
        }
        post("/api/room-bookings/" + startedId + "/reject", MEMBER, "{}").andExpect(status().isForbidden());
        post("/api/room-bookings/" + startedId + "/approve", MEMBER, "{}").andExpect(status().isForbidden());
        post("/api/room-bookings/" + startedId + "/reject", ASSOCIATE, "{}").andExpect(status().isForbidden());
    }

    @Test
    void anotherMemberCannotCancelARejectedOrCancelledRowOfSomeoneElse() throws Exception {
        Long owner = memberRepository.findByStudentId(MEMBER).orElseThrow().getId();
        LocalDateTime now = LocalDateTime.now(clock);
        RoomBooking rejected = new RoomBooking(owner, now.plusHours(5), now.plusHours(6), "", now);
        rejected.reject(officerId(), now, "사유");
        RoomBooking cancelled = new RoomBooking(owner, now.plusHours(7), now.plusHours(8), "", now);
        cancelled.cancel();
        for (RoomBooking b : List.of(rejected, cancelled)) {
            Long id = bookingRepository.save(b).getId();
            mockMvc.perform(delete("/api/room-bookings/{id}", id).cookie(cookie(OTHER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
            // The owner learns it is already over; the row is untouched.
            mockMvc.perform(delete("/api/room-bookings/{id}", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN)).andExpect(status().isConflict());
        }
    }

    @Test
    void anOfficerCancellingAPendingRequestTellsTheMemberAndTheRequesterIsNotNotifiedAsAManager() throws Exception {
        book(OFFICER, at(9, 0), at(10, 0), "").andExpect(status().isCreated());
        // The officer who asked is not told about their own request; the other manager is.
        assertThat(notificationRepository.findAll()).extracting(n -> n.getRecipientStudentId()).contains(VICE).doesNotContain(OFFICER);
        notificationRepository.deleteAll();
        book(MEMBER, at(12, 0), at(13, 0), "").andExpect(status().isCreated());
        notificationRepository.deleteAll();
        Long id = bookingRepository.findAll().stream().filter(b -> b.getPurpose().isEmpty() && b.getStartAt().getHour() == 12).findFirst().orElseThrow().getId();
        mockMvc.perform(delete("/api/room-bookings/{id}", id).cookie(cookie(OFFICER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        assertThat(notificationRepository.findAll()).extracting(n -> n.getRecipientStudentId()).containsExactly(MEMBER);
    }

    @Test
    void pendingRequestsCountTowardTheCapButAStaleOneHoldsNeitherSlotNorCount() throws Exception {
        Long owner = memberRepository.findByStudentId(MEMBER).orElseThrow().getId();
        LocalDateTime now = LocalDateTime.now(clock);
        bookingRepository.save(new RoomBooking(owner, now.minusMinutes(20), now.plusMinutes(40), "", now.minusHours(1)));
        for (int i = 1; i <= 3; i++) book(MEMBER, day.plusDays(i).atTime(10, 0), day.plusDays(i).atTime(11, 0), "").andExpect(status().isCreated());
        book(MEMBER, day.plusDays(4).atTime(10, 0), day.plusDays(4).atTime(11, 0), "").andExpect(status().isBadRequest());
        // The undecided request that already started holds no slot for anyone else, while an approved one does.
        LocalDateTime from = now.minusMinutes(20);
        assertThat(bookingRepository.findOverlapping(from, from.plusMinutes(10), now)).isEmpty();
        RoomBooking approved = new RoomBooking(owner, now.minusMinutes(20), now.plusMinutes(40), "", now.minusHours(1));
        approved.approve(officerId(), now.minusMinutes(30));
        bookingRepository.save(approved);
        assertThat(bookingRepository.findOverlapping(from, from.plusMinutes(10), now)).hasSize(1);
    }

    @Test
    void approvingAndCancellingTogetherEndInOneConsistentState() throws Exception {
        book(MEMBER, at(10, 0), at(11, 0), "").andExpect(status().isCreated());
        Long id = bookingRepository.findAll().get(0).getId();
        List<Integer> results = runTogether(List.of(() -> {
            try {
                service.approve(OFFICER, id);
                return 200;
            } catch (ResponseStatusException e) {
                return e.getStatusCode().value();
            }
        }, () -> {
            try {
                service.cancel(MEMBER, id, false);
                return 204;
            } catch (ResponseStatusException e) {
                return e.getStatusCode().value();
            }
        }));
        // Cancelling always wins in the end: either it came first (approve then conflicts) or it undid the approval.
        assertThat(results.get(1)).isEqualTo(204);
        assertThat(results.get(0)).isIn(200, 409);
        assertThat(bookingRepository.findById(id).orElseThrow().getStatus()).isEqualTo(RoomBooking.Status.CANCELLED);
    }

    @Test
    void approvingAndExpiringTogetherAndExpiringTwiceNeverDoubleProcessARequest() throws Exception {
        Long owner = memberRepository.findByStudentId(MEMBER).orElseThrow().getId();
        LocalDateTime now = LocalDateTime.now(clock);
        Long stale = bookingRepository.save(new RoomBooking(owner, now.minusMinutes(10), now.plusMinutes(50), "", now.minusHours(1))).getId();
        List<Integer> results = runTogether(List.of(() -> {
            try {
                service.approve(OFFICER, stale);
                return 200;
            } catch (ResponseStatusException e) {
                return e.getStatusCode().value();
            }
        }, () -> service.expirePending(), () -> service.expirePending()));
        assertThat(results.get(0)).isEqualTo(409);
        assertThat(results.get(1) + results.get(2)).isEqualTo(1);
        assertThat(bookingRepository.findById(stale).orElseThrow().getStatus()).isEqualTo(RoomBooking.Status.EXPIRED);
        assertThat(notificationRepository.findAll().stream().filter(n -> n.getRecipientStudentId().equals(MEMBER) && n.getMessage().contains("만료")).count()).isEqualTo(1);
    }

    @Test
    void twoOverlappingRequestsAtOnceLeaveExactlyOneHoldingTheSlot() throws Exception {
        List<Integer> results = runTogether(List.of(() -> bookDirect(MEMBER, at(10, 0), at(11, 0)), () -> bookDirect(OTHER, at(10, 30), at(11, 30))));
        assertThat(results).containsExactlyInAnyOrder(201, 409);
        assertThat(holding()).isEqualTo(1);
    }

    @Test
    void aMemberMayCreateOnlyTenRequestsInADayWhateverBecameOfThem() throws Exception {
        Long owner = memberRepository.findByStudentId(MEMBER).orElseThrow().getId();
        LocalDateTime now = LocalDateTime.now(clock);
        for (int i = 0; i < 10; i++) {
            RoomBooking b = new RoomBooking(owner, now.plusDays(3), now.plusDays(3).plusHours(1), "", now.minusHours(2));
            b.cancel();
            bookingRepository.save(b);
        }
        book(MEMBER, at(10, 0), at(11, 0), "").andExpect(status().isTooManyRequests());
        // Another member is unaffected.
        book(OTHER, at(10, 0), at(11, 0), "").andExpect(status().isCreated());
    }

    @Test
    void aLapsedPendingRequestReadsAsExpiredToItsOwner() throws Exception {
        Long owner = memberRepository.findByStudentId(MEMBER).orElseThrow().getId();
        LocalDateTime now = LocalDateTime.now(clock);
        bookingRepository.save(new RoomBooking(owner, now.minusMinutes(20), now.plusMinutes(40), "", now.minusHours(1)));
        var mine = schedule(MEMBER, now.toLocalDate().toString(), 2).get("bookings");
        assertThat(mine.size()).isEqualTo(1);
        assertThat(mine.get(0).get("status").asText()).isEqualTo("EXPIRED");
        assertThat(schedule(OTHER, now.toLocalDate().toString(), 2).get("bookings").size()).isZero();
    }

    private Long group(String name, StudyGroup.Kind kind) {
        return group(name, kind, StudyGroup.Status.ACTIVE, false);
    }

    private Long group(String name, StudyGroup.Kind kind, StudyGroup.Status status, boolean hidden) {
        StudyGroup g = new StudyGroup();
        g.setName(name);
        g.setKind(kind);
        g.setTerm("2026-2");
        g.setStatus(status);
        g.setHidden(hidden);
        g.setCreatedBy(LEADER);
        g.setLeaderStudentId(LEADER);
        Long id = groupRepository.save(g).getId();
        for (String who : List.of(LEADER, PEER)) {
            StudyGroupMember row = new StudyGroupMember();
            row.setGroupId(id);
            row.setStudentId(who);
            row.setStatus(StudyGroupMember.Status.APPROVED);
            row.setRole(who.equals(LEADER) ? StudyGroupMember.Role.LEADER : StudyGroupMember.Role.MEMBER);
            row.setJoinedAt(LocalDateTime.now(clock));
            groupMemberRepository.save(row);
        }
        return id;
    }

    private ResultActions bookFor(String who, Long groupId, LocalDateTime start, LocalDateTime end) throws Exception {
        return post("/api/room-bookings", who, "{\"startAt\":\"" + start + "\",\"endAt\":\"" + end + "\",\"purpose\":\"정기 모임\",\"groupId\":" + groupId + "}");
    }

    /** Books for the group and returns the new booking's id from the response. */
    private Long bookedFor(String who, Long groupId, LocalDateTime start, LocalDateTime end) throws Exception {
        String body = bookFor(who, groupId, start, end).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return objectMapper.readTree(body).get("id").asLong();
    }

    private com.fasterxml.jackson.databind.JsonNode groupList(String who, Long groupId) throws Exception {
        String body = mockMvc.perform(get("/api/study-groups/{id}/room-bookings", groupId).cookie(cookie(who))).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return objectMapper.readTree(body);
    }

    private long notesFor(String who) {
        return notificationRepository.findAll().stream().filter(n -> n.getRecipientStudentId().equals(who)).count();
    }

    @Test
    void onlyTheGroupsLeaderBooksForTheGroupAndOthersAreRefused() throws Exception {
        Long id = group("알고리즘 소모임", StudyGroup.Kind.CLUB);
        bookFor(PEER, id, at(10, 0), at(11, 0)).andExpect(status().isForbidden());
        bookFor(STRANGER, id, at(10, 0), at(11, 0)).andExpect(status().isNotFound());
        bookFor(OFFICER, id, at(10, 0), at(11, 0)).andExpect(status().isNotFound());
        assertThat(bookingRepository.count()).isZero();
        Long bookingId = bookedFor(LEADER, id, at(10, 0), at(11, 0));
        assertThat(bookingRepository.findById(bookingId).orElseThrow().getStudyGroupId()).isEqualTo(id);
        // The same rules apply as for any booking.
        bookFor(LEADER, id, at(10, 30), at(11, 30)).andExpect(status().isConflict());
    }

    @Test
    void endedAndProposedGroupsCannotBookAndAReplacedLeaderIsRefused() throws Exception {
        Long ended = group("끝난 모임", StudyGroup.Kind.CLUB, StudyGroup.Status.ENDED, false);
        Long proposed = group("제안 모임", StudyGroup.Kind.STUDY, StudyGroup.Status.PROPOSED, false);
        bookFor(LEADER, ended, at(10, 0), at(11, 0)).andExpect(status().isConflict());
        bookFor(LEADER, proposed, at(10, 0), at(11, 0)).andExpect(status().isConflict());
        assertThat(bookingRepository.count()).isZero();
        mockMvc.perform(get("/api/room-bookings/groups").cookie(cookie(LEADER))).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
        // The leader is replaced: the former leader may no longer book for the group.
        Long active = group("알고리즘 소모임", StudyGroup.Kind.CLUB);
        StudyGroup row = groupRepository.findById(active).orElseThrow();
        row.setLeaderStudentId(PEER);
        groupRepository.save(row);
        bookFor(LEADER, active, at(10, 0), at(11, 0)).andExpect(status().isForbidden());
        bookedFor(PEER, active, at(10, 0), at(11, 0));
    }

    @Test
    void approvingAGroupBookingTellsTheOtherMembersOnceAndNobodyOutside() throws Exception {
        Long id = group("알고리즘 소모임", StudyGroup.Kind.CLUB);
        Long bookingId = bookedFor(LEADER, id, at(10, 0), at(11, 0));
        notificationRepository.deleteAll();
        post("/api/room-bookings/" + bookingId + "/approve", OFFICER, "{}").andExpect(status().isOk());
        var peerNotes = notificationRepository.findAll().stream().filter(n -> n.getRecipientStudentId().equals(PEER)).toList();
        assertThat(peerNotes).hasSize(1);
        assertThat(peerNotes.get(0).getMessage()).contains("403호 예약이 확정됐어요").contains("알고리즘 소모임");
        assertThat(peerNotes.get(0).getAcceptUrl()).isEqualTo("/groups/" + id);
        assertThat(notificationRepository.findAll()).extracting(n -> n.getRecipientStudentId()).doesNotContain(STRANGER, OTHER, OFFICER);
        // The leader hears only the owner's own note.
        assertThat(notesFor(LEADER)).isEqualTo(1);
    }

    @Test
    void anEndedGroupGetsNoNoticeWhenItsBookingIsApproved() throws Exception {
        Long id = group("알고리즘 소모임", StudyGroup.Kind.CLUB);
        Long bookingId = bookedFor(LEADER, id, at(10, 0), at(11, 0));
        StudyGroup row = groupRepository.findById(id).orElseThrow();
        row.setStatus(StudyGroup.Status.ENDED);
        groupRepository.save(row);
        notificationRepository.deleteAll();
        post("/api/room-bookings/" + bookingId + "/approve", OFFICER, "{}").andExpect(status().isOk());
        assertThat(notesFor(PEER)).isZero();
        assertThat(notesFor(LEADER)).isEqualTo(1);
    }

    @Test
    void aBannedPeerAndAPeerWhoLeftBeforeApprovalGetNoGroupNotice() throws Exception {
        Long id = group("알고리즘 소모임", StudyGroup.Kind.CLUB);
        StudyGroupMember third = new StudyGroupMember();
        third.setGroupId(id);
        third.setStudentId(OTHER);
        third.setStatus(StudyGroupMember.Status.APPROVED);
        third.setRole(StudyGroupMember.Role.MEMBER);
        third.setJoinedAt(LocalDateTime.now(clock));
        groupMemberRepository.save(third);
        Long bookingId = bookedFor(LEADER, id, at(10, 0), at(11, 0));
        bannedRepository.save(new BannedStudent(PEER, null));
        StudyGroupMember left = groupMemberRepository.findByGroupIdAndStudentId(id, OTHER).orElseThrow();
        left.setStatus(StudyGroupMember.Status.REMOVED);
        groupMemberRepository.save(left);
        notificationRepository.deleteAll();
        post("/api/room-bookings/" + bookingId + "/approve", OFFICER, "{}").andExpect(status().isOk());
        assertThat(notesFor(PEER)).isZero();
        assertThat(notesFor(OTHER)).isZero();
        assertThat(notesFor(LEADER)).isEqualTo(1);
    }

    @Test
    void cancellingAnApprovedGroupBookingTellsTheMembersButRejectingCancellingARequestAndExpiryDoNot() throws Exception {
        Long id = group("스터디 A", StudyGroup.Kind.STUDY);
        Long first = bookedFor(LEADER, id, at(10, 0), at(11, 0));
        Long second = bookedFor(LEADER, id, at(12, 0), at(13, 0));
        Long third = bookedFor(LEADER, id, at(15, 0), at(16, 0));
        notificationRepository.deleteAll();
        // Rejection: the booker hears it, the other members do not.
        post("/api/room-bookings/" + second + "/reject", OFFICER, "{\"reason\":\"행사\"}").andExpect(status().isOk());
        assertThat(notesFor(LEADER)).isEqualTo(1);
        assertThat(notesFor(PEER)).isZero();
        // Cancelling a request nobody approved: nothing for the others.
        notificationRepository.deleteAll();
        mockMvc.perform(delete("/api/room-bookings/{id}", third).cookie(cookie(LEADER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        assertThat(notesFor(PEER)).isZero();
        // An expired request: the booker only.
        Long owner = memberRepository.findByStudentId(LEADER).orElseThrow().getId();
        LocalDateTime now = LocalDateTime.now(clock);
        RoomBooking stale = new RoomBooking(owner, now.minusMinutes(30), now.plusMinutes(30), "", now.minusHours(2));
        stale.setStudyGroupId(id);
        bookingRepository.save(stale);
        notificationRepository.deleteAll();
        assertThat(service.expirePending()).isEqualTo(1);
        assertThat(notesFor(LEADER)).isEqualTo(1);
        assertThat(notesFor(PEER)).isZero();
        // Approved, then cancelled: the others are told.
        post("/api/room-bookings/" + first + "/approve", OFFICER, "{}").andExpect(status().isOk());
        notificationRepository.deleteAll();
        mockMvc.perform(delete("/api/room-bookings/{id}", first).cookie(cookie(LEADER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        var peerNotes = notificationRepository.findAll().stream().filter(n -> n.getRecipientStudentId().equals(PEER)).toList();
        assertThat(peerNotes).hasSize(1);
        assertThat(peerNotes.get(0).getMessage()).contains("취소");
        assertThat(peerNotes.get(0).getAcceptUrl()).isEqualTo("/study/groups/" + id);
        assertThat(notificationRepository.findAll()).extracting(n -> n.getRecipientStudentId()).doesNotContain(STRANGER, OTHER);
    }

    @Test
    void theLedGroupsListHoldsOnlyTheGroupsTheMemberLeads() throws Exception {
        Long id = group("알고리즘 소모임", StudyGroup.Kind.CLUB);
        var led = objectMapper.readTree(mockMvc.perform(get("/api/room-bookings/groups").cookie(cookie(LEADER))).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(led.size()).isEqualTo(1);
        assertThat(led.get(0).get("id").asLong()).isEqualTo(id);
        assertThat(led.get(0).get("kind").asText()).isEqualTo("CLUB");
        for (String who : List.of(PEER, STRANGER, OFFICER)) {
            mockMvc.perform(get("/api/room-bookings/groups").cookie(cookie(who))).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
        }
    }

    @Test
    void theGroupListIsForTheGroupsMembersOnly() throws Exception {
        Long id = group("알고리즘 소모임", StudyGroup.Kind.CLUB);
        Long approved = bookedFor(LEADER, id, at(10, 0), at(11, 0));
        Long rejected = bookedFor(LEADER, id, at(12, 0), at(13, 0));
        post("/api/room-bookings/" + approved + "/approve", OFFICER, "{}").andExpect(status().isOk());
        post("/api/room-bookings/" + rejected + "/reject", OFFICER, "{}").andExpect(status().isOk());
        bookedFor(LEADER, id, at(15, 0), at(16, 0));
        var asPeer = groupList(PEER, id);
        assertThat(asPeer.size()).isEqualTo(2);
        assertThat(asPeer.get(0).get("status").asText()).isEqualTo("APPROVED");
        assertThat(asPeer.get(1).get("status").asText()).isEqualTo("REQUESTED");
        assertThat(groupList(LEADER, id).size()).isEqualTo(2);
        for (String denied : List.of(STRANGER, OFFICER, VICE, ASSOCIATE)) {
            mockMvc.perform(get("/api/study-groups/{id}/room-bookings", id).cookie(cookie(denied))).andExpect(status().isNotFound());
        }
        mockMvc.perform(get("/api/study-groups/{id}/room-bookings", id)).andExpect(status().isUnauthorized());
    }

    @Test
    void theGroupNameShowsToManagersTheBookerAndMembersAndToOthersOnlyWhenTheGroupIsPublic() throws Exception {
        Long open = group("알고리즘 소모임", StudyGroup.Kind.CLUB);
        Long secret = group("비밀 모임", StudyGroup.Kind.CLUB, StudyGroup.Status.ACTIVE, true);
        bookedFor(LEADER, open, at(10, 0), at(11, 0));
        bookedFor(LEADER, secret, at(12, 0), at(13, 0));
        var asStranger = schedule(STRANGER, day.toString(), 1).get("bookings");
        assertThat(asStranger.get(0).get("groupName").asText()).isEqualTo("알고리즘 소모임");
        assertThat(asStranger.get(0).get("groupId").asLong()).isEqualTo(open);
        // The hidden group's name and id stay out of an outsider's view even though the booking itself is visible.
        assertThat(asStranger.get(1).get("groupName").isNull()).isTrue();
        assertThat(asStranger.get(1).get("groupId").isNull()).isTrue();
        for (String who : List.of(PEER, LEADER, OFFICER, VICE)) {
            assertThat(schedule(who, day.toString(), 1).get("bookings").get(1).get("groupName").asText()).isEqualTo("비밀 모임");
        }
        assertThat(pendingQueue(OFFICER).get(1).get("groupName").asText()).isEqualTo("비밀 모임");
        // An unstarted group is not public either.
        Long open2 = group("모집 중 모임", StudyGroup.Kind.STUDY, StudyGroup.Status.RECRUITING, false);
        bookedFor(LEADER, open2, at(14, 0), at(15, 0));
        assertThat(schedule(STRANGER, day.toString(), 1).get("bookings").get(2).get("groupName").asText()).isEqualTo("모집 중 모임");
        // A booking without a group has none.
        book(OTHER, at(16, 0), at(17, 0), "").andExpect(status().isCreated());
        assertThat(schedule(OFFICER, day.toString(), 1).get("bookings").get(3).get("groupName").isNull()).isTrue();
    }

    @Test
    void aPastGroupBookingStillNamesItsGroupToItsMembersButNotToOutsidersOfAHiddenGroup() throws Exception {
        Long secret = group("비밀 모임", StudyGroup.Kind.CLUB, StudyGroup.Status.ACTIVE, true);
        LocalDate past = LocalDate.now(clock).minusDays(2);
        Long leader = memberRepository.findByStudentId(LEADER).orElseThrow().getId();
        RoomBooking happened = new RoomBooking(leader, past.atTime(10, 0), past.atTime(11, 0), "지난 모임", LocalDateTime.now(clock).minusDays(5));
        happened.approve(officerId(), LocalDateTime.now(clock).minusDays(4));
        happened.setStudyGroupId(secret);
        bookingRepository.save(happened);
        assertThat(schedule(STRANGER, past.toString(), 7).get("bookings").get(0).get("groupName").isNull()).isTrue();
        assertThat(schedule(PEER, past.toString(), 7).get("bookings").get(0).get("groupName").asText()).isEqualTo("비밀 모임");
        assertThat(schedule(OFFICER, past.toString(), 7).get("bookings").get(0).get("groupName").asText()).isEqualTo("비밀 모임");
        assertThat(schedule(ASSOCIATE, past.toString(), 7).get("bookings").get(0).get("groupName").isNull()).isTrue();
    }

    private Long officerId() {
        return memberRepository.findByStudentId(OFFICER).orElseThrow().getId();
    }

    private long holding() {
        return bookingRepository.findAll().stream().filter(b -> RoomBooking.Status.ACTIVE.contains(b.getStatus())).count();
    }

    private com.fasterxml.jackson.databind.JsonNode pendingQueue(String who) throws Exception {
        String body = mockMvc.perform(get("/api/room-bookings/pending").cookie(cookie(who))).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return objectMapper.readTree(body);
    }

    private com.fasterxml.jackson.databind.JsonNode schedule(String who, String from, int days) throws Exception {
        String body = mockMvc.perform(get("/api/room-bookings").param("from", from).param("days", String.valueOf(days)).cookie(cookie(who)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return objectMapper.readTree(body);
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
