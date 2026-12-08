package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.LocalDateTime;

/** The site's generated VAPID key pair. Single row (id = 1) so every instance shares one key. */
@Entity
@Table(name = "web_push_vapid_keys")
public class WebPushVapidKey {

    public static final long SINGLETON_ID = 1L;

    @Id
    private Long id = SINGLETON_ID;

    @Column(name = "public_key", nullable = false, length = 128)
    private String publicKey;

    @Column(name = "private_key", nullable = false, length = 128)
    private String privateKey;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt = LocalDateTime.now();

    protected WebPushVapidKey() {
    }

    public WebPushVapidKey(String publicKey, String privateKey) {
        this.publicKey = publicKey;
        this.privateKey = privateKey;
    }

    public Long getId() { return id; }
    public String getPublicKey() { return publicKey; }
    public String getPrivateKey() { return privateKey; }
}
