package com.coms.backend.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDateTime;
import java.util.List;

public final class MemberRewardDto {
    private MemberRewardDto() {}

    /**
     * One badge or profile background as its owner sees it. {@code unlock} is FREE (every member has it), AUTO (earned
     * from activity, with {@code progress}) or GRANT (an operator hands it out; {@code source} is their reason).
     * {@code artKey} names the art the frontend draws; {@code imageUrl}, when set, is uploaded art that replaces it.
     */
    public record Reward(String id, String type, String kind, String name, String description, String rarity,
                         String artKey, String imageUrl, String unlock, boolean unlocked, LocalDateTime unlockedAt,
                         String source, RewardProgress progress) {}

    /**
     * How far the member is toward an AUTO reward, both in the rule's own unit (solves, days, check-ins, points).
     * The OpenAPI schema takes a record's simple name, so this and RewardCreateRequest are named apart from the
     * study and album DTOs' Progress and CreateRequest.
     */
    public record RewardProgress(long current, long target) {}

    /** The owner's rewards page: every reward with its state, and what is equipped now. */
    public record Rewards(List<Reward> rewards, List<String> featuredBadges, String background) {}

    /** Up to three unlocked badges in the member's order, and one unlocked background (missing: the plain one). */
    public record EquipRequest(
            @Size(max = 3, message = "대표 배지는 3개까지 고를 수 있습니다.") List<@NotNull String> featuredBadges,
            @Size(max = 40) String background) {}

    /** An operator-made reward with how many members hold it. */
    public record CustomReward(Long id, String rewardId, String type, String name, String description, String rarity,
                               String artKey, String imageUrl, long holders, LocalDateTime createdAt) {}

    public record RewardCreateRequest(
            @NotBlank(message = "보상 종류를 골라 주세요.") String type,
            @NotBlank(message = "보상 이름을 적어 주세요.") @Size(max = 40, message = "보상 이름은 40자 이내로 적어 주세요.") String name,
            @Size(max = 200, message = "설명은 200자 이내로 적어 주세요.") String description,
            @NotBlank(message = "등급을 골라 주세요.") String rarity,
            @NotBlank(message = "그림을 골라 주세요.") @Size(max = 40) String artKey) {}

    public record Grant(String studentId, String name, String reason, LocalDateTime grantedAt) {}

    public record GrantRequest(
            @NotNull(message = "받을 회원의 학번을 적어 주세요.") @Size(min = 1, max = 200, message = "학번은 한 번에 200명까지 적을 수 있습니다.") List<@NotBlank String> studentIds,
            @Size(max = 200, message = "사유는 200자 이내로 적어 주세요.") String reason) {}

    /** {@code granted}: newly given; {@code alreadyHeld}: had it before; {@code unknown}: no member with that 학번. */
    public record GrantResult(List<String> granted, List<String> alreadyHeld, List<String> unknown) {}
}
