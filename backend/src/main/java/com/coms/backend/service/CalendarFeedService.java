package com.coms.backend.service;

import com.coms.backend.domain.CalendarFeedToken;
import com.coms.backend.domain.ClubActivity;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.StudyGroup;
import com.coms.backend.domain.StudyGroupMember;
import com.coms.backend.dto.ScheduleOccurrenceResponse;
import com.coms.backend.repository.CalendarFeedTokenRepository;
import com.coms.backend.repository.ClubActivityRepository;
import com.coms.backend.repository.ExternalContestRepository;
import com.coms.backend.repository.GroupEventRepository;
import com.coms.backend.domain.GroupEvent;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.StudyGroupMemberRepository;
import com.coms.backend.repository.StudyGroupRepository;
import com.coms.backend.repository.StudySessionRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Builds the public and per-member calendar subscription feeds and manages member feed tokens. */
@Service
public class CalendarFeedService {

    static final int PAST_DAYS = 30;
    static final int FUTURE_DAYS = 180;
    private static final String UID_DOMAIN = "@coms.kw.ac.kr";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final ClubActivityRepository activities;
    private final RecurringScheduleService recurring;
    private final StudyGroupRepository groups;
    private final StudyGroupMemberRepository memberships;
    private final StudySessionRepository sessions;
    private final GroupEventRepository groupEvents;
    private final MemberRepository members;
    private final BannedStudentService banned;
    private final StudyAccessService studyAccess;
    private final CalendarFeedTokenRepository tokens;
    private final ExternalContestRepository contests;
    private final Clock clock;
    private final String siteUrl;

    public CalendarFeedService(ClubActivityRepository activities, RecurringScheduleService recurring,
                               StudyGroupRepository groups, StudyGroupMemberRepository memberships,
                               StudySessionRepository sessions, GroupEventRepository groupEvents, MemberRepository members,
                               BannedStudentService banned, StudyAccessService studyAccess, CalendarFeedTokenRepository tokens, ExternalContestRepository contests, Clock clock,
                               @Value("${app.public-base-url:}") String publicBaseUrl) {
        this.activities = activities;
        this.recurring = recurring;
        this.groups = groups;
        this.memberships = memberships;
        this.sessions = sessions;
        this.groupEvents = groupEvents;
        this.members = members;
        this.banned = banned;
        this.studyAccess = studyAccess;
        this.tokens = tokens;
        this.contests = contests;
        this.clock = clock;
        this.siteUrl = publicBaseUrl == null ? "" : publicBaseUrl.trim().replaceAll("/+$", "");
    }

    @Transactional(readOnly = true)
    public String publicFeed() {
        return publicFeed(false, false);
    }

    /**
     * Only what logged-out visitors already see: activities published on the public timeline.
     * {@code external} 이 참이면 예정된 외부 대회(Codeforces·CTFtime)도, {@code school} 이 참이면 학교 학사일정도 넣는다.
     */
    @Transactional(readOnly = true)
    public String publicFeed(boolean external, boolean school) {
        List<IcsBuilder.Event> events = activities.findByShowOnTimelineTrue().stream()
                .filter(a -> a.getEventDate() != null)
                .map(a -> activityEvent(a, a.getDescription()))
                .collect(Collectors.toCollection(ArrayList::new));
        if (school) events.addAll(schoolEvents());
        if (external) events.addAll(externalEvents());
        return IcsBuilder.build("COM's 동아리 공개 일정", events, nowUtc());
    }

    /** Empty when the token is unknown, revoked, or its owner left or is banned. */
    @Transactional(readOnly = true)
    public Optional<String> memberFeed(String token) {
        return memberFeed(token, false, false);
    }

