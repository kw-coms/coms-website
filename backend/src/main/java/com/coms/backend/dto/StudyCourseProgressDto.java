package com.coms.backend.dto;

import java.util.List;

public final class StudyCourseProgressDto {
    private StudyCourseProgressDto() {}

    public record Progress(String courseId, List<String> chapters, List<String> practices) {}
    public record Completion(Boolean completed) {}
    public record Merge(List<String> chapters, List<String> practices) {}
    public record GroupMember(String profileId, String name, int chaptersDone, int practicesDone,
                              @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String generation) {}
    /** One course on a member profile: lessons done out of the course's lessons, and practices done. */
    public record CourseSummary(String courseId, int chaptersDone, int chapterTotal, int practicesDone, boolean completed) {}
}
