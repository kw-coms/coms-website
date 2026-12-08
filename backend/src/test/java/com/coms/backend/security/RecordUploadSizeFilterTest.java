package com.coms.backend.security;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.Permission;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.service.PermissionService;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

class RecordUploadSizeFilterTest {
    private final PermissionService permissions = mock(PermissionService.class);
    private final MemberRepository members = mock(MemberRepository.class);
    private final RecordUploadSizeFilter filter = new RecordUploadSizeFilter(permissions, members);
    private final FilterChain chain = mock(FilterChain.class);

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }

    private static void signIn(String role) {
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                "2099100001", null, List.of(new SimpleGrantedAuthority("ROLE_" + role))));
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

    @Test
    void anOversizedBodyIsRefusedBeforeItIsParsedOnBothEndpoints() throws Exception {
        signIn("USER");
        for (String path : List.of("/api/records/7/photo", "/api/cohorts/60/cover")) {
            MockHttpServletResponse response = new MockHttpServletResponse();
            filter.doFilter(upload("POST", path, 20L * 1024 * 1024), response, chain);
            assertThat(response.getStatus()).as(path).isEqualTo(413);
        }
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void aPhotoWithinTheLimitPassesAndOtherRoutesAreLeftAlone() throws Exception {
        signIn("USER");
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(upload("POST", "/api/records/7/photo", 15L * 1024 * 1024), response, chain);
        assertThat(response.getStatus()).isEqualTo(200);
        verify(chain).doFilter(any(), any());

        assertThat(filter.shouldNotFilter(upload("GET", "/api/records/7/photo", 0))).isTrue();
        assertThat(filter.shouldNotFilter(upload("POST", "/api/records/submissions", 0))).isTrue();
    }

    @Test
    void associatesGuestsAndUnknownLengthsNeverReachTheParser() throws Exception {
        signIn("ASSOCIATE");
        MockHttpServletResponse associate = new MockHttpServletResponse();
        filter.doFilter(upload("POST", "/api/records/7/photo", 1024), associate, chain);
        assertThat(associate.getStatus()).isEqualTo(403);

        signIn("USER");
        MockHttpServletResponse unknown = new MockHttpServletResponse();
        filter.doFilter(upload("POST", "/api/cohorts/60/cover", -1), unknown, chain);
        assertThat(unknown.getStatus()).isEqualTo(411);
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void anAssociateWithAnExplicitStaffGrantPassesAndOnlyThen() throws Exception {
        signIn("ASSOCIATE");
        Member associate = new Member();
        when(members.findByStudentId("2099100001")).thenReturn(java.util.Optional.of(associate));
        when(permissions.has(associate, Permission.ACTIVITY_WRITE)).thenReturn(true);
        MockHttpServletResponse granted = new MockHttpServletResponse();
        filter.doFilter(upload("POST", "/api/records/7/photo", 1024), granted, chain);
        assertThat(granted.getStatus()).isEqualTo(200);
        verify(chain).doFilter(any(), any());
    }

    @Test
    void theConcurrencyCapAnswers503AndTheSlotIsFreedEvenWhenTheChainFails() throws Exception {
        RecordUploadSizeFilter one = new RecordUploadSizeFilter(permissions, members, 1);
        signIn("USER");
        // The first upload is still being processed when the second arrives.
        FilterChain inner = (req, res) -> {
            MockHttpServletResponse second = new MockHttpServletResponse();
            try {
                one.doFilter(upload("POST", "/api/records/7/photo", 1024), second, mock(FilterChain.class));
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
            assertThat(second.getStatus()).isEqualTo(503);
            throw new java.io.IOException("processing failed");
        };
        org.assertj.core.api.Assertions.assertThatThrownBy(
                () -> one.doFilter(upload("POST", "/api/records/7/photo", 1024), new MockHttpServletResponse(), inner))
                .isInstanceOf(java.io.IOException.class);

        MockHttpServletResponse after = new MockHttpServletResponse();
        one.doFilter(upload("POST", "/api/records/7/photo", 1024), after, chain);
        assertThat(after.getStatus()).isEqualTo(200);
    }
}
