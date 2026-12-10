package com.coms.backend.controller;

import com.coms.backend.dto.PendingSignupApprovalResponse;
import com.coms.backend.service.AuditLogService;
import com.coms.backend.service.PendingSignupService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

/**
 * 명부에 이메일이 없어 회장 확인을 기다리는 가입 신청. 명부 인증 탭에서 승인하면 계정이 생기고,
 * 거절하면 신청이 지워져 그 명부 자리로 다시 가입할 수 있다.
 */
@PreAuthorize("hasRole('ADMIN')")
@RestController
@RequestMapping("/api/admin/pending-signups")
public class PendingSignupAdminController {

    private final PendingSignupService pendingSignupService;
    private final AuditLogService auditLogService;

    public PendingSignupAdminController(PendingSignupService pendingSignupService, AuditLogService auditLogService) {
        this.pendingSignupService = pendingSignupService;
        this.auditLogService = auditLogService;
    }

    @GetMapping
    public ResponseEntity<List<PendingSignupApprovalResponse>> awaitingApproval() {
        return ResponseEntity.ok(pendingSignupService.listAwaitingApproval());
    }

    @PostMapping("/{id}/approve")
    public ResponseEntity<Void> approve(Authentication authentication, @PathVariable UUID id) {
        String studentId = pendingSignupService.approve(id);
        auditLogService.record(authentication.getName(), "ADMIN_SIGNUP_APPROVE", "MEMBER", studentId, null, null);
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> reject(Authentication authentication, @PathVariable UUID id) {
        String studentId = pendingSignupService.reject(id);
        auditLogService.record(authentication.getName(), "ADMIN_SIGNUP_REJECT", "PENDING_SIGNUP", studentId, null, null);
        return ResponseEntity.noContent().build();
    }
}
