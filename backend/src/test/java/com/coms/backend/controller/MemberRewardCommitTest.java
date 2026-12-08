package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.AdminService;
import com.coms.backend.service.CtfCatalog;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * What only happens once a transaction commits: stored files a row stopped pointing at are deleted, and members are
 * told about a reward. No test transaction here, so every request commits; each test cleans up after itself.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:member-reward-commit-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "spring.sql.init.schema-locations=classpath:db/migration/V120__club_forms.sql,classpath:db/migration/V121__external_opportunities.sql,classpath:db/migration/V136__opportunity_auto_approval.sql,classpath:db/init/attendance_code_lock.sql,classpath:db/migration/V139__ctf_solves.sql,classpath:db/migration/V142__member_profiles.sql,classpath:db/migration/V157__member_rewards.sql",
        "storage.location=./build/test-uploads/member-reward-commits"
})
@AutoConfigureMockMvc
class MemberRewardCommitTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final Path STORAGE = Path.of("./build/test-uploads/member-reward-commits");
    private static final List<String> HOLDERS = List.of("2099000061", "2099000062", "2099000063");
    private static final String OFFICER = "2099000069";

    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired JwtTokenProvider tokens;
    @Autowired JdbcClient jdbc;
    @Autowired AdminService admin;
    @MockitoBean CtfCatalog catalog;

    Cookie officer;

    @BeforeEach void members() {
        for (String id : HOLDERS) member(id, Member.Role.USER);
        officer = member(OFFICER, Member.Role.OFFICER);
    }

    @AfterEach void cleanUp() {
        jdbc.sql("DELETE FROM notifications").update();
        jdbc.sql("DELETE FROM reward_grants").update();
        jdbc.sql("DELETE FROM custom_rewards").update();
        jdbc.sql("DELETE FROM member_avatars").update();
    }

    @Test void withdrawalDeletesThePhotoFilesOnceItHasCommitted() throws Exception {
        String leaving = HOLDERS.getFirst();
        upload(multipart("/api/members/me/avatar"), cookie(leaving)).andExpect(status().isOk());
        List<String> files = jdbc.sql("SELECT small_name, large_name FROM member_avatars WHERE student_id = :id").param("id", leaving)
                .query((rs, n) -> List.of(rs.getString(1), rs.getString(2))).single();
        for (String name : files) {
            assertTrue(name.startsWith("avatar-"), name);
            assertTrue(Files.exists(STORAGE.resolve(name)), name);
        }

        admin.deleteByStudentId(leaving);

        for (String name : files) assertTrue(Files.notExists(STORAGE.resolve(name)), name);
        assertEquals(0L, jdbc.sql("SELECT COUNT(*) FROM member_avatars").query(Long.class).single());
    }

    @Test void replacedAndDeletedArtFilesGoOnceCommitted() throws Exception {
        Long id = createReward();
        upload(multipart("/api/admin/rewards/{id}/image", id), officer).andExpect(status().isOk());
        String first = imageName(id);
        assertTrue(Files.exists(STORAGE.resolve(first)));

        upload(multipart("/api/admin/rewards/{id}/image", id), officer).andExpect(status().isOk());
        String second = imageName(id);
        assertTrue(!second.equals(first) && Files.exists(STORAGE.resolve(second)));
        assertTrue(Files.notExists(STORAGE.resolve(first)), "the replaced art is deleted after the commit");

        mvc.perform(delete("/api/admin/rewards/{id}", id).cookie(officer).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        assertTrue(Files.notExists(STORAGE.resolve(second)), "a deleted reward's art is deleted after the commit");
    }

    @Test void onlyMembersWhoNewlyHoldARewardAreToldAndOnlyAfterTheCommit() throws Exception {
        Long id = createReward();
        grant(id, HOLDERS.subList(0, 2)).andExpect(status().isOk());
        grant(id, HOLDERS.subList(1, 3)).andExpect(status().isOk());

        // The second request found the second member already holding it: nobody is told twice.
        for (String holder : HOLDERS) assertEquals(1L, notes(holder), holder);
        assertEquals("/rewards", jdbc.sql("SELECT accept_url FROM notifications WHERE recipient_student_id = :id")
                .param("id", HOLDERS.getFirst()).query(String.class).single());
    }

    @Test void concurrentGrantsOfOneRewardNeverFailOnTheUniqueKey() throws Exception {
        Long id = createReward();
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(4);
        try {
            List<Future<MockHttpServletResponse>> results = new ArrayList<>();
            for (int i = 0; i < 4; i++) {
                Callable<MockHttpServletResponse> request = () -> {
                    start.await();
                    return grant(id, HOLDERS).andReturn().getResponse();
                };
                results.add(pool.submit(request));
            }
            start.countDown();
            Set<String> granted = new HashSet<>();
            int grantedTotal = 0;
            for (Future<MockHttpServletResponse> result : results) {
                MockHttpServletResponse response = result.get();
                assertEquals(200, response.getStatus(), response.getContentAsString());
                List<String> ids = com.jayway.jsonpath.JsonPath.read(response.getContentAsString(), "$.granted");
                granted.addAll(ids);
                grantedTotal += ids.size();
            }
            assertEquals(Set.copyOf(HOLDERS), granted);
            assertEquals(HOLDERS.size(), grantedTotal, "each member is granted by exactly one request");
        } finally {
            pool.shutdownNow();
        }
        assertEquals(3L, jdbc.sql("SELECT COUNT(*) FROM reward_grants WHERE reward_id = :id").param("id", id).query(Long.class).single());
        for (String holder : HOLDERS) assertEquals(1L, notes(holder), holder);
    }

    private long notes(String studentId) {
        return jdbc.sql("SELECT COUNT(*) FROM notifications WHERE recipient_student_id = :id").param("id", studentId).query(Long.class).single();
    }

    private String imageName(Long id) {
        return jdbc.sql("SELECT image_name FROM custom_rewards WHERE id = :id").param("id", id).query(String.class).single();
    }

    private Long createReward() throws Exception {
        String json = mvc.perform(post("/api/admin/rewards").cookie(officer).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"BADGE\",\"name\":\"금상\",\"description\":\"\",\"rarity\":\"EPIC\",\"artKey\":\"badge:contest:gold\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return ((Number) com.jayway.jsonpath.JsonPath.read(json, "$.id")).longValue();
    }

    private ResultActions grant(Long id, List<String> studentIds) throws Exception {
        return mvc.perform(post("/api/admin/rewards/{id}/grants", id).cookie(officer).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"studentIds\":[\"" + String.join("\",\"", studentIds) + "\"],\"reason\":\"2026 교내 대회\"}"));
    }

    private ResultActions upload(org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder request, Cookie who) throws Exception {
        BufferedImage image = new BufferedImage(120, 80, BufferedImage.TYPE_INT_RGB);
        ByteArrayOutputStream png = new ByteArrayOutputStream();
        ImageIO.write(image, "png", png);
        // MockMvc does not compute a multipart Content-Length; a browser always sends one.
        return mvc.perform(request.file(new MockMultipartFile("file", "a.png", "image/png", png.toByteArray()))
                .cookie(who).header("Origin", ORIGIN).with(r -> { r.setContent(new byte[1024]); return r; }));
    }

    private Cookie cookie(String studentId) {
        return new Cookie("token", tokens.generateToken(studentId, 0));
    }

    private Cookie member(String studentId, Member.Role role) {
        if (members.findByStudentId(studentId).isEmpty()) {
            Member member = new Member();
            member.setStudentId(studentId);
            member.setName("회원 " + studentId.substring(8));
            member.setEmail(studentId + "@example.invalid");
            member.setPassword("unused");
            member.setRole(role);
            member.setEmailVerified(true);
            members.saveAndFlush(member);
        }
        return cookie(studentId);
    }
}
