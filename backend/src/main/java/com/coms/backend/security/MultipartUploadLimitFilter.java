package com.coms.backend.security;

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
import org.springframework.web.multipart.MultipartHttpServletRequest;
import org.springframework.web.util.WebUtils;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;
import java.util.regex.Pattern;

/**
 * The same guard as {@link AlbumUploadSizeFilter}, for every other multipart endpoint. The container accepts a body up
 * to {@code spring.servlet.multipart.max-request-size} (320MB) and spools it to disk before a service checks its own
 * limit, so each path gets a Content-Length ceiling that matches what its service accepts (largest file times file
 * count, plus 1MB of multipart framing). Runs after the security chain and before the body is read: a chunked request with
 * no declared length 411, over its ceiling 413, more than {@link #MAX_CONCURRENT_UPLOADS} such uploads in flight 503.
 * A multipart request to a path with no rule gets {@link #DEFAULT_RULE} (1MB): nothing else takes a body that
 * large, and lazy multipart parsing would otherwise spool up to 320MB to disk for any handler that reads a
 * parameter. Those requests take no upload slots, so anonymous callers cannot fill the slots with tiny requests. Avatar, reward art, album and record photo uploads also keep their own, stricter filters; they are
 * listed here too so they get the concurrency slots and are not mistaken for unlisted paths.
 */
@Component
public class MultipartUploadLimitFilter extends OncePerRequestFilter {

