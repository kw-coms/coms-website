package com.coms.backend.service.opportunity;

import java.time.ZoneId;
import java.time.ZonedDateTime;

/** Runs the same fetchers as collection, with no store, application context or AI extractor. */
public final class OpportunityDryRun {
    private OpportunityDryRun() {}

    public static void main(String[] args) {
        System.out.println("Opportunity collector dry run | " + ZonedDateTime.now(ZoneId.of("Asia/Seoul")));
        for (var source : new OpportunitySources().sources()) {
            try {
                var notices = source.fetch().get();
                System.out.printf("%n%s\tOK\tparsed=%d\tcollectable=%d%n", source.key(), notices.size(),
                        Math.min(notices.size(), OpportunitySources.MAX_ITEMS));
                for (var notice : notices) {
                    System.out.printf("%s\t%s\t%s\tapplication=%s..%s\tevent=%s..%s%n",
                            notice.externalId(), notice.title(), notice.sourceUrl(), notice.applicationStart(),
                            notice.applicationEnd(), notice.eventStart(), notice.eventEnd());
                }
            } catch (RuntimeException e) {
                System.out.printf("%n%s\tERROR\t%s%n", source.key(), e.getMessage());
            }
        }
    }
}
