package com.coms.backend.dto;

import com.coms.backend.domain.StudyGroup;
import com.coms.backend.domain.StudyGroupMember;
import com.coms.backend.domain.StudyInterest;
import io.swagger.v3.oas.annotations.media.Schema;
import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

public final class StudyGroupDto {
    private StudyGroupDto() {}
    @Schema(name = "StudyGroupWrite")
    public record Write(String name, String description, List<String> topicTags, String term,
                        String schedule, String place, Integer capacity, @Size(max = 50) String leaderStudentId,
                        @Schema(description = "Required when editing an existing group") Long version,
                        @Schema(description = "STUDY (default) or CLUB; fixed at creation") StudyGroup.Kind kind,
                        @Schema(description = "OPEN, APPROVAL (default) or INVITE; null keeps the current value") StudyGroup.JoinMode joinMode,
                        @Schema(description = "Weekly meeting days (MON..SUN); null keeps, [] clears") List<String> scheduleDays,
                        @Schema(description = "HH:mm; null keeps, blank clears") String startTime,
                        @Schema(description = "https URL; null keeps, blank clears") String onlineUrl,
                        @Schema(description = "null keeps; NONE clears") String level,
                        @Schema(description = "STUDY only: course id on the /study roadmap; null keeps, blank clears") String roadmapNodeId,
                        @Schema(description = "STUDY only: who it is for; null keeps, blank clears") String audience,
                        @Schema(description = "STUDY only: what to prepare; null keeps, blank clears") String preparation) {}
    /** The two sizes of a group's picture, 16:9, versioned like a profile photo. */
    @Schema(name = "StudyGroupPicture")
    public record Picture(String small, String large) {}
    @Schema(name = "StudyGroupColorWrite")
    public record ColorWrite(@NotBlank String color) {}
    @Schema(name = "StudyGroupCard")
    public record Card(Long id, String name, List<String> topicTags, String schedule, String leaderName,
                       StudyGroup.Status status, @JsonInclude(JsonInclude.Include.NON_NULL) Long interestCount,
                       StudyGroup.Kind kind, @JsonInclude(JsonInclude.Include.NON_NULL) Long unreadCount,
                       StudyGroup.JoinMode joinMode, StudyInterest.Level level, boolean hidden,
                       @JsonInclude(JsonInclude.Include.NON_NULL) String leaderProfileId,
                       @JsonInclude(JsonInclude.Include.NON_NULL) String leaderGeneration,
                       Integer capacity, @Schema(description = "Approved members, the leader included") long memberCount,
                       @Schema(description = "null for a guest, an outsider or an account below USER") MyStatus myStatus,
                       @Schema(description = "Members of a group that has not ended only") NextRound nextRound,
                       @Schema(description = "Members of a group that has not ended only; always 0 for the leader") Long openHomeworkCount,
                       @Schema(description = "true only when the leader removed the caller, who therefore cannot apply") @JsonInclude(JsonInclude.Include.NON_NULL) Boolean removed,
                       String term,
                       @Schema(description = "Empty for a guest") List<CoLeader> coLeaders,
                       @Schema(description = "Rounds dated today or earlier; null for a guest, an account below USER, or an outsider of a study not approved yet") Long roundsDone,
                       @Schema(description = "The viewer's own, in a group they are an approved member of, ended ones included") Attendance myAttendance,
                       @Schema(description = "A profile colour token; null when none was chosen") String color,
                       @Schema(description = "null without one, and for anyone below USER") Picture picture) {}
    @Schema(name = "StudyGroupCoLeader")
    public record CoLeader(String name, String profileId, @JsonInclude(JsonInclude.Include.NON_NULL) String generation) {}
    /** Who took part, for every full member. Kept apart from MemberView, which carries student ids and applications. */
    @Schema(name = "StudyGroupParticipant")
    public record Participant(String name, StudyGroupMember.Role role, String profileId, String generation) {}
    @Schema(name = "StudyGroupMyAttendance")
    public record Attendance(long attended, long eligible) {}
    public enum MyStatus { LEADER, APPROVED, PENDING }
    @Schema(name = "StudyGroupNextRound")
    public record NextRound(Long id, int roundNo, LocalDate date, String startTime, String topic, String place) {}
    @Schema(name = "StudyGroupMemberView")
    public record MemberView(String studentId, String name, StudyGroupMember.Role role,
                             StudyGroupMember.Status status, LocalDateTime joinedAt,
                             @JsonInclude(JsonInclude.Include.NON_NULL) String generation, String profileId) {}
    @Schema(name = "StudyInterestWrite")
    public record InterestWrite(List<String> slots, StudyInterest.Level level) {}
    @Schema(name = "StudyInterestOwn")
    public record InterestOwn(List<String> slots, StudyInterest.Level level) {}
    @Schema(name = "StudyInterestName")
    public record InterestName(String profileId, String name, @JsonInclude(JsonInclude.Include.NON_NULL) String generation) {}
    @Schema(name = "StudyInterestSummary")
    public record InterestSummary(long total, Map<String, Long> slots,
                                  Map<String, Long> levels, List<InterestName> names) {}
    @Schema(name = "StudyGroupView")
    public record View(Long id, String name, String description, List<String> topicTags,
                       @Schema(types = {"string", "null"}) String leaderStudentId, String leaderName,
                       String term, String schedule, String place,
                       Integer capacity, StudyGroup.Status status, String createdBy,
                       LocalDateTime createdAt, LocalDateTime updatedAt, long interestCount,
                       InterestSummary interestSummary, MemberView myMembership,
                       InterestOwn myInterest, boolean manager, long version,
                       StudyGroup.Kind kind, Long unreadCount,
                       StudyGroup.JoinMode joinMode, List<String> scheduleDays, String startTime, String onlineUrl,
                       StudyInterest.Level level, String roadmapNodeId,
                       @Schema(description = "Only for managers") String inviteCode, boolean hidden,
                       @JsonInclude(JsonInclude.Include.NON_NULL) String leaderGeneration,
                       @JsonInclude(JsonInclude.Include.NON_NULL) String leaderProfileId,
                       boolean leader, String audience, String preparation,
                       @Schema(description = "true lets every full member read the files of the rounds") boolean materialsOpen,
                       List<CoLeader> coLeaders,
                       @Schema(description = "The viewer runs the study as a co-leader") boolean coLeader,
                       @Schema(description = "A profile colour token; null when none was chosen") String color,
                       @Schema(description = "null without one, and for anyone below USER") Picture picture) {}
    @Schema(name = "StudyGroupJoinWrite")
    public record JoinWrite(@Size(max = 100) String invite) {}
    @Schema(name = "StudyGroupHiddenWrite")
    public record HiddenWrite(@NotNull Boolean hidden) {}
    @Schema(name = "StudyGroupMaterialsOpenWrite")
    public record MaterialsOpenWrite(@NotNull Boolean open) {}
    @Schema(name = "StudyGroupCoLeaderWrite")
    public record CoLeaderWrite(@NotNull Boolean coLeader) {}
    @Schema(name = "StudyGroupLeaderWrite")
    public record LeaderWrite(@NotBlank @Size(max = 50) String studentId) {}
    @Schema(name = "StudyGroupMemberAdd")
    public record MemberAdd(@NotBlank @Size(max = 50) String studentId) {}
    @Schema(name = "StudyGroupMemberCandidate")
    public record MemberCandidate(String studentId, String name, String generation, boolean fullMember) {}
    @Schema(name = "StudyGroupMembershipDecision")
    public record MembershipDecision(@NotNull Boolean approved) {}
}
