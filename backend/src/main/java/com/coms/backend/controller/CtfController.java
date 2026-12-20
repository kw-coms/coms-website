package com.coms.backend.controller;

import com.coms.backend.dto.CtfDto.*;
import com.coms.backend.service.CtfLabService;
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
    private final CtfLabService labs;

    public CtfController(CtfService ctf, CtfLabService labs) {
        this.ctf = ctf;
        this.labs = labs;
    }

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

    /** Live labs (docs/ctf-live-labs.md). All four answer 404 while CTF_LABS_ENABLED is off. */
    @PreAuthorize("hasRole('ASSOCIATE')")
    @PostMapping("/api/ctf/labs/{labId}/instances")
    public ResponseEntity<CtfLabInstance> startCtfLab(@PathVariable String labId, Authentication auth) {
        var instance = labs.start(auth.getName(), labId);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate())
                .body(new CtfLabInstance(instance.id(), instance.labId(), instance.expiresAt().toEpochMilli(), "/ctf-lab/i/" + instance.id() + "/"));
    }

    /** The caller's own running lab, so another device or browser can find it; 204 when none. */
    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/ctf/labs/instances/current")
    public ResponseEntity<CtfLabInstance> currentCtfLab(Authentication auth) {
        var instance = labs.current(auth.getName());
        if (instance == null) return ResponseEntity.noContent().cacheControl(CacheControl.noStore().cachePrivate()).build();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(new CtfLabInstance(instance.id(), instance.labId(), instance.expiresAt().toEpochMilli(), "/ctf-lab/i/" + instance.id() + "/"));
    }

    @PreAuthorize("hasRole('ASSOCIATE')")
    @DeleteMapping("/api/ctf/labs/{labId}/instances/{instanceId}")
    public ResponseEntity<Void> stopCtfLab(@PathVariable String labId, @PathVariable String instanceId, Authentication auth) {
        labs.stop(auth.getName(), labId, instanceId);
        return ResponseEntity.noContent().build();
    }

    /** nginx auth_request for each lab request; X-Lab-Id is the instance id nginx captured from the path. 204 lets it through. */
    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/ctf/labs/authz")
    public ResponseEntity<Void> authorizeCtfLab(@RequestHeader(name = "X-Lab-Id", required = false) String instanceId, Authentication auth) {
        labs.authorize(auth.getName(), instanceId);
        return ResponseEntity.noContent().cacheControl(CacheControl.noStore().cachePrivate()).build();
    }
}
