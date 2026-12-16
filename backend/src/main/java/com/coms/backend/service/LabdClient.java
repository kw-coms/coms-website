package com.coms.backend.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.StandardProtocolFamily;
import java.net.UnixDomainSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.SocketChannel;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/**
 * The backend's side of coms-labd (labd/labd.mjs, labd/deploy/README.md): one signed request per connection over its
 * unix socket. A request is {@code "<hex HMAC-SHA256(secret, body)> <body>\n"}, where body is a JSON object with
 * {@code op}, {@code ts} (ms) and {@code nonce} (16 random bytes as hex, so two identical requests in the same
 * millisecond are not refused as replays); labd answers one JSON line. The secret is the raw bytes of a server-only file
 * ({@code coms.ctf.labd-secret-file}, env {@code COMS_CTF_LABD_SECRET_FILE}; on the host /etc/coms-labd/labd-secret,
 * mounted at the same path), read once at startup. Without it the client is not ready and no lab starts. Neither the
 * secret nor a flag is ever logged.
 */
@Component
public class LabdClient {
    static final int MIN_SECRET_BYTES = 32;
    private static final long MAX_SECRET_BYTES = 4096;
    /**
     * labd answers a start within 40 s (labd.mjs START_BUDGET_MS 35 s, plus 5 s to remove a failed container). Keep
     * this above that: a start that outlives it is ended here and its container stopped, and labd cancels the start.
     */
    static final Duration START_TIMEOUT = Duration.ofSeconds(45);
    /** labd gives each docker call at most 15 s. */
    static final Duration CALL_TIMEOUT = Duration.ofSeconds(20);
    private static final int MAX_REPLY_BYTES = 1 << 20;
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Logger log = LoggerFactory.getLogger(LabdClient.class);

    private final Path socket;
    private final byte[] secret;

    @Autowired
    public LabdClient(@Value("${coms.ctf.labd-socket:/run/coms-labd/labd.sock}") String socket,
                      @Value("${coms.ctf.labd-secret-file:/etc/coms-labd/labd-secret}") String secretFile) {
        this(Path.of(socket), read(Path.of(secretFile)));
    }

    LabdClient(Path socket, byte[] secret) {
        this.socket = socket;
        this.secret = secret;
    }

    /** Absent, unreadable, a directory, or shorter than {@link #MIN_SECRET_BYTES}: no secret. */
    private static byte[] read(Path file) {
        try {
            if (Files.isRegularFile(file) && Files.size(file) >= MIN_SECRET_BYTES && Files.size(file) <= MAX_SECRET_BYTES)
                return Files.readAllBytes(file);
            log.warn("CTF labs: no usable labd secret ({}); labs cannot start", file);
        } catch (IOException | RuntimeException unreadable) {
            log.warn("CTF labs: the labd secret could not be read ({}); labs cannot start", unreadable.getClass().getSimpleName());
        }
        return null;
    }

    public boolean ready() { return secret != null; }

    /** Returns once labd has run the container and the lab's socket answered; anything else throws. */
    public void start(String labId, String instanceId, String flag) throws IOException {
        call(Map.of("op", "start", "labId", labId, "instanceId", instanceId, "flag", flag), START_TIMEOUT);
    }

    /** Removes the container and its files; an instance labd does not know is not an error. */
    public void stop(String instanceId) throws IOException {
        call(Map.of("op", "stop", "instanceId", instanceId), CALL_TIMEOUT);
    }

    /** The instance ids of every lab container labd sees, whatever its state. */
    public Set<String> list() throws IOException {
        Set<String> ids = new HashSet<>();
        for (JsonNode instance : call(Map.of("op", "list"), CALL_TIMEOUT).path("instances")) ids.add(instance.path("instanceId").asText());
        return ids;
    }

    private JsonNode call(Map<String, String> fields, Duration timeout) throws IOException {
        if (secret == null) throw new IOException("no labd secret");
        Map<String, Object> request = new LinkedHashMap<>(fields);
        request.put("ts", System.currentTimeMillis());
        byte[] nonce = new byte[16];
        RANDOM.nextBytes(nonce);
        request.put("nonce", HexFormat.of().formatHex(nonce));
        byte[] line = frame(secret, JSON.writeValueAsBytes(request));
        long deadline = System.nanoTime() + timeout.toNanos();
        try (SocketChannel channel = SocketChannel.open(StandardProtocolFamily.UNIX)) {
            channel.configureBlocking(false);
            if (!channel.connect(UnixDomainSocketAddress.of(socket))) {
                while (!channel.finishConnect()) pause(deadline);
            }
            // ponytail: polls the non-blocking channel in 5 ms steps like JudgeSolveClient; a selector is not worth it here.
            ByteBuffer out = ByteBuffer.wrap(line);
            while (out.hasRemaining()) {
                if (channel.write(out) == 0) pause(deadline);
            }
            ByteArrayOutputStream in = new ByteArrayOutputStream();
            ByteBuffer buffer = ByteBuffer.allocate(8192);
            int read;
            while ((read = channel.read(buffer)) >= 0) {
                if (read == 0) pause(deadline);
                in.write(buffer.array(), 0, buffer.position());
                buffer.clear();
                if (in.size() > MAX_REPLY_BYTES) throw new IOException("labd answer too large");
            }
            JsonNode reply = JSON.readTree(in.toByteArray());
            if (reply == null || !reply.path("ok").asBoolean(false))
                throw new IOException("labd refused: " + (reply == null ? "no answer" : reply.path("error").asText("unknown")));
            return reply;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new IOException("interrupted", interrupted);
        }
    }

    /** One request line: the hex MAC of the exact body bytes, a space, the body, a newline. */
    static byte[] frame(byte[] secret, byte[] body) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            byte[] tag = HexFormat.of().formatHex(mac.doFinal(body)).getBytes(java.nio.charset.StandardCharsets.US_ASCII);
            return ByteBuffer.allocate(tag.length + 1 + body.length + 1).put(tag).put((byte) ' ').put(body).put((byte) '\n').array();
        } catch (GeneralSecurityException impossible) {
            throw new IllegalStateException("HmacSHA256 is unavailable", impossible);
        }
    }

    private static void pause(long deadline) throws IOException, InterruptedException {
        if (System.nanoTime() - deadline > 0) throw new IOException("labd timed out");
        Thread.sleep(5);
    }
}
