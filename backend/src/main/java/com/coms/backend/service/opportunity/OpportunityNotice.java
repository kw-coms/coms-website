package com.coms.backend.service.opportunity;

import com.coms.backend.dto.OpportunityDto.Mode;
import com.coms.backend.dto.OpportunityDto.Region;

/** region and mode are set only when the item differs from the source default (or the source has none). */
public record OpportunityNotice(
        String sourceKey, String externalId, String sourceName, String sourceUrl, String category, String title,
        String applicationStart, String applicationEnd, String eventStart, String eventEnd, String dateSnippet,
        Region region, Mode mode
) {
    public OpportunityNotice(String sourceKey, String externalId, String sourceName, String sourceUrl, String category,
                             String title, String applicationStart, String applicationEnd, String eventStart,
                             String eventEnd, String dateSnippet) {
        this(sourceKey, externalId, sourceName, sourceUrl, category, title, applicationStart, applicationEnd,
                eventStart, eventEnd, dateSnippet, null, null);
    }
}
