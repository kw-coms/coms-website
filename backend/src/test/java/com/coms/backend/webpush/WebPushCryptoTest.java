package com.coms.backend.webpush;

import org.junit.jupiter.api.Test;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.Signature;
import java.util.Arrays;
import java.util.Base64;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class WebPushCryptoTest {

    // RFC 8291 section 5 / appendix A.
    private static final String AS_PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw";
    private static final String AS_PUBLIC = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
    private static final String UA_PUBLIC = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
    private static final String AUTH = "BTBZMqHH6r4Tts7J_aSIgg";
    private static final String SALT = "DGv6ra1nlYgDCS1FRnbzlw";
    private static final String EXPECTED_BODY =
            "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN";

    @Test
    void encryptionMatchesTheRfc8291TestVector() {
        KeyPair sender = new KeyPair(WebPushCrypto.publicKey(WebPushCrypto.unb64(AS_PUBLIC)),
                WebPushCrypto.privateKey(WebPushCrypto.unb64(AS_PRIVATE)));

        byte[] body = WebPushCrypto.encrypt("When I grow up, I want to be a watermelon".getBytes(StandardCharsets.US_ASCII),
                WebPushCrypto.unb64(UA_PUBLIC), WebPushCrypto.unb64(AUTH), sender, WebPushCrypto.unb64(SALT));

        // 86-byte header + 41 plaintext + delimiter + 16-byte tag (the RFC example prints Content-Length 145, a slip).
        assertThat(body).hasSize(144);
        assertThat(WebPushCrypto.b64(body)).isEqualTo(EXPECTED_BODY);
    }

    @Test
    void vapidJwtVerifiesWithThePublicKey() throws Exception {
        KeyPair pair = WebPushCrypto.generateKeyPair();

        String jwt = WebPushCrypto.vapidJwt("https://fcm.googleapis.com", "https://coms.kw.ac.kr", 1_900_000_000L, pair.getPrivate());

        String[] parts = jwt.split("\\.");
        assertThat(parts).hasSize(3);
        assertThat(new String(WebPushCrypto.unb64(parts[0]), StandardCharsets.UTF_8)).isEqualTo("{\"typ\":\"JWT\",\"alg\":\"ES256\"}");
        assertThat(new String(WebPushCrypto.unb64(parts[1]), StandardCharsets.UTF_8))
                .isEqualTo("{\"aud\":\"https://fcm.googleapis.com\",\"exp\":1900000000,\"sub\":\"https://coms.kw.ac.kr\"}");
        byte[] raw = WebPushCrypto.unb64(parts[2]);
        assertThat(raw).hasSize(64);

        Signature verifier = Signature.getInstance("SHA256withECDSA");
        verifier.initVerify(WebPushCrypto.publicKey(WebPushCrypto.publicKeyBytes(pair.getPublic())));
        verifier.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII));
        assertThat(verifier.verify(rawToDer(raw))).isTrue();
    }

    @Test
    void publicKeysOffTheCurveAreRejected() {
        byte[] good = WebPushCrypto.unb64(UA_PUBLIC);
        byte[] offCurve = Arrays.copyOf(good, good.length);
        offCurve[64] ^= 1;

        assertThatThrownBy(() -> WebPushCrypto.publicKey(offCurve)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> WebPushCrypto.publicKey(Arrays.copyOf(good, 64))).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void generatedKeysRoundTripThroughTheirStoredForm() {
        KeyPair pair = WebPushCrypto.generateKeyPair();

        byte[] publicBytes = WebPushCrypto.publicKeyBytes(pair.getPublic());
        byte[] privateBytes = WebPushCrypto.privateKeyBytes(pair.getPrivate());

        assertThat(publicBytes).hasSize(65);
        assertThat(WebPushCrypto.publicKeyBytes(WebPushCrypto.publicKey(publicBytes))).isEqualTo(publicBytes);
        assertThat(WebPushCrypto.privateKeyBytes(WebPushCrypto.privateKey(privateBytes))).isEqualTo(privateBytes);
    }

    /** DER SEQUENCE { INTEGER r, INTEGER s } for the JDK's DER-only "SHA256withECDSA" verifier. */
    private static byte[] rawToDer(byte[] raw) {
        byte[] r = derInteger(Arrays.copyOfRange(raw, 0, 32));
        byte[] s = derInteger(Arrays.copyOfRange(raw, 32, 64));
        byte[] der = new byte[2 + r.length + s.length];
        der[0] = 0x30;
        der[1] = (byte) (r.length + s.length);
        System.arraycopy(r, 0, der, 2, r.length);
        System.arraycopy(s, 0, der, 2 + r.length, s.length);
        return der;
    }

    private static byte[] derInteger(byte[] unsigned) {
        byte[] value = new BigInteger(1, unsigned).toByteArray();
        byte[] out = new byte[2 + value.length];
        out[0] = 0x02;
        out[1] = (byte) value.length;
        System.arraycopy(value, 0, out, 2, value.length);
        return out;
    }
}
