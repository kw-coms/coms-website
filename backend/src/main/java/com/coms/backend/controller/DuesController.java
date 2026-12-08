package com.coms.backend.controller;

import com.coms.backend.dto.DuesDto.*;
import com.coms.backend.service.DuesService;
import jakarta.validation.Valid;
import org.springframework.http.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.util.List;

/**
 * 회비 현황. The member route only ever answers with the caller's own rows. The staff routes sit under
 * /api/admin, the same ADMIN gate as member management (there is no finer member-management permission).
 */
@RestController
public class DuesController {
    private final DuesService dues;
    public DuesController(DuesService dues) { this.dues = dues; }

    @GetMapping("/api/dues/me")
    public List<Mine> mine(Authentication auth) { return dues.mine(auth.getName()); }

    @io.swagger.v3.oas.annotations.Operation(operationId = "reportDuesPayment")
    @PostMapping("/api/dues/me/{periodId}/report")
    public Mine report(@PathVariable Long periodId, @Valid @RequestBody(required = false) ReportWrite write, Authentication auth) {
        return dues.report(auth.getName(), periodId, write);
    }

    @GetMapping("/api/admin/dues/periods")
    @PreAuthorize("hasRole('ADMIN')")
    public List<PeriodSummary> periods() { return dues.listPeriods(); }

    @PostMapping("/api/admin/dues/periods")
    @PreAuthorize("hasRole('ADMIN')")
    @ResponseStatus(HttpStatus.CREATED)
    public PeriodSummary create(@Valid @RequestBody PeriodWrite write, Authentication auth) { return dues.createPeriod(write, auth.getName()); }

    @PutMapping("/api/admin/dues/periods/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public PeriodSummary update(@PathVariable Long id, @Valid @RequestBody PeriodWrite write, Authentication auth) { return dues.updatePeriod(id, write, auth.getName()); }

    @DeleteMapping("/api/admin/dues/periods/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Void> delete(@PathVariable Long id, Authentication auth) {
        dues.deletePeriod(id, auth.getName());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/api/admin/dues/periods/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public PeriodDetail detail(@PathVariable Long id) { return dues.detail(id); }

    @GetMapping("/api/admin/dues/periods/{id}/candidates")
    @PreAuthorize("hasRole('ADMIN')")
    public List<Candidate> candidates(@PathVariable Long id) { return dues.candidates(id); }

    @PutMapping("/api/admin/dues/periods/{id}/records")
    @PreAuthorize("hasRole('ADMIN')")
    public PeriodDetail updateRecords(@PathVariable Long id, @Valid @RequestBody BulkWrite write, Authentication auth) { return dues.update(id, write, auth.getName()); }

    @PostMapping("/api/admin/dues/periods/{id}/targets")
    @PreAuthorize("hasRole('ADMIN')")
    public PeriodDetail addTargets(@PathVariable Long id, @Valid @RequestBody AddTargets write, Authentication auth) { return dues.addTargets(id, write, auth.getName()); }

    @PostMapping("/api/admin/dues/periods/{id}/targets/remove")
    @PreAuthorize("hasRole('ADMIN')")
    public PeriodDetail removeTargets(@PathVariable Long id, @Valid @RequestBody RemoveTargets write, Authentication auth) { return dues.removeTargets(id, write, auth.getName()); }

    @PostMapping("/api/admin/dues/periods/{id}/remind")
    @PreAuthorize("hasRole('ADMIN')")
    public ReminderResult remind(@PathVariable Long id, Authentication auth) { return dues.remind(id, auth.getName()); }

    @GetMapping("/api/admin/dues/periods/{id}/history")
    @PreAuthorize("hasRole('ADMIN')")
    public List<HistoryView> history(@PathVariable Long id) { return dues.history(id); }

    @GetMapping(value = "/api/admin/dues/periods/{id}/export.csv", produces = "text/csv")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<byte[]> export(@PathVariable Long id, Authentication auth) {
        byte[] bytes = ("﻿" + dues.csv(id, auth.getName())).getBytes(StandardCharsets.UTF_8);
        return ResponseEntity.ok().contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"dues-" + id + ".csv\"").body(bytes);
    }
}
