package com.coms.backend.controller;

import com.coms.backend.domain.ClubOfficer;
import com.coms.backend.domain.ClubOfficerTerm;
import com.coms.backend.domain.EligibleMember;
import com.coms.backend.domain.Member;
import com.coms.backend.repository.AuditLogRepository;
import com.coms.backend.repository.ClubOfficerRepository;
import com.coms.backend.repository.ClubOfficerTermRepository;
import com.coms.backend.repository.EligibleMemberRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.SiteSettingsService;
import jakarta.persistence.EntityManager;
import jakarta.servlet.http.Cookie;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFParagraph;
import org.apache.poi.xwpf.usermodel.XWPFTable;
import org.apache.poi.xwpf.usermodel.XWPFTableCell;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.io.ByteArrayInputStream;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:admin-club-appendix-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
@Transactional
class AdminClubAppendixTest {
    private static final String URL = "/api/admin/club-appendix";
    private static final String ORIGIN = "http://localhost:5173";

    @Autowired MockMvc mockMvc;
    @Autowired EligibleMemberRepository roster;
    @Autowired ClubOfficerTermRepository terms;
    @Autowired ClubOfficerRepository officers;
    @Autowired MemberRepository members;
    @Autowired AuditLogRepository auditLogs;
    @Autowired JwtTokenProvider tokens;
    @Autowired SiteSettingsService settings;
    @Autowired JdbcClient jdbc;
    @Autowired EntityManager entityManager;

