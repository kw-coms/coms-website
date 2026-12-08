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

class AlbumUploadSizeFilterTest {

    private final AlbumUploadSizeFilter filter = new AlbumUploadSizeFilter();
    private final FilterChain chain = mock(FilterChain.class);

    private static MockHttpServletRequest upload(String method, String path, long declared) {
        return new MockHttpServletRequest(method, path) {
            @Override
            public long getContentLengthLong() {
                return declared;
            }
        };
    }

    @Test
    void aRequestDeclaringMoreThanTwentyMaximumPhotosIsRefusedBeforeTheBodyIsParsed() throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(upload("POST", "/api/albums/7/photos", 21L * 15 * 1024 * 1024), response, chain);

        assertThat(response.getStatus()).isEqualTo(413);
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void aRequestWithinTwentyMaximumPhotosPasses() throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(upload("POST", "/api/albums/7/photos", 20L * 15 * 1024 * 1024), response, chain);

        assertThat(response.getStatus()).isEqualTo(200);
        verify(chain).doFilter(any(), any());
    }

    @Test
    void otherEndpointsKeepTheirOwnLimits() throws Exception {
        filter.doFilter(upload("POST", "/api/files", 400L * 1024 * 1024), new MockHttpServletResponse(), chain);
        filter.doFilter(upload("GET", "/api/albums/7/photos", 400L * 1024 * 1024), new MockHttpServletResponse(), chain);

        verify(chain, org.mockito.Mockito.times(2)).doFilter(any(), any());
    }
}
