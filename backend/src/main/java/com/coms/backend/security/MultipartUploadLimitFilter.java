package com.coms.backend.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Semaphore;
import java.util.regex.Pattern;

/**
 * The same guard as {@link AlbumUploadSizeFilter}, for every other multipart endpoint. The container accepts a body up
 * to {@code spring.servlet.multipart.max-request-size} (320MB) and spools it to disk before a service checks its own
 * limit, so each path gets a Content-Length ceiling that matches what its service accepts (largest file times file
 * count, plus 1MB of multipart framing). Runs after the security chain and before the body is read: a chunked request with
 * no declared length 411, over its ceiling 413, more than {@link #MAX_CONCURRENT_UPLOADS} such uploads in flight 503.
 * Avatar, reward art, album and record photo uploads keep their own filters.
 */
@Component
public class MultipartUploadLimitFilter extends OncePerRequestFilter {

    static final int MAX_CONCURRENT_UPLOADS = 8;
    private static final long MB = 1024L * 1024;
    private static final Set<String> METHODS = Set.of("POST", "PUT", "PATCH");

    private record Rule(Pattern path, long ceilingBytes) {
        Rule(String regex, long megabytes) { this(Pattern.compile(regex), megabytes * MB); }
    }

    /** First match wins. Megabytes include the 1MB framing allowance. */
    private static final List<Rule> RULES = List.of(
            new Rule("^/api/files(/[^/]+)?/?$", 302),                          // archive: 300MB per file and per group
            new Rule("^/api/community/posts(/[^/]+)?/?$", 6),                  // cover image 5MB
            new Rule("^/api/community/posts/[^/]+/images/?$", 26),             // 5 images x 5MB
            new Rule("^/api/community/posts/[^/]+/videos/?$", 101),            // 100MB
            new Rule("^/api/community/posts/[^/]+/files/?$", 51),              // 50MB
            new Rule("^/api/rich-media/[^/]+/[^/]+/?$", 101),                  // image 5, file 50, video 100MB
            new Rule("^/api/club-activities(/[^/]+)?/?$", 21),                 // cover image 20MB
            new Rule("^/api/club-activities/[^/]+/images/?$", 241),            // 12 images x 20MB
            new Rule("^/api/club-activities/[^/]+/files/?$", 51),              // 50MB
            new Rule("^/api/club-projects/[^/]+/files/?$", 202),               // 200MB
            new Rule("^/api/club-projects/[^/]+/images/?$", 61),               // 6 images x 10MB
            new Rule("^/api/club-events/[^/]+/entries/?$", 251),               // 5 files x 50MB
            new Rule("^/api/team-projects/[^/]+/teams/[^/]+/milestones/[^/]+/submission/?$", 101), // TeamProjectService
            new Rule("^/api/admin/hackathon/events/[^/]+/materials/?$", 101),  // video 100MB
            new Rule("^/api/admin/fonts/?$", 3),
            new Rule("^/api/admin/sponsors/images/?$", 6),
            new Rule("^/api/admin/eligible-members/import/?$", 6),
            new Rule("^/api/cohorts/[^/]+/cover/?$", 16));

    private final Semaphore slots;

    public MultipartUploadLimitFilter() {
        this(MAX_CONCURRENT_UPLOADS);
    }

    MultipartUploadLimitFilter(int concurrentUploads) {
        this.slots = new Semaphore(concurrentUploads);
    }

    private static String path(HttpServletRequest request) {
        return request.getServletPath() + (request.getPathInfo() == null ? "" : request.getPathInfo());
    }

    private static Rule ruleFor(HttpServletRequest request) {
        String path = path(request);
        for (Rule rule : RULES) {
            if (rule.path().matcher(path).matches()) return rule;
        }
        return null;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String type = request.getContentType();
        return !METHODS.contains(request.getMethod())
                || type == null || !type.toLowerCase(Locale.ROOT).startsWith("multipart/")
                || ruleFor(request) == null;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Rule rule = ruleFor(request);
        long declared = request.getContentLengthLong();
        // A chunked body has no length to check; refuse it. A request with neither a length nor Transfer-Encoding
        // cannot come off an HTTP/1.1 connection (the proxy always sends Content-Length), so only in-process callers
        // such as MockMvc get through, and the container's multipart limits still bound them.
        String encoding = request.getHeader("Transfer-Encoding");
        if (declared < 0 && encoding != null && encoding.toLowerCase(Locale.ROOT).contains("chunked")) {
            reject(response, HttpServletResponse.SC_LENGTH_REQUIRED, "요청 크기를 알 수 없어 올릴 수 없습니다.");
            return;
        }
        if (declared > rule.ceilingBytes()) {
            reject(response, HttpServletResponse.SC_REQUEST_ENTITY_TOO_LARGE,
                    "한 번에 올릴 수 있는 크기(" + (rule.ceilingBytes() / MB - 1) + "MB)를 넘었습니다.");
            return;
        }
        if (!slots.tryAcquire()) {
            reject(response, HttpServletResponse.SC_SERVICE_UNAVAILABLE, "지금 올리는 파일이 많습니다. 잠시 뒤 다시 시도해 주세요.");
            return;
        }
        try {
            chain.doFilter(request, response);
        } finally {
            slots.release();
        }
    }

    private static void reject(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.getWriter().write("{\"message\":\"" + message + "\"}");
    }
}
