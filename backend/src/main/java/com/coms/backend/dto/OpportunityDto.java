package com.coms.backend.dto;

import java.time.OffsetDateTime;
import java.util.List;

public final class OpportunityDto {
    private OpportunityDto() {}

    public enum Category { HACKATHON, CONTEST, TRAINING, SECURITY, CONFERENCE }
    public enum Region { DOMESTIC, OVERSEAS }
    public enum Mode { ONLINE, OFFLINE, HYBRID }
    public enum Status { PENDING, PUBLISHED, IGNORED }
    public enum Action { PUBLISH, IGNORE, UNPUBLISH }
    public enum ReviewQueueAction { EXCLUDE_DUPLICATES, AUTO_APPROVE }
    public enum SourceResult { SUCCESS, ERROR }

    public record PublishedSource(long id, String name, String url) {}

    public record Published(long id, Category category, String title, String sourceName, String sourceUrl,
                            String applicationStart, String applicationEnd, String eventStart, String eventEnd,
                            OffsetDateTime publishedAt, Region region, Mode mode, List<PublishedSource> relatedSources) {}

    public record Candidate(long id, Category category, String title, String sourceName, String sourceUrl,
                            String applicationStart, String applicationEnd, String eventStart, String eventEnd,
                            OffsetDateTime publishedAt, Status status, long version, OffsetDateTime collectedAt,
                            boolean published, boolean aiAssisted, Region region, Mode mode) {}

    public record Review(Long version, Action action, String title, Category category, String applicationStart,
                         String applicationEnd, String eventStart, String eventEnd, Region region, Mode mode) {
        public Review(Long version, Action action, String title, Category category, String applicationStart,
                      String applicationEnd, String eventStart, String eventEnd) {
            this(version, action, title, category, applicationStart, applicationEnd, eventStart, eventEnd, null, null);
        }
    }

    public record Candidates(List<Candidate> items, long total, int page, int size) {}
    public record ReviewQueueRequest(ReviewQueueAction action) {}
    public record ReviewQueueResult(int changed) {}
    public record SourceReport(String key, String name, SourceResult result, int found, int changed) {}
    public record AutoApproval(Boolean enabled) {}
    public record CollectionStatus(boolean enabled, boolean running, boolean autoApproval, OffsetDateTime lastRunAt,
                                   List<SourceReport> sources) {}
}
