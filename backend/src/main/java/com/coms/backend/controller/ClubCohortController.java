package com.coms.backend.controller;

import com.coms.backend.dto.ClubRecordDtos;
import com.coms.backend.service.ClubCohortService;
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

/** 기수 아카이브. Reads are public (SecurityConfig); writing the summary and cover needs the activity-management permission. */
@RestController
@RequestMapping("/api/cohorts")
public class ClubCohortController {
    private final ClubCohortService service;

    public ClubCohortController(ClubCohortService service) {
        this.service = service;
    }

    @GetMapping
    public List<ClubRecordDtos.CohortCard> list(Authentication authentication) {
        return service.list(authentication);
    }

    @GetMapping("/{generation}")
    public ClubRecordDtos.CohortDetail detail(@PathVariable String generation, Authentication authentication) {
        return service.detail(authentication, generation);
    }

    @PutMapping("/{generation}")
    public ClubRecordDtos.CohortCard update(@PathVariable String generation, @Valid @RequestBody ClubRecordDtos.CohortRequest request,
                                            Authentication authentication) {
        return service.update(authentication, generation, request);
    }

    @PostMapping(path = "/{generation}/cover", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ClubRecordDtos.CohortCard setCover(@PathVariable String generation, @RequestParam("file") MultipartFile file,
                                              Authentication authentication) {
        return service.setCover(authentication, generation, file);
    }

    @DeleteMapping("/{generation}/cover")
    public ClubRecordDtos.CohortCard removeCover(@PathVariable String generation, Authentication authentication) {
        return service.removeCover(authentication, generation);
    }

    @GetMapping("/{generation}/cover")
    public ResponseEntity<Resource> cover(@PathVariable String generation, @RequestParam(defaultValue = "false") boolean thumb,
                                          @RequestParam(required = false) Long v) {
        // With a revision in the URL ("v") the answer never changes, so it is cached for good.
        CacheControl cache = v != null ? CacheControl.maxAge(java.time.Duration.ofDays(365)).cachePublic().immutable() : CacheControl.noCache();
        return ResponseEntity.ok().cacheControl(cache).contentType(MediaType.IMAGE_JPEG)
                .body(service.cover(generation, thumb));
    }
}
