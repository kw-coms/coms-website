package com.coms.backend.service;

import com.coms.backend.domain.CommunityComment;
import com.coms.backend.domain.CommunityPost;
import com.coms.backend.domain.Member;
import com.coms.backend.dto.CommunityCommentRequest;
import com.coms.backend.dto.CommunityCommentResponse;
import com.coms.backend.dto.CommunityReputationResponse;
import com.coms.backend.repository.CommunityCommentRepository;
import com.coms.backend.repository.CommunityPostRepository;
import com.coms.backend.repository.MemberRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Owns community post comments: threaded creation/edit/delete, listing with author masking for
 * anonymous posts, and cascade deletion of reply trees. Delegates visibility to {@link CommunityAccess},
 * masking to {@link AnonymousIdentityService}, badges to {@link CommunityReputationService}, and text
 * safety to {@link CommunityTextService}.
 */
@Service
@Transactional
class CommunityCommentService {
    private static final int MAX_COMMENT_LENGTH = 1000;
    // Posts are limited to five a minute; comments had no limit at all, and every comment also
    // writes a notification, a push and an audit row for somebody else.
    private static final int MAX_COMMENTS_PER_MINUTE = 12;
    // Reply trees are walked recursively on delete; a bound keeps that walk shallow.
    private static final int MAX_REPLY_DEPTH = 30;

    private final CommunityCommentRepository commentRepository;
    private final CommunityPostRepository communityPostRepository;
    private final NotificationService notificationService;
    private final AuditLogService auditLogService;
    private final CommunityAccess access;
    private final AnonymousIdentityService anonymousIdentity;
    private final CommunityReputationService reputationService;
    private final CommunityTextService textService;
    private final MemberRepository memberRepository;
    private final Clock clock;

