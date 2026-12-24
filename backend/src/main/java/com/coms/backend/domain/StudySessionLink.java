package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

/** One link the leader puts on a round. The label is optional; the address is always https. */
@Embeddable
public record StudySessionLink(@Column(length = 120) String label, @Column(nullable = false, length = 500) String url) {}
