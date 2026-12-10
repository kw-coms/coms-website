package com.coms.backend.service;

import com.coms.backend.domain.BackupMailState;
import com.coms.backend.repository.BackupMailStateRepository;
import jakarta.annotation.PostConstruct;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.attribute.BasicFileAttributes;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.HexFormat;

/**
 * Mails the newest daily database dump, encrypted, to an address the owner configures, so a copy
 * survives the loss of the server's disk. Off unless both {@code COMS_BACKUP_MAIL_TO} and
 * {@code COMS_BACKUP_MAIL_PASSPHRASE} (20+ characters) are set; an unencrypted dump is never sent.
 *
 * <p>The dump holds members' names, student numbers, phone numbers and password hashes, so the
 * passphrase and the full recipient address never reach the logs.
 */
@Service
public class BackupMailJob {

    private static final Logger log = LoggerFactory.getLogger(BackupMailJob.class);
    static final int MIN_PASSPHRASE_LENGTH = 20;
    static final long MIN_DUMP_BYTES = 1024;
    static final Duration MAX_DUMP_AGE = Duration.ofHours(36);
    static final Duration STALE_AFTER = Duration.ofDays(3);
    /** Headers, body text and MIME framing on top of the encoded attachment. */
    private static final long MESSAGE_MARGIN_BYTES = 4096;
    private static final String SENDER_NAME = "KW COM's";

    private static final java.util.regex.Pattern SAFE_PASSPHRASE = java.util.regex.Pattern.compile("[A-Za-z0-9._\\-+=/@:,]+");

    private final BackupMailStateRepository stateRepository;
    private final JavaMailSender mailSender;
    private final Clock clock;
    private final boolean mailEnabled;
    private final String from;
    private final String to;
    private final String passphrase;
    private final Path dir;
    private final long maxBytes;
    private final boolean active;

    public BackupMailJob(BackupMailStateRepository stateRepository, JavaMailSender mailSender, Clock clock,
                         @Value("${mail.enabled:false}") boolean mailEnabled,
                         @Value("${mail.from:no-reply@coms.kw.ac.kr}") String from,
                         @Value("${coms.backup-mail.to:}") String to,
                         @Value("${coms.backup-mail.passphrase:}") String passphrase,
                         @Value("${coms.backup-mail.dir:/coms-backups}") String dir,
                         @Value("${coms.backup-mail.max-bytes:25165824}") long maxBytes) {
        this.stateRepository = stateRepository;
        this.mailSender = mailSender;
        this.clock = clock;
        this.mailEnabled = mailEnabled;
        this.from = from;
        this.to = to == null ? "" : to.trim();
        this.passphrase = passphrase == null ? "" : passphrase;
        this.dir = Path.of(dir);
        this.maxBytes = maxBytes;
        this.active = decideActive();
    }

    private boolean decideActive() {
        if (!passphrase.isEmpty() && !passphrase.equals(passphrase.strip())) {
            log.warn("Backup mail is off: COMS_BACKUP_MAIL_PASSPHRASE has leading or trailing whitespace, "
                    + "which .env handling may or may not keep; remove it.");
            return false;
        }
        boolean hasTo = !to.isEmpty();
        boolean hasPass = !passphrase.isEmpty();
        if (!hasTo && !hasPass) {
            return false; // not configured: stay quiet
        }
        if (hasTo != hasPass) {
            log.warn("Backup mail is off: set both COMS_BACKUP_MAIL_TO and COMS_BACKUP_MAIL_PASSPHRASE (only {} is set).",
                    hasTo ? "the recipient" : "the passphrase");
            return false;
        }
        if (passphrase.length() < MIN_PASSPHRASE_LENGTH) {
            log.warn("Backup mail is off: COMS_BACKUP_MAIL_PASSPHRASE must be at least {} characters.", MIN_PASSPHRASE_LENGTH);
            return false;
        }
        if (!mailEnabled) {
            log.warn("Backup mail is off: MAIL_ENABLED is false, so no mail can be sent.");
            return false;
        }
        if (!SAFE_PASSPHRASE.matcher(passphrase).matches()) {
            // docker compose rewrites "$" in .env values and shells eat quotes and spaces, so the text in
            // .env may not be what the server uses. Not refused, but the first mail must be test-decrypted.
            log.warn("Backup mail: the passphrase has characters other than letters, digits and . _ - + = / @ : , "
                    + "which .env/compose handling can alter. Use `openssl rand -hex 32` and test-decrypt the first mail.");
        }
        return true;
    }

