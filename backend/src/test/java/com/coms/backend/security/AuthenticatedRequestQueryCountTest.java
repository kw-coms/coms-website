package com.coms.backend.security;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.BannedStudentRepository;
import com.coms.backend.repository.MemberPermissionOverrideRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.RefreshSessionRepository;
import com.coms.backend.service.BannedStudentService;
import com.coms.backend.service.RefreshSessionService;
import jakarta.persistence.EntityManagerFactory;
import jakarta.servlet.http.Cookie;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * What a signed-in request spends between the JWT filter and the {@code @perm.has} checks, and
 * that reading the member once per request still sees every change on the next request. The
 * endpoint used reads nothing itself and is guarded on both its controller and its service.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.jpa.properties.hibernate.generate_statistics=true",
        "spring.datasource.url=jdbc:h2:mem:authenticated-request-query-count-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
class AuthenticatedRequestQueryCountTest {

    private static final String STUDENT_ID = "2026300001";
    private static final String PREVIEW = "/api/club-activities/status-preview?eventDate=2026-12-01";

    @Autowired private MockMvc mvc;
    @Autowired private MemberRepository members;
    @Autowired private MemberPermissionOverrideRepository overrides;
    @Autowired private BannedStudentRepository bans;
    @Autowired private BannedStudentService bannedStudentService;
    @Autowired private RefreshSessionRepository refreshSessions;
    @Autowired private RefreshSessionService refreshSessionService;
    @Autowired private JwtTokenProvider tokens;
    @Autowired private EntityManagerFactory entityManagerFactory;

    private String family;
    private Cookie token;

    @BeforeEach
    void setUp() {
        overrides.deleteAll();
        bans.deleteAll();
        refreshSessions.deleteAll();
        members.deleteAll();
        Member member = new Member();
        member.setStudentId(STUDENT_ID);
        member.setName("측정 회원");
        member.setEmail(STUDENT_ID + "@example.com");
        member.setEmailVerified(true);
        member.setPassword("encoded-password");
        member.setRole(Member.Role.OFFICER);
        members.save(member);
        family = refreshSessionService.openSession(STUDENT_ID, false).family();
        token = new Cookie("token", tokens.generateToken(STUDENT_ID, 0, family));
    }

    @Test
    void aSignedInPermissionCheckedRequestReadsTheMemberOnce() throws Exception {
        // The first request also fills the role-permission cache; only the steady state is measured.
        mvc.perform(get(PREVIEW).cookie(token)).andExpect(status().isOk());

        Statistics statistics = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        statistics.clear();
        mvc.perform(get(PREVIEW).cookie(token)).andExpect(status().isOk());

        // Member (filter), session family, ban, and one override per @perm.has (controller, service).
        // Before the member was reused it was 8: the member row was read four times.
        assertThat(statistics.getPrepareStatementCount()).isLessThanOrEqualTo(5);
    }

    @Test
    void aRoleChangeShowsOnTheVeryNextRequest() throws Exception {
        mvc.perform(get(PREVIEW).cookie(token)).andExpect(status().isOk());

        setRole(Member.Role.USER);
        mvc.perform(get(PREVIEW).cookie(token)).andExpect(status().isForbidden());

        setRole(Member.Role.OFFICER);
        mvc.perform(get(PREVIEW).cookie(token)).andExpect(status().isOk());
    }

    @Test
    void aBanARevokedSessionAndAStaleTokenEachStopTheNextRequest() throws Exception {
        mvc.perform(get(PREVIEW).cookie(token)).andExpect(status().isOk());

        bannedStudentService.ban(STUDENT_ID, "6H");
        mvc.perform(get(PREVIEW).cookie(token)).andExpect(status().isUnauthorized());
        bannedStudentService.unban(STUDENT_ID);
        mvc.perform(get(PREVIEW).cookie(token)).andExpect(status().isOk());

        Member member = members.findByStudentId(STUDENT_ID).orElseThrow();
        member.incrementTokenVersion();
        members.save(member);
        mvc.perform(get(PREVIEW).cookie(token)).andExpect(status().isUnauthorized());

        Cookie current = new Cookie("token", tokens.generateToken(STUDENT_ID, member.getTokenVersion(), family));
        mvc.perform(get(PREVIEW).cookie(current)).andExpect(status().isOk());
        refreshSessionService.revokeFamily(family);
        mvc.perform(get(PREVIEW).cookie(current)).andExpect(status().isUnauthorized());
    }

    private void setRole(Member.Role role) {
        Member member = members.findByStudentId(STUDENT_ID).orElseThrow();
        member.setRole(role);
        members.save(member);
    }
}
