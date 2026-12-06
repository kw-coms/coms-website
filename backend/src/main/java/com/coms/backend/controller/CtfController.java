package com.coms.backend.controller;

import com.coms.backend.dto.CtfDto.*;
import com.coms.backend.service.CtfService;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
public class CtfController {
    private final CtfService ctf;

    public CtfController(CtfService ctf) { this.ctf = ctf; }

    @GetMapping("/api/ctf/challenges")
    public ResponseEntity<List<Summary>> listCtfChallenges() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ctf.listChallenges());
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/ctf/challenges/{id}")
    public ResponseEntity<Detail> getCtfChallenge(@PathVariable String id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ctf.challenge(id));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/ctf/progress")
    public ResponseEntity<Progress> getMyCtfProgress(Authentication auth) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ctf.progress(auth.getName()));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @PostMapping("/api/ctf/challenges/{id}/submissions")
    public ResponseEntity<Verdict> submitCtfFlag(@PathVariable String id, @RequestBody Submission flag, Authentication auth) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ctf.submit(auth.getName(), id, flag));
    }
}
