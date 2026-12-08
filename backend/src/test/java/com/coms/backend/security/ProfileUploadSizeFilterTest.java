package com.coms.backend.security;

import com.coms.backend.domain.Permission;
import com.coms.backend.service.PermissionService;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ProfileUploadSizeFilterTest {

    private static final String AVATAR = "/api/members/me/avatar";
    private static final String ART = "/api/admin/rewards/7/image";
    private static final long FIVE_MB = 5L * 1024 * 1024;

    private final PermissionService permissions = mock(PermissionService.class);
    private final ProfileUploadSizeFilter filter = new ProfileUploadSizeFilter(permissions);
    private final FilterChain chain = mock(FilterChain.class);

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }

    private static Authentication signIn(String role) {
        Authentication authentication = new UsernamePasswordAuthenticationToken(
                "2099100001", null, List.of(new SimpleGrantedAuthority("ROLE_" + role)));
        SecurityContextHolder.getContext().setAuthentication(authentication);
        return authentication;
    }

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

    private int status(String path, long declared) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(upload("POST", path, declared), response, chain);
        return response.getStatus();
    }

    @Test
    void aPhotoOfFiveMegabytesPassesAndOneDeclaringMoreThanThatPlusFramingIsRefusedUnread() throws Exception {
        signIn("ASSOCIATE");

        assertThat(status(AVATAR, FIVE_MB + 1024 * 1024)).isEqualTo(200);
        assertThat(status(AVATAR, FIVE_MB + 1024 * 1024 + 1)).isEqualTo(413);
        verify(chain, times(1)).doFilter(any(), any());
    }

    @Test
    void aRequestWithoutADeclaredLengthIsRefusedWith411() throws Exception {
        signIn("USER");

        assertThat(status(AVATAR, -1)).isEqualTo(411);
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void rewardArtIsForOperatorsWhoManageActivitiesAndIsCheckedBeforeTheLength() throws Exception {
        Authentication member = signIn("USER");
        when(permissions.has(member, Permission.ACTIVITY_WRITE)).thenReturn(false);
        assertThat(status(ART, 400L * 1024 * 1024)).isEqualTo(403);

        Authentication officer = signIn("OFFICER");
        when(permissions.has(officer, Permission.ACTIVITY_WRITE)).thenReturn(true);
        assertThat(status(ART, -1)).isEqualTo(411);
        assertThat(status(ART, FIVE_MB * 2)).isEqualTo(413);
        assertThat(status(ART, 1024)).isEqualTo(200);
        verify(chain, times(1)).doFilter(any(), any());
    }

    @Test
    void someoneWithoutAMemberRoleNeverReachesTheParser() throws Exception {
        signIn("INTEGRATION");

        assertThat(status(AVATAR, 1024)).isEqualTo(403);
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void uploadsBeyondTheConcurrencyCapGet503AndSlotsAreReleased() throws Exception {
        signIn("USER");
        ProfileUploadSizeFilter single = new ProfileUploadSizeFilter(permissions, 1);
        MockHttpServletResponse inner = new MockHttpServletResponse();
        FilterChain nested = (req, res) -> single.doFilter(upload("POST", AVATAR, 1024), inner, mock(FilterChain.class));

        single.doFilter(upload("POST", AVATAR, 1024), new MockHttpServletResponse(), nested);

        assertThat(inner.getStatus()).isEqualTo(503);
        MockHttpServletResponse after = new MockHttpServletResponse();
        single.doFilter(upload("POST", AVATAR, 1024), after, chain);
        assertThat(after.getStatus()).isEqualTo(200);
    }

    @Test
    void aFailingRequestStillReleasesItsSlot() throws Exception {
        signIn("USER");
        ProfileUploadSizeFilter single = new ProfileUploadSizeFilter(permissions, 1);
        FilterChain failing = (req, res) -> {
            throw new java.io.IOException("boom");
        };

        try {
            single.doFilter(upload("POST", AVATAR, 1024), new MockHttpServletResponse(), failing);
        } catch (java.io.IOException expected) {
            // the slot is released in finally
        }

        MockHttpServletResponse after = new MockHttpServletResponse();
        single.doFilter(upload("POST", AVATAR, 1024), after, chain);
        assertThat(after.getStatus()).isEqualTo(200);
    }

    @Test
    void otherEndpointsAndMethodsKeepTheirOwnLimits() throws Exception {
        filter.doFilter(upload("POST", "/api/members/2099100001/avatar", 400L * 1024 * 1024), new MockHttpServletResponse(), chain);
        filter.doFilter(upload("DELETE", AVATAR, 400L * 1024 * 1024), new MockHttpServletResponse(), chain);
        filter.doFilter(upload("POST", "/api/admin/rewards/7/grants", 400L * 1024 * 1024), new MockHttpServletResponse(), chain);

        verify(chain, times(3)).doFilter(any(), any());
    }
}
