package com.coms.backend.controller;

import com.coms.backend.dto.RecruitApplicationRequest;
import com.coms.backend.dto.RecruitApplicationResponse;
import com.coms.backend.dto.RecruitApplicationStatusLookupRequest;
import com.coms.backend.dto.RecruitApplicationStatusResponse;
import com.coms.backend.service.RecruitApplicationService;
import com.coms.backend.service.SiteSettingsService;
import com.coms.backend.security.ClientIpResolver;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.LocalDateTime;

@RestController
@RequestMapping("/api/recruit")
public class RecruitController {
    private final RecruitApplicationService recruitApplicationService;
    private final ClientIpResolver clientIpResolver;
    private final SiteSettingsService siteSettingsService;
    private final Clock clock;

    public RecruitController(RecruitApplicationService recruitApplicationService, ClientIpResolver clientIpResolver,
                             SiteSettingsService siteSettingsService, Clock clock) {
        this.recruitApplicationService = recruitApplicationService;
        this.clientIpResolver = clientIpResolver;
        this.siteSettingsService = siteSettingsService;
        this.clock = clock;
    }

    @PostMapping("/apply")
    public ResponseEntity<RecruitApplicationResponse> apply(@Valid @RequestBody RecruitApplicationRequest request,
                                                            HttpServletRequest servletRequest) {
        // 닫힘, 또는 기간 모드의 기간 밖이면 화면과 무관하게 서버가 거절한다.
        if (!siteSettingsService.acceptingApplications(LocalDateTime.now(clock))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "지금은 모집 기간이 아닙니다.");
        }
        recruitApplicationService.sendApplication(request, clientIpResolver.resolve(servletRequest));
        return ResponseEntity.ok(new RecruitApplicationResponse("지원서가 제출되었습니다."));
    }

    @PostMapping("/status")
    public ResponseEntity<RecruitApplicationStatusResponse> status(@Valid @RequestBody RecruitApplicationStatusLookupRequest request,
                                                                   HttpServletRequest servletRequest) {
        return ResponseEntity.ok(recruitApplicationService.lookupStatus(request, clientIpResolver.resolve(servletRequest)));
    }
}
