package com.coms.backend.config;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.coms.backend.domain.Member;
import com.coms.backend.repository.AuditLogRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:operations-security-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/operations-security"
})
@AutoConfigureMockMvc
@Transactional
class OperationsSecurityIntegrationTest {

    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String NOTICE_BODY = """
            {"title":"공지","content":"내용","pinned":false,"category":"GENERAL"}
            """;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private MemberRepository memberRepository;

    @Autowired
    private AuditLogRepository auditLogRepository;

    @Autowired
    private JwtTokenProvider jwtTokenProvider;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private Cookie officerCookie;
    private Cookie userCookie;
    private Cookie vicePresidentCookie;
    private Cookie associateCookie;
    private Cookie adminCookie;

    @BeforeEach
    void setUp() {
        memberRepository.deleteAll();
        memberRepository.save(member("2026000001", Member.Role.OFFICER));
        memberRepository.save(member("2026000002", Member.Role.USER));
        memberRepository.save(member("2026000003", Member.Role.VICE_PRESIDENT));
        memberRepository.save(member("2026000004", Member.Role.ASSOCIATE));
        memberRepository.save(member("2026000005", Member.Role.ADMIN));
        officerCookie = authCookie("2026000001");
        userCookie = authCookie("2026000002");
        vicePresidentCookie = authCookie("2026000003");
        associateCookie = authCookie("2026000004");
        adminCookie = authCookie("2026000005");
    }

