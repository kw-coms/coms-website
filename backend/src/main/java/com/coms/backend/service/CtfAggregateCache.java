package com.coms.backend.service;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

/** Short cache for the CTF list's member-independent numbers (solves per challenge, tier votes). Nothing per member lives here. */
final class CtfAggregateCache {
    private static final long TTL_NANOS = Duration.ofSeconds(30).toNanos();

    record Aggregates(Map<String, Integer> solves, Map<String, List<Integer>> votes) {
    }

    private record Entry(long at, Aggregates value) {
    }

    private volatile Entry entry;

    Aggregates get(Supplier<Aggregates> load) {
        Entry hit = entry;
        long now = System.nanoTime();
        if (hit != null && now - hit.at() < TTL_NANOS) {
            return hit.value();
        }
        Aggregates value = load.get();
        entry = new Entry(now, value);
        return value;
    }

    /** Clears now (the writer sees its own change) and again after commit (a reader that loaded meanwhile cached the old rows). */
    void evict() {
        entry = null;
        AfterCommit.run(this::clear);
    }

    void clear() {
        entry = null;
    }
}