    static final int MAX_CONCURRENT_UPLOADS = 8;
    /** One member (or one anonymous address) may not hold more than this many of the slots, so the rest stay free. */
    static final int MAX_CONCURRENT_UPLOADS_PER_CALLER = 2;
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
            new Rule("^/api/rich-media/[^/]+/images/?$", 6),                   // image 5MB
            new Rule("^/api/rich-media/[^/]+/files/?$", 51),                   // file 50MB
            new Rule("^/api/rich-media/[^/]+/videos/?$", 101),                 // video 100MB
            new Rule("^/api/club-activities(/[^/]+)?/?$", 21),                 // cover image 20MB
            new Rule("^/api/club-activities/[^/]+/images/?$", 241),            // 12 images x 20MB
            new Rule("^/api/club-activities/[^/]+/files/?$", 51),              // 50MB
            new Rule("^/api/club-projects(/[^/]+)?/?$", 2),                    // text fields only (1MB) sent as FormData
            new Rule("^/api/club-projects/[^/]+/files/?$", 202),               // 200MB
            new Rule("^/api/club-projects/[^/]+/images/?$", 61),               // 6 images x 10MB
            new Rule("^/api/club-events/[^/]+/entries/?$", 321),               // no file-count limit: bounded by the 320MB request cap
            new Rule("^/api/team-projects/[^/]+/teams/[^/]+/milestones/[^/]+/submission/?$", 101), // TeamProjectService
            new Rule("^/api/admin/hackathon/events/[^/]+/materials/?$", 101),  // video 100MB
            new Rule("^/api/admin/fonts/?$", 3),
            new Rule("^/api/admin/sponsors/images/?$", 6),
            new Rule("^/api/admin/eligible-members/import/?$", 6),
            new Rule("^/api/cohorts/[^/]+/cover/?$", 16),
            new Rule("^/api/members/me/avatar/?$", 6),                         // ProfileUploadSizeFilter: 5MB
            new Rule("^/api/admin/rewards/[^/]+/image/?$", 6),                 // ProfileUploadSizeFilter: 5MB
            new Rule("^/api/study-groups/[^/]+/picture/?$", 6),                // StudyGroupLookService: 5MB
            new Rule("^/api/albums/[^/]+/photos/?$", 301),                     // AlbumUploadSizeFilter: 20 x 15MB
            new Rule("^/api/records/[^/]+/photo/?$", 16));                     // RecordUploadSizeFilter: 15MB

    private static final Rule DEFAULT_RULE = new Rule(Pattern.compile(".*"), 1 * MB);

    private final Semaphore slots;
    private final ClientIpResolver clientIps;
    private final ConcurrentHashMap<String, Integer> inFlightByCaller = new ConcurrentHashMap<>();

    @Autowired
    public MultipartUploadLimitFilter(ClientIpResolver clientIps) {
        this(MAX_CONCURRENT_UPLOADS, clientIps);
    }

    MultipartUploadLimitFilter(int concurrentUploads, ClientIpResolver clientIps) {
        this.slots = new Semaphore(concurrentUploads);
        this.clientIps = clientIps;
    }

    private String caller(HttpServletRequest request) {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.isAuthenticated() && authentication.getName() != null
                && !"anonymousUser".equals(authentication.getName())) {
            return "m:" + authentication.getName();
        }
        return "ip:" + ClientIpResolver.bucket(clientIps.resolve(request));
    }

    private boolean acquireCaller(String caller) {
        boolean[] granted = {false};
        inFlightByCaller.compute(caller, (key, current) -> {
            int now = current == null ? 0 : current;
            if (now >= MAX_CONCURRENT_UPLOADS_PER_CALLER) return current;
            granted[0] = true;
            return now + 1;
        });
        return granted[0];
    }

    private void releaseCaller(String caller) {
        inFlightByCaller.compute(caller, (key, current) -> current == null || current <= 1 ? null : current - 1);
    }

    private static String path(HttpServletRequest request) {
        return request.getServletPath() + (request.getPathInfo() == null ? "" : request.getPathInfo());
    }

    private static Rule ruleFor(HttpServletRequest request) {
        // Tomcat parses a multipart body on getParameter whatever the method, so GET and the rest are held to the
        // default ceiling too: they must not borrow an upload path's larger rule.
        if (!METHODS.contains(request.getMethod())) return DEFAULT_RULE;
        String path = path(request);
        for (Rule rule : RULES) {
            if (rule.path().matcher(path).matches()) return rule;
        }
        return DEFAULT_RULE;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String type = request.getContentType();
        return type == null || !type.toLowerCase(Locale.ROOT).startsWith("multipart/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Rule rule = ruleFor(request);
        long declared = request.getContentLengthLong();
        // No declared length means no ceiling to check, whatever the Transfer-Encoding headers claim (a duplicated
        // header can hide "chunked" from a single-value read). The proxy always sends Content-Length, so only an
        // already-parsed in-process request (MockMvc) is let through: its body is not read from a socket.
        if (declared < 0 && WebUtils.getNativeRequest(request, MultipartHttpServletRequest.class) == null) {
            reject(response, HttpServletResponse.SC_LENGTH_REQUIRED, "요청 크기를 알 수 없어 올릴 수 없습니다.");
            return;
        }
        if (declared > rule.ceilingBytes()) {
            reject(response, HttpServletResponse.SC_REQUEST_ENTITY_TOO_LARGE,
                    rule == DEFAULT_RULE ? "이 주소는 파일을 받지 않습니다."
                            : "한 번에 올릴 수 있는 크기(" + (rule.ceilingBytes() / MB - 1) + "MB)를 넘었습니다.");
            return;
        }
        // Unlisted paths take no upload slots: anonymous callers could otherwise fill the shared slots with tiny requests.
        if (rule == DEFAULT_RULE) {
            chain.doFilter(request, response);
            return;
        }
        String caller = caller(request);
        if (!acquireCaller(caller)) {
            reject(response, 429, "동시에 올릴 수 있는 파일은 " + MAX_CONCURRENT_UPLOADS_PER_CALLER + "개입니다. 하나가 끝난 뒤 다시 시도해 주세요.");
            return;
        }
        try {
            if (!slots.tryAcquire()) {
                reject(response, HttpServletResponse.SC_SERVICE_UNAVAILABLE, "지금 올리는 파일이 많습니다. 잠시 뒤 다시 시도해 주세요.");
                return;
            }
            try {
                chain.doFilter(request, response);
            } finally {
                slots.release();
            }
        } finally {
            releaseCaller(caller);
        }
    }

    private static void reject(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        if (status == 429 || status == HttpServletResponse.SC_SERVICE_UNAVAILABLE) response.setHeader("Retry-After", "5");
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.getWriter().write("{\"message\":\"" + message + "\"}");
    }
}
