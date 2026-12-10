package com.coms.backend.service;

import javax.crypto.Cipher;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;

/**
 * Produces the file format of {@code openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -md sha256}:
 * {@code "Salted__"} + 8 salt bytes + ciphertext, with key (32 bytes) and IV (16 bytes) taken from
 * one PBKDF2-HMAC-SHA256 run. The owner restores with the plain openssl tool.
 */
final class OpensslCompatibleCrypto {

    static final int ITERATIONS = 600_000;
    private static final byte[] MAGIC = "Salted__".getBytes(StandardCharsets.US_ASCII);
    private static final SecureRandom RANDOM = new SecureRandom();

    private OpensslCompatibleCrypto() {}

    static byte[] encrypt(byte[] plain, String passphrase) throws GeneralSecurityException {
        byte[] salt = new byte[8];
        RANDOM.nextBytes(salt);
        return encrypt(plain, passphrase, salt);
    }

    static byte[] encrypt(byte[] plain, String passphrase, byte[] salt) throws GeneralSecurityException {
        Cipher cipher = cipher(Cipher.ENCRYPT_MODE, passphrase, salt);
        byte[] body = cipher.doFinal(plain);
        byte[] out = new byte[MAGIC.length + salt.length + body.length];
        System.arraycopy(MAGIC, 0, out, 0, MAGIC.length);
        System.arraycopy(salt, 0, out, MAGIC.length, salt.length);
        System.arraycopy(body, 0, out, MAGIC.length + salt.length, body.length);
        return out;
    }

    /** Pure-Java inverse, used by tests when the openssl binary is not on PATH. */
    static byte[] decrypt(byte[] enc, String passphrase) throws GeneralSecurityException {
        if (enc.length < 16 || !Arrays.equals(Arrays.copyOf(enc, 8), MAGIC)) {
            throw new GeneralSecurityException("not an openssl salted file");
        }
        byte[] salt = Arrays.copyOfRange(enc, 8, 16);
        Cipher cipher = cipher(Cipher.DECRYPT_MODE, passphrase, salt);
        return cipher.doFinal(enc, 16, enc.length - 16);
    }

    private static Cipher cipher(int mode, String passphrase, byte[] salt) throws GeneralSecurityException {
        PBEKeySpec spec = new PBEKeySpec(passphrase.toCharArray(), salt, ITERATIONS, 48 * 8);
        try {
            byte[] keyAndIv = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
            Cipher cipher = Cipher.getInstance("AES/CBC/PKCS5Padding");
            cipher.init(mode, new SecretKeySpec(Arrays.copyOfRange(keyAndIv, 0, 32), "AES"),
                    new IvParameterSpec(Arrays.copyOfRange(keyAndIv, 32, 48)));
            return cipher;
        } finally {
            spec.clearPassword();
        }
    }
}