    @Transactional(readOnly = true)
    public Optional<String> memberFeed(String token, boolean external, boolean school) {
        Optional<CalendarFeedToken> tokenRow = tokens.findByTokenHash(hash(token));
        Optional<Long> owner = tokenRow.map(CalendarFeedToken::getMemberId);
        if (owner.isEmpty()) return Optional.empty();
        // The token belongs to a member row, not a student id: a new member who reuses the id gets a new PK.
        Optional<Member> member = members.findById(owner.get());
        if (member.isEmpty() || banned.isBanned(member.get().getStudentId())) return Optional.empty();
        // A password change/reset or forced logout bumps tokenVersion and so kills the address too.
        if (member.get().getTokenVersion() != tokenRow.get().getMemberTokenVersion()) return Optional.empty();
        String studentId = member.get().getStudentId();

        LocalDate from = LocalDate.now(clock).minusDays(PAST_DAYS);
        LocalDate to = LocalDate.now(clock).plusDays(FUTURE_DAYS);
        List<IcsBuilder.Event> events = new ArrayList<>();
        for (ClubActivity a : activities.findScheduleOverlapping(from, to)) {
            events.add(activityEvent(a, a.getDescription()));
        }
        for (YearMonth ym = YearMonth.from(from); !ym.isAfter(YearMonth.from(to)); ym = ym.plusMonths(1)) {
            for (ScheduleOccurrenceResponse o : recurring.occurrencesForMonth(ym.getYear(), ym.getMonthValue())) {
                if (!o.canceled() && !o.date().isBefore(from) && !o.date().isAfter(to)) events.add(occurrenceEvent(o));
            }
        }
        events.addAll(studyEvents(studentId, from, to));
        if (school) events.addAll(schoolEvents());
        if (external) events.addAll(externalEvents());
        return Optional.of(IcsBuilder.build("COM's 내 일정", events, nowUtc()));
    }

    /** Creates or replaces the member's feed token; returns the raw token, which is never stored. */
    @Transactional
    public String rotate(String studentId) {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        // The member row lock serializes concurrent create/rotate/revoke, so the PK cannot collide.
        Member member = members.findWithLockByStudentId(studentId).orElseThrow(() -> new IllegalStateException("no member"));
        tokens.deleteById(member.getId());
        tokens.flush();
        tokens.save(new CalendarFeedToken(member.getId(), hash(token), member.getTokenVersion(), LocalDateTime.now(clock)));
        return token;
    }

    @Transactional
    public void revoke(String studentId) {
        members.findWithLockByStudentId(studentId).ifPresent(m -> tokens.deleteById(m.getId()));
    }

    @Transactional(readOnly = true)
    public boolean hasToken(String studentId) {
        // Same validity rule as memberFeed: a row left behind by a password change or forced logout is dead.
        return members.findByStudentId(studentId)
                .flatMap(m -> tokens.findById(m.getId()).map(t -> t.getMemberTokenVersion() == m.getTokenVersion()))
                .orElse(false);
    }

    private List<IcsBuilder.Event> studyEvents(String studentId, LocalDate from, LocalDate to) {
        // Same rule as the site: approved row AND a role that may use study groups (not ASSOCIATE).
        List<Long> groupIds = memberships.findByStudentIdAndStatus(studentId, StudyGroupMember.Status.APPROVED)
                .stream().map(StudyGroupMember::getGroupId).distinct()
                .filter(id -> studyAccess.isApprovedMember(id, studentId)).toList();
        if (groupIds.isEmpty()) return List.of();
        Map<Long, StudyGroup> byId = groups.findAllById(groupIds).stream()
                .collect(Collectors.toMap(StudyGroup::getId, Function.identity()));
        List<GroupEvent> confirmed = groupEvents.findByGroupIdIn(groupIds);
        // A confirmed meeting's round is shown once, as the timed event.
        Set<Long> linked = confirmed.stream().map(GroupEvent::getStudySessionId).filter(Objects::nonNull).collect(Collectors.toSet());
        List<IcsBuilder.Event> out = new ArrayList<>();
        // So is an unlinked meeting of the same group at the very same day and time.
        Set<String> meetingTimes = confirmed.stream().filter(e -> e.getStudySessionId() == null).map(e -> e.getGroupId() + " " + e.getStartsAt()).collect(Collectors.toSet());
        sessions.findByGroupIdIn(groupIds).stream()
                .filter(s -> byId.containsKey(s.getGroupId()) && !linked.contains(s.getId())
                        && !s.getDate().isBefore(from) && !s.getDate().isAfter(to))
                .forEach(s -> {
                    StudyGroup g = byId.get(s.getGroupId());
                    LocalTime time = parseTime(s.getStartTime());
                    if (time != null && meetingTimes.contains(g.getId() + " " + s.getDate().atTime(time))) return;
                    LocalDateTime end = time == null ? null : s.getDate().atTime(time).plusHours(2);
                    out.add(new IcsBuilder.Event("study-" + s.getId() + UID_DOMAIN,
                            "[" + g.getName() + "] " + s.getRoundNo() + "회차 " + s.getTopic(),
                            null, s.getPlace() == null || s.getPlace().isBlank() ? g.getPlace() : s.getPlace(), link(groupPath(g)),
                            s.getDate(), end == null ? null : end.toLocalDate(), time, end == null ? null : end.toLocalTime()));
                });
        for (GroupEvent e : confirmed) {
            LocalDate day = e.getStartsAt().toLocalDate();
            if (!byId.containsKey(e.getGroupId()) || day.isBefore(from) || day.isAfter(to)) continue;
            StudyGroup g = byId.get(e.getGroupId());
            LocalDateTime end = e.getStartsAt().plusHours(2);
            out.add(new IcsBuilder.Event("group-event-" + e.getId() + UID_DOMAIN, "[" + g.getName() + "] " + e.getTitle(),
                    null, e.getPlace(), link(groupPath(g)), day, end.toLocalDate(), e.getStartsAt().toLocalTime(), end.toLocalTime()));
        }
        return out;
    }

