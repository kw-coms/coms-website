package com.coms.backend.controller;

import com.coms.backend.service.ExternalContestService;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;

/** 예정된 외부 대회(공개 정보). 달력은 보는 달만, 알고리즘 페이지는 다음 몇 개만 받는다. */
@RestController
public class ExternalContestController {
    private final ExternalContestService contests;
    private final Clock clock;

    public ExternalContestController(ExternalContestService contests, Clock clock) {
        this.contests = contests;
        this.clock = clock;
    }

    @GetMapping("/api/contests/external")
    public ResponseEntity<List<ExternalContestService.ContestView>> upcoming(@RequestParam(required = false) Instant from,
                                                                             @RequestParam(required = false) Instant to,
                                                                             @RequestParam(defaultValue = "0") int limit,
                                                                             @RequestParam(required = false) String category) {
        List<ExternalContestService.ContestView> body;
        if (limit > 0) {
            body = contests.next(Math.min(limit, 20), category);
        } else {
            Instant start = from != null ? from : Instant.now(clock);
            Instant end = to != null && to.isBefore(start.plus(Duration.ofDays(400))) ? to : start.plus(Duration.ofDays(70));
            body = contests.upcoming(start, end);
        }
        return ResponseEntity.ok().cacheControl(CacheControl.maxAge(Duration.ofMinutes(5)).cachePublic()).body(body);
    }

    /** 학교 학사일정(공개 정보). from, to 는 양끝 포함이고 최대 400일이다. */
    @GetMapping("/api/calendar/school")
    public ResponseEntity<List<ExternalContestService.SchoolEvent>> school(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        if (from.getYear() < 2000 || to.getYear() > 2100 || to.isBefore(from) || ChronoUnit.DAYS.between(from, to) >= 400) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "기간은 1일에서 400일까지입니다.");
        }
        return ResponseEntity.ok().cacheControl(CacheControl.maxAge(Duration.ofMinutes(5)).cachePublic()).body(contests.school(from, to));
    }
}
