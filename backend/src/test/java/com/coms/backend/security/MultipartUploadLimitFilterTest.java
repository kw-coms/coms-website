package com.coms.backend.security;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

class MultipartUploadLimitFilterTest {
    private static final long MB = 1024L * 1024;
    private final MultipartUploadLimitFilter filter = new MultipartUploadLimitFilter();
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
        assertThat(filter.shouldNotFilter(upload("POST", "/api/auth/login", 999 * MB))).isTrue();
        assertThat(filter.shouldNotFilter(upload("GET", "/api/community/posts/5/files", 999 * MB))).isTrue();
        MockHttpServletRequest json = upload("POST", "/api/community/posts/5/files", 999 * MB);
        json.setContentType("application/json");
        assertThat(filter.shouldNotFilter(json)).isTrue();
    }

    @Test
    void moreUploadsInFlightThanTheLimitGet503() throws Exception {
        MultipartUploadLimitFilter one = new MultipartUploadLimitFilter(1);
        MockHttpServletResponse second = new MockHttpServletResponse();
        FilterChain inner = (req, res) -> one.doFilter(upload("POST", "/api/community/posts/5/files", MB), second, chain);
        MockHttpServletResponse first = new MockHttpServletResponse();

        one.doFilter(upload("POST", "/api/community/posts/5/files", MB), first, inner);

        assertThat(second.getStatus()).isEqualTo(503);
        // the slot is released afterwards
        MockHttpServletResponse third = new MockHttpServletResponse();
        one.doFilter(upload("POST", "/api/community/posts/5/files", MB), third, chain);
        assertThat(third.getStatus()).isEqualTo(200);
    }
}
