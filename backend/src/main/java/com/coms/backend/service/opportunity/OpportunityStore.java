package com.coms.backend.service.opportunity;

import com.coms.backend.dto.OpportunityDto.*;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.text.Normalizer;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.stream.Stream;
import java.util.regex.Pattern;

@Service
public class OpportunityStore {
    private static final int PAGE_SIZE = 30;
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final TypeReference<List<SourceReport>> REPORTS = new TypeReference<>() {};
    private static final Pattern CONTACT = Pattern.compile(
            "@|[0-9]{6}-?[1-4][0-9]{6}|(?<![0-9])(?:\\+?82[-. ]*)?0?[1-9][0-9]?[-. ][0-9]{3,4}[-. ][0-9]{4}(?![0-9])"
                    + "|(?<![0-9])(?:01[016789][0-9]{7,8}|(?:19|20)[0-9]{8})(?![0-9])|(?:이메일|연락처|담당자)\\s*[:：]");
    private static final Pattern DATE = Pattern.compile("[0-9]{4}-[0-9]{2}-[0-9]{2}(?:T[0-9]{2}:[0-9]{2})?");
    private static final Pattern TITLE_SEPARATORS = Pattern.compile("[^\\p{L}\\p{N}]+");
    private static final Pattern TITLE_SUFFIX = Pattern.compile("\\s*\\(([^)]*)\\)\\s*$");
    private static final Pattern TITLE_YEAR = Pattern.compile("(?<![0-9])20[0-9]{2}(?![0-9])");

    // A dotted DNS name with an alphabetic TLD: rejects IP literals and single-label hosts such as localhost.
    private static final Pattern DNS_HOST = Pattern.compile("(?:[\\p{L}\\p{N}](?:[\\p{L}\\p{N}-]*[\\p{L}\\p{N}])?\\.)+\\p{L}{2,}\\.?");

    private final JdbcClient jdbc;
    private final Clock clock;
    private final ObjectMapper json = new ObjectMapper();

