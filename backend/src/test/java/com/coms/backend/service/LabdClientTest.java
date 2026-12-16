package com.coms.backend.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.StandardProtocolFamily;
import java.net.UnixDomainSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.ServerSocketChannel;
import java.nio.channels.SocketChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.concurrent.CompletableFuture;
import java.util.function.Function;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class LabdClientTest {
    private static final byte[] SECRET = filled(32, 7);
    /** Built at run time: no flag-shaped literal sits in the repository. */
    private static final String FLAG = "COMS" + "{abc}";

    /** The same vector as tests/labd.test.mjs would compute: one framing on both sides of the socket. */
    @Test void theFrameIsTheHexMacOfTheExactBodyThenTheBody() {
        byte[] body = "{\"op\":\"list\",\"ts\":1800000000000}".getBytes(StandardCharsets.UTF_8);
        assertThat(new String(LabdClient.frame(SECRET, body), StandardCharsets.UTF_8))
                .isEqualTo("34f1eb7953e9c98612c0aeb7db960747221abe2d020ab98110bc8dcaff9f9302 {\"op\":\"list\",\"ts\":1800000000000}\n");
    }

    @Test void requestsAreSignedAndAnswersRead(@TempDir Path dir) throws Exception {
        Path socket = dir.resolve("l.sock");
        var client = new LabdClient(socket, SECRET);
        assertThat(client.ready()).isTrue();

        var seen = serveOnce(socket, line -> "{\"ok\":true,\"instances\":[{\"instanceId\":\"0123456789abcdef\",\"state\":\"running\"}]}\n");
        assertThat(client.list()).containsExactly("0123456789abcdef");
        JsonNode list = verified(seen.get());
        assertThat(list.path("op").asText()).isEqualTo("list");
        assertThat(list.path("ts").asLong()).isCloseTo(System.currentTimeMillis(), org.assertj.core.data.Offset.offset(10_000L));
        assertThat(list.path("nonce").asText()).matches("[0-9a-f]{32}");

        // The same request again, even in the same millisecond, differs by its nonce: labd would not take it for a replay.
        seen = serveOnce(socket, line -> "{\"ok\":true,\"instances\":[]}\n");
        assertThat(client.list()).isEmpty();
        JsonNode again = verified(seen.get());
        assertThat(again.path("nonce").asText()).matches("[0-9a-f]{32}").isNotEqualTo(list.path("nonce").asText());

        seen = serveOnce(socket, line -> "{\"ok\":true}\n");
        client.start("sample", "0123456789abcdef", FLAG);
        JsonNode start = verified(seen.get());
        var keys = new java.util.ArrayList<String>();
        start.fieldNames().forEachRemaining(keys::add);
        assertThat(keys).containsExactlyInAnyOrder("op", "labId", "instanceId", "flag", "ts", "nonce");
        assertThat(start.path("flag").asText()).isEqualTo(FLAG);

        seen = serveOnce(socket, line -> "{\"ok\":false,\"error\":\"busy\"}\n");
        assertThatThrownBy(() -> client.stop("0123456789abcdef")).isInstanceOf(IOException.class).hasMessageContaining("busy");
        assertThat(verified(seen.get()).path("op").asText()).isEqualTo("stop");
    }

    @Test void withoutASecretNothingIsSent(@TempDir Path dir) throws Exception {
        Path shortSecret = Files.write(dir.resolve("short"), filled(31, 1));
        for (String file : new String[]{dir.resolve("missing").toString(), dir.toString(), shortSecret.toString()}) {
            var client = new LabdClient(dir.resolve("l.sock").toString(), file);
            assertThat(client.ready()).isFalse();
            assertThatThrownBy(() -> client.start("sample", "0123456789abcdef", FLAG)).isInstanceOf(IOException.class);
        }
        assertThat(new LabdClient(dir.resolve("l.sock").toString(), Files.write(dir.resolve("ok"), SECRET).toString()).ready()).isTrue();
    }

    /** The request line labd received, its MAC checked the way labd checks it. */
    private static JsonNode verified(byte[] line) throws Exception {
        int space = indexOf(line, (byte) ' ');
        assertThat(line[line.length - 1]).isEqualTo((byte) '\n');
        byte[] body = Arrays.copyOfRange(line, space + 1, line.length - 1);
        assertThat(LabdClient.frame(SECRET, body)).isEqualTo(line);
        return new ObjectMapper().readTree(body);
    }

    private static CompletableFuture<byte[]> serveOnce(Path socket, Function<byte[], String> answer) throws IOException {
        Files.deleteIfExists(socket);
        ServerSocketChannel server = ServerSocketChannel.open(StandardProtocolFamily.UNIX);
        server.bind(UnixDomainSocketAddress.of(socket));
        return CompletableFuture.supplyAsync(() -> {
            try (server; SocketChannel connection = server.accept()) {
                ByteArrayOutputStream in = new ByteArrayOutputStream();
                ByteBuffer buffer = ByteBuffer.allocate(8192);
                while (indexOf(in.toByteArray(), (byte) '\n') < 0 && connection.read(buffer) >= 0) {
                    in.write(buffer.array(), 0, buffer.position());
                    buffer.clear();
                }
                byte[] line = in.toByteArray();
                connection.write(ByteBuffer.wrap(answer.apply(line).getBytes(StandardCharsets.UTF_8)));
                return line;
            } catch (IOException e) {
                throw new IllegalStateException(e);
            }
        });
    }

    private static int indexOf(byte[] bytes, byte value) {
        for (int i = 0; i < bytes.length; i++) if (bytes[i] == value) return i;
        return -1;
    }

    private static byte[] filled(int length, int value) {
        byte[] bytes = new byte[length];
        Arrays.fill(bytes, (byte) value);
        return bytes;
    }
}
