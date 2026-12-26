package com.coms.backend.controller;

import com.coms.backend.domain.BannedStudent;
import com.coms.backend.domain.Member;
import com.coms.backend.dto.CtfDto.CtfArtifact;
import com.coms.backend.dto.MemberRewardDto;
import com.coms.backend.repository.BannedStudentRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.AdminService;
import com.coms.backend.service.CtfCatalog;
import com.coms.backend.service.MemberRewardService;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.util.List;

import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:member-profile-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "spring.sql.init.schema-locations=classpath:db/migration/V120__club_forms.sql,classpath:db/migration/V121__external_opportunities.sql,classpath:db/migration/V136__opportunity_auto_approval.sql,classpath:db/init/attendance_code_lock.sql,classpath:db/migration/V139__ctf_solves.sql,classpath:db/migration/V142__member_profiles.sql,classpath:db/migration/V158__member_rewards.sql",
        "storage.location=./build/test-uploads/member-profile"
})
@AutoConfigureMockMvc
@Transactional
class MemberProfileIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String OWNER = "2099000041";
    private static final String OTHER = "2099000042";

    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired JwtTokenProvider tokens;
    @Autowired JdbcClient jdbc;
    @Autowired AdminService admin;
    @Autowired MemberRewardService rewards;
    @Autowired BannedStudentRepository banned;
    @MockitoBean CtfCatalog catalog;

    Cookie owner;
    Cookie other;

    @BeforeEach void members() {
        owner = member(OWNER, "프로필 주인", Member.Role.USER);
        other = member(OTHER, "다른 회원", Member.Role.ASSOCIATE);
    }

    @Test void sweepingStudentIdsThroughTheResolverIsStopped() throws Exception {
        Cookie sweeper = member("2099000555", "훑는 회원", Member.Role.ASSOCIATE);
        for (int i = 0; i < 20; i++) mvc.perform(get("/api/member-profile-ids/{id}", "20990005" + (10 + i)).cookie(sweeper));
        mvc.perform(get("/api/member-profile-ids/{id}", OWNER).cookie(sweeper)).andExpect(status().isTooManyRequests());
        // another member is not affected
        mvc.perform(get("/api/member-profile-ids/{id}", OWNER).cookie(other)).andExpect(status().isOk());
    }

    @Test void profileAddressIsARandomIdAndTheOldStudentIdFormResolvesOnlyForMembers() throws Exception {
        String id = pid(OWNER);
        org.junit.jupiter.api.Assertions.assertTrue(com.coms.backend.domain.ProfileIds.isValid(id));
        org.junit.jupiter.api.Assertions.assertFalse(id.contains(OWNER));
        mvc.perform(get("/api/member-profile-ids/{id}", OWNER)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/member-profile-ids/{id}", OWNER).cookie(other)).andExpect(status().isOk())
                .andExpect(jsonPath("$.profileId").value(id)).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(get("/api/member-profile-ids/{id}", "2099999999").cookie(other)).andExpect(status().isNotFound());
        // the profile itself no longer answers to a student id, and its own answer carries the profile id, not the student id
        mvc.perform(get("/api/members/{id}/profile", OWNER).cookie(other)).andExpect(status().isNotFound());
        String body = mvc.perform(get("/api/members/{id}/profile", id).cookie(other)).andExpect(status().isOk())
                .andExpect(jsonPath("$.profileId").value(id)).andReturn().getResponse().getContentAsString();
        org.junit.jupiter.api.Assertions.assertFalse(body.contains(OWNER));
    }

    @Test void onlyMembersReadAndNoOneEditsAnotherProfile() throws Exception {
        mvc.perform(get("/api/members/{id}/profile", pid(OWNER))).andExpect(status().isUnauthorized());
        mvc.perform(put("/api/members/me/profile").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isUnauthorized());

        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(other))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", containsString("private")))
                .andExpect(jsonPath("$.name").value("프로필 주인"))
                .andExpect(jsonPath("$.mine").value(false))
                .andExpect(jsonPath("$.headline").value(""))
                .andExpect(jsonPath("$.color").value("blue"))
                .andExpect(jsonPath("$.ctf.solved").value(0))
                .andExpect(jsonPath("$.study.coursesCompleted").value(0));
        mvc.perform(get("/api/members/{id}/profile", "2099999999").cookie(other)).andExpect(status().isNotFound());

        save(owner, body("반가워요", "알고리즘을 좋아합니다.", "[\"알고리즘\",\"CTF\"]",
                "[{\"type\":\"GITHUB\",\"url\":\"https://github.com/example\"}]", "teal", "[]"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mine").value(true))
                .andExpect(jsonPath("$.headline").value("반가워요"));

        // The edit path has no student id in it: another member's PUT lands on their own profile, never on the owner's.
        save(other, body("다른 사람", "", "[]", "[]", "rose", "[]")).andExpect(status().isOk());
        mvc.perform(put("/api/members/{id}/profile", OWNER).cookie(other).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content(body("가로채기", "", "[]", "[]", "rose", "[]")))
                .andExpect(status().isMethodNotAllowed());

        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(other))
                .andExpect(jsonPath("$.headline").value("반가워요"))
                .andExpect(jsonPath("$.bio").value("알고리즘을 좋아합니다."))
                .andExpect(jsonPath("$.interests[1]").value("CTF"))
                .andExpect(jsonPath("$.links[0].url").value("https://github.com/example"))
                .andExpect(jsonPath("$.color").value("teal"));
        mvc.perform(get("/api/members/{id}/profile", pid(OTHER)).cookie(owner))
                .andExpect(jsonPath("$.headline").value("다른 사람"))
                .andExpect(jsonPath("$.color").value("rose"));
    }

    @Test void refusesTooLongTextBadLinksAndUnknownChoices() throws Exception {
        String ok = "[]";
        save(owner, body("가".repeat(61), "", ok, ok, "blue", ok)).andExpect(status().isBadRequest());
        save(owner, body("", "가".repeat(501), ok, ok, "blue", ok)).andExpect(status().isBadRequest());
        save(owner, body("", "", "[\"알고리즘\",\"웹\",\"앱\",\"보안\",\"CTF\",\"AI\"]", ok, "blue", ok)).andExpect(status().isBadRequest());
        save(owner, body("", "", "[\"요리\"]", ok, "blue", ok)).andExpect(status().isBadRequest());
        save(owner, body("", "", "[\"웹\",\"웹\"]", ok, "blue", ok)).andExpect(status().isBadRequest());
        save(owner, body("", "", ok, ok, "#ff0000", ok)).andExpect(status().isBadRequest());
        for (String url : List.of("http://example.com", "javascript:alert(1)", "https://", "ftp://example.com", "https://user:pw@example.com/",
                "example.com", "https://exa mple.com", "https://example.com/" + "a".repeat(200)))
            save(owner, body("", "", ok, link("BLOG", url), "blue", ok))
                    .andExpect(status().isBadRequest());
        save(owner, body("", "", ok, link("BLOG", "https://example.com:99999/"), "blue", ok)).andExpect(status().isBadRequest());
        save(owner, body("", "", ok, link("GITHUB", "https://github.com:0/user"), "blue", ok)).andExpect(status().isBadRequest());
        // A raw direction override (here behind a %FF that will not decode) would make the label read backwards.
        for (String url : List.of("https://evil.com/%FF\\u202Emoc.buhtig//", "https://example.com/\\u2066x", "https://example.com/\\u2028x"))
            save(owner, body("", "", ok, link("OTHER", url), "blue", ok)).andExpect(status().isBadRequest());
        save(owner, body("", "", ok, "[{\"type\":\"BLOG\",\"url\":\"https://example.com/a\"},{\"type\":\"OTHER\",\"url\":\"https://example.com/a\"}]", "blue", ok))
                .andExpect(status().isBadRequest());
        // A GitHub link must name github.com itself: not a lookalike host, not userinfo in front of another host, not the
        // trailing-dot form, and not HTTPS:// either, since the scheme is compared exactly.
        for (String url : List.of("https://gitlab.com/example", "https://github.com.evil.com/x", "https://github.com@evil.com/",
                "https://github.com./x", "HTTPS://github.com/x"))
            save(owner, body("", "", ok, link("GITHUB", url), "blue", ok)).andExpect(status().isBadRequest());
        save(owner, body("", "", ok, link("BOJ", "https://evil.example/solved.ac"), "blue", ok)).andExpect(status().isBadRequest());
        save(owner, body("", "", ok, link("FACEBOOK", "https://facebook.com/x"), "blue", ok)).andExpect(status().isBadRequest());
        String nine = "[" + String.join(",", List.of(1, 2, 3, 4, 5, 6, 7, 8, 9).stream()
                .map(n -> "{\"type\":\"WEBSITE\",\"url\":\"https://example.com/" + n + "\"}").toList()) + "]";
        save(owner, body("", "", ok, nine, "blue", ok)).andExpect(status().isBadRequest());

        save(owner, body("", "", ok, "[{\"type\":\"BOJ\",\"url\":\"https://solved.ac/profile/example\"},{\"type\":\"BLOG\",\"url\":\"https://blog.example.com/글\"}]", "blue", ok))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.links.length()").value(2));
    }

    @Test void eachLinkTypeTakesItsOwnHostsAndAnEmailIsOneMailtoAddress() throws Exception {
        String ok = "[]";
        String eight = "[" + String.join(",", List.of(
                "{\"type\":\"GITHUB\",\"url\":\"https://github.com/example\"}",
                "{\"type\":\"INSTAGRAM\",\"url\":\"https://www.instagram.com/example\"}",
                "{\"type\":\"EMAIL\",\"url\":\"example@kw.ac.kr\"}",
                "{\"type\":\"TISTORY\",\"url\":\"https://example.tistory.com/\"}",
                "{\"type\":\"VELOG\",\"url\":\"https://velog.io/@example\"}",
                "{\"type\":\"LINKEDIN\",\"url\":\"https://kr.linkedin.com/in/example\"}",
                "{\"type\":\"YOUTUBE\",\"url\":\"https://youtu.be/abc\"}",
                "{\"type\":\"NOTION\",\"url\":\"https://example.notion.site/page\"}")) + "]";
        save(owner, body("", "", ok, eight, "blue", ok))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.links.length()").value(8))
                .andExpect(jsonPath("$.links[2].url").value("mailto:example@kw.ac.kr"))
                .andExpect(jsonPath("$.links[6].type").value("YOUTUBE"));
        // The first version's OTHER is still taken and saved as WEBSITE; BLOG and WEBSITE take any https host.
        save(owner, body("", "", ok, "[{\"type\":\"OTHER\",\"url\":\"https://example.com/\"},{\"type\":\"BLOG\",\"url\":\"https://blog.example.com/\"},"
                + "{\"type\":\"BOJ\",\"url\":\"https://www.acmicpc.net/user/example\"},{\"type\":\"EMAIL\",\"url\":\"mailto:a.b+c@example.com\"}]", "blue", ok))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.links[0].type").value("WEBSITE"))
                .andExpect(jsonPath("$.links[3].url").value("mailto:a.b+c@example.com"));

        for (String[] bad : List.of(
                new String[]{"INSTAGRAM", "https://instagram.com.evil.com/x"}, new String[]{"INSTAGRAM", "https://evil.com/instagram.com"},
                new String[]{"TISTORY", "https://tistory.com.evil.com/"}, new String[]{"TISTORY", "https://eviltistory.com/"},
                new String[]{"VELOG", "https://velog.io.evil.com/@x"}, new String[]{"LINKEDIN", "https://notlinkedin.com/in/x"},
                new String[]{"YOUTUBE", "https://youtube.com.evil.com/watch"}, new String[]{"NOTION", "https://notion.site.evil.com/x"},
                new String[]{"NOTION", "http://example.notion.site/x"}, new String[]{"WEBSITE", "javascript:alert(1)"},
                new String[]{"EMAIL", "https://example.com"}, new String[]{"EMAIL", "not-an-address"}, new String[]{"EMAIL", "a@b"},
                new String[]{"EMAIL", "mailto:a@example.com?subject=hi"}, new String[]{"EMAIL", "a@example.com,b@example.com"},
                new String[]{"EMAIL", "Name <a@example.com>"}, new String[]{"EMAIL", "javascript:a@example.com"}))
            save(owner, body("", "", ok, link(bad[0], bad[1]), "blue", ok)).andExpect(status().isBadRequest());
        // An address typed twice, once with mailto:, is the same link.
        save(owner, body("", "", ok, "[{\"type\":\"EMAIL\",\"url\":\"a@example.com\"},{\"type\":\"EMAIL\",\"url\":\"mailto:a@example.com\"}]", "blue", ok))
                .andExpect(status().isBadRequest());
    }

    @Test void cleansControlAndDirectionCharactersButKeepsMarkupAsText() throws Exception {
        save(owner, body("한 줄\\u2028\\u0007  소\\u061C개\\u202E", "<script>alert(1)</script>\\r\\n\\n\\n\\n둘째\\u2029 줄", "[]", "[]", "blue", "[]"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.headline").value("한 줄 소개"))
                .andExpect(jsonPath("$.bio").value("<script>alert(1)</script>\n\n둘째 줄"));
    }

    @Test void anUnsavedProfileStartsFromTheInterestsPickedAtSignup() throws Exception {
        Member signedUp = members.findByStudentId(OWNER).orElseThrow();
        signedUp.setInterests("웹,아두이노,기타:게임,요리");
        members.saveAndFlush(signedUp);
        Member legacy = members.findByStudentId(OTHER).orElseThrow();
        legacy.setInterests("웹, 기타: 알고리즘 / 디자인");
        members.saveAndFlush(legacy);

        // 아두이노 is the profile's 임베디드; a 기타 value counts when it names a profile interest; 요리 is not one.
        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(other))
                .andExpect(jsonPath("$.interests", contains("웹", "임베디드", "게임")));
        mvc.perform(get("/api/members/{id}/profile", pid(OTHER)).cookie(owner))
                .andExpect(jsonPath("$.interests", contains("웹", "알고리즘", "디자인")));

        // Once saved, the profile's own list stands, an emptied one included; the signup value is left as stored.
        save(owner, body("", "", "[]", "[]", "blue", "[]")).andExpect(status().isOk()).andExpect(jsonPath("$.interests.length()").value(0));
        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(other)).andExpect(jsonPath("$.interests.length()").value(0));
        assertEquals("웹,아두이노,기타:게임,요리", members.findByStudentId(OWNER).orElseThrow().getInterests());
    }

    @Test void withdrawalRemovesTheProfile() throws Exception {
        save(owner, body("반가워요", "", "[\"웹\"]", "[]", "teal", "[]")).andExpect(status().isOk());
        assertEquals(1, profileRows(OWNER));

        admin.deleteByStudentId(OWNER);
        members.flush();

        assertEquals(0, profileRows(OWNER));
    }

    @Test void studyCountsOnlyItemsTheCourseStillOffers() throws Exception {
        String insert = "INSERT INTO study_course_progress (student_id, course_id, item_type, item_id, completed_at) VALUES (:id, :course, :type, :item, :at)";
        jdbc.sql(insert).param("id", OWNER).param("course", "sql").param("type", "CHAPTER").param("item", "start")
                .param("at", Timestamp.valueOf("2026-01-01 10:00:00")).update();
        // Newer rows for git, none of which git offers: a retired chapter, a retired practice, another course's practice.
        for (String[] row : List.of(new String[]{"CHAPTER", "retired"}, new String[]{"PRACTICE", "git-retired"}, new String[]{"PRACTICE", "app-check-keyboard-check"}))
            jdbc.sql(insert).param("id", OWNER).param("course", "git").param("type", row[0]).param("item", row[1])
                    .param("at", Timestamp.valueOf("2026-02-01 10:00:00")).update();

        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(other))
                .andExpect(jsonPath("$.study.courses.length()").value(1))
                .andExpect(jsonPath("$.study.courses[0].courseId").value("sql"))
                .andExpect(jsonPath("$.study.chaptersDone").value(1))
                .andExpect(jsonPath("$.study.practicesDone").value(0));
    }

    @Test void featuredBadgesMustBeEarned() throws Exception {
        for (String spoof : List.of("[\"community:veteran\"]", "[\"ctf:0\"]", "[\"study:sql\"]", "[\"anything\"]"))
            save(owner, body("", "", "[]", "[]", "blue", spoof)).andExpect(status().isBadRequest());

        var challenge = new CtfCatalog.Source("web-sample-record", 7, "가상 기록 찾기", "WEB", "BEGINNER", 8, "요약", "설명", "힌트", "COMS{...}",
                List.of(new CtfArtifact("example.txt", "synthetic example")), "0".repeat(64));
        when(catalog.get("web-sample-record")).thenReturn(challenge);
        jdbc.sql("INSERT INTO ctf_solves (student_id, challenge_id) VALUES (:id, 'web-sample-record')").param("id", OWNER).update();
        for (String chapter : List.of("start", "read", "join", "practice", "analysis", "integrity"))
            jdbc.sql("INSERT INTO study_course_progress (student_id, course_id, item_type, item_id, completed_at) VALUES (:id, 'sql', 'CHAPTER', :chapter, CURRENT_TIMESTAMP)")
                    .param("id", OWNER).param("chapter", chapter).update();

        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(other))
                .andExpect(jsonPath("$.ctf.solved").value(1))
                .andExpect(jsonPath("$.ctf.byCategory.WEB").value(1))
                .andExpect(jsonPath("$.ctf.recent[0].number").value(7))
                .andExpect(jsonPath("$.study.chaptersDone").value(6))
                .andExpect(jsonPath("$.study.coursesCompleted").value(1))
                .andExpect(jsonPath("$.study.courses[0].courseId").value("sql"))
                .andExpect(jsonPath("$.badges[?(@.id == 'ctf:1')].label").value("CTF 실버"))
                .andExpect(jsonPath("$.badges[?(@.id == 'study:sql')].kind").value("STUDY"));

        save(owner, body("", "", "[]", "[]", "blue", "[\"study:sql\",\"ctf:1\"]"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.featuredBadges[0]").value("study:sql"))
                .andExpect(jsonPath("$.featuredBadges[1]").value("ctf:1"));
        save(owner, body("", "", "[]", "[]", "blue", "[\"study:sql\",\"study:sql\"]")).andExpect(status().isBadRequest());
        // The other member has none of the owner's badges.
        save(other, body("", "", "[]", "[]", "blue", "[\"ctf:1\"]")).andExpect(status().isBadRequest());

        // A save that leaves the featured badges out keeps them: the form sends them only when they changed there,
        // so it never undoes a choice made on the rewards page meanwhile. An empty list still clears them.
        save(owner, "{\"headline\":\"바뀐 소개\",\"bio\":\"\",\"interests\":[],\"links\":[],\"color\":\"teal\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.headline").value("바뀐 소개"))
                .andExpect(jsonPath("$.featuredBadges", org.hamcrest.Matchers.contains("study:sql", "ctf:1")));
        save(owner, body("", "", "[]", "[]", "blue", "[]")).andExpect(jsonPath("$.featuredBadges.length()").value(0));
    }

    @Test void anEmailAddressMayBe254CharactersWithTheMailtoCountedOnce() throws Exception {
        String domain = "b".repeat(63) + "." + "c".repeat(63) + "." + "d".repeat(58) + ".kr";
        String address = "a".repeat(64) + "@" + domain;
        assertEquals(254, address.length());
        save(owner, body("", "", "[]", link("EMAIL", address), "blue", "[]"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.links[0].url").value("mailto:" + address));
        save(owner, body("", "", "[]", link("EMAIL", "mailto:" + address), "blue", "[]")).andExpect(status().isOk());
        String longer = "a".repeat(64) + "@d" + domain;
        save(owner, body("", "", "[]", link("EMAIL", longer), "blue", "[]")).andExpect(status().isBadRequest());
        save(owner, body("", "", "[]", link("EMAIL", "mailto:" + longer), "blue", "[]")).andExpect(status().isBadRequest());
        // A web address keeps its 200.
        save(owner, body("", "", "[]", link("WEBSITE", "https://example.com/" + "x".repeat(180)), "blue", "[]")).andExpect(status().isOk());
        save(owner, body("", "", "[]", link("WEBSITE", "https://example.com/" + "x".repeat(181)), "blue", "[]")).andExpect(status().isBadRequest());
    }

    @Test void theMembersPageListsOnlyCurrentFullMembersWhoWroteALine() throws Exception {
        String url = "/api/members/introductions";
        mvc.perform(get(url)).andExpect(status().isUnauthorized());
        mvc.perform(get(url).cookie(other)).andExpect(status().isForbidden()); // an associate
        mvc.perform(get(url).cookie(owner)).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));

        Cookie older = member("2099000043", "가나다", Member.Role.USER);
        Cookie newer = member("2099000044", "하하하", Member.Role.ADMIN);
        Cookie quiet = member("2099000045", "말없음", Member.Role.USER);
        Cookie blockedMember = member("2099000046", "차단됨", Member.Role.USER);
        Cookie pending = member("2099000047", "미인증", Member.Role.USER);
        Cookie gone = member("2099000048", "탈퇴함", Member.Role.USER);
        generation(OWNER, "59");
        generation("2099000043", "59");
        generation("2099000044", "60기");
        for (Cookie who : List.of(owner, older, newer, blockedMember, pending, gone, other))
            save(who, body("만들고 있어요", "", "[\"웹\"]", "[]", "teal", "[]")).andExpect(status().isOk());
        save(quiet, body("", "자기소개만", "[]", "[]", "blue", "[]")).andExpect(status().isOk());
        banned.save(new BannedStudent("2099000046", null));
        Member unverified = members.findByStudentId("2099000047").orElseThrow();
        unverified.setEmailVerified(false);
        members.saveAndFlush(unverified);
        admin.deleteByStudentId("2099000048");
        members.flush();

        String body = mvc.perform(get(url).cookie(owner)).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$[*].name", contains("하하하", "가나다", "프로필 주인")))
                .andExpect(jsonPath("$[2].mine").value(true))
                .andExpect(jsonPath("$[0].mine").value(false))
                .andExpect(jsonPath("$[0].generation").value("60기"))
                .andExpect(jsonPath("$[0].headline").value("만들고 있어요"))
                .andExpect(jsonPath("$[0].interests", contains("웹")))
                .andExpect(jsonPath("$[0].color").value("teal"))
                .andExpect(jsonPath("$[0].background.id").value("bg:plain"))
                .andReturn().getResponse().getContentAsString();
        for (var item : new com.fasterxml.jackson.databind.ObjectMapper().readTree(body)) {
            var keys = new java.util.TreeSet<String>();
            item.fieldNames().forEachRemaining(keys::add);
            assertEquals(java.util.Set.of("profileId", "name", "generation", "headline", "interests", "color", "avatar", "background", "mine"), keys);
        }
        org.junit.jupiter.api.Assertions.assertFalse(body.contains("20990000"));

        // Clearing the line takes the card off the list.
        save(older, body("", "", "[]", "[]", "blue", "[]")).andExpect(status().isOk());
        mvc.perform(get(url).cookie(owner)).andExpect(jsonPath("$[*].name", contains("하하하", "프로필 주인")));
    }

    @Test void theMembersPageShowsOnlyBackgroundsItCanProve() throws Exception {
        String url = "/api/members/introductions";
        save(owner, body("반가워요", "", "[]", "[]", "blue", "[]")).andExpect(status().isOk());
        background("bg:campus-night"); // unlocked by attendance: the member's own business
        mvc.perform(get(url).cookie(owner)).andExpect(jsonPath("$[0].background.id").value("bg:plain"));
        background("bg:wave");
        mvc.perform(get(url).cookie(owner)).andExpect(jsonPath("$[0].background.artKey").value("bg:wave"));

        var reward = rewards.create(OWNER, new MemberRewardDto.RewardCreateRequest("BACKGROUND", "대회 배경", "", "RARE", "bg:contest-gold"));
        rewards.grant(OWNER, reward.id(), new MemberRewardDto.GrantRequest(List.of(OWNER), ""));
        background(reward.rewardId());
        mvc.perform(get(url).cookie(owner)).andExpect(jsonPath("$[0].background.artKey").value("bg:contest-gold"));
        rewards.revoke(reward.id(), OWNER);
        mvc.perform(get(url).cookie(owner)).andExpect(jsonPath("$[0].background.id").value("bg:plain"));
    }

    /** What the members page sends: the whole profile back with a new line, the featured badges left out. */
    @Test void savingALineFromTheMembersPageKeepsBioAndLinks() throws Exception {
        String link = link("GITHUB", "https://github.com/example");
        save(owner, body("", "긴 소개", "[\"웹\"]", link, "blue", "[]")).andExpect(status().isOk());
        save(owner, "{\"headline\":\"한 줄\",\"bio\":\"긴 소개\",\"interests\":[\"웹\"],\"links\":" + link + ",\"color\":\"rose\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bio").value("긴 소개"))
                .andExpect(jsonPath("$.links[0].url").value("https://github.com/example"));
    }

    private void generation(String studentId, String generation) {
        Member member = members.findByStudentId(studentId).orElseThrow();
        member.setGeneration(generation);
        members.saveAndFlush(member);
    }

    private void background(String id) {
        jdbc.sql("UPDATE member_profiles SET background = :background WHERE student_id = :id").param("background", id).param("id", OWNER).update();
    }

    private String pid(String studentId) {
        return jdbc.sql("SELECT profile_id FROM members WHERE student_id = :id").param("id", studentId).query(String.class).single();
    }

    private long profileRows(String studentId) {
        return jdbc.sql("SELECT COUNT(*) FROM member_profiles WHERE student_id = :id").param("id", studentId).query(Long.class).single();
    }

    private ResultActions save(Cookie who, String json) throws Exception {
        return mvc.perform(put("/api/members/me/profile").cookie(who).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private static String body(String headline, String bio, String interests, String links, String color, String featured) {
        return "{\"headline\":\"" + headline + "\",\"bio\":\"" + bio + "\",\"interests\":" + interests + ",\"links\":" + links
                + ",\"color\":\"" + color + "\",\"featuredBadges\":" + featured + "}";
    }

    private static String link(String type, String url) {
        return "[{\"type\":\"" + type + "\",\"url\":\"" + url + "\"}]";
    }

    private Cookie member(String studentId, String name, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName(name);
        member.setEmail(studentId + "@example.invalid");
        member.setPassword("unused");
        member.setRole(role);
        member.setEmailVerified(true);
        members.saveAndFlush(member);
        return new Cookie("token", tokens.generateToken(studentId, 0));
    }
}
