package com.coms.backend.webpush;

import com.coms.backend.domain.WebPushVapidKey;
import com.coms.backend.repository.WebPushVapidKeyRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.security.KeyPair;
import java.security.PrivateKey;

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
    private final TransactionTemplate insertTransaction;
    private final String configuredPublic;
    private final String configuredPrivate;
    private volatile Keys cached;

    public WebPushKeyService(WebPushVapidKeyRepository repository,
                             PlatformTransactionManager transactionManager,
                             @Value("${web-push.vapid.public-key:}") String configuredPublic,
                             @Value("${web-push.vapid.private-key:}") String configuredPrivate) {
        this.repository = repository;
        this.insertTransaction = new TransactionTemplate(transactionManager);
        this.insertTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.configuredPublic = configuredPublic == null ? "" : configuredPublic.trim();
        this.configuredPrivate = configuredPrivate == null ? "" : configuredPrivate.trim();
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
        if (!configuredPublic.isEmpty() && !configuredPrivate.isEmpty()) {
            return toKeys(configuredPublic, configuredPrivate);
        }
        WebPushVapidKey row = repository.findById(WebPushVapidKey.SINGLETON_ID).orElse(null);
        if (row == null) {
            KeyPair pair = WebPushCrypto.generateKeyPair();
            WebPushVapidKey fresh = new WebPushVapidKey(
                    WebPushCrypto.b64(WebPushCrypto.publicKeyBytes(pair.getPublic())),
                    WebPushCrypto.b64(WebPushCrypto.privateKeyBytes(pair.getPrivate())));
            try {
                insertTransaction.executeWithoutResult(status -> repository.saveAndFlush(fresh));
                log.info("Generated a new VAPID key pair for web push.");
            } catch (DataIntegrityViolationException raced) {
                // Another instance inserted first: use its row so everyone signs with the same key.
                log.info("VAPID key pair was created by another instance; using it.");
            }
            row = repository.findById(WebPushVapidKey.SINGLETON_ID).orElseThrow();
        }
        return toKeys(row.getPublicKey(), row.getPrivateKey());
    }

    private static Keys toKeys(String publicKey, String privateKey) {
        return new Keys(WebPushCrypto.privateKey(WebPushCrypto.unb64(privateKey)), publicKey);
    }
}