    private List<IcsBuilder.Event> externalEvents() {
        ZoneId kst = ZoneId.of("Asia/Seoul");
        List<IcsBuilder.Event> events = new ArrayList<>();
        for (var c : contests.findByCategoryNotAndEndAtAfterOrderByStartAtAsc(ExternalContestService.SCHOOL_CATEGORY, Instant.now(clock))) {
            var start = c.getStartAt().atZone(kst);
            var end = c.getEndAt().atZone(kst);
            events.add(new IcsBuilder.Event("external-" + c.getSource().toLowerCase() + "-" + c.getExternalId() + UID_DOMAIN,
                    c.getTitle(), "외부 대회 (" + c.getSource() + ")", null, c.getUrl(),
                    start.toLocalDate(), end.toLocalDate(), start.toLocalTime(), end.toLocalTime()));
        }
        return events;
    }

    /** 학교 일정은 하루 종일 일정이다. 저장된 끝(다음 날 00:00)을 포함 마지막 날로 바꾸면 IcsBuilder 가 DTEND 를 만든다. */
    private List<IcsBuilder.Event> schoolEvents() {
        Instant since = Instant.now(clock).minus(Duration.ofDays(PAST_DAYS));
        return contests.findByCategoryAndEndAtAfterOrderByStartAtAsc(ExternalContestService.SCHOOL_CATEGORY, since).stream()
                .map(c -> new IcsBuilder.Event("school-" + c.getExternalId() + UID_DOMAIN, c.getTitle(), "학교 일정", null, c.getUrl(),
                        c.getStartAt().atZone(ExternalContestService.SEOUL).toLocalDate(),
                        c.getEndAt().atZone(ExternalContestService.SEOUL).toLocalDate().minusDays(1), null, null))
                .toList();
    }

    private IcsBuilder.Event activityEvent(ClubActivity a, String description) {
        return new IcsBuilder.Event("activity-" + a.getId() + UID_DOMAIN, a.getTitle(), description, null,
                link("/monthly-calendar"), a.getEventDate(), a.getEndDate(), a.getStartTime(), a.getEndTime());
    }

    private IcsBuilder.Event occurrenceEvent(ScheduleOccurrenceResponse o) {
        LocalTime start = parseTime(o.startTime());
        return new IcsBuilder.Event("recurring-" + o.recurringScheduleId() + "-" + o.date() + UID_DOMAIN,
                o.title(), o.description(), o.location(), link("/monthly-calendar"), o.date(), null,
                start, start == null ? null : parseTime(o.endTime()));
    }

    private static String groupPath(StudyGroup g) {
        return (g.getKind() == StudyGroup.Kind.CLUB ? "/groups/" : "/study/groups/") + g.getId();
    }

    private String link(String path) {
        return siteUrl.isEmpty() ? null : siteUrl + path;
    }

    private static LocalTime parseTime(String value) {
        return value == null || value.isBlank() ? null : LocalTime.parse(value);
    }

    private LocalDateTime nowUtc() {
        return LocalDateTime.ofInstant(clock.instant(), ZoneOffset.UTC);
    }

    static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(String.valueOf(token).getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
