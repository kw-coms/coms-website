package com.coms.backend.controller;

import com.coms.backend.dto.CommunityReputationResponse;
import com.coms.backend.service.CommunityService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class CommunityReputationController {

    private final CommunityService communityService;

    private final com.coms.backend.service.MemberProfileService profiles;

    public CommunityReputationController(CommunityService communityService, com.coms.backend.service.MemberProfileService profiles) {
        this.communityService = communityService;
        this.profiles = profiles;
    }

    @GetMapping("/api/community/members/{profileId}/reputation")
    public ResponseEntity<CommunityReputationResponse> reputation(Authentication authentication,
                                                                  @PathVariable String profileId) {
        return ResponseEntity.ok(communityService.reputation(authentication.getName(), profiles.requireStudentId(profileId)));
    }
}
