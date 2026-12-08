package com.coms.backend.controller;

import com.coms.backend.dto.RoomPresenceDto;
import com.coms.backend.security.ClientIpResolver;
import jakarta.servlet.http.HttpServletRequest;
import com.coms.backend.service.AuditLogService;
import com.coms.backend.service.RoomPresenceService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * "지금 403호". Every route needs a signed-in member (the security configuration ends in
 * authenticated()), so a visitor gets 401 and no data. Making a new room code is for those who
 * may write club activities, like opening an attendance check.
 */
@RestController
@RequestMapping("/api/room")
public class RoomPresenceController {
    private final RoomPresenceService service;
    private final AuditLogService auditLogService;
    private final ClientIpResolver clientIpResolver;

    public RoomPresenceController(RoomPresenceService service, AuditLogService auditLogService, ClientIpResolver clientIpResolver) {
        this.service = service;
        this.auditLogService = auditLogService;
        this.clientIpResolver = clientIpResolver;
    }

    @GetMapping("/presence")
    public ResponseEntity<RoomPresenceDto.Snapshot> presence(Authentication authentication) {
        return ResponseEntity.ok(service.snapshot(authentication.getName()));
    }

    @PostMapping("/check-in")
    public ResponseEntity<RoomPresenceDto.Snapshot> checkIn(@RequestBody RoomPresenceDto.CheckInRequest request, Authentication authentication,
                                                              HttpServletRequest http) {
        return ResponseEntity.ok(service.checkIn(authentication.getName(), request.code(),
                ClientIpResolver.bucket(clientIpResolver.resolve(http))));
    }

    @PostMapping("/check-out")
    public ResponseEntity<RoomPresenceDto.Snapshot> checkOut(Authentication authentication) {
        return ResponseEntity.ok(service.checkOut(authentication.getName()));
    }

    @PutMapping("/preference")
    public ResponseEntity<RoomPresenceDto.Snapshot> preference(@RequestBody RoomPresenceDto.PreferenceRequest request, Authentication authentication) {
        return ResponseEntity.ok(service.setHideName(authentication.getName(), request.hideName()));
    }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @GetMapping("/code")
    public ResponseEntity<RoomPresenceDto.CodeStatus> codeStatus() {
        return ResponseEntity.ok(service.codeStatus());
    }

    @PreAuthorize("@perm.has(authentication,'ACTIVITY_WRITE')")
    @PostMapping("/code/rotate")
    public ResponseEntity<RoomPresenceDto.RotatedCode> rotate(Authentication authentication) {
        RoomPresenceDto.RotatedCode made = service.rotateCode();
        auditLogService.record(authentication.getName(), "ROOM_CODE_ROTATE", "ROOM_CODE", "1", "", null);
        return ResponseEntity.ok(made);
    }
}
