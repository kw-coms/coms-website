package com.coms.backend.dto;

import java.util.List;

public final class StudyCourseProgressDto {
    private StudyCourseProgressDto() {}

    public record Progress(String courseId, List<String> chapters, List<String> practices) {}
    public record Completion(Boolean completed) {}
    public record Merge(List<String> chapters, List<String> practices) {}
    public record GroupMember(String studentId, String name, int chaptersDone, int practicesDone) {}
}
