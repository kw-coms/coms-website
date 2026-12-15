package com.coms.backend.security;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import java.util.List;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

class MultipartUploadLimitFilterTest {
    private static final long MB = 1024L * 1024;
    private final MultipartUploadLimitFilter filter = new MultipartUploadLimitFilter(new ClientIpResolver("127.0.0.1"));
    private final FilterChain chain = mock(FilterChain.class);

    private static MockHttpServletRequest upload(String method, String servletPath, long declared) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, servletPath) {
            @Override
            public long getContentLengthLong() {
                return declared;
            }
        };
        request.setServletPath(servletPath);
        request.setContentType("multipart/form-data; boundary=x");
        return request;
    }

    @Test
    void anOversizeDeclaredLengthIsRefusedBeforeTheBodyIsRead() throws Exception {
        for (String[] c : new String[][] {
                {"POST", "/api/community/posts/5/files", "52"}, {"POST", "/api/community/posts/5/videos", "102"},
                {"POST", "/api/community/posts", "7"}, {"PUT", "/api/files/9", "303"},
                {"PUT", "/api/team-projects/1/teams/2/milestones/3/submission", "102"},
                {"POST", "/api/admin/hackathon/events/4/materials", "102"}, {"POST", "/api/admin/fonts", "4"}}) {
            MockHttpServletResponse response = new MockHttpServletResponse();
            filter.doFilter(upload(c[0], c[1], Long.parseLong(c[2]) * MB), response, chain);
            assertThat(response.getStatus()).as(c[1]).isEqualTo(413);
        }
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void aRequestWithinItsCeilingPasses() throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(upload("POST", "/api/community/posts/5/videos", 101 * MB), response, chain);
        assertThat(response.getStatus()).isEqualTo(200);
        verify(chain).doFilter(any(), any());
    }

    @Test
    void aChunkedBodyWithNoDeclaredLengthIs411() throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockHttpServletRequest chunked = upload("POST", "/api/community/posts/5/files", -1);
        chunked.addHeader("Transfer-Encoding", "chunked");
        filter.doFilter(chunked, response, chain);
        assertThat(response.getStatus()).isEqualTo(411);
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void otherPathsAndNonMultipartBodiesAreLeftAlone() throws Exception {
        // spec change: a multipart body is parsed whatever the method, so GET is filtered too (see the tests below)
        MockHttpServletRequest json = upload("POST", "/api/community/posts/5/files", 999 * MB);
        json.setContentType("application/json");
        assertThat(filter.shouldNotFilter(json)).isTrue();
    }

    @Test
    void moreUploadsInFlightThanTheLimitGet503() throws Exception {
        MultipartUploadLimitFilter one = new MultipartUploadLimitFilter(1, new ClientIpResolver("127.0.0.1"));
        MockHttpServletResponse second = new MockHttpServletResponse();
        FilterChain inner = (req, res) -> one.doFilter(upload("POST", "/api/community/posts/5/files", MB), second, chain);
        MockHttpServletResponse first = new MockHttpServletResponse();

        one.doFilter(upload("POST", "/api/community/posts/5/files", MB), first, inner);

        assertThat(second.getStatus()).isEqualTo(503);
        assertThat(second.getHeader("Retry-After")).isEqualTo("5");
        // the slot is released afterwards
        MockHttpServletResponse third = new MockHttpServletResponse();
        one.doFilter(upload("POST", "/api/community/posts/5/files", MB), third, chain);
        assertThat(third.getStatus()).isEqualTo(200);
    }

    private static void signIn(String id) {
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                id, null, List.of(new SimpleGrantedAuthority("ROLE_USER"))));
    }

    @Test
    void aMemberCannotHoldMoreThanTwoSlotsWhileAnotherMemberStillGetsThrough() throws Exception {
        MockHttpServletResponse third = new MockHttpServletResponse();
        MockHttpServletResponse other = new MockHttpServletResponse();
        FilterChain innermost = (req, res) -> {
            // alice holds three at once: the third is refused, bob is not
            filter.doFilter(upload("POST", "/api/community/posts/5/files", MB), third, chain);
            signIn("bob");
            filter.doFilter(upload("POST", "/api/community/posts/5/files", MB), other, chain);
            signIn("alice");
        };
        FilterChain second = (req, res) -> filter.doFilter(upload("POST", "/api/community/posts/5/files", MB), new MockHttpServletResponse(), innermost);
        signIn("alice");

        filter.doFilter(upload("POST", "/api/community/posts/5/files", MB), new MockHttpServletResponse(), second);

        assertThat(third.getStatus()).isEqualTo(429);
        assertThat(other.getStatus()).isEqualTo(200);
        // everything was released
        MockHttpServletResponse later = new MockHttpServletResponse();
        filter.doFilter(upload("POST", "/api/community/posts/5/files", MB), later, chain);
        assertThat(later.getStatus()).isEqualTo(200);
        SecurityContextHolder.clearContext();
    }

    @Test
    void aMultipartRequestToAnUnlistedPathIsHeldToOneMegabyte() throws Exception {
        assertThat(filter.shouldNotFilter(upload("POST", "/api/notifications/email/unsubscribe", 999 * MB))).isFalse();
        MockHttpServletResponse over = new MockHttpServletResponse();
        filter.doFilter(upload("POST", "/api/notifications/email/unsubscribe", 2 * MB), over, chain);
        assertThat(over.getStatus()).isEqualTo(413);
        MockHttpServletResponse within = new MockHttpServletResponse();
        filter.doFilter(upload("POST", "/api/notifications/email/unsubscribe", MB), within, chain);
        assertThat(within.getStatus()).isEqualTo(200);
    }

    @Test
    void everyUploadPathAcceptsItsServiceLimitPlusFraming() throws Exception {
        // path, ceiling in MB (largest file x count + 1MB framing)
        String[][] paths = {
                {"POST", "/api/members/me/avatar", "6"}, {"POST", "/api/admin/rewards/3/image", "6"},
                {"POST", "/api/albums/7/photos", "301"}, {"POST", "/api/records/8/photo", "16"},
                {"POST", "/api/cohorts/2026/cover", "16"}, {"POST", "/api/club-projects", "2"},
                {"PATCH", "/api/club-projects/4", "2"}, {"POST", "/api/club-projects/4/files", "202"},
                {"POST", "/api/club-projects/4/images", "61"}, {"POST", "/api/club-events/5/entries", "321"},
                {"POST", "/api/rich-media/notice/images", "6"}, {"POST", "/api/rich-media/notice/files", "51"},
                {"POST", "/api/rich-media/notice/videos", "101"}, {"POST", "/api/admin/eligible-members/import", "6"},
                {"POST", "/api/admin/sponsors/images", "6"}, {"POST", "/api/files", "302"}};
        for (String[] c : paths) {
            long ceiling = Long.parseLong(c[2]) * MB;
            MockHttpServletResponse ok = new MockHttpServletResponse();
            filter.doFilter(upload(c[0], c[1], ceiling), ok, chain);
            assertThat(ok.getStatus()).as(c[1] + " at its ceiling").isEqualTo(200);
            MockHttpServletResponse over = new MockHttpServletResponse();
            filter.doFilter(upload(c[0], c[1], ceiling + 1), over, chain);
            assertThat(over.getStatus()).as(c[1] + " over its ceiling").isEqualTo(413);
        }
    }

    @Test
    void aMultipartBodyWithNoLengthIs411EvenWithADuplicatedTransferEncodingHeader() throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockHttpServletRequest sneaky = upload("POST", "/api/community/posts/5/files", -1);
        sneaky.addHeader("Transfer-Encoding", "identity");
        sneaky.addHeader("Transfer-Encoding", "chunked");
        filter.doFilter(sneaky, response, chain);
        assertThat(response.getStatus()).isEqualTo(411);
        MockHttpServletResponse bare = new MockHttpServletResponse();
        filter.doFilter(upload("POST", "/api/community/posts/5/files", -1), bare, chain);
        assertThat(bare.getStatus()).isEqualTo(411);
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void anAlreadyParsedMultipartRequestWithNoLengthPasses() throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        org.springframework.mock.web.MockMultipartHttpServletRequest parsed =
                new org.springframework.mock.web.MockMultipartHttpServletRequest() {
                    @Override public long getContentLengthLong() { return -1; }
                };
        parsed.setMethod("POST");
        parsed.setServletPath("/api/community/posts/5/files");
        parsed.setRequestURI("/api/community/posts/5/files");
        filter.doFilter(parsed, response, chain);
        assertThat(response.getStatus()).isEqualTo(200);
    }

    @Test
    void anUnlistedPathTakesNoSlotsSoItCannotStarveRealUploads() throws Exception {
        MultipartUploadLimitFilter one = new MultipartUploadLimitFilter(1, new ClientIpResolver("127.0.0.1"));
        MockHttpServletResponse unlisted = new MockHttpServletResponse();
        MockHttpServletResponse listed = new MockHttpServletResponse();
        // the only global slot is held by a listed upload
        FilterChain inner = (req, res) -> {
            one.doFilter(upload("POST", "/api/notifications/email/unsubscribe", 1000), unlisted, chain);
            one.doFilter(upload("POST", "/api/community/posts/5/files", MB), listed, chain);
        };
        one.doFilter(upload("POST", "/api/community/posts/5/files", MB), new MockHttpServletResponse(), inner);
        assertThat(unlisted.getStatus()).isEqualTo(200);
        assertThat(listed.getStatus()).isEqualTo(503);
    }

    @Test
    void aMultipartBodyOnAnyMethodIsHeldToTheDefaultCeilingAndCannotBorrowAnUploadRule() throws Exception {
        for (String[] c : new String[][] {
                {"GET", "/api/study-groups"}, {"DELETE", "/api/community/posts/5"}, {"GET", "/api/community/posts/5/files"},
                {"HEAD", "/api/files/9"}, {"OPTIONS", "/api/club-events/5/entries"}}) {
            assertThat(filter.shouldNotFilter(upload(c[0], c[1], 5 * MB))).as(c[0] + " " + c[1]).isFalse();
            MockHttpServletResponse over = new MockHttpServletResponse();
            filter.doFilter(upload(c[0], c[1], 2 * MB), over, chain);
            assertThat(over.getStatus()).as(c[0] + " " + c[1]).isEqualTo(413);
        }
        MockHttpServletResponse noLength = new MockHttpServletResponse();
        filter.doFilter(upload("GET", "/api/study-groups", -1), noLength, chain);
        assertThat(noLength.getStatus()).isEqualTo(411);
        verify(chain, never()).doFilter(any(), any());
    }
}
