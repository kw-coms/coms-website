package com.coms.backend.controller;

import org.springframework.core.io.ClassPathResource;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Set;

import static org.springframework.http.HttpStatus.NOT_FOUND;

@RestController
public class StudyLessonController {
    private static final Set<String> COURSES = Set.of("web", "arduino", "c", "java", "python", "sql", "app", "git", "prompt", "security",
            "web-hacking", "app-hacking", "system-hacking", "pwnable", "reversing", "log-analysis", "forensics", "misc",
            "cs-basics", "linux-basics",
            "web-intermediate", "c-intermediate", "python-intermediate", "sql-intermediate", "crypto",
            "java-intermediate", "git-intermediate", "app-intermediate", "network", "secure-coding", "android",
            "cpp", "crypto-math", "algo-basics", "algo-intermediate", "algo-math", "python-advanced",
            "java-advanced", "web-advanced", "sql-advanced", "algo-advanced", "cpp-modern", "linux-systems");

    @PreAuthorize("hasRole('ASSOCIATE')")
    @GetMapping("/api/study-lessons/{id}")
    public ResponseEntity<Map<String, String>> getStudyLesson(@PathVariable String id) throws IOException {
        if (!COURSES.contains(id)) throw new ResponseStatusException(NOT_FOUND);
        var resource = new ClassPathResource("study-lessons/" + id + ".html");
        if (!resource.exists()) throw new ResponseStatusException(NOT_FOUND);
        String html;
        try (var stream = resource.getInputStream()) {
            html = new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(Map.of("html", html));
    }
}
