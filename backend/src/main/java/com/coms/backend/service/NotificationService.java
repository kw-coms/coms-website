package com.coms.backend.service;

import com.coms.backend.domain.CommunityComment;
import com.coms.backend.domain.CommunityPost;
import com.coms.backend.domain.DeletedCommunityPost;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Notification;
import com.coms.backend.domain.NotificationEmail;
import com.coms.backend.domain.NotificationPreference;
import com.coms.backend.domain.Notice;
import com.coms.backend.dto.MemberExternalInviteRequest;
import com.coms.backend.dto.NotificationPreferencesRequest;
import com.coms.backend.dto.NotificationPreferencesResponse;
import com.coms.backend.dto.NotificationResponse;
import com.coms.backend.dto.NotificationSummaryResponse;
import com.coms.backend.repository.EligibleMemberRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NotificationPreferenceRepository;
import com.coms.backend.repository.NotificationRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.net.URISyntaxException;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
@Transactional
public class NotificationService {
    private static final Logger log = LoggerFactory.getLogger(NotificationService.class);
    private static final int ACTOR_LABEL_MAX = 100;
    private static final int MAX_MESSAGE_LENGTH = 300;
    private static final int MAX_EXTERNAL_INVITES_PER_MINUTE = 10;
    private static final int MAX_EXTERNAL_INVITES_PER_DAY = 200;
    // Per-sender sliding window mirroring RecruitApplicationService.enforceRateLimit: bounds how
    // many invite batches a single member can fire over a 10-minute window (defense against
    // sustained abuse, complementing the tighter per-minute/per-day DB caps above), and each
    // batch is capped so one request cannot fan out to an unbounded recipient list.
    private static final int MAX_INVITE_BATCHES_PER_WINDOW = 30;
    private static final Duration INVITE_RATE_LIMIT_WINDOW = Duration.ofMinutes(10);
    private static final int MAX_INVITE_RECIPIENTS_PER_BATCH = 20;

    private final NotificationRepository notificationRepository;
    private final NotificationPreferenceRepository notificationPreferenceRepository;
    private final MemberRepository memberRepository;
    private final EligibleMemberRepository eligibleMemberRepository;
    private final EmailVerificationSender mailSender;
    private final PushNotificationSender pushNotificationSender;
    private final NotificationEmailService emailService;
    private final org.springframework.core.task.TaskExecutor pushExecutor;
    private final PermissionService permissionService;
    private final Clock clock;
    private com.coms.backend.webpush.WebPushSender webPushSender;
    private org.springframework.core.task.TaskExecutor webPushExecutor;
    private final Set<String> acceptUrlAllowedHosts;
    private final Map<String, Deque<LocalDateTime>> inviteAttemptsBySender = new ConcurrentHashMap<>();
    private final Map<String, Deque<LocalDateTime>> externalInviteAttemptsBySender = new ConcurrentHashMap<>();

    public NotificationService(NotificationRepository notificationRepository,
                               NotificationPreferenceRepository notificationPreferenceRepository,
                               MemberRepository memberRepository,
                               EligibleMemberRepository eligibleMemberRepository,
                               EmailVerificationSender mailSender,
                               PushNotificationSender pushNotificationSender,
                               @Value("${notification.external-invite.allowed-hosts:coms.kw.ac.kr}") String allowedHosts,
                               @org.springframework.beans.factory.annotation.Qualifier("pushExecutor") org.springframework.core.task.TaskExecutor pushExecutor,
                               PermissionService permissionService, Clock clock,
                               NotificationEmailService emailService) {
        this.notificationRepository = notificationRepository;
        this.notificationPreferenceRepository = notificationPreferenceRepository;
        this.memberRepository = memberRepository;
        this.eligibleMemberRepository = eligibleMemberRepository;
        this.mailSender = mailSender;
        this.pushNotificationSender = pushNotificationSender;
        this.acceptUrlAllowedHosts = parseAllowedHosts(allowedHosts);
        this.pushExecutor = pushExecutor;
        this.permissionService = permissionService;
        this.clock = clock;
        this.emailService = emailService;
    }

    // Setter injection keeps the constructor stable; null (tests building the service by hand) means no web push.
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setWebPushSender(com.coms.backend.webpush.WebPushSender webPushSender) {
        this.webPushSender = webPushSender;
    }

    /** Web push has its own queue so slow push services cannot starve native (FCM) delivery. */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setWebPushExecutor(
            @org.springframework.beans.factory.annotation.Qualifier("webPushExecutor") org.springframework.core.task.TaskExecutor webPushExecutor) {
        this.webPushExecutor = webPushExecutor;
    }

    /**
     * Whether the recipient has the given notification category enabled. Defaults to true
     * (all categories on) for members who have never saved preferences, so existing behavior
     * is unchanged until a member explicitly opts out.
     */
    @Transactional(readOnly = true)
    public boolean isCategoryEnabled(String recipientStudentId, Notification.Type type) {
        if (recipientStudentId == null || recipientStudentId.isBlank()) {
            return true;
        }
        return notificationPreferenceRepository.findByMemberStudentId(recipientStudentId)
                .map(preference -> preference.isEnabled(type))
                .orElse(true);
    }

