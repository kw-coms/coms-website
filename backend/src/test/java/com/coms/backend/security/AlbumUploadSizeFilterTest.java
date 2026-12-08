package com.coms.backend.security;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

class AlbumUploadSizeFilterTest {

    private final AlbumUploadSizeFilter filter = new AlbumUploadSizeFilter();
    private final FilterChain chain = mock(FilterChain.class);

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }

    private static void signIn(String role) {
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                "2099100001", null, List.of(new SimpleGrantedAuthority("ROLE_" + role))));
    }

    /** servletPath is what the container decoded; the raw URI may still be encoded. */
    private static MockHttpServletRequest upload(String method, String servletPath, long declared) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, servletPath) {
            @Override
            public long getContentLengthLong() {
                return declared;
            }
        };
        request.setServletPath(servletPath);
        return request;
    }

    @Test
    void aRequestDeclaringMoreThanTwentyMaximumPhotosIsRefusedBeforeTheBodyIsParsed() throws Exception {
        signIn("USER");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(upload("POST", "/api/albums/7/photos", 21L * 15 * 1024 * 1024), response, chain);

        assertThat(response.getStatus()).isEqualTo(413);
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void aRequestWithinTwentyMaximumPhotosPasses() throws Exception {
        signIn("USER");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(upload("POST", "/api/albums/7/photos", 20L * 15 * 1024 * 1024), response, chain);

        assertThat(response.getStatus()).isEqualTo(200);
        verify(chain).doFilter(any(), any());
    }

    @Test
    void associatesAndGuestsNeverReachTheParser() throws Exception {
        signIn("ASSOCIATE");
        MockHttpServletResponse associate = new MockHttpServletResponse();
        filter.doFilter(upload("POST", "/api/albums/7/photos", 1024), associate, chain);
        SecurityContextHolder.clearContext();
        MockHttpServletResponse guest = new MockHttpServletResponse();
        filter.doFilter(upload("POST", "/api/albums/7/photos", 1024), guest, chain);

        assertThat(associate.getStatus()).isEqualTo(403);
        assertThat(guest.getStatus()).isEqualTo(403);
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void aRequestWithoutADeclaredLengthIsRefusedWith411() throws Exception {
        signIn("USER");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(upload("POST", "/api/albums/7/photos", -1), response, chain);

        assertThat(response.getStatus()).isEqualTo(411);
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void theOrderIsRoleThenLengthPresenceThenLength() throws Exception {
        signIn("ASSOCIATE");
        MockHttpServletResponse tooBigAssociate = new MockHttpServletResponse();
        filter.doFilter(upload("POST", "/api/albums/7/photos", 400L * 1024 * 1024), tooBigAssociate, chain);
        signIn("USER");
        MockHttpServletResponse noLength = new MockHttpServletResponse();
        filter.doFilter(upload("POST", "/api/albums/7/photos", -1), noLength, chain);

        assertThat(tooBigAssociate.getStatus()).isEqualTo(403);
        assertThat(noLength.getStatus()).isEqualTo(411);
    }

    @Test
    void encodedAndParameterisedPathsAreGuardedToo() throws Exception {
        signIn("ASSOCIATE");
        // The container hands the filter a decoded servletPath and drops ";x=y" path parameters.
        MockHttpServletRequest encoded = upload("POST", "/api/albums/1/photos", 1024);
        encoded.setRequestURI("/api/albums/%31/photos");
        MockHttpServletRequest parameterised = upload("POST", "/api/albums/1/photos", 1024);
        parameterised.setRequestURI("/api/albums/1;x=y/photos");
        MockHttpServletResponse first = new MockHttpServletResponse();
        MockHttpServletResponse second = new MockHttpServletResponse();

        filter.doFilter(encoded, first, chain);
        filter.doFilter(parameterised, second, chain);

        assertThat(first.getStatus()).isEqualTo(403);
        assertThat(second.getStatus()).isEqualTo(403);
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void nonCanonicalIdsAreGuardedAndRefusedBeforeTheParser() throws Exception {
        signIn("ASSOCIATE");
        MockHttpServletResponse plus = new MockHttpServletResponse();
        filter.doFilter(upload("POST", "/api/albums/+5/photos", 1024), plus, chain);
        signIn("USER");
        MockHttpServletResponse zero = new MockHttpServletResponse();
        filter.doFilter(upload("POST", "/api/albums/05/photos", 1024), zero, chain);
        MockHttpServletResponse big = new MockHttpServletResponse();
        filter.doFilter(upload("POST", "/api/albums/+5/photos", 400L * 1024 * 1024), big, chain);

        assertThat(plus.getStatus()).isEqualTo(403);
        assertThat(zero.getStatus()).isEqualTo(404);
        assertThat(big.getStatus()).isEqualTo(413);
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void uploadsBeyondTheConcurrencyCapGet503AndSlotsAreReleased() throws Exception {
        signIn("USER");
        AlbumUploadSizeFilter single = new AlbumUploadSizeFilter(1);
        MockHttpServletResponse inner = new MockHttpServletResponse();
        FilterChain nested = (req, res) ->
                single.doFilter(upload("POST", "/api/albums/7/photos", 1024), inner, mock(FilterChain.class));

        single.doFilter(upload("POST", "/api/albums/7/photos", 1024), new MockHttpServletResponse(), nested);

        assertThat(inner.getStatus()).isEqualTo(503);
        MockHttpServletResponse after = new MockHttpServletResponse();
        single.doFilter(upload("POST", "/api/albums/7/photos", 1024), after, chain);
        assertThat(after.getStatus()).isEqualTo(200);
    }

    @Test
    void aFailingRequestStillReleasesItsSlot() throws Exception {
        signIn("USER");
        AlbumUploadSizeFilter single = new AlbumUploadSizeFilter(1);
        FilterChain failing = (req, res) -> {
            throw new java.io.IOException("boom");
        };

        try {
            single.doFilter(upload("POST", "/api/albums/7/photos", 1024), new MockHttpServletResponse(), failing);
        } catch (java.io.IOException expected) {
            // the slot is released in finally
        }

        MockHttpServletResponse after = new MockHttpServletResponse();
        single.doFilter(upload("POST", "/api/albums/7/photos", 1024), after, chain);
        assertThat(after.getStatus()).isEqualTo(200);
    }

    @Test
    void otherEndpointsKeepTheirOwnLimits() throws Exception {
        filter.doFilter(upload("POST", "/api/files", 400L * 1024 * 1024), new MockHttpServletResponse(), chain);
        filter.doFilter(upload("GET", "/api/albums/7/photos", 400L * 1024 * 1024), new MockHttpServletResponse(), chain);

        verify(chain, org.mockito.Mockito.times(2)).doFilter(any(), any());
    }
}