    @PostConstruct
    void logStartup() {
        if (active) {
            log.info("Backup mail enabled: newest daily dump goes encrypted to {} once a day.", mask(to));
        }
    }

    boolean isActive() { return active; }

    /** Daily, after the dump is normally written. Never throws: a failure waits for the next run. */
    @Scheduled(cron = "${coms.backup-mail.cron:0 30 7 * * *}", zone = "Asia/Seoul")
    public synchronized void run() {
        if (!active) {
            return;
        }
        try {
            runOnce();
        } catch (Exception e) {
            log.warn("Backup mail run failed, will retry next run: {}", describe(e));
        }
    }

    private void runOnce() throws Exception {
        LocalDateTime now = LocalDateTime.now(clock);
        BackupMailState state = stateRepository.findById(BackupMailState.SINGLETON_ID)
                .orElseGet(() -> stateRepository.save(new BackupMailState(now)));

        // A failure to list or send must not hide a long silence: the stale notice is still evaluated.
        try {
            Path file = newestEligible();
            String fileName = file == null ? null : file.getFileName().toString();
            if (file != null && !fileName.equals(state.getLastSentFile()) && !fileName.equals(state.getLastNoticeFile())) {
                send(file, state, now);
                return;
            }
        } catch (Exception e) {
            log.warn("Backup mail could not be sent this run, will retry next run: {}", describe(e));
        }
        try {
            notifyIfStale(state, now);
        } catch (Exception e) {
            log.warn("Backup mail stale notice could not be sent: {}", describe(e));
        }
    }

    /** Size of the whole mail: AES-CBC padded ciphertext + salt header, base64 (4/3), plus framing. */
    static long estimatedMessageBytes(long plainSize) {
        long encrypted = 16 + (plainSize / 16 + 1) * 16;
        long base64 = (encrypted + 2) / 3 * 4;
        long lineBreaks = (base64 / 76 + 1) * 2; // CRLF after every 76 characters
        return base64 + lineBreaks + MESSAGE_MARGIN_BYTES;
    }

