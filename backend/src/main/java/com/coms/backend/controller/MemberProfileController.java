package com.coms.backend.controller;

import com.coms.backend.dto.MemberProfileDto.Avatar;
import com.coms.backend.dto.MemberProfileDto.Introduction;
import com.coms.backend.dto.MemberProfileDto.Profile;
import com.coms.backend.dto.MemberProfileDto.UpdateRequest;
import com.coms.backend.dto.MemberRewardDto;
import com.coms.backend.service.MemberAvatarService;
import com.coms.backend.service.MemberProfileService;
import com.coms.backend.service.MemberRewardService;
import jakarta.validation.Valid;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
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
    private final com.coms.backend.service.JudgeSolveClient judge;

    public MemberProfileController(MemberProfileService profiles, MemberAvatarService avatars, MemberRewardService rewards,
                                   com.coms.backend.service.JudgeSolveClient judge) {
        this.profiles = profiles;
        this.avatars = avatars;
        this.rewards = rewards;
        this.judge = judge;
    }

    /** The members page: full members only, and only the members who wrote a line. */
    @PreAuthorize("hasRole('USER')")
    @GetMapping("/api/members/introductions")
    public ResponseEntity<List<Introduction>> getIntroductions(Authentication auth) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(profiles.introductions(auth.getName()));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/members/{profileId}/profile")
    public ResponseEntity<Profile> getMemberProfile(@PathVariable String profileId, Authentication auth) {
        String studentId = profiles.studentIdOf(profileId);
        if (studentId == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "회원을 찾을 수 없습니다.");
        OptionalInt algo = profiles.exists(studentId) ? rewards.algoCount(studentId) : OptionalInt.empty();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(profiles.get(auth.getName(), studentId, algo));
    }

    /**
     * The old address form: a link written with a student id (/members/2026...) asks here for the profile id to go
     * to. Same sign-in as the profile itself, and the answer is the profile id and nothing else.
     */
    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/member-profile-ids/{studentId}")
    public ResponseEntity<ProfileIdResponse> resolveProfileId(@PathVariable String studentId, Authentication auth) {
        // Old links are followed one at a time; a sweep of student ids would rebuild the student id to profile id map.
        if (!resolveLimit.tryAcquire(auth.getName())) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "잠시 후 다시 시도해 주세요.");
        String profileId = profiles.profileIdOf(studentId);
        if (profileId == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "회원을 찾을 수 없습니다.");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(new ProfileIdResponse(profileId));
    }

    /** A member's practice solves from the judge, asked through the profile id; the runner is reached the way the reward counts reach it. */
    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/members/{profileId}/algorithm-solves")
    public ResponseEntity<AlgorithmSolves> algorithmSolves(@PathVariable String profileId, Authentication auth) {
        String studentId = profiles.studentIdOf(profileId);
        if (studentId == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "회원을 찾을 수 없습니다.");
        return judge.memberSolves(auth.getName(), studentId)
                .map(body -> ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(AlgorithmSolves.of(body)))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "풀이 기록을 잠시 이용할 수 없어요."));
    }

    /**
     * The runner's answer copied into fields of our own. Spring MVC writes with Jackson 3, so the runner's Jackson 2 tree
     * went out as its getters ({"array":false,"nodeType":"OBJECT",...}) and the profile page crashed on solved.length.
     */
    public record AlgorithmSolves(java.util.List<Integer> solved, java.util.List<RecentSolve> recent) {
        public record RecentSolve(int number, long at) {}

        static AlgorithmSolves of(com.fasterxml.jackson.databind.JsonNode body) {
            java.util.List<Integer> solved = new java.util.ArrayList<>();
            for (com.fasterxml.jackson.databind.JsonNode number : body.path("solved")) {
                if (number.isIntegralNumber() && number.canConvertToInt()) solved.add(number.intValue());
            }
            java.util.List<RecentSolve> recent = new java.util.ArrayList<>();
            for (com.fasterxml.jackson.databind.JsonNode entry : body.path("recent")) {
                com.fasterxml.jackson.databind.JsonNode number = entry.path("number"), at = entry.path("at");
                if (number.isIntegralNumber() && number.canConvertToInt() && at.isIntegralNumber() && at.canConvertToLong()) {
                    recent.add(new RecentSolve(number.intValue(), at.longValue()));
                }
            }
            return new AlgorithmSolves(java.util.List.copyOf(solved), java.util.List.copyOf(recent));
        }
    }

    private final com.coms.backend.security.SlidingWindowRateLimiter resolveLimit =
            new com.coms.backend.security.SlidingWindowRateLimiter(20, java.time.Duration.ofMinutes(1), java.time.Clock.systemUTC());

    public record ProfileIdResponse(String profileId) {}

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

    /**
     * 96 or 400 px. Members only, like the profile. The URL carries a version (?v=, the photo's update time): a request with
     * the current version is cached for a year, anything else is revalidated each time.
     */
    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/members/{profileId}/avatar")
    public ResponseEntity<Resource> getMemberAvatar(@PathVariable String profileId, @RequestParam(defaultValue = "96") int size,
                                                       @RequestParam(required = false) Long v, WebRequest request) {
        String studentId = profiles.studentIdOf(profileId);
        if (studentId == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "프로필 사진이 없습니다.");
        MemberAvatarService.AvatarFile file = avatars.file(studentId, size > 96);
        CacheControl cache = v != null && v == file.lastModifiedMillis()
                ? CacheControl.maxAge(java.time.Duration.ofDays(365)).cachePrivate().immutable() : CacheControl.noCache().cachePrivate();
        return image(file.resource(), file.name(), file.lastModifiedMillis(), request, cache);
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
        return image(resource, storedName, lastModified, request, CacheControl.noCache().cachePrivate());
    }

    static ResponseEntity<Resource> image(Resource resource, String storedName, long lastModified, WebRequest request, CacheControl cache) {
        if (request.checkNotModified("\"" + storedName + "\"", lastModified)) {
            return ResponseEntity.status(304).cacheControl(cache).build();
        }
        return ResponseEntity.ok().cacheControl(cache).contentType(MediaType.IMAGE_JPEG).body(resource);
    }
}
