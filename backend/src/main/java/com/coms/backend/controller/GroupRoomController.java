package com.coms.backend.controller;

import com.coms.backend.dto.GroupRoomDto.*;
import com.coms.backend.service.GroupRoomService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import java.util.List;

@RestController
@RequestMapping("/api/study-groups/{id}")
public class GroupRoomController {
    private final GroupRoomService room;
    public GroupRoomController(GroupRoomService room) { this.room = room; }

    @GetMapping("/notices")
    public List<NoticeView> listNotices(@PathVariable Long id, Authentication auth) { return room.listNotices(id, auth.getName()); }

    @PostMapping("/notices")
    @ResponseStatus(HttpStatus.CREATED)
    public NoticeView createNotice(@PathVariable Long id, @Valid @RequestBody NoticeWrite write, Authentication auth) {
        return room.createNotice(id, write, auth.getName());
    }

    @PutMapping("/notices/{noticeId}")
    public NoticeView updateNotice(@PathVariable Long id, @PathVariable Long noticeId, @Valid @RequestBody NoticeWrite write, Authentication auth) {
        return room.updateNotice(id, noticeId, write, auth.getName());
    }

    @DeleteMapping("/notices/{noticeId}")
    public ResponseEntity<Void> deleteNotice(@PathVariable Long id, @PathVariable Long noticeId, Authentication auth) {
        room.deleteNotice(id, noticeId, auth.getName());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/messages")
    public MessagePage listMessages(@PathVariable Long id, @RequestParam(required = false) Long after,
                                    @RequestParam(required = false) Long before,
                                    @RequestParam(required = false) Integer limit,
                                    @RequestParam(required = false) @org.springframework.format.annotation.DateTimeFormat(iso = org.springframework.format.annotation.DateTimeFormat.ISO.DATE_TIME) java.time.LocalDateTime since,
                                    Authentication auth) {
        return room.listMessages(id, after, before, limit, since, auth.getName());
    }

    @PostMapping("/messages")
    @ResponseStatus(HttpStatus.CREATED)
    public MessageView postMessage(@PathVariable Long id, @Valid @RequestBody MessageWrite write, Authentication auth) {
        return room.postMessage(id, write, auth.getName());
    }

    @DeleteMapping("/messages/{messageId}")
    public ResponseEntity<Void> deleteMessage(@PathVariable Long id, @PathVariable Long messageId, Authentication auth) {
        room.deleteMessage(id, messageId, auth.getName());
        return ResponseEntity.noContent().build();
    }
}
