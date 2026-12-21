package com.coms.backend.service;

import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

/** One-minute cache for the public cohort list (counts only, nothing viewer specific beyond visitor/member). Writers clear it after commit. */
@Component
public class CohortListCache {
    private static final long TTL_NANOS = Duration.ofSeconds(60).toNanos();
    private record Entry(long at, List<?> value) {
    }
    private final Map<String, Entry> entries = new ConcurrentHashMap<>();

    @SuppressWarnings("unchecked")
    <T> List<T> get(String key, Supplier<List<T>> load) {
        Entry hit = entries.get(key);
        long now = System.nanoTime();
        if (hit != null && now - hit.at() < TTL_NANOS) {
            return (List<T>) hit.value();
        }
        List<T> value = load.get();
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
