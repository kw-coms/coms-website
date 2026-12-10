package com.coms.backend.controller;

import com.coms.backend.domain.EligibleMember;
import com.coms.backend.domain.Member;
import com.coms.backend.repository.AuditLogRepository;
import com.coms.backend.repository.EligibleMemberRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NotificationRepository;
import com.coms.backend.repository.PendingSignupRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.EligibleMemberService;
import com.coms.backend.service.EmailVerificationSender;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Report M1: a roster row without an email let anyone who knew a member's name and 학번 sign up as
 * them with their own email and read members-only things such as the club-room door code. Such a
 * signup now verifies the email and then waits for the 회장; no account exists until approval.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:roster-signup-approval-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "mail.enabled=false",
        "mail.log-verification-codes=true"
})
@AutoConfigureMockMvc
class RosterSignupApprovalIntegrationTest {

    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String VICTIM_ID = "2026123456";
    private static final String VICTIM_NAME = "홍길동";

    @Autowired private MockMvc mockMvc;
    @Autowired private MemberRepository memberRepository;
    @Autowired private PendingSignupRepository pendingRepository;
    @Autowired private EligibleMemberRepository eligibleMemberRepository;
    @Autowired private EligibleMemberService eligibleMemberService;
    @Autowired private NotificationRepository notificationRepository;
    @Autowired private AuditLogRepository auditLogRepository;
    @Autowired private JwtTokenProvider jwtTokenProvider;
    @Autowired private PasswordEncoder passwordEncoder;

    @MockitoBean private EmailVerificationSender emailVerificationSender;

    private Cookie adminCookie;
    private Cookie userCookie;
    // The attempt token the last accepted signup returned, as that browser keeps it.
    private String attemptToken;

    @BeforeEach
    void setUp() {
        reset(emailVerificationSender);
        notificationRepository.deleteAll();
        auditLogRepository.deleteAll();
        pendingRepository.deleteAll();
        memberRepository.deleteAll();
        eligibleMemberRepository.deleteAll();
        memberRepository.save(member("2020000001", Member.Role.ADMIN));
        memberRepository.save(member("2020000002", Member.Role.USER));
        adminCookie = new Cookie("token", jwtTokenProvider.generateToken("2020000001", 0));
        userCookie = new Cookie("token", jwtTokenProvider.generateToken("2020000002", 0));
    }

