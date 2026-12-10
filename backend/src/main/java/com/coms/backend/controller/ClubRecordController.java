package com.coms.backend.controller;

import com.coms.backend.dto.ClubRecordDtos;
import com.coms.backend.service.ClubRecordService;
import jakarta.validation.Valid;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

/**
 * 수상·대회 기록. The list and the photos are public (SecurityConfig); every other route needs a signed-in
 * member and ClubRecordService decides what that member may do.
 */
@RestController
@RequestMapping("/api/records")
public class ClubRecordController {
    private final ClubRecordService service;

    private final com.coms.backend.service.MemberProfileService profiles;

    public ClubRecordController(ClubRecordService service, com.coms.backend.service.MemberProfileService profiles) {
        this.service = service;
        this.profiles = profiles;
    }

    @GetMapping
    public ClubRecordDtos.Overview overview(Authentication authentication) {
        return service.overview(authentication);
    }

    /** Every record whatever its state: the staff's list. */
    @GetMapping("/manage")
    public List<ClubRecordDtos.Item> manage(Authentication authentication) {
        return service.manage(authentication);
    }

    @GetMapping("/mine")
    public List<ClubRecordDtos.Item> mine(Authentication authentication) {
        return service.mine(authentication);
    }

    /** Approved records of one member, for the profile page. */
    @GetMapping("/member/{profileId}")
    public List<ClubRecordDtos.Item> forMember(@PathVariable String profileId, Authentication authentication) {
        // An unknown id answers like a member with no records, so the list says nothing about who exists.
        String studentId = profiles.studentIdOf(profileId);
        return studentId == null ? List.of() : service.forMember(authentication, studentId);
    }

    @PostMapping
    public ClubRecordDtos.Item create(@Valid @RequestBody ClubRecordDtos.RecordRequest request, Authentication authentication) {
        return service.create(authentication, request);
    }

    @PostMapping("/submissions")
    public ClubRecordDtos.Item submit(@Valid @RequestBody ClubRecordDtos.RecordRequest request, Authentication authentication) {
        return service.submit(authentication, request);
    }

    @PutMapping("/{id}")
    public ClubRecordDtos.Item update(@PathVariable Long id, @Valid @RequestBody ClubRecordDtos.RecordRequest request,
                                      Authentication authentication) {
        return service.update(authentication, id, request);
    }

    @PostMapping("/{id}/approve")
    public ClubRecordDtos.Item approve(@PathVariable Long id, Authentication authentication) {
        return service.approve(authentication, id);
    }

    @PostMapping("/{id}/reject")
    public ClubRecordDtos.Item reject(@PathVariable Long id, @Valid @RequestBody(required = false) ClubRecordDtos.RejectRequest request,
                                      Authentication authentication) {
        return service.reject(authentication, id, request);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id, Authentication authentication) {
        service.delete(authentication, id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping(path = "/{id}/photo", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ClubRecordDtos.Item setPhoto(@PathVariable Long id, @RequestParam("file") MultipartFile file, Authentication authentication) {
        return service.setPhoto(authentication, id, file);
    }

    @DeleteMapping("/{id}/photo")
    public ClubRecordDtos.Item removePhoto(@PathVariable Long id, Authentication authentication) {
        return service.removePhoto(authentication, id);
    }

    @GetMapping("/{id}/photo")
    public ResponseEntity<Resource> photo(@PathVariable Long id, @RequestParam(defaultValue = "false") boolean thumb,
                                          Authentication authentication) {
        // The ETag is the stored file's name, so a replaced photo is a new tag. Approved photos are public but
        // always revalidated (no-cache); an unapproved one is never stored anywhere but the viewer's own memory.
        ClubRecordService.PhotoFile file = service.photo(authentication, id, thumb);
        if (!file.approved()) {
            return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).contentType(MediaType.IMAGE_JPEG).body(file.resource());
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noCache().cachePublic()).eTag("\"" + file.etag() + "\"")
                .contentType(MediaType.IMAGE_JPEG).body(file.resource());
    }
}
