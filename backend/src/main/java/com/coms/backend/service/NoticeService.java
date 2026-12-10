package com.coms.backend.service;

import com.coms.backend.domain.Notice;
import com.coms.backend.domain.NoticeVote;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Permission;
import com.coms.backend.domain.RichBodyMedia;
import com.coms.backend.dto.NoticeRequest;
import com.coms.backend.dto.NoticeResponse;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NoticeRepository;
import com.coms.backend.repository.NoticeVoteRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@Transactional
public class NoticeService {

    private final NoticeRepository repo;
    private final MemberRepository memberRepository;
    private final NotificationService notificationService;
    private final AuditLogService auditLogService;
    private final NoticeVoteRepository voteRepository;
    private final RichContentSanitizer richContentSanitizer;
    private final PermissionService permissionService;
    private final RichBodyMediaService richBodyMediaService;

    public NoticeService(NoticeRepository repo, MemberRepository memberRepository, NotificationService notificationService,
                         AuditLogService auditLogService, NoticeVoteRepository voteRepository,
                         RichContentSanitizer richContentSanitizer, PermissionService permissionService,
                         RichBodyMediaService richBodyMediaService) {
        this.repo = repo;
        this.memberRepository = memberRepository;
        this.notificationService = notificationService;
        this.auditLogService = auditLogService;
        this.voteRepository = voteRepository;
        this.richContentSanitizer = richContentSanitizer;
        this.permissionService = permissionService;
        this.richBodyMediaService = richBodyMediaService;
    }

    @Transactional(readOnly = true)
    public List<NoticeResponse> list() {
        return list(null);
    }

    @Transactional(readOnly = true)
    public List<NoticeResponse> list(String studentId) {
        List<Notice> notices = studentId == null
                ? repo.findByPublicVisibleTrueOrderByPinnedDescPinnedAtDescCreatedAtDescIdDesc()
                : repo.findAllByOrderByPinnedDescPinnedAtDescCreatedAtDescIdDesc();
        Map<Long, VoteSummary> stats = voteStats(notices);
        Map<String, Member> authors = authorsOf(notices, studentId);
        return notices.stream().map(notice -> toResponse(notice, stats, studentId, authors)).toList();
    }

    /**
     * One page of notices in the same order as {@link #list(String)}, fetched from the database with a
     * LIMIT instead of loading every row and slicing in memory. {@code total} is the unpaged row count
     * so callers can size their pager. Only used when a caller asks for pagination — the unpaged
     * {@link #list(String)} stays the default so existing clients see no change.
     */
    @Transactional(readOnly = true)
    public PagedNotices listPaged(String studentId, int page, int size) {
        var pageable = org.springframework.data.domain.PageRequest.of(page, size);
        List<Notice> notices = studentId == null
                ? repo.findByPublicVisibleTrueOrderByPinnedDescPinnedAtDescCreatedAtDescIdDesc(pageable)
                : repo.findAllByOrderByPinnedDescPinnedAtDescCreatedAtDescIdDesc(pageable);
        Map<Long, VoteSummary> stats = voteStats(notices);
        Map<String, Member> authors = authorsOf(notices, studentId);
        return new PagedNotices(notices.stream().map(notice -> toResponse(notice, stats, studentId, authors)).toList(),
                studentId == null ? repo.countByPublicVisibleTrue() : repo.count());
    }

    public record PagedNotices(List<NoticeResponse> items, long total) {}

    /**
     * Returns at most {@code limit} notices in the same order as {@link #list()}, pushing the cap into
     * the query instead of loading every row and trimming in memory. Used by the mobile home preview.
     */
    @Transactional(readOnly = true)
    public List<NoticeResponse> listLimited(String studentId, int limit) {
        List<Notice> notices = repo.findAllByOrderByPinnedDescPinnedAtDescCreatedAtDescIdDesc(
                org.springframework.data.domain.PageRequest.of(0, limit));
        Map<Long, VoteSummary> stats = voteStats(notices);
        Map<String, Member> authors = authorsOf(notices, studentId);
        return notices.stream().map(notice -> toResponse(notice, stats, studentId, authors)).toList();
    }

    @Transactional(readOnly = true)
    public NoticeResponse get(Long id) {
        return toResponse(getEntity(id), Map.of(), null);
    }

