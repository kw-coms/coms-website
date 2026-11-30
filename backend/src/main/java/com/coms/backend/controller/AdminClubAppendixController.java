package com.coms.backend.controller;

import com.coms.backend.dto.ClubBylaws;
import com.coms.backend.service.AuditLogService;
import com.coms.backend.service.ClubAppendixService;
import com.coms.backend.service.SiteSettingsService;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;

/** 회지 부록(회칙, 역대 회장단, 주소록) 문서. 회원 연락처가 들어가므로 회장 전용이다. */
@PreAuthorize("hasRole('ADMIN')")
@RestController
@RequestMapping("/api/admin/club-appendix")
public class AdminClubAppendixController {
    static final String DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

    private final ClubAppendixService appendix;
    private final SiteSettingsService settings;
    private final AuditLogService auditLog;

    public AdminClubAppendixController(ClubAppendixService appendix, SiteSettingsService settings, AuditLogService auditLog) {
        this.appendix = appendix;
        this.settings = settings;
        this.auditLog = auditLog;
    }

    @GetMapping(produces = DOCX)
    public ResponseEntity<byte[]> clubAppendixDocument(Authentication authentication) {
        ClubAppendixService.Document document = appendix.build();
        auditLog.record(authentication.getName(), "ADMIN_CLUB_APPENDIX_EXPORT", "ELIGIBLE_MEMBER", null,
                "members=" + document.members() + ", terms=" + document.terms(), null);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_TYPE, DOCX)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                        .filename("COMs-부록.docx", StandardCharsets.UTF_8).build().toString())
                .cacheControl(CacheControl.noStore())
                .body(document.bytes());
    }

    @GetMapping("/bylaws")
    public ClubBylaws clubBylaws() {
        return new ClubBylaws(settings.clubBylaws());
    }

    @PutMapping("/bylaws")
    public ClubBylaws updateClubBylaws(@Valid @RequestBody ClubBylaws request, Authentication authentication) {
        ClubBylaws saved = new ClubBylaws(settings.updateClubBylaws(request.text()));
        auditLog.record(authentication.getName(), "ADMIN_CLUB_BYLAWS_UPDATE", "SITE_SETTINGS", "1",
                "length=" + saved.text().length(), null);
        return saved;
    }
}
