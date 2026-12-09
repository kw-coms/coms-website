package com.coms.backend.controller;

import com.coms.backend.dto.CtfDto.*;
import com.coms.backend.service.CtfService;
import org.springframework.http.CacheControl;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.util.List;

@RestController
public class CtfController {
    private final CtfService ctf;

    public CtfController(CtfService ctf) { this.ctf = ctf; }

    @GetMapping("/api/ctf/challenges")
    public ResponseEntity<List<CtfSummary>> listCtfChallenges() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ctf.listChallenges());
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/ctf/challenges/{id}")
    public ResponseEntity<CtfDetail> getCtfChallenge(@PathVariable String id, Authentication auth) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ctf.challenge(auth.getName(), id));
    }

    /** Always a download, never rendered: a file is the club's challenge data and must not run in the site's origin. */
    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/ctf/challenges/{id}/files/{name}")
    public ResponseEntity<Resource> downloadCtfFile(@PathVariable String id, @PathVariable String name) {
        var file = ctf.attachment(id, name);
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff")
                .header("Content-Security-Policy", "sandbox; default-src 'none'; frame-ancestors 'none'")
                .cacheControl(CacheControl.noStore().cachePrivate())
                .contentLength(file.size())
                .body(file.resource());
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/ctf/challenges/{id}/solvers")
    public ResponseEntity<List<CtfSolver>> listCtfSolvers(@PathVariable String id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ctf.solvers(id));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/ctf/progress")
    public ResponseEntity<CtfProgress> getMyCtfProgress(Authentication auth) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ctf.progress(auth.getName()));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @PostMapping("/api/ctf/challenges/{id}/submissions")
    public ResponseEntity<CtfVerdict> submitCtfFlag(@PathVariable String id, @RequestBody CtfSubmission flag, Authentication auth) {
        ctf.acquireSubmission(auth.getName(), id);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ctf.submit(auth.getName(), id, flag));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/ctf/challenges/{id}/vote")
    public ResponseEntity<CtfVote> getCtfVote(@PathVariable String id, Authentication auth) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ctf.vote(auth.getName(), id));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @PutMapping("/api/ctf/challenges/{id}/vote")
    public ResponseEntity<CtfVote> putCtfVote(@PathVariable String id, @RequestBody CtfVoteRequest vote, Authentication auth) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ctf.putVote(auth.getName(), id, vote));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/ctf/challenges/{id}/comments")
    public ResponseEntity<CtfComments> listCtfComments(@PathVariable String id, Authentication auth) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ctf.comments(auth.getName(), id));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @PostMapping("/api/ctf/challenges/{id}/comments")
    public ResponseEntity<CtfComment> postCtfComment(@PathVariable String id, @RequestBody CtfCommentRequest comment, Authentication auth) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ctf.postComment(auth.getName(), id, comment));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @DeleteMapping("/api/ctf/challenges/{id}/comments/{commentId}")
    public ResponseEntity<Void> deleteCtfComment(@PathVariable String id, @PathVariable String commentId, Authentication auth) {
        ctf.deleteComment(auth.getName(), id, commentId);
        return ResponseEntity.noContent().build();
    }
}
