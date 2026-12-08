package com.coms.backend.security;

import com.coms.backend.domain.Permission;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.service.AlbumImageProcessor;
import com.coms.backend.service.PermissionService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.MediaType;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.concurrent.Semaphore;
import java.util.regex.Pattern;

/**
 * The same guard as {@link AlbumUploadSizeFilter}, for the one-photo uploads of 수상 기록
 * ({@code /api/records/{id}/photo}) and 기수 표지 ({@code /api/cohorts/{generation}/cover}): runs before the
 * multipart body is parsed or spooled. Not a regular member 403, no declared length 411, more than one
 * maximum-size photo plus framing 413, more than {@link #MAX_CONCURRENT_UPLOADS} at once 503.
 */
@Component
public class RecordUploadSizeFilter extends OncePerRequestFilter {

    private static final Pattern UPLOAD_PATH = Pattern.compile("^/api/(records/[^/]+/photo|cohorts/[^/]+/cover)/?$");
    private static final Set<String> MEMBER_ROLES =
            Set.of("ROLE_USER", "ROLE_OFFICER", "ROLE_VICE_PRESIDENT", "ROLE_ADMIN");
    /** Multipart boundaries, part headers and the few form fields. */
    private static final long FRAMING_ALLOWANCE = 1024L * 1024;
    static final long MAX_REQUEST_BYTES = AlbumImageProcessor.MAX_BYTES + FRAMING_ALLOWANCE;
    static final int MAX_CONCURRENT_UPLOADS = 4;

    private final Semaphore slots;

    private final PermissionService permissions;
    private final MemberRepository members;

    @org.springframework.beans.factory.annotation.Autowired
    public RecordUploadSizeFilter(PermissionService permissions, MemberRepository members) {
        this(permissions, members, MAX_CONCURRENT_UPLOADS);
    }

    RecordUploadSizeFilter(PermissionService permissions, MemberRepository members, int concurrentUploads) {
        this.permissions = permissions;
        this.members = members;
        this.slots = new Semaphore(concurrentUploads);
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getServletPath() + (request.getPathInfo() == null ? "" : request.getPathInfo());
        return !"POST".equals(request.getMethod()) || !UPLOAD_PATH.matcher(path).matches();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (!mayUpload(SecurityContextHolder.getContext().getAuthentication())) {
            reject(response, HttpServletResponse.SC_FORBIDDEN, "정회원만 사진을 올릴 수 있습니다.");
            return;
        }
        long declared = request.getContentLengthLong();
        if (declared < 0) {
            reject(response, HttpServletResponse.SC_LENGTH_REQUIRED, "요청 크기를 알 수 없어 올릴 수 없습니다.");
            return;
        }
        if (declared > MAX_REQUEST_BYTES) {
            reject(response, HttpServletResponse.SC_REQUEST_ENTITY_TOO_LARGE, "사진은 15MB 이하만 올릴 수 있습니다.");
            return;
        }
        if (!slots.tryAcquire()) {
            reject(response, HttpServletResponse.SC_SERVICE_UNAVAILABLE, "지금 올리는 사진이 많습니다. 잠시 뒤 다시 시도해 주세요.");
            return;
        }
        try {
            chain.doFilter(request, response);
        } finally {
            slots.release();
        }
    }

    /** A regular member, or anyone the staff permission was explicitly granted to (even an associate). */
    private boolean mayUpload(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated()) {
            return false;
        }
        if (authentication.getAuthorities().stream().anyMatch(a -> MEMBER_ROLES.contains(a.getAuthority()))) {
            return true;
        }
        return members.findByStudentId(authentication.getName())
                .map(member -> permissions.has(member, Permission.ACTIVITY_WRITE)).orElse(false);
    }

    private static void reject(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.getWriter().write("{\"message\":\"" + message + "\"}");
    }
}