    public OpportunityStore(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    record Content(Category category, String title, String sourceName, String sourceUrl,
                   String applicationStart, String applicationEnd, String eventStart, String eventEnd,
                   @JsonInclude(JsonInclude.Include.NON_NULL) Region region,
                   @JsonInclude(JsonInclude.Include.NON_NULL) Mode mode,
                   @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean manual) {
        Content withManual(boolean value) {
            return new Content(category, title, sourceName, sourceUrl, applicationStart, applicationEnd, eventStart, eventEnd,
                    region, mode, value);
        }
    }

    record Prepared(String sourceKey, String externalId, String fingerprint, Content content) {}

    Optional<Prepared> prepare(OpportunityNotice notice, String dateEvidence) {
        String title = safeTitle(notice.title());
        String url = notice.sourceUrl();
        if (title == null || !officialLink(url) || notice.sourceKey() == null || notice.sourceKey().length() > 50
                || notice.sourceName() == null || notice.sourceName().length() > 100
                || notice.externalId() == null || notice.externalId().isBlank() || notice.externalId().length() > 200) {
            return Optional.empty();
        }
        Content content = new Content(Category.valueOf(notice.category()), title, notice.sourceName(), url,
                date(notice.applicationStart()), date(notice.applicationEnd()), date(notice.eventStart()), date(notice.eventEnd()),
                notice.region(), notice.mode(), false);
        if (!ordered(content.applicationStart(), content.applicationEnd()) || !ordered(content.eventStart(), content.eventEnd())) {
            return Optional.empty();
        }
        return Optional.of(new Prepared(notice.sourceKey(), notice.externalId(), sha256(encode(content) + "\n" + dateEvidence), content));
    }

    private static boolean officialLink(String value) {
        if (value == null || value.length() > 500) return false;
        try {
            URI link = URI.create(value);
            return "https".equals(link.getScheme()) && link.getHost() != null && DNS_HOST.matcher(link.getHost()).matches()
                    && link.getUserInfo() == null
                    && (link.getPort() == -1 || link.getPort() == 443);
        } catch (IllegalArgumentException ignored) {
            return false;
        }
    }

    private static String safeTitle(String value) {
        if (value == null || value.length() > 2_000) return null;
        String title = Normalizer.normalize(value, Normalizer.Form.NFKC)
                .replaceAll("[\\p{Cc}\\p{Cf}]+", " ").replaceAll("\\s+", " ").strip();
        return title.isBlank() || title.length() > 250 || CONTACT.matcher(title).find() ? null : title;
    }

    private static String date(String value) {
        if (value == null || !DATE.matcher(value).matches()) return null;
        try {
            int year = LocalDate.parse(value.substring(0, 10)).getYear();
            if (year < 2000 || year > 2100) return null;
            if (value.length() > 10) LocalDateTime.parse(value);
            return value;
        } catch (DateTimeParseException ignored) {
            return null;
        }
    }

    private static String reviewDate(String value) {
        if (value == null || value.isBlank()) return null;
        String valid = date(value);
        if (valid == null) throw badRequest("일정 날짜나 시각을 확인해 주세요.");
        return valid;
    }

    private static boolean ordered(String start, String end) {
        if (start == null || end == null) return true;
        LocalDateTime from = start.length() == 10 ? LocalDate.parse(start).atStartOfDay() : LocalDateTime.parse(start);
        LocalDateTime to = end.length() == 10 ? LocalDate.parse(end).atTime(LocalTime.MAX) : LocalDateTime.parse(end);
        return !from.isAfter(to);
    }

    static Content fillDates(Content content, OpportunityDateExtraction.Dates suggestion) {
        String appStart = first(content.applicationStart(), date(suggestion.applicationStart()));
        String appEnd = first(content.applicationEnd(), date(suggestion.applicationEnd()));
        String eventStart = first(content.eventStart(), date(suggestion.eventStart()));
        String eventEnd = first(content.eventEnd(), date(suggestion.eventEnd()));
        boolean appValid = ordered(appStart, appEnd);
        boolean eventValid = ordered(eventStart, eventEnd);
        return new Content(content.category(), content.title(), content.sourceName(), content.sourceUrl(),
                appValid ? appStart : content.applicationStart(), appValid ? appEnd : content.applicationEnd(),
                eventValid ? eventStart : content.eventStart(), eventValid ? eventEnd : content.eventEnd(),
                content.region(), content.mode(), content.manual());
    }

    private static String first(String known, String fallback) {
        return known != null ? known : fallback;
    }

    boolean unchanged(Prepared notice) {
        return lookup(notice, false).map(r -> r.fingerprint().equals(notice.fingerprint())).orElse(false);
    }

    @Transactional
    public boolean saveCollected(Prepared notice, Content content) {
        Optional<Row> existing = lookup(notice, true);
        boolean assisted = !notice.content().equals(content);
        String data = encode(content);
        OffsetDateTime now = now();
        // New and waiting notices from review sources go public through autoApproveQueue() at the end of a
        // collection run, which skips copies of an event that is already public. Only a row that is already
        // public is refreshed in place here.
        boolean alreadyPublic = existing.map(row -> row.publishedAt() != null).orElse(false);
        boolean auto = OpportunitySources.traits(notice.sourceKey()).autoPublish()
                || (alreadyPublic && eligibleForAutoApproval(content, assisted, now) && autoApprovalOn());
        if (existing.isEmpty()) {
            jdbc.sql("""
                    INSERT INTO external_opportunities
                        (source_key, external_id, source_fingerprint, draft_json, published_json, published_at,
                         collected_at, status, ai_assisted)
                    VALUES (:source, :external, :fingerprint, :draft, :published, :publishedAt, :now, :status, :assisted)
                    """).param("source", notice.sourceKey()).param("external", notice.externalId())
                    .param("fingerprint", notice.fingerprint()).param("draft", data)
                    .param("published", auto ? data : null).param("publishedAt", auto ? now : null)
                    .param("now", now).param("status", auto ? "PUBLISHED" : "PENDING").param("assisted", assisted).update();
            return true;
        }
        Row row = existing.get();
        if (row.fingerprint().equals(notice.fingerprint())) return false;
        // An admin's IGNORED decision stays across any number of source changes; only the draft is refreshed.
        if (row.status() == Status.IGNORED) {
            jdbc.sql("""
                    UPDATE external_opportunities SET source_fingerprint = :fingerprint, draft_json = :draft,
                        collected_at = :now, ai_assisted = :assisted, version = version + 1
                    WHERE id = :id
                    """).param("fingerprint", notice.fingerprint()).param("draft", data)
                    .param("now", now).param("assisted", assisted).param("id", row.id()).update();
            return true;
        }
        // A row an admin published by hand is never overwritten with raw source data; the change goes to review.
        if (auto && !(row.published() != null && row.published().manual())
                && !verifiedEventDatesFromV138(row.sourceKey(), row.id(), row.published())) {
            jdbc.sql("""
                    UPDATE external_opportunities SET source_fingerprint = :fingerprint, draft_json = :draft,
                        published_json = :draft, published_at = :publishedAt, collected_at = :now, status = 'PUBLISHED',
                        ai_assisted = :assisted, version = version + 1
                    WHERE id = :id
                    """).param("fingerprint", notice.fingerprint()).param("draft", data)
                    .param("publishedAt", row.publishedAt() != null ? row.publishedAt() : now)
                    .param("now", now).param("assisted", assisted).param("id", row.id()).update();
            return true;
        }
        jdbc.sql("""
                UPDATE external_opportunities SET source_fingerprint = :fingerprint, draft_json = :draft,
                    collected_at = :now, status = 'PENDING', ai_assisted = :assisted, version = version + 1
                WHERE id = :id
                """).param("fingerprint", notice.fingerprint()).param("draft", data)
                .param("now", now).param("assisted", assisted).param("id", row.id()).update();
        return true;
    }

    // V138 verified these two event schedules against organizer pages. The migration predates date-provenance metadata.
    static boolean verifiedEventDatesFromV138(String sourceKey, long id, Content published) {
        if (!"dev-event".equals(sourceKey) || published == null) return false;
        if (id == 96) {
            return "모두콘 2026: Deeper in AI".equals(published.title())
                    && "https://service.modulabs.co.kr/r/moducon-github".equals(published.sourceUrl())
                    && "2026-12-12T10:00".equals(published.eventStart())
                    && "2026-12-12T18:00".equals(published.eventEnd());
        }
        if (id == 99) {
            return "2026 서울 야간경제 활성화 해커톤 (Dopamine Seoul 24)".equals(published.title())
                    && "https://aifactory.space/ko/competitions/9320".equals(published.sourceUrl())
                    && "2026-12-18".equals(published.eventStart())
                    && "2026-12-19".equals(published.eventEnd());
        }
        return false;
    }

    // Operators approved every collected notice by hand (2026-12: none ignored), so any source qualifies;
    // undated, past and AI-dated notices still wait for a person.
    private static boolean eligibleForAutoApproval(Content content, boolean assisted, OffsetDateTime now) {
        return !assisted && hasUpcomingDate(content, now.atZoneSameInstant(SEOUL).toLocalDateTime());
    }

    private static boolean hasUpcomingDate(Content notice, LocalDateTime now) {
        String event = first(notice.eventEnd(), notice.eventStart());
        return Stream.of(notice.applicationEnd(), event).anyMatch(value -> value != null && (value.length() == 10
                ? !LocalDate.parse(value).isBefore(now.toLocalDate()) : LocalDateTime.parse(value).isAfter(now)));
    }

    private Optional<Row> lookup(Prepared notice, boolean lock) {
        return jdbc.sql("SELECT * FROM external_opportunities WHERE source_key = :source AND external_id = :external"
                        + (lock ? " FOR UPDATE" : ""))
                .param("source", notice.sourceKey()).param("external", notice.externalId()).query(this::map).optional();
    }

    // The newest 200 public rows, plus every older one whose deadline or event is still ahead: an upcoming event
    // published long ago must stay on the public list and keep catching cross-posts in the review queue.
    // ponytail: reads every public row; move the date test into SQL if the table reaches tens of thousands.
    private List<PublicCopy> publishedCopies() {
        LocalDateTime today = now().atZoneSameInstant(SEOUL).toLocalDateTime();
        return jdbc.sql("""
                SELECT id, source_key, published_json, published_at, source_fingerprint FROM external_opportunities WHERE published_at IS NOT NULL
                ORDER BY published_at DESC, id DESC
                """).query((rs, n) -> {
            Content content = decode(rs.getString("published_json"));
            if (n >= 200 && !hasUpcomingDate(content, today)) return null;
            // Hand-corrected: a manual copy that no longer matches what the collector produced (empty date evidence).
            boolean corrected = content.manual() && !sha256(encode(new Content(content.category(), content.title(),
                    content.sourceName(), content.sourceUrl(), content.applicationStart(), content.applicationEnd(),
                    content.eventStart(), content.eventEnd(), content.region(), content.mode(), false)) + "\n")
                    .equals(rs.getString("source_fingerprint"));
            return PublicCopy.of(rs.getLong("id"), rs.getString("source_key"), content,
                    rs.getObject("published_at", OffsetDateTime.class), corrected);
        }).list().stream().filter(Objects::nonNull).toList();
    }

    public List<Published> published() {
        List<List<PublicCopy>> groups = new ArrayList<>();
        for (PublicCopy copy : publishedCopies()) {
            var group = groups.stream().filter(g -> g.stream().allMatch(copy::sameEvent)).findFirst().orElse(null);
            if (group == null) groups.add(new ArrayList<>(List.of(copy)));
            else group.add(copy);
        }
        return groups.stream().map(group -> {
            var primary = group.stream().max(Comparator.comparing(PublicCopy::corrected)
                    .thenComparingInt(PublicCopy::sourceAuthority)
                    .thenComparing((PublicCopy copy) -> copy.content().manual())
                    .thenComparingInt(PublicCopy::dateDetail)).orElseThrow();
            var firstPublishedAt = group.stream().map(PublicCopy::publishedAt).min(Comparator.naturalOrder()).orElseThrow();
            return primary.published(group.stream().filter(copy -> copy.id() != primary.id())
                    .map(copy -> new PublishedSource(copy.id(), copy.content().sourceName(), copy.content().sourceUrl())).toList(),
                    firstPublishedAt);
        }).sorted(Comparator.comparing(Published::publishedAt).thenComparingLong(Published::id).reversed()).toList();
    }

    private record PublicCopy(long id, String sourceKey, Content content, String title, String titleYear,
                              String titleQualifier,
                              OffsetDateTime publishedAt, boolean corrected) {
        // A manual copy counts as hand-corrected only when it no longer matches the collector's fingerprint
        // (computed with empty date evidence, so AI-assisted rows also count as corrected).
        static PublicCopy of(long id, String sourceKey, Content content, OffsetDateTime publishedAt) {
            return of(id, sourceKey, content, publishedAt, false);
        }

        static PublicCopy of(long id, String sourceKey, Content content, OffsetDateTime publishedAt, boolean corrected) {
            String originalTitle = content.title().toLowerCase(Locale.ROOT).replace("(주)", "");
            var suffix = TITLE_SUFFIX.matcher(originalTitle);
            String qualifier = suffix.find() ? TITLE_SEPARATORS.matcher(suffix.group(1)).replaceAll("") : null;
            String title = suffix.replaceFirst("");
            var year = TITLE_YEAR.matcher(title);
            String titleYear = year.find() ? year.group() : null;
            String compactTitle = TITLE_SEPARATORS.matcher(TITLE_YEAR.matcher(title).replaceAll("")).replaceAll("");
            return new PublicCopy(id, sourceKey, content, compactTitle, titleYear, qualifier, publishedAt, corrected);
        }

        boolean sameEvent(PublicCopy other) {
            if (sourceKey.equals(other.sourceKey) || content.category() != other.content.category()
                    || !title.equals(other.title) || !Objects.equals(titleYear, other.titleYear)
                    || titleQualifier != null && other.titleQualifier != null
                            && !titleQualifier.equals(other.titleQualifier)) return false;
            Content a = content;
            Content b = other.content;
            boolean closeDeadlines = sameDay(a.applicationStart(), b.applicationStart())
                    && withinDays(a.applicationEnd(), b.applicationEnd(), 3);
            return (a.sourceUrl().equals(b.sourceUrl()) || (title.length() >= 8
                        && (sameDay(a.applicationEnd(), b.applicationEnd()) || sameDay(a.eventStart(), b.eventStart())
                            || closeDeadlines)))
                    && compatible(a.applicationStart(), b.applicationStart())
                    && (compatible(a.applicationEnd(), b.applicationEnd()) || closeDeadlines)
                    && compatible(a.eventStart(), b.eventStart()) && compatible(a.eventEnd(), b.eventEnd());
        }

        int sourceAuthority() {
            String host = URI.create(content.sourceUrl()).getHost();
            if (sourceKey.equals("wevity") || "wevity.com".equals(host) || "www.wevity.com".equals(host)) return 0;
            if (sourceKey.equals("dev-event")) return 1;
            return 2;
        }

        int dateDetail() {
            return Stream.of(content.applicationStart(), content.applicationEnd(), content.eventStart(), content.eventEnd())
                    .filter(value -> value != null).mapToInt(value -> value.length() > 10 ? 2 : 1).sum();
        }

        Published published(List<PublishedSource> relatedSources, OffsetDateTime firstPublishedAt) {
            var traits = OpportunitySources.traits(sourceKey);
            return new Published(id, content.category(), content.title(), content.sourceName(), content.sourceUrl(),
                    content.applicationStart(), content.applicationEnd(), content.eventStart(), content.eventEnd(), firstPublishedAt,
                    content.region() != null ? content.region() : traits.region(),
                    content.mode() != null ? content.mode() : traits.mode(), relatedSources);
        }
    }

    private static boolean sameDay(String a, String b) {
        return a != null && b != null && a.regionMatches(0, b, 0, 10);
    }

    private static boolean withinDays(String a, String b, int days) {
        return a != null && b != null
                && Math.abs(ChronoUnit.DAYS.between(LocalDate.parse(a.substring(0, 10)),
                    LocalDate.parse(b.substring(0, 10)))) <= days;
    }

    private static boolean compatible(String a, String b) {
        return a == null || b == null || a.equals(b) || ((a.length() == 10 || b.length() == 10) && sameDay(a, b));
    }

    @Transactional(readOnly = true)
    public Candidates candidates(Status status, int page) {
        if (page < 0 || page > 10_000) throw badRequest("페이지 번호를 확인해 주세요.");
        String condition = status == Status.PUBLISHED ? "published_at IS NOT NULL" : "status = :status";
        var countQuery = jdbc.sql("SELECT COUNT(*) FROM external_opportunities WHERE " + condition);
        var pageQuery = jdbc.sql("SELECT * FROM external_opportunities WHERE " + condition
                + " ORDER BY collected_at DESC, id DESC LIMIT :limit OFFSET :offset");
        if (status != Status.PUBLISHED) {
            countQuery.param("status", status.name());
            pageQuery.param("status", status.name());
        }
        long total = countQuery.query(Long.class).single();
        List<Candidate> rows = pageQuery.param("limit", PAGE_SIZE).param("offset", page * PAGE_SIZE)
                .query(this::map).list().stream().map(Row::candidate).toList();
        return new Candidates(rows, total, page, PAGE_SIZE);
    }

    @Transactional
    public ReviewQueueResult reviewQueue(ReviewQueueAction action) {
        if (action == null) throw badRequest("검토 처리 정보를 확인해 주세요.");
        List<Row> pending = jdbc.sql("""
                SELECT * FROM external_opportunities WHERE status = 'PENDING'
                ORDER BY id FOR UPDATE
                """).query(this::map).list();
        OffsetDateTime now = now();
        int changed = 0;
        // First bring public copies up to date with their waiting source changes (unless an operator edited the copy),
        // so the duplicate check below compares new notices with what is actually public.
        for (Row row : pending) {
            if (action == ReviewQueueAction.AUTO_APPROVE && row.publishedAt() != null && row.published() != null
                    && !row.published().manual()
                    && !verifiedEventDatesFromV138(row.sourceKey(), row.id(), row.published())
                    && eligibleForAutoApproval(row.draft(), row.aiAssisted(), now)) {
                writePublished(row.id(), row.draft(), now);
                changed++;
            }
        }
        var publicCopies = new ArrayList<>(publishedCopies());
        for (Row row : pending) {
            if (row.publishedAt() != null) continue;
            var copy = PublicCopy.of(row.id(), row.sourceKey(), row.draft(), now);
            boolean duplicate = publicCopies.stream().anyMatch(copy::sameEvent);
            if (action == ReviewQueueAction.EXCLUDE_DUPLICATES && duplicate) {
                ignore(row.id());
                changed++;
            } else if (action == ReviewQueueAction.AUTO_APPROVE && !duplicate
                    && eligibleForAutoApproval(row.draft(), row.aiAssisted(), now)) {
                writePublished(row.id(), row.draft(), now);
                publicCopies.add(copy);
                changed++;
            }
        }
        return new ReviewQueueResult(changed);
    }

    @Transactional
    public Candidate review(long id, Review request) {
        if (request == null || request.version() == null || request.action() == null) {
            throw badRequest("검토 처리 정보를 확인해 주세요.");
        }
        Row row = require(id, true);
        if (row.version() != request.version()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "공고가 변경되었습니다. 새로고침하고 다시 확인해 주세요.");
        }
        switch (request.action()) {
            case PUBLISH -> publish(row, request);
            case IGNORE -> ignore(id);
            case UNPUBLISH -> jdbc.sql("""
                    UPDATE external_opportunities SET status = 'IGNORED', published_json = NULL, published_at = NULL,
                        version = version + 1 WHERE id = :id
                    """).param("id", id).update();
        }
        return require(id, false).candidate();
    }