    /**
     * Batch-loads preferences for a fan-out notification (e.g. notice/recruit-application blasts)
     * so recipients can be filtered in memory instead of issuing one preference lookup per member.
     * Members without a saved preference default to enabled, matching {@link #isCategoryEnabled}.
     */
    private Map<String, NotificationPreference> preferencesByStudentId(Set<String> studentIds) {
        if (studentIds.isEmpty()) {
            return Map.of();
        }
        return notificationPreferenceRepository.findByMemberStudentIdIn(studentIds).stream()
                .collect(Collectors.toMap(NotificationPreference::getMemberStudentId, Function.identity()));
    }

    private boolean isCategoryEnabled(Map<String, NotificationPreference> preferences, String studentId, Notification.Type type) {
        NotificationPreference preference = preferences.get(studentId);
        return preference == null || preference.isEnabled(type);
    }

    @Transactional(readOnly = true)
    public NotificationPreferencesResponse getPreferences(String memberStudentId) {
        return notificationPreferenceRepository.findByMemberStudentId(memberStudentId)
                .map(NotificationPreferencesResponse::from)
                .orElseGet(() -> NotificationPreferencesResponse.from(new NotificationPreference(memberStudentId)));
    }

    public NotificationPreferencesResponse updatePreferences(String memberStudentId, NotificationPreferencesRequest request) {
        if (memberStudentId == null || memberStudentId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        NotificationPreference preference = notificationPreferenceRepository.findByMemberStudentId(memberStudentId)
                .orElseGet(() -> new NotificationPreference(memberStudentId));
        if (request.commentOnPost() != null) preference.setCommentOnPost(request.commentOnPost());
        if (request.replyOnComment() != null) preference.setReplyOnComment(request.replyOnComment());
        if (request.noticeCreated() != null) preference.setNoticeCreated(request.noticeCreated());
        if (request.externalInvite() != null) preference.setExternalInvite(request.externalInvite());
        if (request.communityPostRestored() != null) preference.setCommunityPostRestored(request.communityPostRestored());
        if (request.communityPostDeleted() != null) preference.setCommunityPostDeleted(request.communityPostDeleted());
        if (request.recruitApplication() != null) preference.setRecruitApplication(request.recruitApplication());
        setEmailIfPresent(preference, NotificationEmail.Category.NOTICE, request.emailNotice());
        setEmailIfPresent(preference, NotificationEmail.Category.CLUB_EVENT, request.emailClubEvent());
        setEmailIfPresent(preference, NotificationEmail.Category.EVENT_REMINDER, request.emailEventReminder());
        setEmailIfPresent(preference, NotificationEmail.Category.COMMENT_ON_POST, request.emailCommentOnPost());
        setEmailIfPresent(preference, NotificationEmail.Category.REPLY_ON_COMMENT, request.emailReplyOnComment());
        setEmailIfPresent(preference, NotificationEmail.Category.MODERATION, request.emailModeration());
        setEmailIfPresent(preference, NotificationEmail.Category.WEEKLY_DIGEST, request.emailWeeklyDigest());
        preference.touch();
        return NotificationPreferencesResponse.from(notificationPreferenceRepository.save(preference));
    }

    /** Old clients omit the email fields; a missing field keeps the saved value. */
    private static void setEmailIfPresent(NotificationPreference preference, NotificationEmail.Category category, Boolean value) {
        if (value != null) {
            preference.setEmailEnabled(category, value);
        }
    }

    /**
     * Best-effort FCM push. Wraps the sender (which itself never throws) in an extra guard so a
     * push failure can never break the in-app notification transaction.
     */
    private void sendPush(String recipientStudentId, String title, String body, Map<String, String> data) {
        sendPush(recipientStudentId, title, body, data, null);
    }

    /** @param webPushMemberIds member ids of the members that have a web push device, by 학번, when the caller already knows (fan-outs); null looks it up */
    private void sendPush(String recipientStudentId, String title, String body, Map<String, String> data,
                          Map<String, Long> webPushMemberIds) {
        if (recipientStudentId == null || recipientStudentId.isBlank()) {
            return;
        }
        // Web push follows the member, not the 학번: capture the recipient's primary key now, so a
        // replacement account that later reuses the 학번 never receives a queued notification.
        Long webPushMemberId = webPushSender == null ? null
                : webPushMemberIds != null ? webPushMemberIds.get(recipientStudentId)
                : memberRepository.findByStudentId(recipientStudentId).map(Member::getId).orElse(null);
        // The in-app notification row is written in the caller's transaction. Enqueueing before
        // it commits meant a rolled-back transaction still delivered a push for a notification
        // that does not exist — and the sender could read the row before it was visible. Defer
        // to after commit when a transaction is running; otherwise dispatch straight away.
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    enqueuePush(recipientStudentId, webPushMemberId, title, body, data);
                }
            });
            return;
        }
        enqueuePush(recipientStudentId, webPushMemberId, title, body, data);
    }

    private void enqueuePush(String recipientStudentId, Long webPushMemberId, String title, String body,
                             Map<String, String> data) {
        enqueueWebPush(recipientStudentId, webPushMemberId, title, body, data);
        try {
            // Enqueue on the bounded executor so fan-out never blocks the request
            // thread. Deliberately NOT @Async on the sender: an AOP proxy there
            // routes around @MockitoSpyBean depending on context-cache order.
            pushExecutor.execute(() -> pushNotificationSender.sendToMember(recipientStudentId, title, body, data));
        } catch (RuntimeException e) {
            log.warn("Push dispatch to {} failed (ignored)", recipientStudentId, e);
        }
    }

    private void enqueueWebPush(String recipientStudentId, Long memberId, String title, String body,
                                Map<String, String> data) {
        if (webPushSender == null || webPushExecutor == null || memberId == null) {
            return;
        }
        try {
            webPushExecutor.execute(() -> webPushSender.sendToMember(memberId, title, body, data));
        } catch (RuntimeException e) {
            // Rejected means the web push queue is full: this notification is dropped, loudly.
            log.warn("Web push queue rejected a notification for {} (dropped)", recipientStudentId, e);
        }
    }

    private static Set<String> parseAllowedHosts(String raw) {
        if (raw == null || raw.isBlank()) return Set.of();
        Set<String> hosts = new java.util.HashSet<>();
        for (String entry : raw.split(",")) {
            String trimmed = entry.trim().toLowerCase();
            if (!trimmed.isEmpty()) hosts.add(trimmed);
        }
        return Set.copyOf(hosts);
    }

    public void notifyPostComment(CommunityPost post, CommunityComment comment) {
        // On the anonymous board the notification must not say who commented. It used to carry
        // the commenter's real name in the text and their 학번 as the actor, so writing an
        // anonymous post was enough to learn the identity of everyone who replied to it.
        boolean anonymous = post.getCategory() == CommunityPost.Category.ANONYMOUS;
        String message = anonymous
                ? "내 익명 글에 새 댓글이 달렸습니다."
                : comment.getAuthorName() + "님이 내 글에 댓글을 남겼습니다.";
        createIfDifferent(
                post.getAuthorStudentId(),
                comment.getStudentId(),
                anonymous,
                Notification.Type.COMMENT_ON_POST,
                post.getId(),
                comment.getId(),
                null,
                message
        );
        // Push must respect the same per-category preference as the in-app row —
        // createIfDifferent already filters, but it runs its check internally.
        if (post.getAuthorStudentId() != null && !post.getAuthorStudentId().equals(comment.getStudentId())
                && isCategoryEnabled(post.getAuthorStudentId(), Notification.Type.COMMENT_ON_POST)) {
            sendPush(post.getAuthorStudentId(), "새 댓글", message,
                    Map.of("type", "COMMENT_ON_POST", "postId", String.valueOf(post.getId())));
        }
        emailIfDifferent(post.getAuthorStudentId(), comment.getStudentId(), NotificationEmail.Category.COMMENT_ON_POST,
                "새 댓글", message, "/community/" + post.getId());
    }

    public void notifyCommentReply(CommunityPost post, CommunityComment parent, CommunityComment reply) {
        boolean anonymous = post.getCategory() == CommunityPost.Category.ANONYMOUS;
        String message = anonymous
                ? "익명 게시판의 내 댓글에 새 답글이 달렸습니다."
                : reply.getAuthorName() + "님이 내 댓글에 답글을 남겼습니다.";
        createIfDifferent(
                parent.getStudentId(),
                reply.getStudentId(),
                anonymous,
                Notification.Type.REPLY_ON_COMMENT,
                post.getId(),
                reply.getId(),
                null,
                message
        );
        if (parent.getStudentId() != null && !parent.getStudentId().equals(reply.getStudentId())
                && isCategoryEnabled(parent.getStudentId(), Notification.Type.REPLY_ON_COMMENT)) {
            sendPush(parent.getStudentId(), "새 답글", message,
                    Map.of("type", "REPLY_ON_COMMENT", "postId", String.valueOf(post.getId())));
        }
        emailIfDifferent(parent.getStudentId(), reply.getStudentId(), NotificationEmail.Category.REPLY_ON_COMMENT,
                "새 답글", message, "/community/" + post.getId());
    }

    public void notifyPostRestored(CommunityPost post, String adminStudentId, String adminName) {
        String actorName = adminName == null || adminName.isBlank() ? "관리자" : adminName;
        String message = actorName + "님이 삭제 보관함에서 \"" + post.getTitle() + "\" 글을 복원했습니다.";
        createIfDifferent(
                post.getAuthorStudentId(),
                adminStudentId,
                Notification.Type.COMMUNITY_POST_RESTORED,
                post.getId(),
                null,
                null,
                message
        );
        if (post.getAuthorStudentId() != null && !post.getAuthorStudentId().equals(adminStudentId)
                && isCategoryEnabled(post.getAuthorStudentId(), Notification.Type.COMMUNITY_POST_RESTORED)) {
            sendPush(post.getAuthorStudentId(), "글이 복원되었습니다", message,
                    Map.of("type", "COMMUNITY_POST_RESTORED", "postId", String.valueOf(post.getId())));
        }
        emailIfDifferent(post.getAuthorStudentId(), adminStudentId, NotificationEmail.Category.MODERATION,
                "내 글이 복원되었습니다", message, "/community/" + post.getId());
    }

    public void notifyPostDeleted(DeletedCommunityPost snapshot, String actorStudentId, String actorName) {
        String moderatorName = actorName == null || actorName.isBlank() ? "관리자" : actorName;
        String reason = snapshot.getDeletionReason() == null || snapshot.getDeletionReason().isBlank()
                ? "삭제 사유가 기록되지 않았습니다."
                : snapshot.getDeletionReason();
        String message = moderatorName + "님이 \"" + snapshot.getTitle() + "\" 글을 삭제했습니다. 사유: " + reason;
        createIfDifferent(
                snapshot.getAuthorStudentId(),
                actorStudentId,
                Notification.Type.COMMUNITY_POST_DELETED,
                null,
                null,
                null,
                message
        );
        if (snapshot.getAuthorStudentId() != null && !snapshot.getAuthorStudentId().equals(actorStudentId)
                && isCategoryEnabled(snapshot.getAuthorStudentId(), Notification.Type.COMMUNITY_POST_DELETED)) {
            sendPush(snapshot.getAuthorStudentId(), "글이 삭제되었습니다", message,
                    Map.of("type", "COMMUNITY_POST_DELETED", "tag", "COMMUNITY_POST_DELETED:" + snapshot.getId()));
        }
        emailIfDifferent(snapshot.getAuthorStudentId(), actorStudentId, NotificationEmail.Category.MODERATION,
                "내 글이 삭제되었습니다", message, null);
    }

    public Notification notifyExternalInvite(String recipientStudentId,
                                              String actorLabel,
                                              String message,
                                              String acceptUrl,
                                              boolean sendEmail) {
        if (recipientStudentId == null || recipientStudentId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "recipientStudentId is required");
        }
        String safeAcceptUrl = sanitizeAcceptUrl(acceptUrl);
        boolean recipientKnown = memberRepository.existsByStudentId(recipientStudentId)
                || eligibleMemberRepository.findByStudentId(recipientStudentId).isPresent();
        if (!recipientKnown) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown studentId");
        }

        Notification saved = saveExternalInvite(recipientStudentId, actorLabel, message, safeAcceptUrl);

        if (sendEmail) {
            Optional<String> email = memberRepository.findByStudentId(recipientStudentId)
                    .map(member -> member.getEmail());
            if (email.isPresent()) {
                try {
                    String subject = actorLabel == null ? "초대가 도착했습니다" : "[" + actorLabel + "] 초대가 도착했습니다";
                    StringBuilder body = new StringBuilder(message);
                    if (safeAcceptUrl != null) {
                        body.append("\n\n수락 링크: ").append(safeAcceptUrl);
                    }
                    mailSender.sendExternalInvite(email.get(), subject, body.toString());
                } catch (RuntimeException e) {
                    log.warn("External invite email failed for {}", recipientStudentId, e);
                }
            } else {
                log.info("Skipping email for {} — no registered member account", recipientStudentId);
            }
        }
        return saved;
    }

    private Notification saveExternalInvite(String recipientStudentId, String actorLabel, String message, String safeAcceptUrl) {
        Notification notification = build(recipientStudentId, null, Notification.Type.EXTERNAL_INVITE,
                null, null, null, message);
        notification.setActorLabel(actorLabel);
        notification.setAcceptUrl(safeAcceptUrl);
        return notificationRepository.save(notification);
    }

    // Trust model: the non-allowlist path is reachable only via the HMAC-authenticated
    // integration API, where partner clubs legitimately link to their own domains. The
    // member-initiated batch path always enforces the host allowlist.
    private String sanitizeAcceptUrl(String acceptUrl) {
        return sanitizeAcceptUrl(acceptUrl, false);
    }

    private String sanitizeAcceptUrl(String acceptUrl, boolean enforceHostAllowlist) {
        if (acceptUrl == null || acceptUrl.isBlank()) {
            return null;
        }
        try {
            URI parsed = new URI(acceptUrl);
            String scheme = parsed.getScheme();
            String host = parsed.getHost();
            if (scheme == null
                    || !(scheme.equalsIgnoreCase("http") || scheme.equalsIgnoreCase("https"))
                    || host == null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "acceptUrl must be an http(s) URL");
            }
            if (parsed.getUserInfo() != null) {
                // Blocks "https://trusted.host@evil.com/" phishing URLs.
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "acceptUrl must not contain userinfo");
            }
            if (acceptUrl.chars().anyMatch(c -> c < 0x20 || c == 0x7f)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "acceptUrl contains control characters");
            }
            if (enforceHostAllowlist && !acceptUrlAllowedHosts.isEmpty()
                    && !acceptUrlAllowedHosts.contains(host.toLowerCase())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "acceptUrl host not allowed");
            }
            return acceptUrl;
        } catch (URISyntaxException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "acceptUrl is not a valid URL");
        }
    }

    private boolean canDeliverExternalInvites(String senderStudentId) {
        LocalDateTime now = LocalDateTime.now(clock);
        long perMinute = notificationRepository.countByActorStudentIdAndTypeAndCreatedAtAfter(
                senderStudentId, Notification.Type.EXTERNAL_INVITE, now.minusMinutes(1));
        long perDay = notificationRepository.countByActorStudentIdAndTypeAndCreatedAtAfter(
                senderStudentId, Notification.Type.EXTERNAL_INVITE, now.minusDays(1));
        return perMinute < MAX_EXTERNAL_INVITES_PER_MINUTE && perDay < MAX_EXTERNAL_INVITES_PER_DAY;
    }

    // Rate-limit attempts so a 429 cannot reveal whether earlier recipients existed.
    private void enforceExternalInviteAttemptRateLimit(String senderStudentId) {
        LocalDateTime now = LocalDateTime.now(clock);
        LocalDateTime dayCutoff = now.minusDays(1);
        LocalDateTime minuteCutoff = now.minusMinutes(1);
        externalInviteAttemptsBySender.compute(senderStudentId, (ignored, recorded) -> {
            Deque<LocalDateTime> attempts = recorded == null ? new ArrayDeque<>() : recorded;
            while (!attempts.isEmpty() && attempts.peekFirst().isBefore(dayCutoff)) {
                attempts.removeFirst();
            }
            if (attempts.stream().filter(attempt -> !attempt.isBefore(minuteCutoff)).count()
                    >= MAX_EXTERNAL_INVITES_PER_MINUTE || attempts.size() >= MAX_EXTERNAL_INVITES_PER_DAY) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                        "초대 요청이 많습니다. 잠시 후 다시 시도해주세요.");
            }
            attempts.addLast(now);
            return attempts;
        });
        externalInviteAttemptsBySender.forEach((key, ignored) -> externalInviteAttemptsBySender.computeIfPresent(
                key, (id, attempts) -> attempts.peekLast().isBefore(dayCutoff) ? null : attempts));
    }

    // Per-sender sliding window, mirroring RecruitApplicationService.enforceRateLimit: caps how
    // many invite batches a single member can fire within the window and purges expired senders
    // so the in-memory map cannot leak memory.
    private void enforceInviteBatchRateLimit(String senderStudentId) {
        String key = senderStudentId == null || senderStudentId.isBlank() ? "unknown" : senderStudentId;
        LocalDateTime now = LocalDateTime.now(clock);
        LocalDateTime cutoff = now.minus(INVITE_RATE_LIMIT_WINDOW);
        Deque<LocalDateTime> attempts = inviteAttemptsBySender.computeIfAbsent(key, ignored -> new ArrayDeque<>());

        synchronized (attempts) {
            while (!attempts.isEmpty() && attempts.peekFirst().isBefore(cutoff)) {
                attempts.removeFirst();
            }
            if (attempts.size() >= MAX_INVITE_BATCHES_PER_WINDOW) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                        "초대 요청이 많습니다. 잠시 후 다시 시도해주세요.");
            }
            attempts.addLast(now);
        }

        evictExpiredInviteSenders(cutoff);
    }

    // Test-support: clears the in-memory per-sender invite window so isolated tests don't
    // inherit each other's batch counts against the shared singleton service.
    void resetInviteRateLimiter() {
        inviteAttemptsBySender.clear();
        externalInviteAttemptsBySender.clear();
    }

    private void evictExpiredInviteSenders(LocalDateTime cutoff) {
        inviteAttemptsBySender.forEach((key, attempts) -> {
            synchronized (attempts) {
                LocalDateTime last = attempts.peekLast();
                if (last == null || last.isBefore(cutoff)) {
                    inviteAttemptsBySender.remove(key, attempts);
                }
            }
        });
    }

    public record ExternalInviteBatchResult(int accepted, int undelivered) {}

    public ExternalInviteBatchResult notifyExternalInviteFromMember(String senderStudentId, MemberExternalInviteRequest request) {
        if (senderStudentId == null || senderStudentId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        Member sender = memberRepository.findByStudentId(senderStudentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));

        enforceInviteBatchRateLimit(senderStudentId);
        enforceExternalInviteAttemptRateLimit(senderStudentId);
        boolean deliveryAllowed = canDeliverExternalInvites(senderStudentId);

        if (request.getRecipientStudentIds() != null
                && request.getRecipientStudentIds().size() > MAX_INVITE_RECIPIENTS_PER_BATCH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "한 번에 최대 " + MAX_INVITE_RECIPIENTS_PER_BATCH + "명까지 초대할 수 있습니다.");
        }

        String rawLabel = sender.getName();
        String label = rawLabel == null ? null
                : rawLabel.length() > ACTOR_LABEL_MAX ? rawLabel.substring(0, ACTOR_LABEL_MAX) : rawLabel;

        String safeAcceptUrl = sanitizeAcceptUrl(request.getAcceptUrl(), true);

        LinkedHashSet<String> normalizedRecipients = new LinkedHashSet<>();
        int rejected = 0;
        for (String raw : request.getRecipientStudentIds()) {
            String trimmed = raw == null ? "" : raw.trim();
            if (trimmed.isEmpty() || trimmed.equals(senderStudentId)) {
                rejected += 1;
                continue;
            }
            normalizedRecipients.add(trimmed);
        }

        Set<String> knownRecipients = memberRepository.findByStudentIdIn(normalizedRecipients).stream()
                .map(Member::getStudentId).collect(Collectors.toSet());
        eligibleMemberRepository.findByStudentIdIn(normalizedRecipients).forEach(member -> knownRecipients.add(member.getStudentId()));
        Map<String, NotificationPreference> preferences = preferencesByStudentId(normalizedRecipients);
        int accepted = 0;
        for (String recipient : normalizedRecipients) {
            if (!deliveryAllowed) {
                rejected += 1;
                continue;
            }
            if (!knownRecipients.contains(recipient)) {
                rejected += 1;
                continue;
            }
            if (!isCategoryEnabled(preferences, recipient, Notification.Type.EXTERNAL_INVITE)) {
                rejected += 1;
                continue;
            }
            try {
                Notification saved = saveExternalInvite(recipient, label, request.getMessage(), safeAcceptUrl);
                saved.setActorStudentId(senderStudentId);
                accepted += 1;
            } catch (ResponseStatusException ex) {
                rejected += 1;
            }
        }
        log.info("External invite batch processed: accepted={}, undelivered={}", accepted, rejected);
        return new ExternalInviteBatchResult(accepted, rejected);
    }

    public void notifyRecruitApplication(com.coms.backend.domain.RecruitApplication application) {
        String applicantName = application.getName() == null || application.getName().isBlank()
                ? "지원자"
                : application.getName().trim();
        String studentId = application.getStudentId() == null ? "" : application.getStudentId().trim();
        String message = studentId.isBlank()
                ? "새 지원서가 도착했습니다: " + applicantName
                : "새 지원서가 도착했습니다: " + applicantName + " (" + studentId + ")";
        List<Member> allAdmins = memberRepository.findByRole(Member.Role.ADMIN);
        Map<String, NotificationPreference> adminPreferences = preferencesByStudentId(allAdmins.stream()
                .map(Member::getStudentId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet()));
        List<Member> admins = allAdmins.stream()
                .filter(admin -> isCategoryEnabled(adminPreferences, admin.getStudentId(), Notification.Type.RECRUIT_APPLICATION))
                .toList();
        List<Notification> notifications = admins.stream()
                .map(admin -> build(
                        admin.getStudentId(),
                        null,
                        Notification.Type.RECRUIT_APPLICATION,
                        null,
                        null,
                        null,
                        message
                ))
                .toList();
        if (!notifications.isEmpty()) {
            notificationRepository.saveAll(notifications);
            for (Member admin : admins) {
                sendPush(admin.getStudentId(), "새 지원서", message,
                        Map.of("type", "RECRUIT_APPLICATION"));
            }
        }
    }

    /**
     * 명부에 이메일이 없는 행으로 낸 가입 신청이 이메일 인증을 마치면 회장에게 알린다. 그런 신청은
     * 학번(졸업생은 이름과 기수)만 맞으면 되므로 계정을 바로 만들지 않고, 회장이 명부 인증 탭에서
     * 본인인지 확인해 승인하거나 거절한다(PendingSignupService.approve / reject).
     * 가입 확인 트랜잭션 안에서 돈다(notifyCommunityReport와 같은 이유로 새 트랜잭션을 열지 않는다).
     * 여기서 잡는 실패로는 신청이 취소되지 않는다. DB 오류는 같은 트랜잭션이라 신청과 함께
     * 롤백된다. 푸시에는 이메일을 싣지 않는다.
     */
    public void notifySignupWithoutRosterEmail(String name, String studentId, String email) {
        try {
            String message = "명부에 이메일이 없는 가입 신청이 확인을 기다려요: " + name + "/" + studentId + "/" + email;
            List<String> adminIds = memberRepository.findByRole(Member.Role.ADMIN).stream()
                    .map(Member::getStudentId)
                    .filter(Objects::nonNull)
                    .toList();
            if (adminIds.isEmpty()) {
                return;
            }
            notificationRepository.saveAll(adminIds.stream()
                    .map(adminId -> build(adminId, null, Notification.Type.SIGNUP_WITHOUT_ROSTER_EMAIL,
                            null, null, null, message))
                    .toList());
            String pushBody = "명부에 이메일이 없는 가입 신청이 확인을 기다려요: " + name + "(" + studentId + ")";
            for (String adminId : adminIds) {
                sendPush(adminId, "가입 확인 필요", pushBody, Map.of("type", "SIGNUP_WITHOUT_ROSTER_EMAIL"));
            }
        } catch (RuntimeException e) {
            log.warn("Signup-without-roster-email alert failed for {} (alert skipped)", studentId, e);
        }
    }

    /**
     * Moderation alert: a new community report notifies 부회장(VICE_PRESIDENT)
     * 이상 so the queue doesn't rely on someone happening to open the admin
     * panel. Carries the postId so tapping lands on the reported post.
     */
    public void notifyCommunityReport(CommunityPost post) {
        if (post == null || post.getId() == null) {
            return;
        }
        // Runs in the reporter's transaction. It used to open its own (REQUIRES_NEW), which needs
        // a second pooled connection while the caller still holds the first: ten members
        // reporting at the same moment took all ten and every database call on the site waited
        // out the acquisition timeout. The alert is best-effort, so nothing it throws leaves
        // this method — an exception crossing the transactional proxy would doom the report too.
        try {
            alertModeratorsOfReport(post);
        } catch (RuntimeException e) {
            log.warn("Community report moderator alert failed for post {} (report kept)", post.getId(), e);
        }
    }

    private void alertModeratorsOfReport(CommunityPost post) {
        String message = "커뮤니티 신고 접수: " + (post.getTitle() == null ? "제목 없음" : post.getTitle());
        // 직급 매트릭스와 개인별 허용·차단을 모두 반영해 신고 알림 수신자를 뽑는다.
        List<String> moderators = permissionService.studentIdsWith(
                com.coms.backend.domain.Permission.COMMUNITY_MODERATE);
        List<Notification> notifications = moderators.stream()
                .map(studentId -> build(
                        studentId,
                        null,
                        Notification.Type.COMMUNITY_REPORT,
                        post.getId(),
                        null,
                        null,
                        message
                ))
                .toList();
        notificationRepository.saveAll(notifications);
        Map<String, String> data = Map.of("type", "COMMUNITY_REPORT", "postId", String.valueOf(post.getId()));
        for (String studentId : moderators) {
            sendPush(studentId, "새 신고", message, data);
        }
    }

    public void notifyStudy(String recipientStudentId, String actorStudentId, Long groupId, String message) {
        if (recipientStudentId == null || recipientStudentId.equals(actorStudentId)
                || !isCategoryEnabled(recipientStudentId, Notification.Type.STUDY_ACTIVITY)) return;
        saveStudyNotification(recipientStudentId, actorStudentId, groupId, message);
    }

    public void notifyStudyMembers(Set<String> studentIds, String actorStudentId, Long groupId, String message) {
        Map<String, NotificationPreference> preferences = preferencesByStudentId(studentIds);
        for (String studentId : studentIds) {
            if (!studentId.equals(actorStudentId)
                    && isCategoryEnabled(preferences, studentId, Notification.Type.STUDY_ACTIVITY)) {
                saveStudyNotification(studentId, actorStudentId, groupId, message);
            }
        }
    }

    /** Like {@link #notifyStudyMembers} but with an explicit link (a CLUB notice links straight to /groups/{id}). */
    public void notifyStudyMembersAt(Set<String> studentIds, String actorStudentId, String url, String message) {
        Map<String, NotificationPreference> preferences = preferencesByStudentId(studentIds);
        for (String studentId : studentIds) {
            if (!studentId.equals(actorStudentId)
                    && isCategoryEnabled(preferences, studentId, Notification.Type.STUDY_ACTIVITY)) {
                saveStudyNotificationAt(studentId, actorStudentId, url, message);
            }
        }
    }

    /** 회비 미납 안내. 받는 사람은 호출한 쪽이 정한 미납자 본인뿐이다. */
    public void notifyDuesReminder(Set<String> studentIds, String actorStudentId, String message) {
        for (String studentId : studentIds) {
            Notification notification = build(studentId, actorStudentId, Notification.Type.DUES_REMINDER, null, null, null, message);
            notification.setAcceptUrl("/dues");
            notificationRepository.save(notification);
            sendPush(studentId, "회비 안내", fitMessage(message), Map.of("type", "DUES_REMINDER", "url", "/dues"));
        }
    }

    /** A system note about equipment loans or room bookings; it opens /booking. Follows the same preference as other activity notes. */
    @org.springframework.transaction.annotation.Transactional(propagation = org.springframework.transaction.annotation.Propagation.REQUIRES_NEW)
    public void notifyBooking(String recipientStudentId, String message) {
        if (recipientStudentId == null || !isCategoryEnabled(recipientStudentId, Notification.Type.STUDY_ACTIVITY)) return;
        Notification notification = build(recipientStudentId, null, Notification.Type.STUDY_ACTIVITY, null, null, null, message);
        notification.setAcceptUrl("/booking");
        notificationRepository.save(notification);
        sendPush(recipientStudentId, "예약·대여 알림", fitMessage(message), Map.of("type", "STUDY_ACTIVITY", "url", "/booking"));
    }

    /** The result of a member's 수상 기록 submission; it follows the same preference as other activity notes and opens /records. */
    @org.springframework.transaction.annotation.Transactional(propagation = org.springframework.transaction.annotation.Propagation.REQUIRES_NEW)
    public void notifyRecord(String recipientStudentId, String message) {
        if (recipientStudentId == null || !isCategoryEnabled(recipientStudentId, Notification.Type.STUDY_ACTIVITY)) return;
        Notification notification = build(recipientStudentId, null, Notification.Type.STUDY_ACTIVITY, null, null, null, message);
        notification.setAcceptUrl("/records");
        notificationRepository.save(notification);
        sendPush(recipientStudentId, "수상 기록", fitMessage(message), Map.of("type", "STUDY_ACTIVITY", "url", "/records"));
    }

    /**
     * A contest or event reward an operator handed out; it opens the member's rewards page. Follows the activity preference.
     * Sent after the grant has committed (see MemberRewardService.grant), so it writes in a transaction of its own.
     */
    @org.springframework.transaction.annotation.Transactional(propagation = org.springframework.transaction.annotation.Propagation.REQUIRES_NEW)
    public void notifyRewardGranted(String recipientStudentId, String actorStudentId, String rewardName, String reason) {
        if (recipientStudentId == null || !isCategoryEnabled(recipientStudentId, Notification.Type.STUDY_ACTIVITY)) return;
        String message = "'" + rewardName + "' 보상을 받았어요." + (reason == null || reason.isBlank() ? "" : " " + reason);
        Notification notification = build(recipientStudentId, actorStudentId, Notification.Type.STUDY_ACTIVITY, null, null, null, fitMessage(message));
        notification.setAcceptUrl("/rewards");
        notificationRepository.save(notification);
        sendPush(recipientStudentId, "새 보상", fitMessage(message), Map.of("type", "STUDY_ACTIVITY", "url", "/rewards"));
    }

    private void saveStudyNotification(String recipientStudentId, String actorStudentId, Long groupId, String message) {
        saveStudyNotificationAt(recipientStudentId, actorStudentId, "/study/groups/" + groupId, message);
    }

    private void saveStudyNotificationAt(String recipientStudentId, String actorStudentId, String url, String message) {
        Notification notification = build(recipientStudentId, actorStudentId, Notification.Type.STUDY_ACTIVITY,
                null, null, null, message);
        notification.setAcceptUrl(url);
        notificationRepository.save(notification);
        sendPush(recipientStudentId, "스터디 알림", fitMessage(message),
                Map.of("type", "STUDY_ACTIVITY", "url", url));
    }

    public void notifyNoticeCreated(Notice notice) {
        String message = "새 공지: " + notice.getTitle();
        // Ids-only projection: fan-out never needs the full Member entity.
        List<String> allStudentIds = memberRepository.findAllStudentIds();
        Map<String, NotificationPreference> memberPreferences = preferencesByStudentId(Set.copyOf(allStudentIds));
        List<String> recipients = allStudentIds.stream()
                .filter(studentId -> isCategoryEnabled(memberPreferences, studentId, Notification.Type.NOTICE_CREATED))
                .toList();
        List<Notification> notifications = recipients.stream()
                .map(studentId -> build(
                        studentId,
                        null,
                        Notification.Type.NOTICE_CREATED,
                        null,
                        null,
                        notice.getId(),
                        message
                ))
                .toList();
        notificationRepository.saveAll(notifications);
        Map<String, String> data = Map.of("type", "NOTICE_CREATED", "noticeId", String.valueOf(notice.getId()));
        Set<String> withDevices = webPushSender == null ? Set.of() : webPushSender.subscribedStudentIds();
        // One lookup for every recipient that has a device, instead of one per recipient.
        List<String> deviceRecipients = recipients.stream().filter(withDevices::contains).toList();
        Map<String, Long> deviceMemberIds = deviceRecipients.isEmpty() ? Map.of() : memberRepository.findByStudentIdIn(deviceRecipients).stream()
                .collect(java.util.stream.Collectors.toMap(Member::getStudentId, Member::getId));
        for (String studentId : recipients) {
            sendPush(studentId, "새 공지", message, data, deviceMemberIds);
        }
        // Email has its own per-category preference, independent of the in-app one above.
        emailService.enqueue(allStudentIds, NotificationEmail.Category.NOTICE, message,
                "새 공지가 올라왔습니다.\n\n" + notice.getTitle(), "/notices/" + notice.getId());
    }

    /** A deleted notice's queued mail would point at a missing page. */
    public void cancelNoticeEmails(Long noticeId) {
        emailService.cancelPending("/notices/" + noticeId);
    }

    @Transactional(readOnly = true)
    public List<NotificationResponse> list(String studentId) {
        return notificationRepository.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(studentId).stream()
                .map(this::toResponse)
                .toList();
    }

    @Transactional(readOnly = true)
    public NotificationSummaryResponse summary(String studentId) {
        return new NotificationSummaryResponse(notificationRepository.countByRecipientStudentIdAndReadAtIsNull(studentId));
    }

    public NotificationResponse markRead(String studentId, Long id) {
        // Someone else's notification answers exactly like a missing one, so ids cannot be probed.
        Notification notification = notificationRepository.findById(id)
                .filter(found -> found.getRecipientStudentId().equals(studentId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "알림을 찾을 수 없습니다."));
        if (notification.getReadAt() == null) {
            notification.markRead();
        }
        return toResponse(notification);
    }

    public void markAllRead(String studentId) {
        notificationRepository.findByRecipientStudentIdAndReadAtIsNull(studentId).stream()
                .forEach(Notification::markRead);
    }

    private void createIfDifferent(String recipientStudentId,
                                   String actorStudentId,
                                   Notification.Type type,
                                   Long postId,
                                   Long commentId,
                                   Long noticeId,
                                   String message) {
        createIfDifferent(recipientStudentId, actorStudentId, false, type, postId, commentId, noticeId, message);
    }

    /**
     * @param hideActor the actor decides whether a notification is due (nobody is notified of
     *                  their own action) but is not stored with it — for activity whose author
     *                  must stay unknown to the recipient.
     */
    private void createIfDifferent(String recipientStudentId,
                                   String actorStudentId,
                                   boolean hideActor,
                                   Notification.Type type,
                                   Long postId,
                                   Long commentId,
                                   Long noticeId,
                                   String message) {
        if (recipientStudentId == null || recipientStudentId.equals(actorStudentId)) {
            return;
        }
        if (!isCategoryEnabled(recipientStudentId, type)) {
            return;
        }
        notificationRepository.save(build(recipientStudentId, hideActor ? null : actorStudentId,
                type, postId, commentId, noticeId, message));
    }

    /**
     * Email follows its own per-category preference (checked in the email service), not the
     * in-app one: a member can turn in-app notices off and still get mail. Only the
     * "nobody is told about their own action" rule is shared.
     */
    private void emailIfDifferent(String recipientStudentId, String actorStudentId, NotificationEmail.Category category,
                                  String subject, String message, String linkPath) {
        if (recipientStudentId != null && !recipientStudentId.equals(actorStudentId)) {
            emailService.enqueue(Set.of(recipientStudentId), category, subject, message, linkPath);
        }
    }

    private Notification build(String recipientStudentId,
                               String actorStudentId,
                               Notification.Type type,
                               Long postId,
                               Long commentId,
                               Long noticeId,
                               String message) {
        Notification notification = new Notification();
        notification.setCreatedAt(LocalDateTime.now(clock));
        notification.setRecipientStudentId(recipientStudentId);
        notification.setActorStudentId(actorStudentId);
        notification.setType(type);
        notification.setPostId(postId);
        notification.setCommentId(commentId);
        notification.setNoticeId(noticeId);
        notification.setMessage(fitMessage(message));
        return notification;
    }

    /**
     * notifications.message is VARCHAR(300). A notification is a side effect of some other action
     * and must never be what makes that action fail: a moderator deleting a post with a long title
     * and reason used to overflow the column, which rolled the deletion itself back with HTTP 500.
     */
    static String fitMessage(String message) {
        if (message == null || message.length() <= MAX_MESSAGE_LENGTH) {
            return message;
        }
        return message.substring(0, MAX_MESSAGE_LENGTH - 1) + "…";
    }

    private NotificationResponse toResponse(Notification notification) {
        return new NotificationResponse(
                notification.getId(),
                notification.getType().name(),
                notification.getPostId(),
                notification.getCommentId(),
                notification.getNoticeId(),
                notification.getAcceptUrl(),
                notification.getActorLabel(),
                notification.getActorStudentId(),
                notification.getMessage(),
                notification.getReadAt() != null,
                notification.getCreatedAt()
        );
    }
}
