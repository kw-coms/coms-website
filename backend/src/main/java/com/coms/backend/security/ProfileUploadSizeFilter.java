package com.coms.backend.security;

import com.coms.backend.domain.Permission;
import com.coms.backend.service.PermissionService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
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
 * The same guard as {@link AlbumUploadSizeFilter}, for the one-image uploads of profile v2: a member's own photo
 * ({@code /api/members/me/avatar}, any member) and reward art ({@code /api/admin/rewards/{id}/image}, operators who
 * manage club activities). Runs after the security chain and before the multipart body is parsed or spooled. In
 * order: not allowed to upload there 403, no declared length 411, more than one 5MB image plus framing 413, more than
 * {@link #MAX_CONCURRENT_UPLOADS} such uploads at once 503.
 */
@Component
public class ProfileUploadSizeFilter extends OncePerRequestFilter {

    private static final Pattern AVATAR_PATH = Pattern.compile("^/api/members/me/avatar/?$");
    private static final Pattern REWARD_ART_PATH = Pattern.compile("^/api/admin/rewards/[^/]+/image/?$");
    private static final Set<String> MEMBER_ROLES =
            Set.of("ROLE_ASSOCIATE", "ROLE_USER", "ROLE_OFFICER", "ROLE_VICE_PRESIDENT", "ROLE_ADMIN");
    /** Both services take at most 5MB (MemberAvatarService.MAX_BYTES, MemberRewardService.MAX_ART_BYTES). */
    private static final long MAX_IMAGE_BYTES = 5L * 1024 * 1024;
    /** Multipart boundaries and part headers. */
    private static final long FRAMING_ALLOWANCE = 1024L * 1024;
    static final long MAX_REQUEST_BYTES = MAX_IMAGE_BYTES + FRAMING_ALLOWANCE;
    static final int MAX_CONCURRENT_UPLOADS = 4;

    private final PermissionService permissions;
    private final Semaphore slots;

    @Autowired
    public ProfileUploadSizeFilter(PermissionService permissions) {
        this(permissions, MAX_CONCURRENT_UPLOADS);
    }

    ProfileUploadSizeFilter(PermissionService permissions, int concurrentUploads) {
        this.permissions = permissions;
        this.slots = new Semaphore(concurrentUploads);
    }

    private static String path(HttpServletRequest request) {
        return request.getServletPath() + (request.getPathInfo() == null ? "" : request.getPathInfo());
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = path(request);
        return !"POST".equals(request.getMethod())
                || !(AVATAR_PATH.matcher(path).matches() || REWARD_ART_PATH.matcher(path).matches());
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        boolean allowed = AVATAR_PATH.matcher(path(request)).matches()
                ? isMember(authentication)
                : permissions.has(authentication, Permission.ACTIVITY_WRITE);
        if (!allowed) {
            reject(response, HttpServletResponse.SC_FORBIDDEN, "올릴 권한이 없습니다.");
            return;
        }
        long declared = request.getContentLengthLong();
        if (declared < 0) {
            reject(response, HttpServletResponse.SC_LENGTH_REQUIRED, "요청 크기를 알 수 없어 올릴 수 없습니다.");
            return;
        }
        if (declared > MAX_REQUEST_BYTES) {
            reject(response, HttpServletResponse.SC_REQUEST_ENTITY_TOO_LARGE, "사진은 5MB 이하만 올릴 수 있습니다.");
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

    private static boolean isMember(Authentication authentication) {
        return authentication != null && authentication.isAuthenticated()
                && authentication.getAuthorities().stream().anyMatch(a -> MEMBER_ROLES.contains(a.getAuthority()));
    }

    private static void reject(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.getWriter().write("{\"message\":\"" + message + "\"}");
    }
}