    private void ignore(long id) {
        jdbc.sql("UPDATE external_opportunities SET status = 'IGNORED', version = version + 1 WHERE id = :id")
                .param("id", id).update();
    }

    private void publish(Row row, Review request) {
        String title = safeTitle(request.title());
        if (title == null || request.category() == null) {
            throw badRequest("제목(250자 이하)과 유형을 입력해 주세요. 개인 연락처나 식별번호는 사용할 수 없습니다.");
        }
        Content draft = row.draft();
        Content reviewed = new Content(request.category(), title, draft.sourceName(), draft.sourceUrl(),
                reviewDate(request.applicationStart()), reviewDate(request.applicationEnd()),
                reviewDate(request.eventStart()), reviewDate(request.eventEnd()), request.region(), request.mode(), false);
        // Approving the draft exactly as the queue shows it is not a hand edit: that copy keeps following its source.
        // A draft that is itself a hand-edited copy stays marked, so re-saving it unchanged keeps it protected. Once the
        // source changes, the draft is the source's version again: approving that as shown accepts the source.
        var traits = OpportunitySources.traits(row.sourceKey());
        Content shown = new Content(draft.category(), draft.title(), draft.sourceName(), draft.sourceUrl(),
                draft.applicationStart(), draft.applicationEnd(), draft.eventStart(), draft.eventEnd(),
                draft.region() != null ? draft.region() : traits.region(), draft.mode() != null ? draft.mode() : traits.mode(), false);
        // Dates an AI filled in count as checked by the operator who approved them, so they stay protected too.
        Content content = reviewed.withManual(draft.manual() || row.aiAssisted() || !reviewed.equals(shown));
        if (!ordered(content.applicationStart(), content.applicationEnd()) || !ordered(content.eventStart(), content.eventEnd())) {
            throw badRequest("시작 시각은 마감 시각보다 늦을 수 없습니다.");
        }
        writePublished(row.id(), content, now());
    }

