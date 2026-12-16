package com.coms.backend.service;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;

/** coms-labd without docker: every started instance is "running" until it is stopped. */
public class FakeLabdClient extends LabdClient {
    public final Set<String> containers = ConcurrentHashMap.newKeySet();
    public final List<String> calls = new CopyOnWriteArrayList<>();
    public volatile boolean ready = true;
    public volatile boolean failStarts;
    /** Every stop fails the way a labd that timed out does. */
    public volatile boolean failStops;
    /** Runs inside start, before the container counts as running: what the database says while labd works. */
    public volatile Consumer<String> duringStart = id -> {};

    public FakeLabdClient() { super(Path.of("/nonexistent/labd.sock"), null); }

    @Override public boolean ready() { return ready; }

    @Override public void start(String labId, String instanceId, String flag) throws IOException {
        calls.add("start " + labId + " " + instanceId + " " + flag);
        duringStart.accept(instanceId);
        if (failStarts) throw new IOException("labd refused: not-ready");
        containers.add(instanceId);
    }

    @Override public void stop(String instanceId) throws IOException {
        calls.add("stop " + instanceId);
        if (failStops) throw new IOException("labd timed out");
        containers.remove(instanceId);
    }

    @Override public Set<String> list() {
        calls.add("list");
        return Set.copyOf(containers);
    }

    public void reset() {
        containers.clear();
        calls.clear();
        ready = true;
        failStarts = false;
        failStops = false;
        duringStart = id -> {};
    }

    /** The fake labd, plus a lab key so starts can make flags. */
    @TestConfiguration
    public static class Config {
        @Bean @Primary public FakeLabdClient fakeLabdClient() { return new FakeLabdClient(); }

        @Bean @Primary public CtfLabFlags fakeLabdFlags() throws IOException {
            byte[] key = new byte[32];
            new SecureRandom().nextBytes(key);
            Path file = Files.createTempFile("ctf-lab-key", null);
            file.toFile().deleteOnExit();
            return new CtfLabFlags(Files.write(file, key));
        }
    }
}
