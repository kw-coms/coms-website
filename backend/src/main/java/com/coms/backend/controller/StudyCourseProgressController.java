package com.coms.backend.controller;

import com.coms.backend.dto.StudyCourseProgressDto.*;
import com.coms.backend.service.StudyCourseProgressService;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
public class StudyCourseProgressController {
    private final StudyCourseProgressService progress;

    public StudyCourseProgressController(StudyCourseProgressService progress) { this.progress = progress; }

    @GetMapping("/api/study-progress")
    public List<Progress> listMyStudyCourseProgress(Authentication auth) { return progress.list(auth.getName()); }

    @GetMapping("/api/study-progress/{courseId}")
    public Progress getMyStudyCourseProgress(@PathVariable String courseId, Authentication auth) {
        return progress.get(auth.getName(), courseId);
    }

    @PutMapping("/api/study-progress/{courseId}/chapters/{chapterId}")
    public Progress setMyStudyChapterCompletion(@PathVariable String courseId, @PathVariable String chapterId,
                            @RequestBody Completion request, Authentication auth) {
        return progress.setChapter(auth.getName(), courseId, chapterId, request);
    }

    @PutMapping("/api/study-progress/{courseId}/practices/{exerciseId}")
    public Progress recordMyStudyPractice(@PathVariable String courseId, @PathVariable String exerciseId,
                             @RequestBody Completion request, Authentication auth) {
        return progress.completePractice(auth.getName(), courseId, exerciseId, request);
    }

    @PutMapping("/api/study-progress/{courseId}/merge")
    public Progress mergeMyStudyCourseProgress(@PathVariable String courseId, @RequestBody Merge request, Authentication auth) {
        return progress.merge(auth.getName(), courseId, request);
    }

    @GetMapping("/api/study-groups/{groupId}/course-progress")
    public List<GroupMember> getStudyGroupCourseProgress(@PathVariable Long groupId, @RequestParam String courseId, Authentication auth) {
        return progress.groupProgress(groupId, courseId, auth.getName());
    }
}
