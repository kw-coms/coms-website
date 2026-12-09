package com.coms.backend.service;

import org.junit.jupiter.api.Test;

import java.net.StandardProtocolFamily;
import java.net.UnixDomainSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.ServerSocketChannel;
import java.nio.channels.SocketChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.OptionalInt;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class JudgeSolveClientTest {
    @Test void parsesTheSolvedListOfAnOkResponse() {
        String ok = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 40\r\n\r\n{\"solved\":[1,2,5],\"recent\":[{\"number\":1}]}";
        assertEquals(OptionalInt.of(3), JudgeSolveClient.parse(ok));
        assertEquals(OptionalInt.of(0), JudgeSolveClient.parse("HTTP/1.1 200 OK\r\n\r\n{\"solved\":[],\"recent\":[]}"));
    }

    @Test void anythingButACountIsUnavailable() {
        assertTrue(JudgeSolveClient.parse("HTTP/1.1 503 Service Unavailable\r\n\r\n{\"error\":\"rejected\"}").isEmpty());
        assertTrue(JudgeSolveClient.parse("HTTP/1.1 200 OK\r\n\r\n{\"solved\":\"x\"}").isEmpty());
        assertTrue(JudgeSolveClient.parse("HTTP/1.1 200 OK\r\n\r\nnot json").isEmpty());
        assertTrue(JudgeSolveClient.parse("").isEmpty());
        assertTrue(JudgeSolveClient.parse(null).isEmpty());
    }

    @Test void aMissingSocketIsUnknownWithoutAnError() {
        JudgeSolveClient client = new JudgeSolveClient("/nonexistent/coms-study/run.sock");
        assertTrue(client.fetch("2023000001").isEmpty());
        assertTrue(client.solvedCount("2023000001").isEmpty());
    }

    @Test void readsTheCountFromARunnerOnAUnixSocketAndKeepsItWhenTheRunnerStops() throws Exception {
        Path dir = Files.createTempDirectory("coms-runner");
        Path socket = dir.resolve("run.sock");
        JudgeSolveClient client = new JudgeSolveClient(socket.toString());
        try (ServerSocketChannel server = ServerSocketChannel.open(StandardProtocolFamily.UNIX)) {
            server.bind(UnixDomainSocketAddress.of(socket));
            StringBuilder seen = new StringBuilder();
            Thread runner = new Thread(() -> {
                try (SocketChannel connection = server.accept()) {
                    ByteBuffer buffer = ByteBuffer.allocate(4096);
                    while (!seen.toString().contains("progress-member")) {
                        if (connection.read(buffer) < 0) break;
                        seen.append(new String(buffer.array(), 0, buffer.position(), StandardCharsets.UTF_8));
                        buffer.clear();
                    }
                    String body = "{\"solved\":[3,4,9,12],\"recent\":[]}";
                    connection.write(ByteBuffer.wrap(("HTTP/1.1 200 OK\r\nContent-Length: " + body.length() + "\r\nConnection: close\r\n\r\n" + body)
                            .getBytes(StandardCharsets.UTF_8)));
                } catch (Exception ignored) {
                }
            });
            runner.start();
            assertEquals(OptionalInt.of(4), client.solvedCount("2023000001"));
            runner.join(2000);
            assertTrue(seen.toString().contains("POST /study/api/club HTTP/1.1"));
            assertTrue(seen.toString().contains("X-Runner-Client: 2023000001"));
        } finally {
            Files.deleteIfExists(socket);
            Files.deleteIfExists(dir);
        }
        // The runner is gone, but the last good count is still served from the cache.
        assertTrue(client.fetch("2023000001").isEmpty());
        assertEquals(OptionalInt.of(4), client.solvedCount("2023000001"));
    }

    @Test void aRefusalAboutOneMemberDoesNotPauseLookupsForEveryone() throws Exception {
        Path dir = Files.createTempDirectory("coms-runner");
        Path socket = dir.resolve("run.sock");
        JudgeSolveClient client = new JudgeSolveClient(socket.toString());
        try (ServerSocketChannel server = ServerSocketChannel.open(StandardProtocolFamily.UNIX)) {
            server.bind(UnixDomainSocketAddress.of(socket));
            Thread runner = new Thread(() -> {
                for (String answer : new String[] {
                        "HTTP/1.1 429 Too Many Requests\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
                        "HTTP/1.1 200 OK\r\nContent-Length: 14\r\nConnection: close\r\n\r\n{\"solved\":[1]}"}) {
                    try (SocketChannel connection = server.accept()) {
                        ByteBuffer buffer = ByteBuffer.allocate(4096);
                        StringBuilder seen = new StringBuilder();
                        while (!seen.toString().contains("progress-member")) {
                            if (connection.read(buffer) < 0) break;
                            seen.append(new String(buffer.array(), 0, buffer.position(), StandardCharsets.UTF_8));
                            buffer.clear();
                        }
                        connection.write(ByteBuffer.wrap(answer.getBytes(StandardCharsets.UTF_8)));
                    } catch (Exception ignored) {
                    }
                }
            });
            runner.start();
            // An odd id is refused before the runner is asked, and does not pause anything either.
            assertTrue(client.solvedCount("bad id").isEmpty());
            assertTrue(client.solvedCount("2023000001").isEmpty());
            assertEquals(OptionalInt.of(1), client.solvedCount("2023000002"));
            // The refused member is not asked again for a while (the fake runner has no third answer to give).
            assertTrue(client.solvedCount("2023000001").isEmpty());
            runner.join(2000);
        } finally {
            Files.deleteIfExists(socket);
            Files.deleteIfExists(dir);
        }
    }

    @Test void aReadSkippedDuringThePauseDoesNotMakeTheMemberWaitAfterIt() throws Exception {
        Path dir = Files.createTempDirectory("coms-runner");
        Path socket = dir.resolve("run.sock");
        JudgeSolveClient client = new JudgeSolveClient(socket.toString());
        // No socket: the runner is down, lookups pause for everyone, and this read is skipped.
        assertTrue(client.solvedCount("2023000001").isEmpty());
        assertTrue(client.solvedCount("2023000002").isEmpty());
        // The pause ends (as 30 s later); member 2's skipped read must not have started its own 60 s wait.
        java.lang.reflect.Field down = JudgeSolveClient.class.getDeclaredField("downUntil");
        down.setAccessible(true);
        down.setLong(client, 0L);
        try (ServerSocketChannel server = ServerSocketChannel.open(StandardProtocolFamily.UNIX)) {
            server.bind(UnixDomainSocketAddress.of(socket));
            Thread runner = new Thread(() -> {
                try (SocketChannel connection = server.accept()) {
                    ByteBuffer buffer = ByteBuffer.allocate(4096);
                    StringBuilder seen = new StringBuilder();
                    while (!seen.toString().contains("progress-member")) {
                        if (connection.read(buffer) < 0) break;
                        seen.append(new String(buffer.array(), 0, buffer.position(), StandardCharsets.UTF_8));
                        buffer.clear();
                    }
                    connection.write(ByteBuffer.wrap("HTTP/1.1 200 OK\r\nContent-Length: 16\r\nConnection: close\r\n\r\n{\"solved\":[1,2]}"
                            .getBytes(StandardCharsets.UTF_8)));
                } catch (Exception ignored) {
                }
            });
            runner.start();
            assertEquals(2, client.solvedCount("2023000002").getAsInt());
            runner.join(2000);
        } finally {
            Files.deleteIfExists(socket);
            Files.deleteIfExists(dir);
        }
    }
}
