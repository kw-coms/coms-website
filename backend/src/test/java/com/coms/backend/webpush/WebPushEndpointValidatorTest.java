package com.coms.backend.webpush;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.Arrays;

import static org.assertj.core.api.Assertions.assertThat;

class WebPushEndpointValidatorTest {

    @ParameterizedTest
    @ValueSource(strings = {
            "https://fcm.googleapis.com/fcm/send/abc",
            "https://updates.push.services.mozilla.com/wpush/v2/abc",
            "https://autopush.push.services.mozilla.com/wpush/v2/abc",
            "https://web.push.apple.com/QAbc",
            "https://api.push.apple.com/3/device/abc",
            "https://wns2-par02p.notify.windows.com/w/?token=abc",
            "https://db5p.notify.windows.com/w/?token=abc",
            "https://FCM.googleapis.com:443/fcm/send/abc",
    })
    void knownPushServicesAreAllowed(String endpoint) {
        assertThat(WebPushEndpointValidator.isAllowed(endpoint)).as(endpoint).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "http://fcm.googleapis.com/fcm/send/abc",
            "https://example.com/push",
            "https://fcm.googleapis.com.evil.com/x",
            "https://evilfcm.googleapis.com/x",
            "https://notify.windows.com/x",
            "https://evil.com/.notify.windows.com",
            "https://fcm.googleapis.com@evil.com/x",
            "https://user:pw@fcm.googleapis.com/x",
            "https://fcm.googleapis.com:8443/x",
            "https://fcm.googleapis.com./x",
            "https://127.0.0.1/x",
            "https://[::1]/x",
            "https://169.254.169.254/latest/meta-data",
            "https://localhost/x",
            "https://fcm.googleapis.com/x#frag",
            "ftp://fcm.googleapis.com/x",
            "file:///etc/passwd",
            "https:///x",
            "https://fcm.googleapis.com\\@evil.com/x",
            "",
            "not a url",
    })
    void everythingElseIsBlocked(String endpoint) {
        assertThat(WebPushEndpointValidator.isAllowed(endpoint)).as(endpoint).isFalse();
    }

    @Test
    void endpointsAreStoredAndAddressedInCanonicalForm() {
        assertThat(WebPushEndpointValidator.normalize("https://FCM.Googleapis.com:443/fcm/send/AbC?x=1"))
                .isEqualTo("https://fcm.googleapis.com/fcm/send/AbC?x=1");
        assertThat(WebPushEndpointValidator.origin("https://fcm.googleapis.com/fcm/send/AbC"))
                .isEqualTo("https://fcm.googleapis.com");
    }

    @Test
    void nullAndOversizedEndpointsAreBlocked() {
        assertThat(WebPushEndpointValidator.isAllowed(null)).isFalse();
        char[] long1 = new char[1001];
        Arrays.fill(long1, 'a');
        assertThat(WebPushEndpointValidator.isAllowed("https://fcm.googleapis.com/" + new String(long1))).isFalse();
    }

    @Test
    void keysMustBeAnOnCurvePointAndSixteenAuthBytes() {
        String p256dh = WebPushCrypto.b64(WebPushCrypto.publicKeyBytes(WebPushCrypto.generateKeyPair().getPublic()));
        String auth = WebPushCrypto.b64(new byte[16]);

        assertThat(WebPushEndpointValidator.areKeysValid(p256dh, auth)).isTrue();
        assertThat(WebPushEndpointValidator.areKeysValid(p256dh, WebPushCrypto.b64(new byte[15]))).isFalse();
        assertThat(WebPushEndpointValidator.areKeysValid(WebPushCrypto.b64(new byte[65]), auth)).isFalse();
        assertThat(WebPushEndpointValidator.areKeysValid("%%%", auth)).isFalse();
    }
}
