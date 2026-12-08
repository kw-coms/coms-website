package com.coms.backend.config;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class SentryConfigTest {
    @Test
    void feedTokensAreRedactedFromPathsAndTextOnly() {
        assertThat(SentryConfig.redactFeedToken("GET https://coms.kw.ac.kr/api/calendar/feed/AbC-_123.ics?x=1"))
                .isEqualTo("GET https://coms.kw.ac.kr/api/calendar/feed/[redacted].ics?x=1");
        assertThat(SentryConfig.redactFeedToken("/api/calendar/public.ics")).isEqualTo("/api/calendar/public.ics");
        assertThat(SentryConfig.redactFeedToken(null)).isNull();
    }
}
