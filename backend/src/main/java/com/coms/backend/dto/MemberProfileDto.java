package com.coms.backend.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

public final class MemberProfileDto {
    private MemberProfileDto() {}

    /**
     * A member's profile as other members see it. {@code mine} is true on the viewer's own profile.
     * {@code badges} are every badge the server finds the member has earned; {@code featuredBadges} is the subset
     * (at most three) the member chose to show, in their order.
     */
    public record Profile(String profileId, String name, String generation, boolean mine,
                          String headline, String bio, List<String> interests, List<Link> links, String color,
                          List<String> featuredBadges, List<Badge> badges, Ctf ctf, Study study,
                          Avatar avatar, Background background) {}

    /**
     * One card of the members page: only what the card shows. No student id, contact, bio, links or activity.
     * {@code background} is the plain one unless the equipped one is free or an operator's grant.
     */
    public record Introduction(String profileId, String name, String generation, String headline, List<String> interests,
                               String color, Avatar avatar, Background background, boolean mine) {}

    /**
     * {@code type} is GITHUB, INSTAGRAM, EMAIL, TISTORY, VELOG, BLOG, LINKEDIN, YOUTUBE, BOJ (백준/solved.ac), NOTION or
     * WEBSITE; {@code url} is https, except an EMAIL link, which is {@code mailto:} and one address.
     */
    public record Link(String type, String url) {}

    /**
     * An unlocked badge. {@code kind} is CTF, STREAK, STUDY, COMMUNITY, ATTENDANCE, HACKATHON or GRANT; a course
     * badge's id is {@code study:<courseId>}. {@code artKey} names the art to draw; {@code imageUrl} replaces it when set.
     */
    public record Badge(String id, String kind, String label, String artKey, String rarity, String imageUrl) {}

    /** The profile photo's two square sizes (96 and 400 px); the whole object is null when there is no photo. */
    public record Avatar(String small, String large) {}

    /** The equipped cover background; every member has at least the plain one. */
    public record Background(String id, String artKey, String imageUrl) {}

    public record Ctf(int solved, Map<String, Integer> byCategory, List<CtfSolve> recent) {}

    public record CtfSolve(String id, int number, String title, String category, LocalDateTime solvedAt) {}

    /** {@code chaptersDone} counts lessons; a course is complete when every chapter of it is done. */
    public record Study(int chaptersDone, int practicesDone, int coursesCompleted, List<StudyCourseProgressDto.CourseSummary> courses) {}

    /** The owner's edit. A missing list or text clears it; a missing color resets it to the default. */
    public record UpdateRequest(
            @Size(max = 60, message = "한 줄 소개는 60자 이내로 적어 주세요.") String headline,
            @Size(max = 500, message = "자기소개는 500자 이내로 적어 주세요.") String bio,
            @Size(max = 5, message = "관심 분야는 5개까지 고를 수 있습니다.") List<@NotNull String> interests,
            @Size(max = 8, message = "링크는 8개까지 넣을 수 있습니다.") List<@NotNull @Valid LinkRequest> links,
            @Size(max = 16) String color,
            @Size(max = 3, message = "대표 배지는 3개까지 고를 수 있습니다.") List<@NotNull String> featuredBadges) {}

    public record LinkRequest(
            @NotNull(message = "링크 종류를 골라 주세요.") String type,
            // The longest a link can be: "mailto:" and a 254-character address. Each type's own limit is checked in
            // MemberProfileService (200 for a web address, 254 for an email address without the mailto:).
            @NotNull(message = "링크 주소를 적어 주세요.") @Size(max = 261, message = "링크 주소가 너무 깁니다.") String url) {}
}
