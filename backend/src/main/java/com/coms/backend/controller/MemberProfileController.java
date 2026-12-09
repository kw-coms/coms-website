package com.coms.backend.controller;

import com.coms.backend.dto.MemberProfileDto.Avatar;
import com.coms.backend.dto.MemberProfileDto.Profile;
import com.coms.backend.dto.MemberProfileDto.UpdateRequest;
import com.coms.backend.dto.MemberRewardDto;
import com.coms.backend.service.MemberAvatarService;
import com.coms.backend.service.MemberProfileService;
import com.coms.backend.service.MemberRewardService;
import jakarta.validation.Valid;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.multipart.MultipartFile;

import java.util.OptionalInt;

/**
 * Member profiles, photos and rewards: any member reads a profile and its photo; the signed-in member edits only
 * their own (there is no path for another's), and only they see every reward with its progress.
 */
@RestController
public class MemberProfileController {
    private final MemberProfileService profiles;
    private final MemberAvatarService avatars;
    private final MemberRewardService rewards;

    public MemberProfileController(MemberProfileService profiles, MemberAvatarService avatars, MemberRewardService rewards) {
        this.profiles = profiles;
        this.avatars = avatars;
        this.rewards = rewards;
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/members/{studentId}/profile")
    public ResponseEntity<Profile> getMemberProfile(@PathVariable String studentId, Authentication auth) {
        OptionalInt algo = profiles.exists(studentId) ? rewards.algoCount(studentId) : OptionalInt.empty();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(profiles.get(auth.getName(), studentId, algo));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @PutMapping("/api/members/me/profile")
    public ResponseEntity<Profile> updateMyMemberProfile(@Valid @RequestBody UpdateRequest request, Authentication auth) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(profiles.update(auth.getName(), request, rewards.algoCount(auth.getName())));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @PostMapping(path = "/api/members/me/avatar", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Avatar> uploadMyAvatar(@RequestParam("file") MultipartFile file, Authentication auth) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(avatars.upload(auth.getName(), file));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @DeleteMapping("/api/members/me/avatar")
    public ResponseEntity<Void> removeMyAvatar(Authentication auth) {
        avatars.remove(auth.getName());
        return ResponseEntity.noContent().build();
    }

    /** 96 or 400 px. Members only, like the profile; revalidated each time, and the URL carries a version. */
    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/members/{studentId}/avatar")
    public ResponseEntity<Resource> getMemberAvatar(@PathVariable String studentId, @RequestParam(defaultValue = "96") int size, WebRequest request) {
        MemberAvatarService.AvatarFile file = avatars.file(studentId, size > 96);
        return image(file.resource(), file.name(), file.lastModifiedMillis(), request);
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/members/me/rewards")
    public ResponseEntity<MemberRewardDto.Rewards> getMyRewards(Authentication auth) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(rewards.mine(auth.getName(), rewards.algoCount(auth.getName())));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @PutMapping("/api/members/me/rewards/equip")
    public ResponseEntity<MemberRewardDto.Rewards> equipMyRewards(@Valid @RequestBody MemberRewardDto.EquipRequest request, Authentication auth) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(rewards.equip(auth.getName(), request, rewards.algoCount(auth.getName())));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/rewards/{id}/image")
    public ResponseEntity<Resource> getRewardImage(@PathVariable Long id, WebRequest request) {
        MemberRewardService.ImageFile file = rewards.image(id);
        return image(file.resource(), file.name(), -1, request);
    }

    // The bytes are always a JPEG this server produced, so the type is fixed. Private: only members may see them.
    // The ETag is the stored name, new with every upload, so a replaced image is never answered with 304; Last-Modified
    // is sent only where the upload time is known (a photo; reward art has none, and its creation time is not it).
    // checkNotModified writes both headers itself, on the 200 as well as the 304.
    static ResponseEntity<Resource> image(Resource resource, String storedName, long lastModified, WebRequest request) {
        if (request.checkNotModified("\"" + storedName + "\"", lastModified)) {
            return ResponseEntity.status(304).cacheControl(CacheControl.noCache().cachePrivate()).build();
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noCache().cachePrivate()).contentType(MediaType.IMAGE_JPEG).body(resource);
    }
}
