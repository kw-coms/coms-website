package com.coms.backend.controller;

import com.coms.backend.dto.WeeklyDigestResponse;
import com.coms.backend.service.WeeklyDigestService;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Members only: SecurityConfig's {@code anyRequest().authenticated()} covers /api/weekly. */
@RestController
@RequestMapping("/api/weekly")
public class WeeklyDigestController {

    private final WeeklyDigestService digests;

    public WeeklyDigestController(WeeklyDigestService digests) {
        this.digests = digests;
    }

    @GetMapping
    public WeeklyDigestResponse get(Authentication authentication) {
        return digests.digestFor(authentication.getName());
    }
}
