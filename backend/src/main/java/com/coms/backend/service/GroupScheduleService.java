package com.coms.backend.service;

import com.coms.backend.domain.*;
import com.coms.backend.dto.GroupEventDto.*;
import com.coms.backend.dto.MeetingPollDetailResponse;
import com.coms.backend.dto.MeetingPollRequest;
import com.coms.backend.dto.MeetingPollSummaryResponse;
import com.coms.backend.dto.StudyAttendanceDto;
import com.coms.backend.repository.GroupEventRepository;
import com.coms.backend.repository.StudyGroupRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/** Date polls and confirmed meetings inside a group. The poll itself is the ordinary meeting poll. */
@Service
@Transactional
public class GroupScheduleService {
    private final MeetingPollService polls;
    private final GroupEventRepository events;
    private final StudyGroupRepository groups;
    private final StudyAccessService access;
    private final StudyAttendanceService rounds;
    private final NotificationService notifications;
    private final Clock clock;

    public GroupScheduleService(MeetingPollService polls, GroupEventRepository events, StudyGroupRepository groups,
                                StudyAccessService access, StudyAttendanceService rounds,
                                NotificationService notifications, Clock clock) {
        this.polls = polls;
        this.events = events;
        this.groups = groups;
        this.access = access;
        this.rounds = rounds;
        this.notifications = notifications;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<MeetingPollSummaryResponse> listPolls(Long groupId, String actor) {
        return polls.listForGroup(groupId, actor);
    }

    public MeetingPollDetailResponse createPoll(Long groupId, MeetingPollRequest request, String actor) {
        StudyGroup group = access.requireLeader(groupId, actor);
        if (group.getStatus() == StudyGroup.Status.ENDED) throw conflict("종료된 모임입니다.");
        if (group.getStatus() == StudyGroup.Status.PROPOSED) throw conflict("승인되어 모집이 시작된 뒤에 날짜 투표를 만들 수 있습니다.");
        return polls.createForGroup(groupId, request, actor);
    }

    @Transactional(readOnly = true)
    public List<View> upcoming(Long groupId, String actor) {
        access.requireRoomMember(groupId, actor);
        return events.findByGroupIdAndStartsAtGreaterThanEqualOrderByStartsAtAsc(groupId, LocalDateTime.now(clock).minusHours(2))
                .stream().map(GroupScheduleService::view).toList();
    }

    public View confirm(Long groupId, Long pollId, Confirm write, String actor) {
        StudyGroup group = groups.findByIdForUpdate(groupId).orElseThrow(() -> notFound("모임을 찾을 수 없습니다."));
        access.requireLeader(groupId, actor);
        if (group.getStatus() == StudyGroup.Status.ENDED) throw conflict("종료된 모임입니다.");
        MeetingPoll poll = polls.requirePoll(pollId);
        if (!groupId.equals(poll.getStudyGroupId())) throw notFound("일정 조율을 찾을 수 없습니다.");
        if (events.existsBySourcePollId(pollId)) throw conflict("이미 일정이 확정된 투표입니다.");
        Set<LocalDate> dates = Arrays.stream(poll.getDates().split(",")).map(String::trim).filter(s -> !s.isEmpty())
                .map(LocalDate::parse).collect(Collectors.toSet());
        int minute = write.startMinute();
        if (!dates.contains(write.date()) || minute < poll.getStartMinute() || minute + poll.getSlotMinutes() > poll.getEndMinute()
                || (minute - poll.getStartMinute()) % poll.getSlotMinutes() != 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "투표에 없는 날짜나 시간입니다.");
        }
        GroupEvent event = new GroupEvent();
        event.setGroupId(groupId);
        event.setTitle(blank(write.title()) ? poll.getTitle() : write.title().trim());
        event.setStartsAt(write.date().atTime(minute / 60, minute % 60));
        event.setPlace(blank(write.place()) ? group.getPlace() : write.place().trim());
        event.setSourcePollId(pollId);
        events.saveAndFlush(event);
        if (group.getKind() == StudyGroup.Kind.STUDY) {
            event.setStudySessionId(rounds.create(groupId, new StudyAttendanceDto.Write(write.date(), event.getTitle(), null, null), actor).id());
            events.saveAndFlush(event);
        }
        // Same audience as reading the schedule: APPROVED members whose account is still a full member.
        String url = (group.getKind() == StudyGroup.Kind.CLUB ? "/groups/" : "/study/groups/") + groupId;
        notifications.notifyStudyMembersAt(access.fullMemberIds(groupId), actor, url, group.getName() + " 다음 모임이 정해졌습니다: "
                + event.getStartsAt().toLocalDate() + " " + String.format("%02d:%02d", minute / 60, minute % 60));
        return view(event);
    }

    private static boolean blank(String value) { return value == null || value.isBlank(); }
    private static View view(GroupEvent e) { return new View(e.getId(), e.getTitle(), e.getStartsAt(), e.getPlace(), e.getSourcePollId()); }
    private static ResponseStatusException conflict(String m) { return new ResponseStatusException(HttpStatus.CONFLICT, m); }
    private static ResponseStatusException notFound(String m) { return new ResponseStatusException(HttpStatus.NOT_FOUND, m); }
}