    /** Newest regular (not symlink) daily dump, written within 36 hours, at least 1 KB. */
    private Path newestEligible() throws IOException {
        if (!Files.isDirectory(dir)) {
            log.warn("Backup mail: backup directory {} is not mounted.", dir);
            return null;
        }
        Instant oldest = clock.instant().minus(MAX_DUMP_AGE);
        Path best = null;
        Instant bestTime = null;
        try (DirectoryStream<Path> stream = Files.newDirectoryStream(dir, "daily-*.dump")) {
            for (Path p : stream) {
                BasicFileAttributes a = Files.readAttributes(p, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
                Instant modified = a.lastModifiedTime().toInstant();
                if (!a.isRegularFile() || a.size() < MIN_DUMP_BYTES || modified.isBefore(oldest)) {
                    continue;
                }
                if (bestTime == null || modified.isAfter(bestTime)) {
                    best = p;
                    bestTime = modified;
                }
            }
        }
        return best;
    }

    private void send(Path file, BackupMailState state, LocalDateTime now) throws Exception {
        String name = file.getFileName().toString();
        long size = Files.size(file);
        if (estimatedMessageBytes(size) > maxBytes) {
            log.warn("Backup mail: {} is {} bytes, its mail would exceed the {} byte limit; sending a notice instead.", name, size, maxBytes);
            deliver("[COM's] DB 백업이 너무 커서 메일로 보내지 못했습니다",
                    "서버의 최신 DB 백업 " + name + " (" + size + " 바이트)이 암호화·인코딩하면 메일 크기 한도("
                            + maxBytes + " 바이트)를 넘어 첨부하지 못했습니다.\n"
                            + "서버의 coms-backups 폴더에서 직접 복사해 두세요.\n", null, null);
            // A notice is not a delivered backup: only the notice marker moves, so the 3-day alarm still fires.
            state.markNotice(name);
            stateRepository.save(state);
            return;
        } else {
            byte[] plain = Files.readAllBytes(file);
            String sha = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(plain));
            byte[] enc = OpensslCompatibleCrypto.encrypt(plain, passphrase);
            String encName = name + ".enc";
            deliver("[COM's] DB 백업 " + name,
                    "오늘의 DB 백업을 암호화해 첨부했습니다.\n\n"
                            + "파일 이름: " + name + "\n"
                            + "크기: " + size + " 바이트\n"
                            + "원본 SHA-256: " + sha + "\n\n"
                            + "복호화 (비밀번호는 서버의 환경 파일(.env)에 있고 이 메일에는 없습니다).\n"
                            + "복호화한 파일은 암호화되지 않은 회원 개인정보입니다. 본인만 읽을 수 있는 폴더에서 아래 세 줄을 실행하세요:\n"
                            + "umask 077\n"
                            + "mkdir -p ~/restore && cd ~/restore\n"
                            + "openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -in " + encName
                            + " -out " + name + "\n\n"
                            + "복호화한 뒤 shasum -a 256 " + name + " 값이 위 SHA-256과 같은지 꼭 확인하세요. "
                            + "다르면 파일이 바뀐 것이니 쓰지 마세요.\n"
                            + "복원이 끝나면 복호화한 " + name + " 파일을 지우세요.\n"
                            + "복원 방법은 docs/operations/backup-and-rollback.md를 보세요. "
                            + "업로드 파일은 이 메일에 들어 있지 않습니다.\n",
                    encName, enc);
        }
        // Send first, record second. If the record fails (or the JVM dies between the two) the same
        // file is mailed again on the next run: a duplicate is harmless, a backup that is never sent is not.
        state.markSent(name, now);
        stateRepository.save(state);
        log.info("Backup mail: handled {} ({} bytes) for {}.", name, size, mask(to));
    }

    private void notifyIfStale(BackupMailState state, LocalDateTime now) throws Exception {
        LocalDateTime base = state.getLastSentAt() != null ? state.getLastSentAt() : state.getCreatedAt();
        LocalDate today = now.toLocalDate();
        if (now.isBefore(base.plus(STALE_AFTER)) || today.equals(state.getLastStaleNoticeDate())) {
            return;
        }
        log.warn("Backup mail: no new backup mailed since {}.", base);
        deliver("[COM's] DB 백업 메일이 3일 넘게 없습니다",
                "마지막으로 백업을 보낸 때: " + base + "\n"
                        + "서버에서 매일 백업이 만들어지지 않고 있을 수 있습니다. "
                        + "db-backup 서비스와 coms-backups 폴더를 확인하세요.\n", null, null);
        state.markStaleNotice(today);
        stateRepository.save(state);
    }

    private void deliver(String subject, String text, String attachmentName, byte[] attachment) throws Exception {
        MimeMessage message = mailSender.createMimeMessage();
        MimeMessageHelper helper = new MimeMessageHelper(message, attachment != null, "UTF-8");
        helper.setFrom(new InternetAddress(from, SENDER_NAME, "UTF-8"));
        helper.setTo(to);
        helper.setSubject(subject);
        helper.setText(text, false);
        if (attachment != null) {
            helper.addAttachment(attachmentName, new ByteArrayResource(attachment), "application/octet-stream");
        }
        mailSender.send(message);
    }

    /**
     * Only the exception class: SMTP and DB messages can echo the recipient (with or without a display name)
     * or other private values, so the message text is never logged.
     */
    private static String describe(Exception e) {
        return e.getClass().getSimpleName();
    }

    private static String mask(String configured) {
        int lt = configured.indexOf('<');
        int gt = configured.indexOf('>', lt + 1);
        String email = lt >= 0 && gt > lt ? configured.substring(lt + 1, gt).trim() : configured;
        int at = email.indexOf('@');
        if (at <= 0) {
            return "***";
        }
        return email.substring(0, Math.min(3, at)) + "***" + email.substring(at);
    }
}
