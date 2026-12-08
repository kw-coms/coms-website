package com.coms.backend.controller;

import com.coms.backend.dto.MemberRewardDto;
import com.coms.backend.service.MemberRewardService;
import jakarta.validation.Valid;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

/** Contest and event rewards: operators who manage club activities make them, grant them and take them back. */
@RestController
@RequestMapping("/api/admin/rewards")
public class AdminRewardController {
    private final MemberRewardService rewards;

    public AdminRewardController(MemberRewardService rewards) { this.rewards = rewards; }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @GetMapping
    public List<MemberRewardDto.CustomReward> listRewards() {
        return rewards.listCustom();
    }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @PostMapping
    public MemberRewardDto.CustomReward createReward(@Valid @RequestBody MemberRewardDto.RewardCreateRequest request, Authentication auth) {
        return rewards.create(auth.getName(), request);
    }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @PostMapping(path = "/{id}/image", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public MemberRewardDto.CustomReward setRewardImage(@PathVariable Long id, @RequestParam("file") MultipartFile file) {
        return rewards.setImage(id, file);
    }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteReward(@PathVariable Long id) {
        rewards.delete(id);
        return ResponseEntity.noContent().build();
    }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @GetMapping("/{id}/grants")
    public List<MemberRewardDto.Grant> listRewardGrants(@PathVariable Long id) {
        return rewards.grants(id);
    }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @PostMapping("/{id}/grants")
    public MemberRewardDto.GrantResult grantReward(@PathVariable Long id, @Valid @RequestBody MemberRewardDto.GrantRequest request, Authentication auth) {
        return rewards.grant(auth.getName(), id, request);
    }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @DeleteMapping("/{id}/grants/{studentId}")
    public ResponseEntity<Void> revokeReward(@PathVariable Long id, @PathVariable String studentId) {
        rewards.revoke(id, studentId);
        return ResponseEntity.noContent().build();
    }
}
