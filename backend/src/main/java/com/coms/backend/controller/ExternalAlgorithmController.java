package com.coms.backend.controller;

import com.coms.backend.service.ExternalAlgorithmCatalog;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ExternalAlgorithmController {
    private final ExternalAlgorithmCatalog catalog;

    public ExternalAlgorithmController(ExternalAlgorithmCatalog catalog) {
        this.catalog = catalog;
    }

    @GetMapping("/api/study/algorithms/external")
    public ResponseEntity<ExternalAlgorithmCatalog.Listing> listExternalAlgorithmProblems() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(catalog.listing());
    }
}
