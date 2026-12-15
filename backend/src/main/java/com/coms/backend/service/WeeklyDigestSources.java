package com.coms.backend.service;

import com.coms.backend.domain.ClubActivity;
import com.coms.backend.domain.StudyGroup;
import com.coms.backend.domain.StudyGroupMember;
import com.coms.backend.dto.ScheduleOccurrenceResponse;
import com.coms.backend.dto.WeeklyDigestItem;
import com.coms.backend.dto.WeeklyDigestSection;
import com.coms.backend.repository.ClubActivityRepository;
import com.coms.backend.repository.NoticeRepository;
import com.coms.backend.repository.StudyGroupMemberRepository;
import com.coms.backend.repository.StudyGroupRepository;
import com.coms.backend.repository.StudySessionRepository;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/** The blocks of the weekly digest. Titles only: nothing here names another member. */
@Configuration
public class WeeklyDigestSources {

    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("M월 d일 (E)", Locale.KOREAN);

    private static String when(LocalDate date, LocalTime time) {
        return DAY.format(date) + (time == null ? "" : " " + time.toString().substring(0, 5));
    }

    private static LocalTime parseTime(String value) {
        return value == null || value.isBlank() ? null : LocalTime.parse(value);
    }

    @Bean
    @Order(1)
    WeeklyDigestSource.Shared weeklySchedule(ClubActivityRepository activities, RecurringScheduleService recurring) {
        return ctx -> {
            List<Row> rows = new ArrayList<>();
            for (ClubActivity a : activities.findScheduleOverlapping(ctx.week().start(), ctx.week().end())) {
                LocalDate shown = a.getEventDate().isBefore(ctx.week().start()) ? ctx.week().start() : a.getEventDate();
                rows.add(new Row(shown, a.getStartTime(), new WeeklyDigestItem(a.getTitle(), when(shown, a.getStartTime()), null, "/monthly-calendar")));
            }
            for (YearMonth ym = YearMonth.from(ctx.week().start()); !ym.isAfter(YearMonth.from(ctx.week().end())); ym = ym.plusMonths(1)) {
                for (ScheduleOccurrenceResponse o : recurring.occurrencesForMonth(ym.getYear(), ym.getMonthValue())) {
                    if (o.canceled() || o.date().isBefore(ctx.week().start()) || o.date().isAfter(ctx.week().end())) continue;
                    LocalTime start = parseTime(o.startTime());
                    rows.add(new Row(o.date(), start, new WeeklyDigestItem(o.title(), when(o.date(), start), null, "/monthly-calendar")));
                }
            }
            rows.sort(Comparator.comparing(Row::date).thenComparing(Row::time, Comparator.nullsFirst(Comparator.naturalOrder())));
            return new WeeklyDigestSection("schedule", "이번 주 일정", rows.stream().map(Row::item).toList());
        };
    }

    @Bean
    @Order(2)
    WeeklyDigestSource.Shared weeklyNotices(NoticeRepository notices) {
        return ctx -> new WeeklyDigestSection("notices", "지난 7일의 새 공지",
                notices.findByCreatedAtGreaterThanEqualOrderByCreatedAtDescIdDesc(ctx.now().minusDays(7))
                        .stream()
                        .map(n -> new WeeklyDigestItem(n.getTitle(), DAY.format(n.getCreatedAt()), null, "/notices/" + n.getId()))
                        .toList());
    }

    @Bean
    @Order(3)
    WeeklyDigestSource weeklyStudySessions(StudyGroupMemberRepository memberships, StudyGroupRepository groups,
                                           StudySessionRepository sessions, StudyAccessService studyAccess) {
        return ctx -> {
            List<Long> groupIds = memberships.findByStudentIdAndStatus(ctx.studentId(), StudyGroupMember.Status.APPROVED)
                    .stream().map(StudyGroupMember::getGroupId).distinct()
                    // Same rule as the site: an APPROVED row and a role that may use study groups.
                    .filter(id -> studyAccess.isApprovedMember(id, ctx.studentId())).toList();
            if (groupIds.isEmpty()) return new WeeklyDigestSection("study", "내 스터디 이번 주 회차", List.of());
            Map<Long, StudyGroup> byId = groups.findAllById(groupIds).stream()
                    .collect(Collectors.toMap(StudyGroup::getId, Function.identity()));
            List<WeeklyDigestItem> items = sessions.findByGroupIdInAndDateBetweenOrderByDateAscRoundNoAsc(
                            groupIds, ctx.week().start(), ctx.week().end()).stream()
                    .filter(s -> byId.containsKey(s.getGroupId()))
                    .map(s -> new WeeklyDigestItem("[" + byId.get(s.getGroupId()).getName() + "] " + s.getRoundNo() + "회차",
                            DAY.format(s.getDate()), s.getTopic() == null || s.getTopic().isBlank() ? null : s.getTopic(),
                            "/study/groups/" + s.getGroupId()))
                    .toList();
            return new WeeklyDigestSection("study", "내 스터디 이번 주 회차", items);
        };
    }

    @Bean
    @Order(4)
    WeeklyDigestSource.Shared weeklyRecruiting(StudyGroupRepository groups) {
        return ctx -> new WeeklyDigestSection("recruiting", "모집 중인 스터디",
                groups.findTop20ByStatusAndHiddenFalseOrderByCreatedAtDescIdDesc(StudyGroup.Status.RECRUITING).stream()
                        .map(g -> new WeeklyDigestItem(g.getName(), null, null, "/study/groups/" + g.getId()))
                        .toList());
    }

    private record Row(LocalDate date, LocalTime time, WeeklyDigestItem item) {}
}
