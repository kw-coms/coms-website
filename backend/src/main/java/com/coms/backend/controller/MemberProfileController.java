package com.coms.backend.controller;

import com.coms.backend.dto.MemberProfileDto.Profile;
import com.coms.backend.dto.MemberProfileDto.UpdateRequest;
import com.coms.backend.service.MemberProfileService;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

/** Member profiles: any member reads one; the signed-in member edits only their own (there is no path for another's). */
@RestController
public class MemberProfileController {
    private final MemberProfileService profiles;

    public MemberProfileController(MemberProfileService profiles) { this.profiles = profiles; }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/members/{studentId}/profile")
    public ResponseEntity<Profile> getMemberProfile(@PathVariable String studentId, Authentication auth) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(profiles.get(auth.getName(), studentId));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @PutMapping("/api/members/me/profile")
    public ResponseEntity<Profile> updateMyMemberProfile(@Valid @RequestBody UpdateRequest request, Authentication auth) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(profiles.update(auth.getName(), request));
    }
}
