package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.StudyGroup;
import com.coms.backend.domain.StudyGroupMember;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.StudyGroupMemberRepository;
import com.coms.backend.repository.StudyGroupRepository;
import com.coms.backend.security.JwtTokenProvider;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:study-course-progress-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/study-course-progress"
})
@AutoConfigureMockMvc
@Transactional
class StudyCourseProgressIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String LEADER = "2026120601";
    private static final String MEMBER = "2026120602";
    private static final String PENDING = "2026120603";
    private static final String OUTSIDE = "2026120604";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider tokens;
    @Autowired MemberRepository accounts;
    @Autowired StudyGroupRepository groups;
    @Autowired StudyGroupMemberRepository memberships;
    @Autowired JdbcClient jdbc;

    @BeforeEach void setUp() {
        save(LEADER);
        save(MEMBER);
        save(PENDING);
        save(OUTSIDE);
    }

    @Test void completionIsAccountScopedValidatedAndRetryable() throws Exception {
        mvc.perform(get("/api/study-progress/sql")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/study-progress/sql").cookie(cookie(MEMBER)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.chapters").isEmpty());

        for (int attempt = 0; attempt < 2; attempt++) {
            mvc.perform(put("/api/study-progress/sql/chapters/start").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                    .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":true}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.chapters[0]").value("start"));
        }
        mvc.perform(put("/api/study-progress/sql/practices/sql-start-activities").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":true}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.practices[0]").value("sql-start-activities"));
        mvc.perform(put("/api/study-progress/app/practices/app-flow-attendee-route").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":true}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.practices[0]").value("app-flow-attendee-route"));
        mvc.perform(get("/api/study-progress").cookie(cookie(MEMBER)))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].courseId").value("app"))
                .andExpect(jsonPath("$[1].courseId").value("sql"));
        mvc.perform(get("/api/study-progress/sql").cookie(cookie(OUTSIDE)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.chapters").isEmpty());
        mvc.perform(get("/api/study-progress").cookie(cookie(OUTSIDE)))
                .andExpect(status().isOk()).andExpect(jsonPath("$").isEmpty());

        mvc.perform(put("/api/study-progress/sql/chapters/fake").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":true}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/study-progress/sql/practices/git-start-activities").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":true}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/study-progress/sql/practices/sql-start-fabricated").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":true}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/study-progress/sql/practices/sql-start-activities").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":false}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/study-progress/sql/merge").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"chapters\":[\"read\",\"fake\"],\"practices\":[]}"))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/study-progress/sql").cookie(cookie(MEMBER)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.chapters.length()").value(1));

        mvc.perform(put("/api/study-progress/sql/chapters/start").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":false}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.chapters").isEmpty());
        mvc.perform(put("/api/study-progress/sql/merge").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"chapters\":[\"start\",\"read\"],\"practices\":[]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.chapters.length()").value(2))
                .andExpect(jsonPath("$.practices.length()").value(1));
    }

    @Test void foundationCoursesAcceptTheirOwnChaptersAndPracticesOnly() throws Exception {
        mvc.perform(put("/api/study-progress/cs-basics/chapters/cs_hex").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":true}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.chapters[0]").value("cs_hex"));
        mvc.perform(put("/api/study-progress/linux-basics/chapters/lx_perm").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":true}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.chapters[0]").value("lx_perm"));
        mvc.perform(put("/api/study-progress/cs-basics/practices/cs-basics-cs_hex-hex-bits").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":true}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.practices[0]").value("cs-basics-cs_hex-hex-bits"));
        // A chapter of the other foundation course, and a made-up chapter, are not accepted.
        mvc.perform(put("/api/study-progress/cs-basics/chapters/lx_perm").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":true}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/study-progress/linux-basics/chapters/fake").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":true}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/study-progress/linux-basics/practices/cs-basics-cs_hex-hex-bits").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":true}"))
                .andExpect(status().isBadRequest());
    }

    @Test void courseListPutsTheMostRecentlyWorkedCourseFirst() throws Exception {
        // Alphabetical order would put app before sql; the course touched last comes first instead.
        mvc.perform(put("/api/study-progress/app/practices/app-flow-attendee-route").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":true}")).andExpect(status().isOk());
        mvc.perform(put("/api/study-progress/sql/chapters/start").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":true}")).andExpect(status().isOk());
        mvc.perform(get("/api/study-progress").cookie(cookie(MEMBER)))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].courseId").value("sql"))
                .andExpect(jsonPath("$[0].chapters[0]").value("start"))
                .andExpect(jsonPath("$[1].courseId").value("app"))
                .andExpect(jsonPath("$[1].practices[0]").value("app-flow-attendee-route"));
        jdbc.sql("UPDATE study_course_progress SET completed_at = DATEADD('DAY', -1, CURRENT_TIMESTAMP) WHERE student_id = :id AND course_id = 'sql'")
                .param("id", MEMBER).update();
        mvc.perform(get("/api/study-progress").cookie(cookie(MEMBER)))
                .andExpect(jsonPath("$[0].courseId").value("app")).andExpect(jsonPath("$[1].courseId").value("sql"));
    }

    @Test void groupLeaderSeesOnlyApprovedCurrentRosterAndAccountDeletionPurgesProgress() throws Exception {
        StudyGroup group = new StudyGroup();
        group.setName("SQL 모임");
        group.setTerm("2026 겨울");
        group.setCreatedBy(LEADER);
        group.setLeaderStudentId(LEADER);
        group.setStatus(StudyGroup.Status.ACTIVE);
        group = groups.saveAndFlush(group);
        membership(group.getId(), LEADER, StudyGroupMember.Status.APPROVED);
        membership(group.getId(), MEMBER, StudyGroupMember.Status.APPROVED);
        membership(group.getId(), PENDING, StudyGroupMember.Status.PENDING);

        for (String id : new String[]{MEMBER, PENDING, OUTSIDE}) {
            mvc.perform(put("/api/study-progress/sql/chapters/start").cookie(cookie(id)).header("Origin", ORIGIN)
                    .contentType(MediaType.APPLICATION_JSON).content("{\"completed\":true}"))
                    .andExpect(status().isOk());
        }

        mvc.perform(get("/api/study-groups/{id}/course-progress", group.getId()).param("courseId", "sql"))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/study-groups/{id}/course-progress", group.getId()).param("courseId", "sql").cookie(cookie(MEMBER)))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/study-groups/{id}/course-progress", group.getId()).param("courseId", "sql").cookie(cookie(OUTSIDE)))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/study-groups/{id}/course-progress", group.getId()).param("courseId", "sql").cookie(cookie(LEADER)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[1].name").value(MEMBER))
                .andExpect(jsonPath("$[1].chaptersDone").value(1))
                // no stored generation: the student id's admission year gives it (2026 - 1966)
                .andExpect(jsonPath("$[1].generation").value("60"));

        Member demoted = accounts.findByStudentId(MEMBER).orElseThrow();
        demoted.setRole(Member.Role.ASSOCIATE);
        accounts.saveAndFlush(demoted);
        mvc.perform(get("/api/study-groups/{id}/course-progress", group.getId()).param("courseId", "sql").cookie(cookie(LEADER)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1));
        demoted.setRole(Member.Role.USER);
        accounts.saveAndFlush(demoted);

        memberships.deleteByGroupIdAndStudentId(group.getId(), MEMBER);
        mvc.perform(get("/api/study-groups/{id}/course-progress", group.getId()).param("courseId", "sql").cookie(cookie(LEADER)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1));

        accounts.delete(accounts.findByStudentId(MEMBER).orElseThrow());
        accounts.flush();
        int remaining = jdbc.sql("SELECT COUNT(*) FROM study_course_progress WHERE student_id = :id")
                .param("id", MEMBER).query(Integer.class).single();
        assertThat(remaining).isZero();
    }

    private void save(String studentId) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName(studentId);
        member.setEmail(studentId + "@example.com");
        member.setPassword("test");
        member.setRole(Member.Role.USER);
        accounts.saveAndFlush(member);
    }

    private void membership(Long groupId, String studentId, StudyGroupMember.Status status) {
        StudyGroupMember entry = new StudyGroupMember();
        entry.setGroupId(groupId);
        entry.setStudentId(studentId);
        entry.setStatus(status);
        memberships.saveAndFlush(entry);
    }

    private Cookie cookie(String studentId) { return new Cookie("token", tokens.generateToken(studentId, 0)); }
}