    @Test
    void clubRoomCodeIsMemberPlusWhileAssociatesStayOut() throws Exception {
        // 준회원 = identical to 회원 everywhere except below-USER gates: they can
        // read notices, but the club-room door code is 403.
        mockMvc.perform(get("/api/notices").cookie(associateCookie))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/club-room").cookie(associateCookie))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/club-room").cookie(userCookie))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/club-room").cookie(officerCookie))
                .andExpect(status().isOk());

        // 임원+ may rotate the code; 회원 may not.
        mockMvc.perform(put("/api/admin/club-room")
                        .cookie(userCookie)
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"doorCode\":\"0000\"}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(put("/api/admin/club-room")
                        .cookie(officerCookie)
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"doorCode\":\"0000\"}"))
                .andExpect(status().isOk());
    }

    @Test
    void associateCanWriteCommunityAndUseArchiveUploadRoute() throws Exception {
        mockMvc.perform(post("/api/community/posts").cookie(associateCookie).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"준회원 글\",\"content\":\"본문 내용\",\"category\":\"GENERAL\"}"))
                .andExpect(status().isCreated());
        assertThat(uploadArchive(associateCookie, "준회원 자료", "associate.pdf", "%PDF-1.4 associate")
                .path("title").asText()).isEqualTo("준회원 자료");
    }

    @Test
    void publicSettingsStayPublicWhilePrivateNoticesRequireMembership() throws Exception {
        mockMvc.perform(get("/api/site-settings"))
                .andExpect(status().isOk());
        String privateBody = mockMvc.perform(post("/api/notices")
                        .cookie(officerCookie).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content(NOTICE_BODY))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        long privateId = objectMapper.readTree(privateBody).get("id").asLong();
        mockMvc.perform(get("/api/notices"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isEmpty());
        mockMvc.perform(get("/api/notices/{id}", privateId)).andExpect(status().isNotFound());
        mockMvc.perform(get("/api/notices/{id}", privateId).cookie(userCookie)).andExpect(status().isOk());
    }

    @Test
    void publicSettingsAndSelectedNoticesAreAvailableToGuests() throws Exception {
        mockMvc.perform(get("/api/site-settings"))
                .andExpect(status().isOk());

        String privateBody = mockMvc.perform(post("/api/notices")
                        .cookie(officerCookie).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content(NOTICE_BODY))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        long privateId = objectMapper.readTree(privateBody).get("id").asLong();
        String publicBody = mockMvc.perform(post("/api/notices")
                        .cookie(officerCookie).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"공개 공지\",\"content\":\"내용\",\"publicVisible\":true}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        long publicId = objectMapper.readTree(publicBody).get("id").asLong();
        String realAuthor = objectMapper.readTree(publicBody).get("author").asText();
        assertThat(realAuthor).isNotEqualTo("COM's 운영진");

        mockMvc.perform(get("/api/notices"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(publicId))
                .andExpect(jsonPath("$[1]").doesNotExist())
                .andExpect(jsonPath("$[0].author").value("COM's 운영진"))
                .andExpect(jsonPath("$[0].authorStudentId").doesNotExist());
        mockMvc.perform(get("/api/notices").param("page", "0").param("size", "5"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].author").value("COM's 운영진"));
        mockMvc.perform(get("/api/notices/" + privateId)).andExpect(status().isNotFound());
        mockMvc.perform(get("/api/notices/" + publicId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.author").value("COM's 운영진"))
                .andExpect(jsonPath("$.authorStudentId").doesNotExist());
        mockMvc.perform(get("/api/notices/" + publicId).cookie(userCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.author").value(realAuthor));
        mockMvc.perform(get("/api/notices").cookie(userCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[1].id").exists());
    }

    @Test
    void regularMemberCannotPublishNotice() throws Exception {
        // 본문은 유효해야 한다 — URL 규칙이 authenticated() 로 내려간 뒤로는 검증이
        // @perm.has 보다 먼저 돌기 때문에, 빈 본문이면 403 이 아니라 400 이 난다.
        mockMvc.perform(post("/api/notices")
                        .cookie(userCookie)
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(NOTICE_BODY))
                .andExpect(status().isForbidden());
    }

    @Test
    void loweredUrlRulesStillRejectAnonymousRequests() throws Exception {
        // 권한 매트릭스로 옮긴 경로들의 URL 규칙을 authenticated() 로 낮췄다 —
        // 로그인하지 않은 요청은 여전히 전부 막혀야 한다 (세션 없음 = 401).
        mockMvc.perform(get("/api/club-room"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/notices")
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(NOTICE_BODY))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/admin/site-settings"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/admin/community/deleted-posts"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void sensitiveAdminBoundaryStaysPresidentOnlyForOfficersAndVicePresidents() throws Exception {
        // 매트릭스로 열 수 없는 경계 — 회원 관리/명부/모집/폰트/감사로그.
        for (Cookie cookie : new Cookie[]{officerCookie, vicePresidentCookie}) {
            mockMvc.perform(get("/api/admin/members").cookie(cookie))
                    .andExpect(status().isForbidden());
            mockMvc.perform(get("/api/admin/audit-logs").cookie(cookie))
                    .andExpect(status().isForbidden());
            mockMvc.perform(get("/api/admin/login-attempts").cookie(cookie))
                    .andExpect(status().isForbidden());
            mockMvc.perform(get("/api/admin/login-attempts/summary").cookie(cookie))
                    .andExpect(status().isForbidden());
            mockMvc.perform(get("/api/admin/permissions").cookie(cookie))
                    .andExpect(status().isForbidden());
        }
    }

    @Test
    void officerCanReachContentWritesButNotSensitiveAdminApis() throws Exception {
        mockMvc.perform(post("/api/notices")
                        .cookie(officerCookie)
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title":"임원 공지","content":"운영 안내","pinned":false,"category":"GENERAL"}
                                """))
                .andExpect(status().isCreated());

        mockMvc.perform(get("/api/admin/site-settings").cookie(officerCookie))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/admin/members").cookie(officerCookie))
                .andExpect(status().isForbidden());
    }

    @Test
    void directMemberCreationIsPresidentOnly() throws Exception {
        mockMvc.perform(post("/api/admin/members")
                        .cookie(vicePresidentCookie)
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "studentId":"2026123456",
                                  "name":"홍길동",
                                  "email":"hong@example.com",
                                  "password":"temporary-secret",
                                  "generation":"60",
                                  "role":"USER"
                                }
                                """))
                .andExpect(status().isForbidden());
    }

    @Test
    void presidentCreatesDirectMemberWithoutLoggingSecrets() throws Exception {
        mockMvc.perform(post("/api/admin/members")
                        .cookie(adminCookie)
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "studentId":"2026123456",
                                  "name":"홍길동",
                                  "email":"hong@example.com",
                                  "password":"1234",
                                  "generation":"60",
                                  "role":"USER",
                                  "department":"컴퓨터정보공학부",
                                  "phone":"01012345678"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.studentId").value("2026123456"))
                .andExpect(jsonPath("$.emailVerified").value(true))
                .andExpect(jsonPath("$.role").value("USER"));

        String detail = auditLogRepository.findAllByOrderByCreatedAtDesc(org.springframework.data.domain.PageRequest.of(0, 1))
                .getFirst()
                .getDetail();
        assertThat(detail).contains("targetStudentId=2026123456", "role=USER");
        assertThat(detail).doesNotContain("hong@example.com", "01012345678", "temporary-secret");
    }

    @Test
    void vicePresidentInheritsOfficerContentWritesViaRoleHierarchy() throws Exception {
        // The RoleHierarchy bean must make hasAnyRole("ADMIN","OFFICER") admit
        // VICE_PRESIDENT — this is the load-bearing assumption of the tier split.
        mockMvc.perform(post("/api/notices")
                        .cookie(vicePresidentCookie)
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title":"부회장 공지","content":"운영 안내","pinned":false,"category":"GENERAL"}
                                """))
                .andExpect(status().isCreated());

        mockMvc.perform(get("/api/admin/members").cookie(vicePresidentCookie))
                .andExpect(status().isForbidden());
    }

    @Test
    void archiveAuthorEditIsVicePresidentPlusOnly() throws Exception {
        mockMvc.perform(patch("/api/files/1/author")
                        .cookie(userCookie)
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"uploaderName\":\"홍길동\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(patch("/api/files/1/author")
                        .cookie(officerCookie)
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"uploaderName\":\"홍길동\"}"))
                .andExpect(status().isForbidden());

        // VP passes the security gate; 404 because file 1 doesn't exist here.
        mockMvc.perform(patch("/api/files/1/author")
                        .cookie(vicePresidentCookie)
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"uploaderName\":\"홍길동\"}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void archiveUpdateHttpAllowsOwnerPresidentAndGrantedEditorButRejectsUngrantedOfficer() throws Exception {
        JsonNode uploaded = uploadArchive(userCookie, "원제목", "old.pdf", "%PDF-1.4 old");
        long id = uploaded.get("id").asLong();
        String initialVersion = uploaded.get("contentVersion").asText();

        JsonNode ownerUpdated = objectMapper.readTree(mockMvc.perform(multipart("/api/files/{id}", id)
                        .file(new MockMultipartFile("file", "new.pdf", "application/pdf", "%PDF-1.4 new".getBytes()))
                        .param("title", "회원 수정")
                        .param("description", "회원 설명")
                        .param("category", "ACADEMIC_JOURNAL")
                        .cookie(userCookie)
                        .header("Origin", ORIGIN)
                        .with(request -> {
                            request.setMethod("PUT");
                            return request;
                        }))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value((int) id))
                .andExpect(jsonPath("$.uploadedBy").value("2026000002"))
                .andExpect(jsonPath("$.title").value("회원 수정"))
                .andExpect(jsonPath("$.category").value("ACADEMIC_JOURNAL"))
                .andReturn().getResponse().getContentAsString());
        assertThat(ownerUpdated.get("contentVersion").asText()).isNotEqualTo(initialVersion);

        mockMvc.perform(get("/api/files/{id}/download", id).cookie(userCookie))
                .andExpect(status().isOk())
                .andExpect(result -> assertThat(result.getResponse().getContentAsByteArray())
                        .isEqualTo("%PDF-1.4 new".getBytes()));

        mockMvc.perform(multipart("/api/files/{id}", id)
                        .param("title", "권한 없는 임원 수정")
                        .param("category", "GENERAL")
                        .cookie(officerCookie)
                        .header("Origin", ORIGIN)
                        .with(request -> {
                            request.setMethod("PUT");
                            return request;
                        }))
                .andExpect(status().isForbidden());

        mockMvc.perform(multipart("/api/files/{id}", id)
                        .param("title", "부회장 수정")
                        .param("category", "GENERAL")
                        .cookie(vicePresidentCookie)
                        .header("Origin", ORIGIN)
                        .with(request -> { request.setMethod("PUT"); return request; }))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("부회장 수정"));

        mockMvc.perform(multipart("/api/files/{id}", id)
                        .param("title", "회장 수정")
                        .param("category", "GENERAL")
                        .cookie(adminCookie)
                        .header("Origin", ORIGIN)
                        .with(request -> {
                            request.setMethod("PUT");
                            return request;
                        }))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("회장 수정"))
                .andExpect(jsonPath("$.uploadedBy").value("2026000002"));
    }

    @Test
    void archiveAuthorHttpRequiresAuthorChangeAndMakesReassignmentPresidentOnly() throws Exception {
        JsonNode uploaded = uploadArchive(userCookie, "작성자 테스트", "author.pdf", "%PDF-1.4 author");
        long id = uploaded.get("id").asLong();

        mockMvc.perform(patch("/api/files/{id}/author", id)
                        .cookie(vicePresidentCookie)
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"uploaderName\":\"표시 작성자\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.uploadedBy").value("2026000002"))
                .andExpect(jsonPath("$.uploaderName").value("표시 작성자"));

        mockMvc.perform(patch("/api/files/{id}/author", id)
                        .cookie(vicePresidentCookie)
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"studentId\":\"2026000001\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(patch("/api/files/{id}/author", id)
                        .cookie(adminCookie)
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"studentId\":\"2026000001\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.uploadedBy").value("2026000001"))
                .andExpect(jsonPath("$.uploaderName").value("OFFICER"));
    }

    @Test
    void noticeAuthorEditIsPresidentOnly() throws Exception {
        // 작성자 변경 is 회장 전용 — 부회장도 거부.
        mockMvc.perform(patch("/api/notices/1/author")
                        .cookie(vicePresidentCookie)
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"홍길동\"}"))
                .andExpect(status().isForbidden());

        // ADMIN passes the gate; 404 because notice 1 doesn't exist here.
        mockMvc.perform(patch("/api/notices/1/author")
                        .cookie(adminCookie)
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"홍길동\"}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void communityAuthorEditIsPresidentOnly() throws Exception {
        // 작성자 변경 is 회장 전용 — even 부회장 must be refused.
        mockMvc.perform(patch("/api/community/posts/1/author")
                        .cookie(vicePresidentCookie)
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"홍길동\"}"))
                .andExpect(status().isForbidden());
    }

    private Cookie authCookie(String studentId) {
        return new Cookie("token", jwtTokenProvider.generateToken(studentId, 0));
    }

    private JsonNode uploadArchive(Cookie cookie, String title, String filename, String bytes) throws Exception {
        String body = mockMvc.perform(multipart("/api/files")
                        .file(new MockMultipartFile("file", filename, "application/pdf", bytes.getBytes()))
                        .param("title", title)
                        .param("description", "설명")
                        .param("category", "GENERAL")
                        .cookie(cookie)
                        .header("Origin", ORIGIN))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body);
    }

    private Member member(String studentId, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName(role.name());
        member.setEmail(studentId + "@example.com");
        member.setPassword("unused");
        member.setRole(role);
        member.setEmailVerified(true);
        return member;
    }
}