    public NoticeResponse getAndIncrementView(Long id, String studentId) {
        if (studentId != null && repo.incrementViewCount(id) == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        Notice notice = getEntity(id);
        if (studentId == null && !notice.isPublicVisible()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return toResponse(notice, voteStats(List.of(notice)), studentId);
    }

    public NoticeResponse vote(String studentId, Long id, int value) {
        if (value < 0 || value > 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid vote value.");
        }
        memberRepository.findByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        Notice notice = getEntity(id);
        Optional<NoticeVote> existing = voteRepository.findByNoticeIdAndStudentId(notice.getId(), studentId);
        if (value == 0 || existing.isPresent()) {
            existing.ifPresent(voteRepository::delete);
        } else {
            NoticeVote vote = new NoticeVote();
            vote.setNoticeId(notice.getId());
            vote.setStudentId(studentId);
            vote.setValue(1);
            voteRepository.save(vote);
        }
        auditLogService.record(studentId, "NOTICE_VOTE", "NOTICE", String.valueOf(notice.getId()), "value=" + value, null);
        return toResponse(notice, voteStats(List.of(notice)), studentId);
    }

    public NoticeResponse create(String authorStudentId, NoticeRequest request) {
        Notice notice = new Notice();
        Member editor = memberRepository.findByStudentId(authorStudentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        if (!permissionService.has(editor, Permission.NOTICE_WRITE)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        applyRequest(notice, request, editor.getName());
        notice.setPublicVisible(Boolean.TRUE.equals(request.publicVisible()));
        notice.setAuthorStudentId(authorStudentId);
        Notice saved = repo.save(notice);
        richBodyMediaService.syncAttachments(RichBodyMedia.Scope.NOTICE, saved.getId(), saved.getContent(), authorStudentId);
        notificationService.notifyNoticeCreated(saved);
        auditLogService.record(authorStudentId, "NOTICE_CREATE", "NOTICE", String.valueOf(saved.getId()), "title=" + saved.getTitle(), null);
        return toResponse(saved, voteStats(List.of(saved)), authorStudentId);
    }

    // 회장 전용 — SecurityConfig의 PATCH /api/notices/*/author hasRole("ADMIN") 규칙이 게이트.
    public NoticeResponse updateAuthor(String editorStudentId, Long id, String author, String studentId) {
        Member editor = memberRepository.findByStudentId(editorStudentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        if (editor.getRole() != Member.Role.ADMIN) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        Notice notice = getEntity(id);
        String cleaned = author == null ? "" : author.trim();
        String cleanedStudentId = studentId == null ? "" : studentId.trim();
        if (cleaned.isEmpty() == cleanedStudentId.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "회원 선택 또는 이름 직접 입력 중 하나만 지정해주세요.");
        }
        String detail;
        if (!cleanedStudentId.isEmpty()) {
            Member newAuthor = memberRepository.findByStudentId(cleanedStudentId)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "해당 학번의 회원을 찾을 수 없습니다."));
            notice.setAuthor(newAuthor.getName());
            notice.setAuthorStudentId(newAuthor.getStudentId());
            detail = "authorStudentId=" + newAuthor.getStudentId();
        } else {
            notice.setAuthor(cleaned);
            detail = "author=(custom)";
        }
        notice.markEdited();
        repo.flush();
        auditLogService.record(editorStudentId, "NOTICE_AUTHOR_UPDATE", "NOTICE", String.valueOf(notice.getId()), detail, null);
        return toResponse(notice, voteStats(List.of(notice)), editorStudentId);
    }

    public NoticeResponse updateAuthor(String editorStudentId, Long id, String author) {
        return updateAuthor(editorStudentId, id, author, null);
    }

    public NoticeResponse update(String authorStudentId, Long id, NoticeRequest request) {
        Notice notice = getEntity(id);
        requireNoticeWriter(authorStudentId);
        if (request.version() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "공지 버전이 필요합니다. 새로고침 후 다시 시도해주세요.");
        }
        if (notice.getVersion() != request.version()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "다른 요청에서 공지를 변경했습니다. 새로고침 후 다시 시도해주세요.");
        }
        if (request.publicVisible() != null) {
            notice.setPublicVisible(request.publicVisible());
        }
        // Keep the displayed author on edits — previously every edit stomped it with the
        // editor's own name, which silently undid 회장 author overrides.
        applyRequest(notice, request, notice.getAuthor());
        richBodyMediaService.syncAttachments(RichBodyMedia.Scope.NOTICE, notice.getId(), notice.getContent(),
                authorStudentId, true);
        // Attachment-only edits must also flush a version-checked notice update.
        notice.markEdited();
        repo.flush();
        auditLogService.record(authorStudentId, "NOTICE_UPDATE", "NOTICE", String.valueOf(notice.getId()), "title=" + notice.getTitle(), null);
        return toResponse(notice, voteStats(List.of(notice)), authorStudentId);
    }

    public NoticeResponse setPinned(String authorStudentId, Long id, boolean pinned) {
        Notice notice = getEntity(id);
        notice.setPinned(pinned);
        notice.markEdited();
        repo.flush();
        auditLogService.record(authorStudentId, "NOTICE_PIN", "NOTICE", String.valueOf(notice.getId()), "pinned=" + pinned, null);
        return toResponse(notice, voteStats(List.of(notice)), authorStudentId);
    }

