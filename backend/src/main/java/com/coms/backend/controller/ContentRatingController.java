package com.coms.backend.controller;

import com.coms.backend.dto.ContentRatingDto.*;
import com.coms.backend.service.ContentRatingService;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/** GET is public (guests see averages); writing needs a member account. */
@RestController
public class ContentRatingController {
    private final ContentRatingService ratings;

    public ContentRatingController(ContentRatingService ratings) { this.ratings = ratings; }

    @GetMapping("/api/ratings/{kind}")
    public List<Entry> list(@PathVariable String kind) { return ratings.list(kind); }

    @GetMapping("/api/ratings/{kind}/{id}")
    public Summary get(@PathVariable String kind, @PathVariable String id, Authentication auth) {
        return ratings.summary(kind, id, auth == null || auth instanceof AnonymousAuthenticationToken ? null : auth.getName());
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @PutMapping("/api/ratings/{kind}/{id}")
    public Summary rate(@PathVariable String kind, @PathVariable String id, @RequestBody Score request, Authentication auth) {
        return ratings.rate(kind, id, auth.getName(), request);
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @DeleteMapping("/api/ratings/{kind}/{id}")
    public Summary remove(@PathVariable String kind, @PathVariable String id, Authentication auth) {
        return ratings.remove(kind, id, auth.getName());
    }
}