    @Test
    void onlyThePresidentReachesTheAppendixAndTheBylaws() throws Exception {
        String body = "{\"text\":\"제 1 장 총칙\"}";
        mockMvc.perform(get(URL)).andExpect(status().isUnauthorized());
        mockMvc.perform(get(URL + "/bylaws")).andExpect(status().isUnauthorized());
        mockMvc.perform(put(URL + "/bylaws").header("Origin", ORIGIN).contentType("application/json").content(body))
                .andExpect(status().isUnauthorized());
        int n = 0;
        for (Member.Role role : List.of(Member.Role.ASSOCIATE, Member.Role.USER, Member.Role.OFFICER, Member.Role.VICE_PRESIDENT)) {
            Cookie cookie = account("202699200" + n++, role);
            mockMvc.perform(get(URL).cookie(cookie)).andExpect(status().isForbidden());
            mockMvc.perform(get(URL + "/bylaws").cookie(cookie)).andExpect(status().isForbidden());
            mockMvc.perform(put(URL + "/bylaws").cookie(cookie).header("Origin", ORIGIN)
                    .contentType("application/json").content(body)).andExpect(status().isForbidden());
        }
        mockMvc.perform(get(URL + "/bylaws").cookie(account("2026992009", Member.Role.ADMIN)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.text").value(""));
    }

    @Test
    void bylawsAreSavedForThePresidentAndNeverAppearInTheSiteSettings() throws Exception {
        Cookie admin = account("2026992010", Member.Role.ADMIN);
        mockMvc.perform(put(URL + "/bylaws").cookie(admin).header("Origin", ORIGIN).contentType("application/json")
                        .content("{\"text\":\"제 1 장 총칙\\r\\n제 1 조\\n비공개표식\\n\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.text").value("제 1 장 총칙\n제 1 조\n비공개표식"));
        mockMvc.perform(get("/api/site-settings")).andExpect(content().string(not(containsString("비공개표식"))));
        mockMvc.perform(get("/api/admin/site-settings").cookie(admin)).andExpect(content().string(not(containsString("비공개표식"))));
        assertThat(auditLogs.findAll()).anySatisfy(log -> {
            assertThat(log.getAction()).isEqualTo("ADMIN_CLUB_BYLAWS_UPDATE");
            assertThat(log.getDetail()).doesNotContain("비공개표식");
        });

        mockMvc.perform(put(URL + "/bylaws").cookie(admin).header("Origin", ORIGIN).contentType("application/json")
                .content("{\"text\":\"" + "가".repeat(50_001) + "\"}")).andExpect(status().isBadRequest());
        mockMvc.perform(put(URL + "/bylaws").cookie(admin).header("Origin", ORIGIN).contentType("application/json")
                .content("{}")).andExpect(status().isBadRequest());
    }

    @Test
    void theDocumentHoldsTheBylawsTheTermsFromTheFirstAndTheSortedDirectory() throws Exception {
        Cookie admin = account("2026992020", Member.Role.ADMIN);
        mockMvc.perform(put(URL + "/bylaws").cookie(admin).header("Origin", ORIGIN).contentType("application/json")
                .content("{\"text\":\"제 1 장 총칙\\n제 1 조\\n본 회는 <가상> & 동아리라 한다.\"}")).andExpect(status().isOk());
        member("나나나", "12", "01000000002", "b@example.test", null);
        member("가가가", "12기", "010-0000-0001 (가족)", null, null);
        member("다다다", "3", "02-123-4567", null, "1970 초대 회장 (기수 추정)");
        member("라라라", "3", null, null, "1971 부회장 (기수 추정)");
        member("마마마", null, null, "e@example.test", null);
        member("바바바", "4", null, "f@example.test", "1973 5대 회장 (기수 추정)");
        term("초대", 1970, 1, "다다다");
        term("장학회", 1971, 2, "라라라");
        ClubOfficerTerm latest = term("2대", 1972, 3, "나나나");
        officer(latest, ClubOfficer.OfficerRole.VICE_PRESIDENT, "가가가", 1);
        officer(latest, ClubOfficer.OfficerRole.VICE_PRESIDENT, "마마마", 2);

        byte[] bytes = mockMvc.perform(get(URL).cookie(admin)).andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CONTENT_TYPE, AdminClubAppendixController.DOCX))
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")))
                .andExpect(header().string(HttpHeaders.CONTENT_DISPOSITION, containsString("attachment")))
                .andReturn().getResponse().getContentAsByteArray();

        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(bytes))) {
            assertThat(doc.getParagraphs()).extracting(XWPFParagraph::getText)
                    .containsSubsequence("광운대학교 컴퓨터 연구회", "COM’s 회칙", "제 1 장 총칙", "제 1 조",
                            "본 회는 <가상> & 동아리라 한다.", "COM’s 역대 회장단", "COM’s 주소록");
            assertThat(rows(doc.getTables().get(0))).containsExactly(
                    List.of("", "", "년도", "회 장", "부 회 장"),
                    List.of("초대", "회장단 발족", "1970", "다다다", ""),
                    List.of("", "장학회 발족", "1971", "라라라", ""),
                    List.of("2대", "회장단 취임", "1972", "나나나", "가가가, 마마마"));
            // 라라라: 기수가 추정이고 연락처가 없어 주소록에서는 빠진다. 기수가 없는 사람은 맨 뒤.
            assertThat(rows(doc.getTables().get(1))).containsExactly(
                    List.of("다다다", "3", "", "02-123-4567"),
                    List.of("바바바", "4", "f@example.test", ""),
                    List.of("가가가", "12", "", "010-0000-0001 (가족)"),
                    List.of("나나나", "12", "b@example.test", "010-0000-0002"),
                    List.of("마마마", "", "e@example.test", ""));
            var body = doc.getDocument().getBody().getDomNode();
            assertThat(body.getLastChild().getLocalName()).isEqualTo("sectPr");
            // Parts the WordprocessingML schema requires but POI does not add by itself.
            for (XWPFTable table : doc.getTables()) {
                assertThat(table.getCTTbl().getTblGrid().sizeOfGridColArray()).isEqualTo(table.getRow(0).getTableCells().size());
            }
            var margin = doc.getDocument().getBody().getSectPr().getPgMar();
            assertThat(List.of(margin.xgetHeader() != null, margin.xgetFooter() != null, margin.xgetGutter() != null)).containsOnly(true);
        }
        assertThat(auditLogs.findAll()).anySatisfy(log -> {
            assertThat(log.getAction()).isEqualTo("ADMIN_CLUB_APPENDIX_EXPORT");
            assertThat(log.getDetail()).isEqualTo("members=5, terms=3");
        });
    }

    @Test
    void savingAnotherSettingDoesNotRestoreOlderBylaws() {
        settings.updateClubBylaws("옛 회칙");
        entityManager.flush();
        // Another request saves new bylaws after this one has already read the settings row.
        jdbc.sql("UPDATE site_settings SET club_bylaws = '새 회칙' WHERE id = 1").update();
        settings.updateClubRoomCode("1234");
        entityManager.flush();
        assertThat(jdbc.sql("SELECT club_bylaws FROM site_settings WHERE id = 1").query(String.class).single()).isEqualTo("새 회칙");
    }

    @Test
    void anEmptyClubStillProducesADocumentWithoutTheBylaws() throws Exception {
        byte[] bytes = mockMvc.perform(get(URL).cookie(account("2026992030", Member.Role.ADMIN)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(bytes))) {
            assertThat(doc.getParagraphs()).extracting(XWPFParagraph::getText).doesNotContain("COM’s 회칙")
                    .contains("COM’s 역대 회장단", "COM’s 주소록");
        }
    }

    private static List<List<String>> rows(XWPFTable table) {
        return table.getRows().stream().map(row -> row.getTableCells().stream().map(XWPFTableCell::getText).toList()).toList();
    }

    private void member(String name, String generation, String phone, String email, String officerHistory) {
        EligibleMember row = new EligibleMember();
        row.setName(name);
        row.setGeneration(generation);
        row.setPhone(phone);
        row.setEmail(email);
        row.setOfficerHistory(officerHistory);
        roster.saveAndFlush(row);
    }

    private ClubOfficerTerm term(String label, int year, int position, String president) {
        ClubOfficerTerm term = new ClubOfficerTerm();
        term.setLabel(label);
        term.setYear(year);
        term.setPosition(position);
        term.setNote("");
        term = terms.saveAndFlush(term);
        officer(term, ClubOfficer.OfficerRole.PRESIDENT, president, 0);
        return term;
    }

    private void officer(ClubOfficerTerm term, ClubOfficer.OfficerRole role, String name, int position) {
        ClubOfficer officer = new ClubOfficer();
        officer.setTermId(term.getId());
        officer.setRole(role);
        officer.setName(name);
        officer.setPosition(position);
        officers.saveAndFlush(officer);
    }

    private Cookie account(String studentId, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("계정");
        member.setEmail(studentId + "@example.com");
        member.setPassword("unused");
        member.setEmailVerified(true);
        member.setRole(role);
        members.saveAndFlush(member);
        return new Cookie("token", tokens.generateToken(studentId, member.getTokenVersion()));
    }
}