    public void delete(String authorStudentId, Long id) {
        Notice notice = getEntity(id);
        richBodyMediaService.detachAttachments(RichBodyMedia.Scope.NOTICE, id, authorStudentId);
        repo.delete(notice);
        notificationService.cancelNoticeEmails(id);
        auditLogService.record(authorStudentId, "NOTICE_DELETE", "NOTICE", String.valueOf(id), "title=" + notice.getTitle(), null);
    }

    private Notice getEntity(Long id) {
        return repo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private void applyRequest(Notice notice, NoticeRequest request, String authorName) {
        notice.setTitle(request.title());
        notice.setContent(richContentSanitizer.sanitizeContent(request.content()));
        notice.setAuthor(authorName);
        notice.setPinned(request.pinned());
        notice.setCategory(parseCategory(request.category()));
    }

    /**
     * Editing follows the same current notice.write grant as create, pin and delete (ADMIN always
     * has it). Authorship alone is not enough: a demoted author must not keep editing a notice the
     * club published, and an officer may edit a notice another officer wrote.
     */
    private void requireNoticeWriter(String editorStudentId) {
        Member editor = memberRepository.findByStudentId(editorStudentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        if (!permissionService.has(editor, Permission.NOTICE_WRITE)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
    }

    private Notice.Category parseCategory(String value) {
        if (value == null || value.isBlank()) {
            return Notice.Category.GENERAL;
        }
        try {
            return Notice.Category.valueOf(value.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid notice category.");
        }
    }

    private Map<Long, VoteSummary> voteStats(List<Notice> notices) {
        List<Long> ids = notices.stream().map(Notice::getId).filter(Objects::nonNull).toList();
        if (ids.isEmpty()) {
            return Map.of();
        }
        return voteRepository.findByNoticeIdIn(ids).stream()
                .collect(Collectors.groupingBy(
                        NoticeVote::getNoticeId,
                        Collectors.collectingAndThen(Collectors.toList(), VoteSummary::from)
                ));
    }

    private NoticeResponse toResponse(Notice notice, Map<Long, VoteSummary> voteStats, String studentId) {
        return toResponse(notice, voteStats, studentId, authorsOf(List.of(notice), studentId));
    }

    /** The members behind the notices' authors, in one query; nothing for a guest, who never gets a profile link. */
    private Map<String, Member> authorsOf(List<Notice> notices, String viewer) {
        if (viewer == null) {
            return Map.of();
        }
        Set<String> ids = notices.stream().map(Notice::getAuthorStudentId).filter(Objects::nonNull).collect(Collectors.toSet());
        return ids.isEmpty() ? Map.of() : memberRepository.findByStudentIdIn(ids).stream()
                .collect(Collectors.toMap(Member::getStudentId, member -> member, (a, b) -> a));
    }

    private NoticeResponse toResponse(Notice notice, Map<Long, VoteSummary> voteStats, String studentId, Map<String, Member> authors) {
        VoteSummary votes = voteStats.getOrDefault(notice.getId(), VoteSummary.EMPTY);
        Member author = notice.getAuthorStudentId() == null ? null : authors.get(notice.getAuthorStudentId());
        Member namedAuthor = author != null && author.getName().equals(notice.getAuthor()) ? author : null;
        return new NoticeResponse(
                notice.getId(),
                notice.getVersion(),
                notice.getTitle(),
                notice.getContent(),
                studentId == null ? "COM's 운영진" : notice.getAuthor(),
                studentId == null ? null : notice.getAuthorStudentId(),
                namedAuthor == null ? null : namedAuthor.getStudentId(),
                namedAuthor == null ? null : CommunityDisplayNames.generationNumber(namedAuthor.getGeneration(), namedAuthor.getStudentId()),
                notice.isPublicVisible(),
                notice.isPinned(),
                notice.getCategory().name(),
                notice.getViewCount(),
                votes.upvotes(),
                votes.myVote(studentId),
                notice.getCreatedAt(),
                notice.getUpdatedAt()
        );
    }

    private record VoteSummary(long upvotes, Map<String, Integer> byStudent) {
        static final VoteSummary EMPTY = new VoteSummary(0, Map.of());

        static VoteSummary from(List<NoticeVote> votes) {
            long upvotes = votes.stream().filter(vote -> vote.getValue() > 0).count();
            Map<String, Integer> byStudent = votes.stream()
                    .collect(Collectors.toMap(NoticeVote::getStudentId, NoticeVote::getValue, (a, b) -> b));
            return new VoteSummary(upvotes, byStudent);
        }

        int myVote(String studentId) {
            return studentId == null ? 0 : byStudent.getOrDefault(studentId, 0);
        }
    }
}
