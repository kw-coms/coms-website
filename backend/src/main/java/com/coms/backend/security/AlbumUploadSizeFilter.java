package com.coms.backend.security;

import com.coms.backend.service.AlbumImageProcessor;
import com.coms.backend.service.AlbumService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

/**
 * The album upload endpoint takes at most {@link AlbumService#MAX_FILES_PER_REQUEST} photos of
 * {@link AlbumImageProcessor#MAX_BYTES} each, so a request declaring more than that (plus framing) is
 * refused before the multipart body is parsed or spooled. The global multipart ceiling stays far
 * higher for the other upload endpoints.
 */
@Component
public class AlbumUploadSizeFilter extends OncePerRequestFilter {

    private static final Pattern UPLOAD_PATH = Pattern.compile("^/api/albums/\\d+/photos/?$");
    /** Multipart boundaries, part headers and the few form fields. */
    private static final long FRAMING_ALLOWANCE = 1024L * 1024;
    static final long MAX_REQUEST_BYTES =
            AlbumService.MAX_FILES_PER_REQUEST * AlbumImageProcessor.MAX_BYTES + FRAMING_ALLOWANCE;

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !"POST".equals(request.getMethod()) || !UPLOAD_PATH.matcher(request.getRequestURI()).matches();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        long declared = request.getContentLengthLong();
        // A browser's FormData upload declares its length, and the proxy in front buffers chunked
        // bodies into one. A body with no declared length still meets the global multipart ceiling.
        if (declared > MAX_REQUEST_BYTES) {
            reject(response, HttpServletResponse.SC_REQUEST_ENTITY_TOO_LARGE,
                    "한 번에 " + AlbumService.MAX_FILES_PER_REQUEST + "장, 한 장에 15MB 이하만 올릴 수 있습니다.");
            return;
        }
        chain.doFilter(request, response);
    }

    private static void reject(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.getWriter().write("{\"message\":\"" + message + "\"}");
    }
}
