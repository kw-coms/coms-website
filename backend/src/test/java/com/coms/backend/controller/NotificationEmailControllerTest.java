package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.NotificationEmail.Category;
import com.coms.backend.domain.NotificationPreference;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NotificationPreferenceRepository;
import com.coms.backend.security.EmailUnsubscribeTokens;
import com.coms.backend.security.JwtTokenProvider;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Email preferences and unsubscribe links through the real filter chain. */
@SpringBootTest(properties = {
        "jwt.secret=" + NotificationEmailControllerTest.SECRET,
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:notification-email-controller-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "mail.enabled=false"
})
@AutoConfigureMockMvc
class NotificationEmailControllerTest {

    static final String SECRET = "test-secret-key-with-at-least-32-chars";
    private static final String MEMBER = "2026880001";
    private static final String UNSUBSCRIBE = "/api/notifications/email/unsubscribe";

    @Autowired MockMvc mockMvc;
    @Autowired MemberRepository members;
    @Autowired NotificationPreferenceRepository preferences;
    @Autowired EmailUnsubscribeTokens tokens;
    @Autowired JwtTokenProvider jwtTokenProvider;
    private long memberId;

    @BeforeEach
    void setUp() {
        preferences.deleteAll();
        members.deleteAll();
        Member member = new Member();
        member.setStudentId(MEMBER);
        member.setName("회원");
        member.setEmail(MEMBER + "@example.com");
        member.setPassword("unused");
        member.setEmailVerified(true);
        memberId = members.save(member).getId();
    }

    @Test
    void oldClientPutWithoutEmailFieldsKeepsEmailPreferences() throws Exception {
        NotificationPreference saved = new NotificationPreference(MEMBER);
        saved.setEmailEnabled(Category.COMMENT_ON_POST, true);
        saved.setEmailEnabled(Category.NOTICE, false);
        preferences.save(saved);

        mockMvc.perform(put("/api/notifications/preferences")
                        .cookie(new Cookie("token", jwtTokenProvider.generateToken(MEMBER, 0)))
                        .header("Origin", "https://coms.kw.ac.kr")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"commentOnPost":false,"replyOnComment":true,"noticeCreated":true,"externalInvite":true,
                                 "communityPostRestored":true,"communityPostDeleted":true,"recruitApplication":true}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.commentOnPost").value(false))
                .andExpect(jsonPath("$.emailCommentOnPost").value(true))
                .andExpect(jsonPath("$.emailNotice").value(false))
                .andExpect(jsonPath("$.emailReplyOnComment").value(false));

        mockMvc.perform(put("/api/notifications/preferences")
                        .cookie(new Cookie("token", jwtTokenProvider.generateToken(MEMBER, 0)))
                        .header("Origin", "https://coms.kw.ac.kr")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"commentOnPost":false,"replyOnComment":true,"noticeCreated":true,"externalInvite":true,
                                 "communityPostRestored":true,"communityPostDeleted":true,"recruitApplication":true,
                                 "emailNotice":true,"emailModeration":true}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.emailNotice").value(true))
                .andExpect(jsonPath("$.emailModeration").value(true))
                .andExpect(jsonPath("$.emailCommentOnPost").value(true));
    }

