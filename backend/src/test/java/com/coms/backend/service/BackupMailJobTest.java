package com.coms.backend.service;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.coms.backend.domain.BackupMailState;
import com.coms.backend.repository.BackupMailStateRepository;
import jakarta.mail.BodyPart;
import jakarta.mail.Multipart;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;
import org.slf4j.LoggerFactory;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.Properties;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class BackupMailJobTest {

    private static final String PASS = "correct-horse-battery-staple-42";
    private static final String TO = "owner.secret@example.com";
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final Instant NOW = ZonedDateTime.of(2026, 12, 10, 7, 30, 0, 0, SEOUL).toInstant();

    @TempDir Path tempDir;
    private Path dir;
    private final AtomicReference<BackupMailState> stored = new AtomicReference<>();
    private BackupMailStateRepository repository;
    private JavaMailSender mailSender;
    private Clock clock = Clock.fixed(NOW, SEOUL);
    private ListAppender<ILoggingEvent> logs;
    private Logger jobLogger;

    @BeforeEach
    void setUp() {
        dir = tempDir;
        repository = mock(BackupMailStateRepository.class);
        when(repository.findById(BackupMailState.SINGLETON_ID)).thenAnswer(i -> Optional.ofNullable(stored.get()));
        when(repository.save(any(BackupMailState.class))).thenAnswer(i -> {
            stored.set(i.getArgument(0));
            return i.getArgument(0);
        });
        mailSender = mock(JavaMailSender.class);
        when(mailSender.createMimeMessage()).thenAnswer(i -> new MimeMessage(Session.getInstance(new Properties())));
        jobLogger = (Logger) LoggerFactory.getLogger(BackupMailJob.class);
        logs = new ListAppender<>();
        logs.start();
        jobLogger.addAppender(logs);
    }

    @AfterEach
    void tearDown() {
        jobLogger.detachAppender(logs);
    }

    private BackupMailJob job(String to, String pass) {
        return new BackupMailJob(repository, mailSender, clock, true, "no-reply@coms.kw.ac.kr", to, pass,
                dir.toString(), 1_000_000);
    }

    private Path dump(String name, int size, Instant modified) throws Exception {
        byte[] data = new byte[size];
        for (int i = 0; i < size; i++) data[i] = (byte) (i * 31 + name.hashCode());
        Path p = dir.resolve(name);
        Files.write(p, data);
        Files.setLastModifiedTime(p, FileTime.from(modified));
        return p;
    }

    private Instant hoursAgo(long h) { return NOW.minusSeconds(h * 3600); }

    private List<MimeMessage> sent(int times) throws Exception {
        ArgumentCaptor<MimeMessage> c = ArgumentCaptor.forClass(MimeMessage.class);
        verify(mailSender, times(times)).send(c.capture());
        return c.getAllValues();
    }

    @Test
    void disabledWhenUnsetHalfSetOrShortPassphrase() throws Exception {
        dump("daily-20261210T040000.dump", 4000, hoursAgo(3));
        for (BackupMailJob j : new BackupMailJob[]{job("", ""), job(TO, ""), job("", PASS), job(TO, "short-pass")}) {
            assertThat(j.isActive()).isFalse();
            j.run();
        }
        verify(mailSender, never()).send(any(MimeMessage.class));
        assertThat(logs.list.stream().filter(e -> e.getLevel().toString().equals("WARN")).count()).isEqualTo(3);
    }

    @Test
    void disabledWhenMailItselfIsOff() {
        BackupMailJob j = new BackupMailJob(repository, mailSender, clock, false, "a@b.c", TO, PASS, dir.toString(), 1000);
        assertThat(j.isActive()).isFalse();
    }

    @Test
    void picksNewestEligibleAndIgnoresPartialSymlinkOldAndOtherNames() throws Exception {
        dump("daily-20261209T040000.dump", 3000, hoursAgo(27));
        Path newest = dump("daily-20261210T040000.dump", 5000, hoursAgo(3));
        dump(".daily-20261210T060000.dump.partial", 5000, hoursAgo(1));
        dump("predeploy-20261210T060000.dump", 5000, hoursAgo(1));
        dump("daily-20261201T040000.dump", 5000, hoursAgo(200));
        dump("daily-20261210T050000.dump", 500, hoursAgo(2)); // under 1 KB
        Path target = dump("elsewhere.bin", 5000, hoursAgo(1));
        Files.createSymbolicLink(dir.resolve("daily-20261210T065900.dump"), target);

        job(TO, PASS).run();

        MimeMessage m = sent(1).get(0);
        assertThat(m.getSubject()).contains("daily-20261210T040000.dump");
        assertThat(bodyText(m)).contains("daily-20261210T040000.dump").contains("openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256")
                .contains(sha(Files.readAllBytes(newest))).doesNotContain(PASS);
        assertThat(stored.get().getLastSentFile()).isEqualTo("daily-20261210T040000.dump");
    }

    @Test
    void attachmentDecryptsToIdenticalBytes() throws Exception {
        Path f = dump("daily-20261210T040000.dump", 70_000, hoursAgo(2));
        job(TO, PASS).run();
        byte[] enc = attachment(sent(1).get(0), "daily-20261210T040000.dump.enc");

        assertThat(enc).startsWith("Salted__".getBytes(StandardCharsets.US_ASCII));
        byte[] original = Files.readAllBytes(f);
        assertThat(OpensslCompatibleCrypto.decrypt(enc, PASS)).isEqualTo(original);
        assertThat(opensslDecrypt(enc)).isEqualTo(original);
    }

    @Test
    void sameFileIsNotSentTwiceAndFailedSendIsRetried() throws Exception {
        dump("daily-20261210T040000.dump", 5000, hoursAgo(3));
        BackupMailJob j = job(TO, PASS);
        doThrow(new MailSendException("smtp down for " + TO)).doNothing().when(mailSender).send(any(MimeMessage.class));

        j.run(); // fails, nothing recorded
        assertThat(stored.get().getLastSentFile()).isNull();
        j.run(); // retry succeeds
        assertThat(stored.get().getLastSentFile()).isEqualTo("daily-20261210T040000.dump");
        j.run(); // already sent
        verify(mailSender, times(2)).send(any(MimeMessage.class));
    }

    @Test
    void oversizeDumpGetsNoticeWithoutAttachment() throws Exception {
        dump("daily-20261210T040000.dump", 1_500_000, hoursAgo(3));
        BackupMailJob j = job(TO, PASS);
        j.run();
        j.run();
        MimeMessage m = sent(1).get(0);
        assertThat(m.getSubject()).contains("너무 커서");
        assertThat(m.getContent()).isNotInstanceOf(Multipart.class);
    }

    @Test
    void staleNoticeAfterThreeDaysOncePerDay() throws Exception {
        BackupMailJob j = job(TO, PASS);
        j.run(); // creates state, nothing to send yet
        verify(mailSender, never()).send(any(MimeMessage.class));

        clock = Clock.fixed(NOW.plusSeconds(2 * 86400), SEOUL);
        job(TO, PASS).run();
        verify(mailSender, never()).send(any(MimeMessage.class));

        clock = Clock.fixed(NOW.plusSeconds(3 * 86400 + 60), SEOUL);
        BackupMailJob later = job(TO, PASS);
        later.run();
        later.run();
        assertThat(sent(1).get(0).getSubject()).contains("3일 넘게");
    }

    @Test
    void logsNeverHoldPassphraseOrFullRecipient() throws Exception {
        dump("daily-20261210T040000.dump", 5000, hoursAgo(3));
        doThrow(new MailSendException("rejected " + TO + " using " + PASS)).doNothing().when(mailSender).send(any(MimeMessage.class));
        BackupMailJob j = job("이름 <" + TO + ">", PASS);
        j.logStartup();
        j.run();
        j.run();
        assertThat(logs.list).isNotEmpty();
        for (ILoggingEvent e : logs.list) {
            String all = e.getFormattedMessage() + (e.getThrowableProxy() == null ? "" : e.getThrowableProxy().getMessage());
            assertThat(all).doesNotContain(PASS).doesNotContain(TO);
        }
    }

    @Test
    void notifiesStaleEvenWhenDirectoryIsUnreadable() throws Exception {
        dir = dir.resolve("missing");
        job(TO, PASS).run();
        clock = Clock.fixed(NOW.plusSeconds(3 * 86400 + 60), SEOUL);
        BackupMailJob later = job(TO, PASS);
        later.run();
        later.run();
        assertThat(sent(1).get(0).getSubject()).contains("3일 넘게");
    }

    @Test
    void notifiesStaleWhenSendKeepsFailingAndNoticeFailureDoesNotThrow() throws Exception {
        Instant t0 = NOW;
        dump("daily-20261210T040000.dump", 5000, hoursAgo(3));
        doThrow(new MailSendException("down")).when(mailSender).send(any(MimeMessage.class));
        job(TO, PASS).run(); // fails, state created at t0
        clock = Clock.fixed(t0.plusSeconds(3 * 86400 + 60), SEOUL);
        job(TO, PASS).run(); // notice attempt fails too, no exception
        Mockito.reset(mailSender);
        when(mailSender.createMimeMessage()).thenAnswer(i -> new MimeMessage(Session.getInstance(new Properties())));
        Files.setLastModifiedTime(dir.resolve("daily-20261210T040000.dump"), FileTime.from(t0.minusSeconds(7 * 86400)));
        BackupMailJob j = job(TO, PASS);
        j.run();
        j.run();
        assertThat(sent(1).get(0).getSubject()).contains("3일 넘게");
    }

    @Test
    void sizeLimitIsAppliedToTheEncodedMessage() throws Exception {
        dump("daily-20261210T040000.dump", 5000, hoursAgo(3));
        long est = BackupMailJob.estimatedMessageBytes(5000);
        assertThat(est).isGreaterThan(5000L * 4 / 3);
        new BackupMailJob(repository, mailSender, clock, true, "a@b.c", TO, PASS, dir.toString(), est).run();
        MimeMessage real = sent(1).get(0);
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        real.writeTo(out);
        assertThat((long) out.size()).isLessThanOrEqualTo(est).isGreaterThan(est - 3000);
        stored.set(null);
        new BackupMailJob(repository, mailSender, clock, true, "a@b.c", TO, PASS, dir.toString(), est - 1).run();
        assertThat(sent(2).get(1).getSubject()).contains("너무 커서");
    }

    @Test
    void oversizeNoticeDoesNotCountAsDeliveredSoStaleAlarmStillFires() throws Exception {
        dump("daily-20261210T040000.dump", 1_500_000, hoursAgo(3));
        job(TO, PASS).run(); // oversize notice
        assertThat(stored.get().getLastSentFile()).isNull();
        assertThat(stored.get().getLastNoticeFile()).isEqualTo("daily-20261210T040000.dump");
        clock = Clock.fixed(NOW.plusSeconds(3 * 86400 + 60), SEOUL);
        Files.setLastModifiedTime(dir.resolve("daily-20261210T040000.dump"), FileTime.from(NOW.plusSeconds(3 * 86400)));
        job(TO, PASS).run(); // same file already noticed, so only the stale alarm goes
        assertThat(sent(2).get(1).getSubject()).contains("3일 넘게");
    }

    @Test
    void threeConsecutiveOversizeDaysStillRaiseTheStaleAlarm() throws Exception {
        for (int day = 0; day < 4; day++) {
            Instant at = NOW.plusSeconds(day * 86400L);
            clock = Clock.fixed(at, SEOUL);
            dump("daily-2026121" + day + "T040000.dump", 1_500_000, at.minusSeconds(3 * 3600));
            job(TO, PASS).run();
        }
        List<MimeMessage> all = sent(5); // four oversize notices, then the stale alarm on day 3
        assertThat(all.stream().filter(m -> subject(m).contains("너무 커서")).count()).isEqualTo(4);
        assertThat(subject(all.get(4))).contains("3일 넘게");
    }

    private static String subject(MimeMessage m) {
        try { return m.getSubject(); } catch (Exception e) { throw new IllegalStateException(e); }
    }

    @Test
    void whitespaceAroundPassphraseKeepsItOffWithoutLoggingIt() {
        BackupMailJob j = job(TO, PASS + " ");
        assertThat(j.isActive()).isFalse();
        assertThat(logs.list.stream().map(ILoggingEvent::getFormattedMessage)).noneMatch(m -> m.contains(PASS));
    }

    @Test
    void warnsAboutRiskyPassphraseCharactersWithoutRevealingIt() {
        String risky = "pa$$word with spaces 1234567890";
        BackupMailJob j = job(TO, risky);
        assertThat(j.isActive()).isTrue();
        assertThat(logs.list.stream().map(ILoggingEvent::getFormattedMessage))
                .anyMatch(m -> m.contains("openssl rand -hex 32")).noneMatch(m -> m.contains(risky));
    }

    // --- helpers ---

    private static String sha(byte[] b) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(b));
    }

    private static String bodyText(MimeMessage m) throws Exception {
        return find(m.getContent(), null, true) == null ? String.valueOf(m.getContent()) : new String(find(m.getContent(), null, true), StandardCharsets.UTF_8);
    }

    private static byte[] attachment(MimeMessage m, String fileName) throws Exception {
        return find(m.getContent(), fileName, false);
    }

    /** Walks nested multiparts: the part named fileName, or (text=true) the first text/plain part. */
    private static byte[] find(Object content, String fileName, boolean text) throws Exception {
        if (!(content instanceof Multipart mp)) return null;
        for (int i = 0; i < mp.getCount(); i++) {
            BodyPart p = mp.getBodyPart(i);
            Object c = p.getContent();
            if (c instanceof Multipart) {
                byte[] r = find(c, fileName, text);
                if (r != null) return r;
            } else if (text && p.isMimeType("text/plain") && p.getFileName() == null) {
                return String.valueOf(c).getBytes(StandardCharsets.UTF_8);
            } else if (!text && fileName.equals(p.getFileName())) {
                try (InputStream in = p.getInputStream()) { return in.readAllBytes(); }
            }
        }
        return null;
    }

    /** Decrypts with the real openssl binary when present; says which path ran. */
    private byte[] opensslDecrypt(byte[] enc) throws Exception {
        Path in = Files.createTempFile(dir, "x", ".enc");
        Files.write(in, enc);
        Path out = dir.resolve("out.dump");
        ProcessBuilder pb = new ProcessBuilder("openssl", "enc", "-d", "-aes-256-cbc", "-pbkdf2", "-iter", "600000",
                "-md", "sha256", "-pass", "env:BK_PASS", "-in", in.toString(), "-out", out.toString());
        pb.environment().put("BK_PASS", PASS);
        pb.redirectErrorStream(true);
        try {
            Process p = pb.start();
            p.getInputStream().readAllBytes();
            assertThat(p.waitFor()).as("openssl exit").isZero();
            System.out.println("BackupMailJobTest: decrypted with the real openssl binary");
            return Files.readAllBytes(out);
        } catch (java.io.IOException notOnPath) {
            System.out.println("BackupMailJobTest: openssl not on PATH, used the pure-Java decrypt only");
            return OpensslCompatibleCrypto.decrypt(enc, PASS);
        }
    }
}
