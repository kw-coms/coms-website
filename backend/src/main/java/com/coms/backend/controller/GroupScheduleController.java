package com.coms.backend.controller;

import com.coms.backend.dto.GroupEventDto.*;
import com.coms.backend.dto.MeetingPollDetailResponse;
import com.coms.backend.dto.MeetingPollRequest;
import com.coms.backend.dto.MeetingPollSummaryResponse;
import com.coms.backend.service.GroupScheduleService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import java.util.List;

@RestController
@RequestMapping("/api/study-groups/{id}")
public class GroupScheduleController {
    private final GroupScheduleService schedule;
    public GroupScheduleController(GroupScheduleService schedule) { this.schedule = schedule; }

    @GetMapping("/polls")
    public List<MeetingPollSummaryResponse> listPolls(@PathVariable Long id, Authentication auth) { return schedule.listPolls(id, auth.getName()); }

    @PostMapping("/polls")
    @ResponseStatus(HttpStatus.CREATED)
    public MeetingPollDetailResponse createPoll(@PathVariable Long id, @Valid @RequestBody MeetingPollRequest request, Authentication auth) {
        return schedule.createPoll(id, request, auth.getName());
    }

    @PostMapping("/polls/{pollId}/confirm")
    @ResponseStatus(HttpStatus.CREATED)
    public View confirm(@PathVariable Long id, @PathVariable Long pollId, @Valid @RequestBody Confirm write, Authentication auth) {
        return schedule.confirm(id, pollId, write, auth.getName());
    }

    @GetMapping("/events")
    public List<View> events(@PathVariable Long id, Authentication auth) { return schedule.upcoming(id, auth.getName()); }
}