    private void writePublished(long id, Content content, OffsetDateTime now) {
        jdbc.sql("""
                UPDATE external_opportunities SET draft_json = :data, published_json = :data,
                    published_at = COALESCE(published_at, :now),
                    status = 'PUBLISHED', version = version + 1 WHERE id = :id
                """).param("data", encode(content)).param("now", now).param("id", id).update();
    }

    private Row require(long id, boolean lock) {
        return jdbc.sql("SELECT * FROM external_opportunities WHERE id = :id" + (lock ? " FOR UPDATE" : ""))
                .param("id", id).query(this::map).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "공고를 찾을 수 없습니다."));
    }

    private record Row(long id, String sourceKey, long version, Status status, boolean aiAssisted, String fingerprint,
                       OffsetDateTime collectedAt, OffsetDateTime publishedAt, Content draft, Content published) {
        Candidate candidate() {
            var traits = OpportunitySources.traits(sourceKey);
            return new Candidate(id, draft.category(), draft.title(), draft.sourceName(), draft.sourceUrl(),
                    draft.applicationStart(), draft.applicationEnd(), draft.eventStart(), draft.eventEnd(), publishedAt,
                    status, version, collectedAt, publishedAt != null, aiAssisted,
                    draft.region() != null ? draft.region() : traits.region(),
                    draft.mode() != null ? draft.mode() : traits.mode());
        }
    }

    private Row map(ResultSet rs, int ignored) throws SQLException {
        return new Row(rs.getLong("id"), rs.getString("source_key"), rs.getLong("version"), Status.valueOf(rs.getString("status")),
                rs.getBoolean("ai_assisted"), rs.getString("source_fingerprint"),
                rs.getObject("collected_at", OffsetDateTime.class), rs.getObject("published_at", OffsetDateTime.class),
                decode(rs.getString("draft_json")),
                rs.getString("published_json") == null ? null : decode(rs.getString("published_json")));
    }

    public CollectionStatus collectionStatus(boolean enabled) {
        return jdbc.sql("SELECT lease_until, last_run_at, source_report_json, auto_approval FROM external_opportunity_collection WHERE id = 1")
                .query((rs, n) -> {
                    OffsetDateTime until = rs.getObject("lease_until", OffsetDateTime.class);
                    return new CollectionStatus(enabled, until != null && until.isAfter(now()), rs.getBoolean("auto_approval"),
                            rs.getObject("last_run_at", OffsetDateTime.class), reports(rs.getString("source_report_json")));
                }).single();
    }

    /** Runs the AUTO_APPROVE sweep when operators turned automatic approval on; returns how many went public. */
    @Transactional
    public int autoApproveQueue() {
        return autoApprovalOn() ? reviewQueue(ReviewQueueAction.AUTO_APPROVE).changed() : 0;
    }

    // A plain read: locking this row here would order it against the notice row locks taken by saveCollected and
    // reviewQueue, and two overlapping collection runs could then deadlock. A toggle racing a save is harmless.
    private boolean autoApprovalOn() {
        return jdbc.sql("SELECT auto_approval FROM external_opportunity_collection WHERE id = 1").query(Boolean.class).single();
    }

    public void setAutoApproval(Boolean enabled) {
        if (enabled == null) throw badRequest("자동 승인 설정을 확인해 주세요.");
        jdbc.sql("UPDATE external_opportunity_collection SET auto_approval = :enabled WHERE id = 1")
                .param("enabled", enabled).update();
    }

    boolean acquire(String lease) {
        OffsetDateTime now = now();
        return jdbc.sql("""
                UPDATE external_opportunity_collection
                   SET lease_token = :lease, lease_until = :until, next_at = :next
                 WHERE id = 1 AND (lease_until IS NULL OR lease_until <= :now) AND (next_at IS NULL OR next_at <= :now)
                """).param("lease", lease).param("until", now.plusMinutes(15)).param("next", now.plusMinutes(15))
                .param("now", now).update() == 1;
    }

    boolean claimAiAttempt(String lease, int limit) {
        LocalDate day = LocalDate.ofInstant(clock.instant(), SEOUL);
        return jdbc.sql("""
                UPDATE external_opportunity_collection
                   SET ai_attempts = CASE WHEN ai_usage_day = :day THEN ai_attempts + 1 ELSE 1 END, ai_usage_day = :day
                 WHERE id = 1 AND lease_token = :lease AND (ai_usage_day IS NULL OR ai_usage_day <> :day OR ai_attempts < :limit)
                """).param("day", day).param("lease", lease).param("limit", limit).update() == 1;
    }

    void finish(String lease, List<SourceReport> reports) {
        jdbc.sql("""
                UPDATE external_opportunity_collection SET lease_token = NULL, lease_until = NULL,
                    last_run_at = :now, source_report_json = :reports WHERE id = 1 AND lease_token = :lease
                """).param("now", now()).param("reports", encode(reports)).param("lease", lease).update();
    }

    private OffsetDateTime now() { return clock.instant().atOffset(ZoneOffset.UTC); }

    private String encode(Object value) {
        try { return json.writeValueAsString(value); }
        catch (JsonProcessingException e) { throw new IllegalStateException("공고 정보를 저장할 수 없습니다."); }
    }

    private Content decode(String source) {
        try { return json.readValue(source, Content.class); }
        catch (JsonProcessingException e) { throw new IllegalStateException("공고 정보를 읽을 수 없습니다."); }
    }

    private List<SourceReport> reports(String source) {
        if (source == null) return List.of();
        try { return json.readValue(source, REPORTS); }
        catch (JsonProcessingException e) { throw new IllegalStateException("수집 결과를 읽을 수 없습니다."); }
    }

    private static String sha256(String content) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content.getBytes(StandardCharsets.UTF_8))); }
        catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    private static ResponseStatusException badRequest(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
