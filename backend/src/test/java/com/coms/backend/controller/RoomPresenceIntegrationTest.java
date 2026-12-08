package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.RoomCheckinCode;
import com.coms.backend.domain.RoomPresence;
import com.coms.backend.repository.BannedStudentRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.RoomCheckinCodeRepository;
import com.coms.backend.repository.RoomPresencePrefRepository;
import com.coms.backend.repository.RoomPresenceRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.RoomPresenceService;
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
import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** "지금 403호" through the real filter chain: the room code, check-in and leaving, who may, hidden names, retention. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:room-presence-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/room-presence"
})
@AutoConfigureMockMvc
@Transactional
class RoomPresenceIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String OFFICER = "2026000051";
    private static final String MEMBER = "2026000052";
    private static final String OTHER = "2026000053";
    private static final String ASSOCIATE = "2026000054";
    private static final String BANNED = "2026000055";
    private static final String LIMITED = "2026000056";
    private static final String FRESH = "2026000057";

    @Autowired private MockMvc mockMvc;
    @Autowired private MemberRepository memberRepository;
    @Autowired private RoomPresenceRepository presences;
    @Autowired private RoomCheckinCodeRepository codes;
    @Autowired private RoomPresencePrefRepository prefs;
    @Autowired private BannedStudentRepository bannedStudents;
    @Autowired private RoomPresenceService service;
    @Autowired private com.coms.backend.service.AdminService admin;
    @Autowired private JwtTokenProvider jwtTokenProvider;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @BeforeEach
    void setUp() {
        presences.deleteAll();
        codes.deleteAll();
        prefs.deleteAll();
        bannedStudents.deleteAll();
        memberRepository.deleteAll();
        memberRepository.save(member(OFFICER, "운영진", Member.Role.OFFICER));
        memberRepository.save(member(MEMBER, "부원", Member.Role.USER));
        memberRepository.save(member(OTHER, "다른부원", Member.Role.USER));
        memberRepository.save(member(ASSOCIATE, "준회원", Member.Role.ASSOCIATE));
        memberRepository.save(member(BANNED, "정지부원", Member.Role.USER));
        memberRepository.save(member(LIMITED, "시도부원", Member.Role.USER));
        memberRepository.save(member(FRESH, "새부원", Member.Role.USER));
    }

    @Test
    void rotatingTheCodeStoresOnlyItsHashAndVoidsTheOldOne() throws Exception {
        String first = rotate();
        assertThat(first).hasSize(43);
        RoomCheckinCode stored = codes.findById(RoomCheckinCode.SINGLETON_ID).orElseThrow();
        assertThat(stored.getCodeHash()).hasSize(64).doesNotContain(first);
        checkIn(MEMBER, first).andExpect(status().isOk());
        checkOut(MEMBER).andExpect(status().isOk());

        String second = rotate();
        assertThat(second).isNotEqualTo(first);
        checkIn(MEMBER, first).andExpect(status().isNotFound());
        checkIn(MEMBER, second).andExpect(status().isOk());
    }

    @Test
    void onlyThoseWhoRunActivitiesMayMakeTheCode() throws Exception {
        mockMvc.perform(post("/api/room/code/rotate").cookie(cookie(MEMBER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/room/code").cookie(cookie(MEMBER))).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/room/code").cookie(cookie(OFFICER))).andExpect(status().isOk()).andExpect(jsonPath("$.configured").value(false));
    }

    @Test
    void checkInShowsTheMemberUntilTheyLeave() throws Exception {
        String code = rotate();
        checkIn(MEMBER, code).andExpect(status().isOk())
                .andExpect(jsonPath("$.mePresent").value(true))
                .andExpect(jsonPath("$.count").value(1))
                .andExpect(jsonPath("$.people[0].name").value("부원"));
        // A second scan renews the stay, it does not add a second person.
        checkIn(MEMBER, code).andExpect(jsonPath("$.count").value(1));
        assertThat(presences.count()).isEqualTo(1);
        // Another member sees them too.
        presence(OTHER).andExpect(jsonPath("$.count").value(1)).andExpect(jsonPath("$.mePresent").value(false));
        checkOut(MEMBER).andExpect(jsonPath("$.count").value(0)).andExpect(jsonPath("$.mePresent").value(false));
    }

    @Test
    void aStayEndsByItselfAfterFourHours() throws Exception {
        String code = rotate();
        checkIn(MEMBER, code).andExpect(status().isOk());
        RoomPresence stay = presences.findAll().get(0);
        stay.setCheckedInAt(LocalDateTime.now().minusHours(4).minusMinutes(1));
        presences.saveAndFlush(stay);
        presence(OTHER).andExpect(jsonPath("$.count").value(0));
        presence(MEMBER).andExpect(jsonPath("$.mePresent").value(false));
        stay.setCheckedInAt(LocalDateTime.now().minusHours(3));
        presences.saveAndFlush(stay);
        presence(OTHER).andExpect(jsonPath("$.count").value(1));
    }

    @Test
    void visitorsAssociatesBannedAndRemovedMembersCannotCheckIn() throws Exception {
        String code = rotate();
        mockMvc.perform(get("/api/room/presence")).andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/room/check-in").contentType(MediaType.APPLICATION_JSON).header("Origin", ORIGIN)
                .content("{\"code\":\"" + code + "\"}")).andExpect(status().isUnauthorized());
        checkIn(ASSOCIATE, code).andExpect(status().isForbidden());
        // An associate can still look, but is told they cannot check in.
        presence(ASSOCIATE).andExpect(status().isOk()).andExpect(jsonPath("$.canCheckIn").value(false));
        bannedStudents.save(new com.coms.backend.domain.BannedStudent(BANNED, LocalDateTime.now().plusDays(3)));
        // The auth filter already turns a banned member's token away.
        checkIn(BANNED, code).andExpect(status().isUnauthorized());
        // A removed account's token no longer maps to a member.
        String ghost = "2026000099";
        checkIn(ghost, code).andExpect(status().isUnauthorized());
        assertThat(presences.count()).isZero();
    }

    @Test
    void aBannedMemberAlreadyInsideIsNotListed() throws Exception {
        String code = rotate();
        checkIn(BANNED, code).andExpect(status().isOk());
        bannedStudents.save(new com.coms.backend.domain.BannedStudent(BANNED, LocalDateTime.now().plusDays(3)));
        presence(OTHER).andExpect(jsonPath("$.count").value(0));
    }

    @Test
    void aMemberWhoHidesTheirNameShowsAsMember() throws Exception {
        String code = rotate();
        checkIn(MEMBER, code).andExpect(status().isOk());
        mockMvc.perform(put("/api/room/preference").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"hideName\":true}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.hideName").value(true));
        presence(OTHER).andExpect(jsonPath("$.people[0].name").value("회원")).andExpect(jsonPath("$.count").value(1));
        mockMvc.perform(put("/api/room/preference").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"hideName\":false}")).andExpect(status().isOk());
        presence(OTHER).andExpect(jsonPath("$.people[0].name").value("부원"));
    }

    @Test
    void wrongCodesAreLimitedPerMember() throws Exception {
        String code = rotate();
        for (int i = 0; i < 10; i++) checkIn(LIMITED, "wrong").andExpect(status().isNotFound());
        checkIn(LIMITED, code).andExpect(status().isTooManyRequests());
        checkIn(OTHER, code).andExpect(status().isOk());
    }

    @Test
    void noCodeMadeYetRefusesEveryCheckIn() throws Exception {
        checkIn(FRESH, "").andExpect(status().isNotFound());
        checkIn(FRESH, "anything").andExpect(status().isNotFound());
    }

    @Test
    void removingAMemberDeletesTheirStaysAndNamePreference() throws Exception {
        String code = rotate();
        checkIn(MEMBER, code).andExpect(status().isOk());
        checkIn(OTHER, code).andExpect(status().isOk());
        mockMvc.perform(put("/api/room/preference").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"hideName\":true}")).andExpect(status().isOk());
        Long memberId = id(MEMBER);
        admin.deleteByStudentId(MEMBER);
        assertThat(presences.findAll()).extracting(RoomPresence::getMemberId).containsExactly(id(OTHER));
        assertThat(prefs.findById(memberId)).isEmpty();
    }

    @Test
    void recordsOlderThanThirtyDaysAreDeleted() {
        presences.save(new RoomPresence(id(MEMBER), LocalDateTime.now().minusDays(31)));
        presences.save(new RoomPresence(id(MEMBER), LocalDateTime.now().minusDays(29)));
        assertThat(service.purgeOld()).isEqualTo(1);
        assertThat(presences.count()).isEqualTo(1);
    }

    private Long id(String studentId) {
        return memberRepository.findByStudentId(studentId).orElseThrow().getId();
    }

    private String rotate() throws Exception {
        String body = mockMvc.perform(post("/api/room/code/rotate").cookie(cookie(OFFICER)).header("Origin", ORIGIN))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        JsonNode json = objectMapper.readTree(body);
        return json.get("code").asText();
    }

    private ResultActions checkIn(String studentId, String code) throws Exception {
        return mockMvc.perform(post("/api/room/check-in").cookie(cookie(studentId)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"" + code + "\"}"));
    }

    private ResultActions checkOut(String studentId) throws Exception {
        return mockMvc.perform(post("/api/room/check-out").cookie(cookie(studentId)).header("Origin", ORIGIN));
    }

    private ResultActions presence(String studentId) throws Exception {
        return mockMvc.perform(get("/api/room/presence").cookie(cookie(studentId)));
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
