package com.coms.backend.webpush;

import com.coms.backend.domain.WebPushVapidKey;
import com.coms.backend.repository.WebPushVapidKeyRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyPair;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.Signature;
import java.time.LocalDateTime;

/**
 * The site's VAPID key pair. Taken from WEB_PUSH_VAPID_PUBLIC_KEY / WEB_PUSH_VAPID_PRIVATE_KEY when
 * both are set; otherwise generated on first use and stored in the database so restarts and every
 * instance share one key. The private key never leaves this class except as a {@link PrivateKey}
 * handed to the signer.
 */
@Service
public class WebPushKeyService {

    private static final Logger log = LoggerFactory.getLogger(WebPushKeyService.class);

    public record Keys(PrivateKey privateKey, String publicKey) {
    }

    private final WebPushVapidKeyRepository repository;
    private final String configuredPublic;
    private final String configuredPrivate;
    private volatile Keys cached;

    /**
     * Fails fast (the application does not start) when the environment override is half set or the
     * two halves are not a key pair: a browser would subscribe with the advertised public key while
     * every signature failed verification, and nobody would see an error.
     */
    public WebPushKeyService(WebPushVapidKeyRepository repository,
                             @Value("${web-push.vapid.public-key:}") String configuredPublic,
                             @Value("${web-push.vapid.private-key:}") String configuredPrivate) {
        this.repository = repository;
        this.configuredPublic = configuredPublic == null ? "" : configuredPublic.trim();
        this.configuredPrivate = configuredPrivate == null ? "" : configuredPrivate.trim();
        if (this.configuredPublic.isEmpty() != this.configuredPrivate.isEmpty()) {
            throw new IllegalStateException(
                    "WEB_PUSH_VAPID_PUBLIC_KEY and WEB_PUSH_VAPID_PRIVATE_KEY must be set together (or both left empty).");
        }
        if (!this.configuredPublic.isEmpty()) {
            cached = toKeys(this.configuredPublic, this.configuredPrivate);
        }
    }

    public Keys keys() {
        Keys keys = cached;
        if (keys != null) {
            return keys;
        }
        synchronized (this) {
            if (cached == null) {
                cached = load();
            }
            return cached;
        }
    }

    private Keys load() {
        WebPushVapidKey row = repository.findById(WebPushVapidKey.SINGLETON_ID).orElse(null);
        if (row == null) {
            KeyPair pair = WebPushCrypto.generateKeyPair();
            int inserted;
            try {
                inserted = repository.insertIfAbsent(WebPushVapidKey.SINGLETON_ID,
                        WebPushCrypto.b64(WebPushCrypto.publicKeyBytes(pair.getPublic())),
                        WebPushCrypto.b64(WebPushCrypto.privateKeyBytes(pair.getPrivate())),
                        LocalDateTime.now());
            } catch (DataIntegrityViolationException raced) {
                inserted = 0; // lost a race on the primary key: the winner's row stays as it is
            }
            log.info(inserted == 1 ? "Generated a new VAPID key pair for web push."
                    : "VAPID key pair was created by another instance; using it.");
            // Always serve the row that is stored, whoever won: every instance signs with one key.
            row = repository.findById(WebPushVapidKey.SINGLETON_ID).orElseThrow();
        }
        return toKeys(row.getPublicKey(), row.getPrivateKey());
    }

    /** Parses the pair and proves the halves belong together by signing and verifying with them. */
    static Keys toKeys(String publicKey, String privateKey) {
        try {
            PrivateKey signer = WebPushCrypto.privateKey(WebPushCrypto.unb64(privateKey));
            PublicKey verifier = WebPushCrypto.publicKey(WebPushCrypto.unb64(publicKey));
            byte[] probe = "coms-web-push-key-check".getBytes(StandardCharsets.UTF_8);
            Signature sign = Signature.getInstance("SHA256withECDSAinP1363Format");
            sign.initSign(signer);
            sign.update(probe);
            Signature verify = Signature.getInstance("SHA256withECDSAinP1363Format");
            verify.initVerify(verifier);
            verify.update(probe);
            if (!verify.verify(sign.sign())) {
                throw new IllegalStateException("The VAPID public key does not match the private key.");
            }
            return new Keys(signer, publicKey);
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            throw new IllegalStateException("The VAPID key pair is not a valid P-256 key pair.", e);
        }
    }
}
