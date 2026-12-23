package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.BannedStudentService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:snowdrop-ticket-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/snowdrop-ticket"
})
@AutoConfigureMockMvc
@Transactional
class SnowdropTicketIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String SECRET = "test-only-secret-0123456789-abcdefghij";
    @TempDir static Path dir;

    @DynamicPropertySource static void secretFile(DynamicPropertyRegistry registry) {
        registry.add("coms.snowdrop.sso-secret-file", () -> dir.resolve("secret").toString());
    }

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider tokens;
    @Autowired MemberRepository accounts;
    @Autowired BannedStudentService bans;

    @BeforeEach void setUp() throws Exception { Files.writeString(dir.resolve("secret"), SECRET + "\n"); }

    @Test void theTicketNamesTheMemberAndTheRosterAndNoStudentId() throws Exception {
        Member me = save("2026123001", "홍길동", "60", Member.Role.USER);
        Member other = save("2025123002", "김광운", null, Member.Role.ASSOCIATE);
        Member banned = save("2024123003", "박정지", "58", Member.Role.USER);
        bans.ban(banned.getStudentId(), "7D");

        long before = Instant.now().getEpochSecond();
        String raw = ticket(ask(me).andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store"))));
        JsonNode payload = verified(raw);

        assertEquals(1, payload.path("v").asInt());
        assertEquals("snowdrop", payload.path("aud").asText());
        assertEquals(me.getProfileId(), payload.path("sub").asText());
        assertEquals("60기 홍길동", payload.path("name").asText());
        assertFalse(payload.path("admin").asBoolean());
        assertTrue(payload.path("iat").asLong() >= before);
        assertEquals(60, payload.path("exp").asLong() - payload.path("iat").asLong());
        assertTrue(payload.path("jti").asText().length() >= 16);
        List<String> roster = new ArrayList<>();
        payload.path("members").forEach(m -> roster.add(m.path("sub").asText() + " " + m.path("name").asText()));
        assertEquals(List.of(me.getProfileId() + " 60기 홍길동", other.getProfileId() + " 59기 김광운"), roster);
        for (Member member : List.of(me, other, banned)) assertFalse(payload.toString().contains(member.getStudentId()));

        assertNotEquals(payload.path("jti").asText(), verified(ticket(ask(me))).path("jti").asText());
    }

    @Test void onlyTheAdminRoleIsAnAdminThere() throws Exception {
        JsonNode admin = verified(ticket(ask(save("2026123001", "관리", "60", Member.Role.ADMIN))));
        assertTrue(admin.path("admin").asBoolean());
        assertTrue(admin.path("members").get(0).path("admin").asBoolean());
        for (Member.Role role : List.of(Member.Role.VICE_PRESIDENT, Member.Role.OFFICER, Member.Role.ASSOCIATE)) {
            Member member = save("20261231" + (10 + role.ordinal()), "부원", "60", role);
            JsonNode payload = verified(ticket(ask(member)));
            assertFalse(payload.path("admin").asBoolean(), role.name());
            for (JsonNode m : payload.path("members"))
                assertEquals(!m.path("sub").asText().equals(member.getProfileId()) && m.path("name").asText().equals("60기 관리"), m.path("admin").asBoolean(), role.name());
        }
    }

    @Test void guestsAndOtherSitesGetNoTicket() throws Exception {
        mvc.perform(post("/api/snowdrop/ticket").header("Origin", ORIGIN)).andExpect(status().isUnauthorized());
        Member me = save("2026123001", "홍길동", "60", Member.Role.USER);
        mvc.perform(post("/api/snowdrop/ticket").cookie(cookie(me)).header("Origin", "https://evil.example.com")).andExpect(status().isForbidden());
        mvc.perform(get("/api/snowdrop/ticket").cookie(cookie(me))).andExpect(status().isMethodNotAllowed());
    }

    /** The app creates the secret on its first start, which can be after this server's. */
    @Test void noTicketUntilTheAppHasMadeItsSecret() throws Exception {
        Member me = save("2026123001", "홍길동", "60", Member.Role.USER);
        Files.delete(dir.resolve("secret"));
        ask(me).andExpect(status().isServiceUnavailable());
        Files.writeString(dir.resolve("secret"), "short");
        ask(me).andExpect(status().isServiceUnavailable());
        Files.writeString(dir.resolve("secret"), SECRET);
        ask(me).andExpect(status().isOk());
    }

    @Test void aMemberCannotAskWithoutEnd() throws Exception {
        Member me = save("2026123009", "홍길동", "60", Member.Role.USER);
        for (int i = 0; i < 30; i++) ask(me).andExpect(status().isOk());
        ask(me).andExpect(status().isTooManyRequests());
    }

    private ResultActions ask(Member member) throws Exception {
        return mvc.perform(post("/api/snowdrop/ticket").cookie(cookie(member)).header("Origin", ORIGIN));
    }

    private static String ticket(ResultActions answer) throws Exception {
        return new ObjectMapper().readTree(answer.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8)).path("ticket").asText();
    }

    /** The same check the app makes (snowdrop, Sso.kt). */
    private static JsonNode verified(String raw) throws Exception {
        String[] parts = raw.split("\\.");
        assertEquals(2, parts.length);
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(SECRET.getBytes(StandardCharsets.US_ASCII), "HmacSHA256"));
        assertEquals(Base64.getUrlEncoder().withoutPadding().encodeToString(mac.doFinal(parts[0].getBytes(StandardCharsets.US_ASCII))), parts[1]);
        return new ObjectMapper().readTree(Base64.getUrlDecoder().decode(parts[0]));
    }

    private Member save(String studentId, String name, String generation, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName(name);
        member.setGeneration(generation);
        member.setEmail(studentId + "@example.com");
        member.setPassword("test");
        member.setRole(role);
        return accounts.saveAndFlush(member);
    }

    private Cookie cookie(Member member) { return new Cookie("token", tokens.generateToken(member.getStudentId(), 0)); }
}
