package com.coms.backend.service;

import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

/** One-minute cache for the cohort list and the cohort source data (nothing viewer specific beyond visitor/member). Writers clear it after commit. */
@Component
public class CohortListCache {
    private static final long TTL_NANOS = Duration.ofSeconds(60).toNanos();
    private record Entry(long at, Object value) {
    }
    private final Map<String, Entry> entries = new ConcurrentHashMap<>();

    @SuppressWarnings("unchecked")
    <T> T get(String key, Supplier<T> load) {
        Entry hit = entries.get(key);
        long now = System.nanoTime();
        if (hit != null && now - hit.at() < TTL_NANOS) {
            return (T) hit.value();
        }
        T value = load.get();
        entries.put(key, new Entry(now, value));
        return value;
    }

    /** Clears once the surrounding transaction has committed. */
    void evictAfterCommit() {
        AfterCommit.run(entries::clear);
    }

    public void clear() {
        entries.clear();
    }
}
