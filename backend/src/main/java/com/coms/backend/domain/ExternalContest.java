package com.coms.backend.domain;

import jakarta.persistence.*;

import java.time.Instant;

/** 외부 사이트(Codeforces·CTFtime)에서 가져와 DB에 보관한 예정 대회. 시각은 UTC 순간으로 둔다. */
@Entity
@Table(name = "external_contests", uniqueConstraints = @UniqueConstraint(name = "uk_external_contests_source_id", columnNames = {"source", "external_id"}))
public class ExternalContest {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, length = 20)
    private String source;
    @Column(name = "external_id", nullable = false, length = 60)
    private String externalId;
    @Column(nullable = false, length = 200)
    private String title;
    @Column(name = "start_at", nullable = false)
    private Instant startAt;
    @Column(name = "end_at", nullable = false)
    private Instant endAt;
    @Column(nullable = false, length = 500)
    private String url;
    @Column(nullable = false, length = 20)
    private String category;
    @Column(name = "fetched_at", nullable = false)
    private Instant fetchedAt;

    protected ExternalContest() {}

    public ExternalContest(String source, String externalId) {
        this.source = source;
        this.externalId = externalId;
    }

    public void update(String title, Instant startAt, Instant endAt, String url, String category, Instant fetchedAt) {
        this.title = title;
        this.startAt = startAt;
        this.endAt = endAt;
        this.url = url;
        this.category = category;
        this.fetchedAt = fetchedAt;
    }

    public Long getId() { return id; }
    public String getSource() { return source; }
    public String getExternalId() { return externalId; }
    public String getTitle() { return title; }
    public Instant getStartAt() { return startAt; }
    public Instant getEndAt() { return endAt; }
    public String getUrl() { return url; }
    public String getCategory() { return category; }
}
