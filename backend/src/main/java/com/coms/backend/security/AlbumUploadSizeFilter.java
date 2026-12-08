package com.coms.backend.security;

import com.coms.backend.service.AlbumImageProcessor;
import com.coms.backend.service.AlbumService;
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
 * Guards the album upload endpoint before its multipart body is parsed or spooled. This is a servlet
 * filter that runs after the security filter chain (default order), so the caller is already known.
 * In order: not a regular member (USER or above) 403, no declared length 411, more than
 * {@link AlbumService#MAX_FILES_PER_REQUEST} photos of {@link AlbumImageProcessor#MAX_BYTES} plus
 * framing 413, an album id that is not a plain positive number 404, more than {@link #MAX_CONCURRENT_UPLOADS} uploads being processed at once 503.
 * The path is matched on the servlet path, which the container has already decoded and stripped of
 * path parameters, so {@code /api/albums/%31/photos} and {@code /api/albums/1;x=y/photos} match too.
 */
@Component
public class AlbumUploadSizeFilter extends OncePerRequestFilter {

    private static final Pattern UPLOAD_PATH = Pattern.compile("^/api/albums/([^/]+)/photos/?$");
    /** Canonical id only: "+5" or "05" would reach the same handler's number parser but not a plain \\d+ match. */
    private static final Pattern CANONICAL_ID = Pattern.compile("[1-9]\\d{0,17}");
    private static final Set<String> MEMBER_ROLES =
            Set.of("ROLE_USER", "ROLE_OFFICER", "ROLE_VICE_PRESIDENT", "ROLE_ADMIN");
    /** Multipart boundaries, part headers and the few form fields. */
    private static final long FRAMING_ALLOWANCE = 1024L * 1024;
    static final long MAX_REQUEST_BYTES =
            AlbumService.MAX_FILES_PER_REQUEST * AlbumImageProcessor.MAX_BYTES + FRAMING_ALLOWANCE;
    static final int MAX_CONCURRENT_UPLOADS = 4;

    private final Semaphore slots;

    public AlbumUploadSizeFilter() {
        this(MAX_CONCURRENT_UPLOADS);
    }

    AlbumUploadSizeFilter(int concurrentUploads) {
        this.slots = new Semaphore(concurrentUploads);
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getServletPath() + (request.getPathInfo() == null ? "" : request.getPathInfo());
        return !"POST".equals(request.getMethod()) || !UPLOAD_PATH.matcher(path).matches();
    }

    private static String idSegment(HttpServletRequest request) {
        String path = request.getServletPath() + (request.getPathInfo() == null ? "" : request.getPathInfo());
        java.util.regex.Matcher matcher = UPLOAD_PATH.matcher(path);
        return matcher.matches() ? matcher.group(1) : "";
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (!isMember(SecurityContextHolder.getContext().getAuthentication())) {
            reject(response, HttpServletResponse.SC_FORBIDDEN, "정회원만 사진을 올릴 수 있습니다.");
            return;
        }
        long declared = request.getContentLengthLong();
        if (declared < 0) {
            reject(response, HttpServletResponse.SC_LENGTH_REQUIRED, "요청 크기를 알 수 없어 올릴 수 없습니다.");
            return;
        }
        if (declared > MAX_REQUEST_BYTES) {
            reject(response, HttpServletResponse.SC_REQUEST_ENTITY_TOO_LARGE,
                    "한 번에 " + AlbumService.MAX_FILES_PER_REQUEST + "장, 한 장에 15MB 이하만 올릴 수 있습니다.");
            return;
        }
        if (!CANONICAL_ID.matcher(idSegment(request)).matches()) {
            reject(response, HttpServletResponse.SC_NOT_FOUND, "찾을 수 없습니다.");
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