    @Test
    @DisplayName("the attack from the report: someone else's email on a roster row without one gets no account, no session and no door code")
    void signupAsSomeoneElseThroughRosterRowWithoutEmailGetsNoMemberPrivileges() throws Exception {
        rosterRow(VICTIM_ID, null);

        signup(VICTIM_ID, "attacker@example.com", "Attack123!").andExpect(status().isAccepted());
        confirm(VICTIM_ID, lastCode())
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.emailVerified").value(true))
                .andExpect(jsonPath("$.awaitingApproval").value(true));

        assertThat(memberRepository.findByStudentId(VICTIM_ID)).isEmpty();
        login(VICTIM_ID, "Attack123!")
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.startsWith("가입 신청이 운영진 확인을 기다리고 있습니다.")))
                .andExpect(cookie().doesNotExist("token"));
        login("attacker@example.com", "Attack123!").andExpect(status().isForbidden());
        // A wrong password learns nothing about the waiting signup.
        login(VICTIM_ID, "Wrong1234!").andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/club-room")).andExpect(status().isUnauthorized());

        assertThat(notificationRepository.findAll()).singleElement()
                .satisfies(alert -> assertThat(alert.getRecipientStudentId()).isEqualTo("2020000001"));

        // The waiting signup does not lock the real member out: they can sign up beside it.
        signup(VICTIM_ID, "victim@example.com", "Victim123!").andExpect(status().isAccepted());
    }

    @Test
    @DisplayName("two verified applicants for one roster row without an email both wait; approving one rejects the other")
    void twoApplicantsForOneRowWaitSideBySide() throws Exception {
        rosterRow(VICTIM_ID, null);
        signup(VICTIM_ID, "attacker@example.com", "Attack123!").andExpect(status().isAccepted());
        confirm(VICTIM_ID, lastCode()).andExpect(jsonPath("$.awaitingApproval").value(true));
        signup(VICTIM_ID, "victim@example.com", "Victim123!").andExpect(status().isAccepted());
        confirm(VICTIM_ID, lastCode()).andExpect(jsonPath("$.awaitingApproval").value(true));

        // Each learns that it waits only with its own password.
        login(VICTIM_ID, "Attack123!").andExpect(status().isForbidden());
        login(VICTIM_ID, "Victim123!").andExpect(status().isForbidden());
        login("victim@example.com", "Victim123!").andExpect(status().isForbidden());

        mockMvc.perform(get("/api/admin/pending-signups").cookie(adminCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].email").value("attacker@example.com"))
                .andExpect(jsonPath("$[0].awaitingApproval").value(true))
                .andExpect(jsonPath("$[1].email").value("victim@example.com"))
                .andExpect(jsonPath("$[1].awaitingApproval").value(true));

        // At most three may wait for one row, so the list cannot be flooded.
        signup(VICTIM_ID, "third@example.com", "Third1234!").andExpect(status().isAccepted());
        confirm(VICTIM_ID, lastCode()).andExpect(jsonPath("$.awaitingApproval").value(true));
        signup(VICTIM_ID, "fourth@example.com", "Fourth123!")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.startsWith("이 학번으로 운영진 확인을 기다리는 가입 신청이 이미 3건")));

        String victimId = pendingRepository.findAll().stream()
                .filter(pending -> "victim@example.com".equals(pending.getEmail()))
                .findFirst().orElseThrow().getId().toString();
        mockMvc.perform(post("/api/admin/pending-signups/" + victimId + "/approve").cookie(adminCookie).header("Origin", ORIGIN))
                .andExpect(status().isNoContent());

        assertThat(memberRepository.findByStudentId(VICTIM_ID).orElseThrow().getEmail()).isEqualTo("victim@example.com");
        assertThat(pendingRepository.findAll()).isEmpty();
        verify(emailVerificationSender).sendExternalInvite(eq("attacker@example.com"), eq("[COM's] 가입 신청을 받지 않았습니다"), anyString());
        verify(emailVerificationSender).sendExternalInvite(eq("third@example.com"), eq("[COM's] 가입 신청을 받지 않았습니다"), anyString());
        login(VICTIM_ID, "Victim123!").andExpect(status().isOk());
        login(VICTIM_ID, "Attack123!").andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("the real member on a roster row without an email can join and is a working member after the 회장 approves")
    void realMemberWithoutRosterEmailIsUsableAfterApproval() throws Exception {
        rosterRow(VICTIM_ID, null);
        signup(VICTIM_ID, "victim@example.com", "Victim123!").andExpect(status().isAccepted());
        confirm(VICTIM_ID, lastCode()).andExpect(jsonPath("$.awaitingApproval").value(true));
        login(VICTIM_ID, "Victim123!").andExpect(status().isForbidden());

        mockMvc.perform(get("/api/admin/pending-signups").cookie(userCookie)).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/admin/pending-signups").cookie(adminCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].studentId").value(VICTIM_ID))
                .andExpect(jsonPath("$[0].email").value("victim@example.com"))
                .andExpect(jsonPath("$[0].rosterPhone").value("01012345678"));
        String id = pendingRepository.findByStudentId(VICTIM_ID).orElseThrow().getId().toString();

        mockMvc.perform(post("/api/admin/pending-signups/" + id + "/approve").cookie(userCookie).header("Origin", ORIGIN))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/admin/pending-signups/" + id + "/approve").cookie(adminCookie).header("Origin", ORIGIN))
                .andExpect(status().isNoContent());

        Member member = memberRepository.findByStudentId(VICTIM_ID).orElseThrow();
        assertThat(member.getRole()).isEqualTo(Member.Role.USER);
        assertThat(member.getEmail()).isEqualTo("victim@example.com");
        assertThat(pendingRepository.findByStudentId(VICTIM_ID)).isEmpty();
        verify(emailVerificationSender).sendExternalInvite(eq("victim@example.com"), eq("[COM's] 가입이 확인되었습니다"), anyString());
        assertThat(auditLogRepository.findAll()).anySatisfy(log -> {
            assertThat(log.getAction()).isEqualTo("ADMIN_SIGNUP_APPROVE");
            assertThat(log.getActorStudentId()).isEqualTo("2020000001");
        });

        login(VICTIM_ID, "Victim123!").andExpect(status().isOk());
        Cookie victimCookie = new Cookie("token", jwtTokenProvider.generateToken(VICTIM_ID, member.getTokenVersion()));
        mockMvc.perform(get("/api/club-room").cookie(victimCookie)).andExpect(status().isOk());

        mockMvc.perform(post("/api/admin/pending-signups/" + id + "/approve").cookie(adminCookie).header("Origin", ORIGIN))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("rejecting a waiting signup frees the roster row for the real member")
    void rejectFreesTheRosterRow() throws Exception {
        EligibleMember row = rosterRow(VICTIM_ID, null);
        signup(VICTIM_ID, "attacker@example.com", "Attack123!").andExpect(status().isAccepted());
        confirm(VICTIM_ID, lastCode()).andExpect(jsonPath("$.awaitingApproval").value(true));
        String id = pendingRepository.findByStudentId(VICTIM_ID).orElseThrow().getId().toString();

        mockMvc.perform(delete("/api/admin/pending-signups/" + id).cookie(userCookie).header("Origin", ORIGIN))
                .andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/admin/pending-signups/" + id).cookie(adminCookie).header("Origin", ORIGIN))
                .andExpect(status().isNoContent());

        assertThat(pendingRepository.findByStudentId(VICTIM_ID)).isEmpty();
        assertThat(memberRepository.findByStudentId(VICTIM_ID)).isEmpty();
        assertThat(eligibleMemberRepository.findById(row.getId()).orElseThrow().getStudentId()).isEqualTo(VICTIM_ID);
        login(VICTIM_ID, "Attack123!").andExpect(status().isUnauthorized());

        signup(VICTIM_ID, "victim@example.com", "Victim123!").andExpect(status().isAccepted());
        confirm(VICTIM_ID, lastCode()).andExpect(jsonPath("$.awaitingApproval").value(true));
        assertThat(pendingRepository.findByStudentId(VICTIM_ID).orElseThrow().getEmail()).isEqualTo("victim@example.com");
    }

    @Test
    @DisplayName("a roster row with an email signs up exactly as before: account at once, no approval, no alert")
    void rosterRowWithEmailIsUnchanged() throws Exception {
        rosterRow(VICTIM_ID, "victim@example.com");

        signup(VICTIM_ID, "attacker@example.com", "Attack123!").andExpect(status().isForbidden());
        signup(VICTIM_ID, "victim@example.com", "Victim123!").andExpect(status().isAccepted());
        confirm(VICTIM_ID, lastCode())
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("이메일 인증이 완료되었습니다."))
                .andExpect(jsonPath("$.awaitingApproval").value(false));

        assertThat(memberRepository.findByStudentId(VICTIM_ID)).isPresent();
        assertThat(pendingRepository.findAll()).isEmpty();
        assertThat(notificationRepository.findAll()).isEmpty();
        login(VICTIM_ID, "Victim123!").andExpect(status().isOk());
    }

    @Test
    @DisplayName("graduates matched by name and admission year wait for approval without a roster email, and not with one")
    void graduatePath() throws Exception {
        eligibleMemberService.addGraduateSingle("김졸업", "15", null, "01011112222");
        EligibleMember row = eligibleMemberRepository.findAll().stream()
                .filter(candidate -> "김졸업".equals(candidate.getName())).findFirst().orElseThrow();
        String accountId = "G2015-" + row.getId();

        graduateSignup("김졸업", "15", "grad@example.com").andExpect(status().isAccepted())
                .andExpect(jsonPath("$.studentId").value(accountId));
        confirm(accountId, lastCode()).andExpect(jsonPath("$.awaitingApproval").value(true));
        assertThat(memberRepository.findByStudentId(accountId)).isEmpty();
        login("GRAD@example.com", "Password1!").andExpect(status().isForbidden());
        login(accountId, "Password1!").andExpect(status().isForbidden());

        String id = pendingRepository.findByStudentId(accountId).orElseThrow().getId().toString();
        mockMvc.perform(post("/api/admin/pending-signups/" + id + "/approve").cookie(adminCookie).header("Origin", ORIGIN))
                .andExpect(status().isNoContent());
        assertThat(memberRepository.findByStudentId(accountId)).isPresent();
        assertThat(eligibleMemberRepository.findById(row.getId()).orElseThrow().getStudentId()).isEqualTo(accountId);

        eligibleMemberService.addGraduateSingle("박졸업", "14", null, "01033334444", null, "park@example.com");
        graduateSignup("박졸업", "14", "park@example.com").andExpect(status().isAccepted());
        String parkId = pendingRepository.findAll().getFirst().getStudentId();
        confirm(parkId, lastCode()).andExpect(jsonPath("$.awaitingApproval").value(false));
        assertThat(memberRepository.findByStudentId(parkId)).isPresent();
    }

    @Test
    @DisplayName("deleting a roster row also drops the signup waiting on it")
    void deletingRosterRowDropsItsWaitingSignup() throws Exception {
        EligibleMember row = rosterRow(VICTIM_ID, null);
        signup(VICTIM_ID, "victim@example.com", "Victim123!").andExpect(status().isAccepted());
        confirm(VICTIM_ID, lastCode()).andExpect(jsonPath("$.awaitingApproval").value(true));

        mockMvc.perform(delete("/api/admin/eligible-members/" + row.getId()).cookie(adminCookie).header("Origin", ORIGIN))
                .andExpect(status().isNoContent());
        assertThat(pendingRepository.findAll()).isEmpty();
        assertThat(eligibleMemberRepository.findById(row.getId())).isEmpty();
    }

    private ResultActions signup(String studentId, String email, String password) throws Exception {
        return remember(mockMvc.perform(post("/api/auth/signup").header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"studentId":"%s","name":"%s","email":"%s","password":"%s","phone":"01099998888",
                         "interests":"웹","aspiration":"열심히 하겠습니다.","signupType":"CURRENT"}
                        """.formatted(studentId, VICTIM_NAME, email, password))));
    }

    private ResultActions remember(ResultActions result) throws Exception {
        var response = result.andReturn().getResponse();
        if (response.getStatus() == 202) {
            attemptToken = com.jayway.jsonpath.JsonPath.read(response.getContentAsString(), "$.attemptToken");
        }
        return result;
    }

    private ResultActions graduateSignup(String name, String year, String email) throws Exception {
        return remember(mockMvc.perform(post("/api/auth/signup").header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"name":"%s","graduateVerificationType":"YEAR","graduateVerificationValue":"%s",
                         "email":"%s","password":"Password1!","phone":"01099998888","signupType":"GRADUATE"}
                        """.formatted(name, year, email))));
    }

    private ResultActions confirm(String studentId, String code) throws Exception {
        return mockMvc.perform(post("/api/auth/email-verification/confirm-signup").header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"studentId\":\"%s\",\"code\":\"%s\",\"attemptToken\":\"%s\"}"
                        .formatted(studentId, code, attemptToken)));
    }

    private ResultActions login(String identifier, String password) throws Exception {
        return mockMvc.perform(post("/api/auth/login").header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"identifier\":\"%s\",\"password\":\"%s\"}".formatted(identifier, password)));
    }

    private String lastCode() {
        ArgumentCaptor<String> captor = ArgumentCaptor.forClass(String.class);
        verify(emailVerificationSender, atLeastOnce()).sendVerificationCode(anyString(), captor.capture());
        return captor.getAllValues().getLast();
    }

    private EligibleMember rosterRow(String studentId, String email) {
        EligibleMember row = new EligibleMember();
        row.setStudentId(studentId);
        row.setName(VICTIM_NAME);
        row.setGeneration("60");
        row.setPhone("01012345678");
        row.setEmail(email);
        row.setInitialRole(Member.Role.USER);
        return eligibleMemberRepository.save(row);
    }

    private Member member(String studentId, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("운영진");
        member.setEmail(studentId + "@example.com");
        member.setPassword(passwordEncoder.encode("Password1!"));
        member.setRole(role);
        member.setEmailVerified(true);
        return member;
    }
}