    @Test
    void validTokenShowsThenTurnsOffItsCategoryOnlyAndRepeatsSafely() throws Exception {
        String token = tokens.issue(memberId, Set.of(Category.NOTICE));

        mockMvc.perform(get(UNSUBSCRIBE).param("token", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.categories[0]").value("새 공지"))
                .andExpect(jsonPath("$.all").value(false));
        assertThat(preferences.findByMemberStudentId(MEMBER)).isEmpty();

        // One-click (RFC 8058): the mail provider posts with no Origin, no cookie.
        for (int i = 0; i < 2; i++) {
            mockMvc.perform(post(UNSUBSCRIBE).param("token", token)
                            .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                            .content("List-Unsubscribe=One-Click"))
                    .andExpect(status().isOk());
        }
        NotificationPreference after = preferences.findByMemberStudentId(MEMBER).orElseThrow();
        assertThat(after.isEmailEnabled(Category.NOTICE)).isFalse();
        assertThat(after.isEmailEnabled(Category.CLUB_EVENT)).isTrue();
    }

    @Test
    void theConfirmationPagePostsTheTokenInTheBody() throws Exception {
        String token = tokens.issue(memberId, Set.of(Category.CLUB_EVENT));

        mockMvc.perform(post(UNSUBSCRIBE).contentType(MediaType.APPLICATION_FORM_URLENCODED)
                        .content("token=" + java.net.URLEncoder.encode(token, java.nio.charset.StandardCharsets.UTF_8)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.categories[0]").value("새 일정"));
        assertThat(preferences.findByMemberStudentId(MEMBER).orElseThrow().isEmailEnabled(Category.CLUB_EVENT)).isFalse();
    }

    @Test
    void anOldLinkDoesNothingToAnAccountRecreatedWithTheSameStudentId() throws Exception {
        String oldToken = tokens.issue(memberId, Set.of());
        members.deleteAll();
        setUp();

        mockMvc.perform(post(UNSUBSCRIBE).param("token", oldToken)).andExpect(status().isOk());

        assertThat(preferences.findAll()).isEmpty();
    }

    @Test
    void browserOpeningTheHeaderUrlIsSentToTheConfirmationPage() throws Exception {
        String token = tokens.issue(memberId, Set.of(Category.NOTICE));

        mockMvc.perform(get(UNSUBSCRIBE).param("token", token)
                        .header("Accept", "text/html,application/xhtml+xml,*/*;q=0.8"))
                .andExpect(status().isFound())
                .andExpect(header().string("Location", "/notifications/unsubscribe?token=" + token));
        assertThat(preferences.findByMemberStudentId(MEMBER)).isEmpty();
    }

    @Test
    void allTokenTurnsOffEveryEmailCategory() throws Exception {
        mockMvc.perform(post(UNSUBSCRIBE).param("token", tokens.issue(memberId, Set.of())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.all").value(true));

        NotificationPreference after = preferences.findByMemberStudentId(MEMBER).orElseThrow();
        for (Category category : Category.values()) {
            assertThat(after.isEmailEnabled(category)).as(category.name()).isFalse();
        }
    }

    @Test
    void tamperedTokenIsRejected() throws Exception {
        String token = tokens.issue(memberId, Set.of(Category.NOTICE));
        String otherMember = tokens.issue(memberId + 1, Set.of()).split("\\.")[0];
        String forged = otherMember + "." + token.split("\\.")[1];

        mockMvc.perform(post(UNSUBSCRIBE).param("token", forged)).andExpect(status().isBadRequest());
        mockMvc.perform(get(UNSUBSCRIBE).param("token", token + "x")).andExpect(status().isBadRequest());
        mockMvc.perform(get(UNSUBSCRIBE).param("token", "garbage")).andExpect(status().isBadRequest());
        assertThat(preferences.findAll()).isEmpty();
    }

    @Test
    void oneAddressRunsOutOfUnsubscribeRequestsWithoutBlockingOthers() throws Exception {
        String token = tokens.issue(memberId, Set.of(Category.NOTICE));
        for (int i = 0; i < 30; i++) {
            mockMvc.perform(get(UNSUBSCRIBE).param("token", token).with(from("203.0.113.9"))).andExpect(status().isOk());
        }

        mockMvc.perform(post(UNSUBSCRIBE).param("token", token).with(from("203.0.113.9")))
                .andExpect(status().isTooManyRequests());
        mockMvc.perform(post(UNSUBSCRIBE).param("token", token).with(from("203.0.113.10")))
                .andExpect(status().isOk());
    }

    private static RequestPostProcessor from(String address) {
        return request -> {
            request.setRemoteAddr(address);
            return request;
        };
    }

    @Test
    void expiredTokenIsGone() throws Exception {
        Instant longAgo = Instant.now().minus(EmailUnsubscribeTokens.TTL).minus(Duration.ofDays(1));
        String expired = new EmailUnsubscribeTokens(SECRET, Clock.fixed(longAgo, ZoneId.of("Asia/Seoul")))
                .issue(memberId, Set.of(Category.NOTICE));

        mockMvc.perform(post(UNSUBSCRIBE).param("token", expired))
                .andExpect(status().isGone())
                .andExpect(jsonPath("$.message").exists());
        assertThat(preferences.findAll()).isEmpty();
    }
}
