package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** The lab access API with CTF_LABS_ENABLED on; CtfLabDisabledIntegrationTest covers it off. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:ctf-lab-api;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "spring.sql.init.schema-locations=classpath:db/migration/V120__club_forms.sql,classpath:db/migration/V121__external_opportunities.sql,classpath:db/migration/V136__opportunity_auto_approval.sql,classpath:db/init/attendance_code_lock.sql,classpath:db/migration/V170__ctf_lab_instances.sql,classpath:db/migration/V171__seed_ctf_lab_start_lock.sql,classpath:db/migration/V172__ctf_lab_instance_starting.sql",
        "storage.location=./build/test-uploads/ctf-lab-api",
        "coms.ctf.labs.enabled=true"
})
@AutoConfigureMockMvc
@Transactional
@org.springframework.context.annotation.Import(com.coms.backend.service.FakeLabdClient.Config.class)
class CtfLabControllerIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";

    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired JwtTokenProvider tokens;
    @Autowired JdbcClient jdbc;

    @Test void onlyTheOwnerReachesTheirRunningInstance() throws Exception {
        Cookie alice = member("2099300001");
        Cookie bob = member("2099300002");
        String id = start(alice);

        authz(alice, id).andExpect(status().isNoContent()).andExpect(header().string("Cache-Control", containsString("no-store")));
        authz(bob, id).andExpect(status().isNotFound());
        authz(alice, "0000000000000000").andExpect(status().isNotFound());
        authz(null, id).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/ctf/labs/{labId}/instances", "sample").header("Origin", ORIGIN)).andExpect(status().isUnauthorized());
        mvc.perform(delete("/api/ctf/labs/{labId}/instances/{id}", "sample", id).header("Origin", ORIGIN)).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/ctf/labs/{labId}/instances", "missing").cookie(alice).header("Origin", ORIGIN)).andExpect(status().isNotFound());

        // Bob cannot stop it either; Alice can, once.
        stop(bob, id).andExpect(status().isNotFound());
        stop(alice, id).andExpect(status().isNoContent());
        authz(alice, id).andExpect(status().isUnauthorized());
        stop(alice, id).andExpect(status().isNotFound());
    }

    @Test void currentIsTheCallersOwnRunningInstanceOnly() throws Exception {
        Cookie alice = member("2099300051");
        Cookie bob = member("2099300052");
        mvc.perform(get("/api/ctf/labs/instances/current")).andExpect(status().isUnauthorized());
        current(alice).andExpect(status().isNoContent()).andExpect(header().string("Cache-Control", containsString("no-store")));

        String id = start(alice);
        current(alice).andExpect(status().isOk()).andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$.id").value(id)).andExpect(jsonPath("$.labId").value("sample"))
                .andExpect(jsonPath("$.path").value("/ctf-lab/i/" + id + "/")).andExpect(jsonPath("$.expiresAt").isNumber());
        current(bob).andExpect(status().isNoContent());

        // A new start replaces it: only the newer one is current.
        String next = start(alice);
        current(alice).andExpect(jsonPath("$.id").value(next));

        stop(alice, next).andExpect(status().isNoContent());
        current(alice).andExpect(status().isNoContent());
    }

    @Test void currentIgnoresAnInstanceThatHasEnded() throws Exception {
        Cookie alice = member("2099300053");
        String idle = start(alice);
        jdbc.sql("UPDATE ctf_lab_instance SET last_seen_at = :at WHERE id = :id")
                .param("at", Timestamp.from(Instant.now().minusSeconds(15 * 60 + 1))).param("id", idle).update();
        current(alice).andExpect(status().isNoContent());

        Cookie bob = member("2099300054");
        String old = start(bob);
        jdbc.sql("UPDATE ctf_lab_instance SET expires_at = :at WHERE id = :id")
                .param("at", Timestamp.from(Instant.now().minusSeconds(1))).param("id", old).update();
        current(bob).andExpect(status().isNoContent());

        // Still starting: authz refuses it, so the page must not offer it either.
        Cookie carol = member("2099300055");
        String booting = start(carol);
        jdbc.sql("UPDATE ctf_lab_instance SET state = 'starting' WHERE id = :id").param("id", booting).update();
        current(carol).andExpect(status().isNoContent());
        authz(carol, booting).andExpect(status().isUnauthorized());
    }

    @Test void malformedAndOverlongIdsAreNotFound() throws Exception {
        Cookie alice = member("2099300011");
        start(alice);
        mvc.perform(get("/api/ctf/labs/authz").cookie(alice)).andExpect(status().isNotFound());
        for (String bad : new String[]{"", "0123456789ABCDEF", "0123456789abcde", "0123456789abcdef0", "../../../etc/pass",
                "0123456789abcdeg", "0123456789abcdef".repeat(200)}) {
            authz(alice, bad).andExpect(status().isNotFound());
            // In a path, an empty or slashed id is a different route; the header takes it as is.
            if (!bad.isEmpty() && !bad.contains("/")) stop(alice, bad).andExpect(status().isNotFound());
        }
    }

    @Test void anInstanceThatHasEndedIsUnauthorizedForItsOwner() throws Exception {
        Cookie alice = member("2099300021");
        String idle = start(alice);
        jdbc.sql("UPDATE ctf_lab_instance SET last_seen_at = :at WHERE id = :id")
                .param("at", Timestamp.from(Instant.now().minusSeconds(15 * 60 + 1))).param("id", idle).update();
        authz(alice, idle).andExpect(status().isUnauthorized());

        Cookie bob = member("2099300022");
        String old = start(bob);
        jdbc.sql("UPDATE ctf_lab_instance SET expires_at = :at WHERE id = :id")
                .param("at", Timestamp.from(Instant.now().minusSeconds(1))).param("id", old).update();
        authz(bob, old).andExpect(status().isUnauthorized());
        // Still not someone else's business.
        authz(alice, old).andExpect(status().isNotFound());
    }

    @Test void eachAllowedRequestKeepsTheInstanceFromGoingIdle() throws Exception {
        Cookie alice = member("2099300031");
        String id = start(alice);
        Instant minuteAgo = Instant.now().minusSeconds(60);
        jdbc.sql("UPDATE ctf_lab_instance SET last_seen_at = :at WHERE id = :id").param("at", Timestamp.from(minuteAgo)).param("id", id).update();
        authz(alice, id).andExpect(status().isNoContent());
        assertThat(lastSeen(id)).isAfter(minuteAgo.plusSeconds(30));
        // Written at most every 30 seconds.
        // Millisecond precision so the value survives the database's microseconds unchanged.
        Instant recent = Instant.now().minusSeconds(10).truncatedTo(java.time.temporal.ChronoUnit.MILLIS);
        jdbc.sql("UPDATE ctf_lab_instance SET last_seen_at = :at WHERE id = :id").param("at", Timestamp.from(recent)).param("id", id).update();
        authz(alice, id).andExpect(status().isNoContent());
        assertThat(lastSeen(id)).isEqualTo(recent);
    }

    @Test void startAndStopNeedTheSitesOrigin() throws Exception {
        Cookie alice = member("2099300041");
        mvc.perform(post("/api/ctf/labs/{labId}/instances", "sample").cookie(alice)).andExpect(status().isForbidden());
        String id = start(alice);
        mvc.perform(delete("/api/ctf/labs/{labId}/instances/{id}", "sample", id).cookie(alice)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/ctf/labs/{labId}/instances/{id}", "sample", id).cookie(alice).header("Origin", "https://evil.example"))
                .andExpect(status().isForbidden());
    }

    private String start(Cookie member) throws Exception {
        String body = mvc.perform(post("/api/ctf/labs/{labId}/instances", "sample").cookie(member).header("Origin", ORIGIN))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$.labId").value("sample"))
                .andReturn().getResponse().getContentAsString();
        String id = JsonPath.read(body, "$.id");
        assertThat(id).matches("[0-9a-f]{16}");
        assertThat((String) JsonPath.read(body, "$.path")).isEqualTo("/ctf-lab/i/" + id + "/");
        return id;
    }

    private ResultActions authz(Cookie member, String id) throws Exception {
        var request = get("/api/ctf/labs/authz").header("X-Lab-Id", id);
        return mvc.perform(member == null ? request : request.cookie(member));
    }

    private ResultActions current(Cookie member) throws Exception {
        return mvc.perform(get("/api/ctf/labs/instances/current").cookie(member));
    }

    private ResultActions stop(Cookie member, String id) throws Exception {
        return mvc.perform(delete("/api/ctf/labs/{labId}/instances/{id}", "sample", id).cookie(member).header("Origin", ORIGIN));
    }

    private Instant lastSeen(String id) {
        return jdbc.sql("SELECT last_seen_at FROM ctf_lab_instance WHERE id = :id").param("id", id).query(Timestamp.class).single().toInstant();
    }

    private Cookie member(String studentId) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("가상 회원");
        member.setEmail(studentId + "@example.invalid");
        member.setPassword("unused");
        member.setRole(Member.Role.ASSOCIATE);
        member.setEmailVerified(true);
        members.saveAndFlush(member);
        return new Cookie("token", tokens.generateToken(studentId, 0));
    }
}