    CommunityCommentService(CommunityCommentRepository commentRepository,
                            CommunityPostRepository communityPostRepository,
                            NotificationService notificationService,
                            AuditLogService auditLogService,
                            CommunityAccess access,
                            AnonymousIdentityService anonymousIdentity,
                            CommunityReputationService reputationService,
                            CommunityTextService textService,
                            MemberRepository memberRepository,
                            Clock clock) {
        this.commentRepository = commentRepository;
        this.communityPostRepository = communityPostRepository;
        this.notificationService = notificationService;
        this.auditLogService = auditLogService;
        this.access = access;
        this.anonymousIdentity = anonymousIdentity;
        this.reputationService = reputationService;
        this.textService = textService;
        this.memberRepository = memberRepository;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<CommunityCommentResponse> listComments(Long postId, String studentId) {
        Member member = access.requireAuthenticatedMember(studentId);
        CommunityPost post = requirePost(postId);
        access.requireVisible(member, post);
        boolean isAdmin = access.isModerator(member);
        boolean canEdit = access.isAdmin(member);
        boolean anonymousPost = access.isAnonymous(post);
        boolean maskAnonymous = anonymousPost && !isAdmin;
        List<CommunityComment> comments = commentRepository.findByPostIdOrderByCreatedAtAsc(postId);
        Map<String, CommunityReputationResponse> reputations = maskAnonymous ? Map.of()
                : reputationService.reputationTiers(comments.stream().map(CommunityComment::getStudentId).filter(Objects::nonNull).collect(Collectors.toSet()));
        Map<String, String> generations = maskAnonymous ? Map.of() : authorGenerations(comments);
        Map<String, String> profileIds = anonymousPost ? Map.of() : authorProfileIds(comments);
        return comments.stream()
                .map(c -> {
                    CommunityReputationResponse reputation = maskAnonymous ? null : reputations.get(c.getStudentId());
                    String realName = CommunityDisplayNames.displayName(generations.get(c.getStudentId()), c.getStudentId(), c.getAuthorName());
                    String publicName = anonymousPost
                            ? anonymousIdentity.anonymousDisplayName(c.getAnonymousName(), c.getIpAddress())
                            : realName;
                    return new CommunityCommentResponse(
                            c.getId(), c.getPostId(), c.getParentCommentId(), c.getDepth(),
                            maskAnonymous ? publicName : realName,
                            reputation == null ? null : reputation.tier(),
                            reputation == null ? null : reputation.tierLabel(),
                            c.getContent(), c.getCreatedAt(), c.getUpdatedAt(), c.isEdited(),
                            isAdmin || c.getStudentId().equals(studentId),
                            canEdit || c.getStudentId().equals(studentId),
                            publicName,
                            anonymousPost ? null : profileIds.get(c.getStudentId()));
                })
                .toList();
    }

    public CommunityCommentResponse addComment(Long postId, String studentId, CommunityCommentRequest request) {
        return addComment(postId, studentId, request, null);
    }

    public CommunityCommentResponse addComment(Long postId, String studentId, CommunityCommentRequest request, String clientIp) {
        CommunityPost post = requirePost(postId);
        Member member = access.requireAuthenticatedMember(studentId);
        access.requireVisible(member, post);
        String content = textService.normalizeBounded(request.content(), "댓글", MAX_COMMENT_LENGTH);
        textService.rejectUnsafeText(content);
        CommunityComment parent = null;
        int depth = 0;
        if (request.parentCommentId() != null) {
            parent = commentRepository.findById(request.parentCommentId())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            if (!parent.getPostId().equals(postId)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Reply parent does not belong to this post.");
            }
            depth = parent.getDepth() + 1;
            if (depth > MAX_REPLY_DEPTH) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "답글을 더 이어서 달 수 없습니다. 새 댓글로 작성해주세요.");
            }
        }
        // Counted in the database, the same way CommunityService limits posts.
        LocalDateTime now = LocalDateTime.now(clock);
        long recentComments = commentRepository.countByStudentIdAndCreatedAtAfter(
                member.getStudentId(), now.minusMinutes(1));
        if (recentComments >= MAX_COMMENTS_PER_MINUTE) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "댓글은 1분에 최대 " + MAX_COMMENTS_PER_MINUTE + "개까지 작성할 수 있습니다.");
        }
        rejectHiddenRealNameMention(member, post, content);
        CommunityComment comment = new CommunityComment(postId, studentId, member.getName(), content, request.parentCommentId(), depth);
        comment.setCreatedAt(now);
        comment.setUpdatedAt(now);
        applyAnonymousCommentFields(post, comment, request.anonymousName(), clientIp);
        CommunityComment saved = commentRepository.save(comment);
        if (parent == null) {
            notificationService.notifyPostComment(post, saved);
        } else {
            notificationService.notifyCommentReply(post, parent, saved);
        }
        auditLogService.record(member.getStudentId(), "COMMUNITY_COMMENT_CREATE", "COMMUNITY_COMMENT", String.valueOf(saved.getId()),
                "postId=" + postId + (saved.getParentCommentId() == null ? "" : ", parentCommentId=" + saved.getParentCommentId()), null);
        return toCommentResponse(post, member, saved, true);
    }

    public CommunityCommentResponse updateComment(Long postId, Long commentId, String studentId, CommunityCommentRequest request) {
        CommunityComment comment = commentRepository.findById(commentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (!comment.getPostId().equals(postId)) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        Member member = access.requireAuthenticatedMember(studentId);
        CommunityPost post = requirePost(postId);
        access.requireVisible(member, post);
        // Same rule as posts (CommunityAccess.canEditPost): moderators may delete a comment, but
        // rewriting what another member said — still shown under that member's name — is for the
        // author and 회장 only.
        if (!comment.getStudentId().equals(studentId) && !access.isAdmin(member)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        String content = textService.normalizeBounded(request.content(), "댓글", MAX_COMMENT_LENGTH);
        textService.rejectUnsafeText(content);
        rejectHiddenRealNameMention(member, post, content);
        comment.markEdited(content, LocalDateTime.now(clock));
        CommunityComment saved = commentRepository.save(comment);
        auditLogService.record(member.getStudentId(), "COMMUNITY_COMMENT_UPDATE", "COMMUNITY_COMMENT", String.valueOf(saved.getId()),
                "postId=" + postId, null);
        return toCommentResponse(post, member, saved, true);
    }

    public void deleteComment(Long postId, Long commentId, String studentId) {
        CommunityComment comment = commentRepository.findById(commentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (!comment.getPostId().equals(postId)) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        Member member = access.requireAuthenticatedMember(studentId);
        CommunityPost post = requirePost(postId);
        access.requireVisible(member, post);
        if (!comment.getStudentId().equals(studentId) && !access.isModerator(member)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        String detail = commentDeletionAuditDetail(post, comment, member);
        deleteCommentTree(comment);
        auditLogService.record(member.getStudentId(), "COMMUNITY_COMMENT_DELETE", "COMMUNITY_COMMENT", String.valueOf(commentId),
                detail, null);
    }

    /** Removes every comment authored by the member, cascading to their reply trees. */
    void deleteCommentsByAuthor(String studentId) {
        Set<Long> deletedCommentIds = new java.util.HashSet<>();
        commentRepository.findByStudentId(studentId).forEach(comment -> deleteCommentTree(comment, deletedCommentIds));
    }

    private CommunityCommentResponse toCommentResponse(CommunityPost post, Member currentMember, CommunityComment comment, boolean deletable) {
        boolean maskAnonymous = access.isAnonymous(post) && !access.isModerator(currentMember);
        CommunityReputationResponse reputation = maskAnonymous ? null
                : reputationService.reputationTiers(Set.of(comment.getStudentId())).get(comment.getStudentId());
        return new CommunityCommentResponse(
                comment.getId(), comment.getPostId(), comment.getParentCommentId(), comment.getDepth(),
                commentAuthorName(post, currentMember, comment),
                reputation == null ? null : reputation.tier(),
                reputation == null ? null : reputation.tierLabel(),
                comment.getContent(), comment.getCreatedAt(), comment.getUpdatedAt(), comment.isEdited(), deletable,
                comment.getStudentId().equals(currentMember.getStudentId()) || access.isAdmin(currentMember),
                access.isAnonymous(post)
                        ? anonymousIdentity.anonymousDisplayName(comment.getAnonymousName(), comment.getIpAddress())
                        : commentAuthorName(post, currentMember, comment),
                access.isAnonymous(post) ? null : memberRepository.findByStudentId(comment.getStudentId()).map(Member::getProfileId).orElse(null));
    }

    private String commentAuthorName(CommunityPost post, Member currentMember, CommunityComment comment) {
        if (access.isAnonymous(post) && !access.isModerator(currentMember)) {
            return anonymousIdentity.anonymousDisplayName(comment.getAnonymousName(), comment.getIpAddress());
        }
        String generation = memberRepository.findByStudentId(comment.getStudentId())
                .map(Member::getGeneration).orElse(null);
        return CommunityDisplayNames.displayName(generation, comment.getStudentId(), comment.getAuthorName());
    }

    /**
     * 익명 게시판 본문에 이 글 참여자(글쓴이, 댓글 작성자)의 실명을 "@이름"으로 적으면 거부한다.
     * 운영진은 댓글 목록에서 실명을 받는데, 답글 입력창이 그 실명을 "@실명"으로 본문 앞에 붙여서
     * 공개 본문에 실명이 실렸다. 거부가 잘라 내기보다 단순하고, 쓴 사람이 무엇이 빠졌는지 안다.
     * 공개 익명 이름(실명과 같은 글자로 지었을 수 있다)으로 건 태그는 먼저 걷어 내고 본다.
     *
     * 운영진에게만 적용한다. 실명을 받는 사람만 실수로 실명을 흘릴 수 있고, 일반 회원에게 이 검사를
     * 하면 "@이름"이 거부되는지로 그 사람이 이 글의 숨은 참여자인지 알아낼 수 있다. 그래서 일반
     * 회원의 댓글은 숨은 신원에 따라 결과가 달라지는 검사를 하나도 거치지 않는다. 다른 검사(분당
     * 작성 수 등)는 모두 이보다 먼저 한다.
     */
    private void rejectHiddenRealNameMention(Member caller, CommunityPost post, String content) {
        if (!access.isModerator(caller) || !access.isAnonymous(post) || content.indexOf('@') < 0) {
            return;
        }
        String withoutPublicLabels = content.replace(
                "@" + anonymousIdentity.anonymousDisplayName(post.getAnonymousName(), post.getIpAddress()), "");
        Set<String> realNames = new java.util.HashSet<>();
        Set<String> studentIds = new java.util.HashSet<>();
        addRealName(realNames, post.getAuthorName());
        if (post.getAuthorStudentId() != null) {
            studentIds.add(post.getAuthorStudentId());
        }
        for (CommunityComment comment : commentRepository.findByPostIdOrderByCreatedAtAsc(post.getId())) {
            withoutPublicLabels = withoutPublicLabels.replace(
                    "@" + anonymousIdentity.anonymousDisplayName(comment.getAnonymousName(), comment.getIpAddress()), "");
            addRealName(realNames, comment.getAuthorName());
            if (comment.getStudentId() != null) {
                studentIds.add(comment.getStudentId());
            }
        }
        if (!studentIds.isEmpty()) {
            for (Member participant : memberRepository.findByStudentIdIn(studentIds)) {
                addRealName(realNames, participant.getName());
                addRealName(realNames, CommunityDisplayNames.displayName(
                        participant.getGeneration(), participant.getStudentId(), participant.getName()));
            }
        }
        for (String realName : realNames) {
            if (withoutPublicLabels.contains("@" + realName)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "익명 게시판에서는 실명을 태그할 수 없습니다.");
            }
        }
    }

    private static void addRealName(Set<String> names, String name) {
        if (name != null && !name.isBlank()) {
            names.add(name.trim());
        }
    }

    /** studentId → stored 기수 for every distinct comment author, in one query. */
    private Map<String, String> authorProfileIds(List<CommunityComment> comments) {
        Set<String> ids = comments.stream().map(CommunityComment::getStudentId).filter(Objects::nonNull).collect(Collectors.toSet());
        return ids.isEmpty() ? Map.of() : memberRepository.findByStudentIdIn(ids).stream()
                .collect(Collectors.toMap(Member::getStudentId, Member::getProfileId));
    }

    private Map<String, String> authorGenerations(List<CommunityComment> comments) {
        Set<String> ids = comments.stream().map(CommunityComment::getStudentId)
                .filter(Objects::nonNull).collect(Collectors.toSet());
        if (ids.isEmpty()) {
            return Map.of();
        }
        return memberRepository.findByStudentIdIn(ids).stream()
                .filter(m -> m.getGeneration() != null)
                .collect(Collectors.toMap(Member::getStudentId, Member::getGeneration));
    }

    private void applyAnonymousCommentFields(CommunityPost post, CommunityComment comment, String anonymousName, String clientIp) {
        if (!access.isAnonymous(post)) {
            comment.setAnonymousName(null);
            comment.setIpAddress(null);
            return;
        }
        comment.setAnonymousName(anonymousIdentity.normalizeAnonymousName(anonymousName));
        comment.setIpAddress(clientIp == null || clientIp.isBlank() ? null : clientIp.trim());
    }

    private void deleteCommentTree(CommunityComment comment) {
        deleteCommentTree(comment, new java.util.HashSet<>());
    }

    private void deleteCommentTree(CommunityComment comment, Set<Long> deletedCommentIds) {
        if (!deletedCommentIds.add(comment.getId())) return;
        commentRepository.findByParentCommentId(comment.getId()).forEach(child -> deleteCommentTree(child, deletedCommentIds));
        commentRepository.delete(comment);
    }

    private String commentDeletionAuditDetail(CommunityPost post, CommunityComment comment, Member deletedBy) {
        List<String> lines = new ArrayList<>();
        lines.add("postId=" + post.getId());
        if (textService.safeTitle(post.getTitle()) != null) {
            lines.add(textService.safeTitle(post.getTitle()));
        }
        lines.add("author=" + textService.auditIdentity(comment.getAuthorName(), comment.getStudentId()));
        lines.add("deletedBy=" + textService.auditIdentity(deletedBy.getName(), deletedBy.getStudentId()));
        lines.add("deletedByRole=" + deletedBy.getRole().name());
        if (comment.getContent() != null && !comment.getContent().isBlank()) {
            lines.add("content=" + textService.preview(comment.getContent().trim().replaceAll("\\s+", " ")));
        }
        return String.join("\n", lines);
    }

    private CommunityPost requirePost(Long postId) {
        return communityPostRepository.findById(postId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }
}
