package com.coms.backend.service;

import com.coms.backend.domain.ClubActivity;
import com.coms.backend.domain.StudyGroup;
import com.coms.backend.domain.StudyGroupMember;
import com.coms.backend.dto.ScheduleOccurrenceResponse;
import com.coms.backend.dto.WeeklyDigestResponse.Item;
import com.coms.backend.dto.WeeklyDigestResponse.Section;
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
    WeeklyDigestSource weeklySchedule(ClubActivityRepository activities, RecurringScheduleService recurring) {
        return ctx -> {
            List<Row> rows = new ArrayList<>();
            for (ClubActivity a : activities.findAllByOrderByEventDateDescCreatedAtDesc()) {
                if (a.getKind() != ClubActivity.Kind.SCHEDULE || a.getEventDate() == null) continue;
                LocalDate end = a.getEndDate() == null ? a.getEventDate() : a.getEndDate();
                if (a.getEventDate().isAfter(ctx.week().end()) || end.isBefore(ctx.week().start())) continue;
                LocalDate shown = a.getEventDate().isBefore(ctx.week().start()) ? ctx.week().start() : a.getEventDate();
                rows.add(new Row(shown, a.getStartTime(), new Item(a.getTitle(), when(shown, a.getStartTime()), "/monthly-calendar")));
            }
            for (YearMonth ym = YearMonth.from(ctx.week().start()); !ym.isAfter(YearMonth.from(ctx.week().end())); ym = ym.plusMonths(1)) {
                for (ScheduleOccurrenceResponse o : recurring.occurrencesForMonth(ym.getYear(), ym.getMonthValue())) {
                    if (o.canceled() || o.date().isBefore(ctx.week().start()) || o.date().isAfter(ctx.week().end())) continue;
                    LocalTime start = parseTime(o.startTime());
                    rows.add(new Row(o.date(), start, new Item(o.title(), when(o.date(), start), "/monthly-calendar")));
                }
            }
            rows.sort(Comparator.comparing(Row::date).thenComparing(Row::time, Comparator.nullsFirst(Comparator.naturalOrder())));
            return new Section("schedule", "이번 주 일정", rows.stream().map(Row::item).toList());
        };
    }

    @Bean
    @Order(2)
    WeeklyDigestSource weeklyNotices(NoticeRepository notices) {
        return ctx -> new Section("notices", "지난 7일의 새 공지",
                notices.findByCreatedAtGreaterThanEqualOrderByCreatedAtDescIdDesc(ctx.today().minusDays(7).atStartOfDay())
                        .stream()
                        .map(n -> new Item(n.getTitle(), DAY.format(n.getCreatedAt()), "/notices/" + n.getId()))
                        .toList());
    }

    @Bean
    @Order(3)
    WeeklyDigestSource weeklyStudySessions(StudyGroupMemberRepository memberships, StudyGroupRepository groups,
                                           StudySessionRepository sessions) {
        return ctx -> {
            List<Long> groupIds = memberships.findByStudentIdAndStatus(ctx.studentId(), StudyGroupMember.Status.APPROVED)
                    .stream().map(StudyGroupMember::getGroupId).distinct().toList();
            if (groupIds.isEmpty()) return new Section("study", "내 스터디 이번 주 회차", List.of());
            Map<Long, StudyGroup> byId = groups.findAllById(groupIds).stream()
                    .collect(Collectors.toMap(StudyGroup::getId, Function.identity()));
            List<Item> items = sessions.findByGroupIdIn(groupIds).stream()
                    .filter(s -> byId.containsKey(s.getGroupId())
                            && !s.getDate().isBefore(ctx.week().start()) && !s.getDate().isAfter(ctx.week().end()))
                    .sorted(Comparator.comparing(com.coms.backend.domain.StudySession::getDate))
                    .map(s -> new Item("[" + byId.get(s.getGroupId()).getName() + "] " + s.getRoundNo() + "회차 " + s.getTopic(),
                            DAY.format(s.getDate()), "/study/groups/" + s.getGroupId()))
                    .toList();
            return new Section("study", "내 스터디 이번 주 회차", items);
        };
    }

    @Bean
    @Order(4)
    WeeklyDigestSource weeklyRecruiting(StudyGroupRepository groups) {
        return ctx -> new Section("recruiting", "모집 중인 스터디",
                groups.findAllByOrderByCreatedAtDescIdDesc().stream()
                        .filter(g -> g.getStatus() == StudyGroup.Status.RECRUITING)
                        .map(g -> new Item(g.getName(), null, "/study/groups/" + g.getId()))
                        .toList());
    }

    private record Row(LocalDate date, LocalTime time, Item item) {}
}
