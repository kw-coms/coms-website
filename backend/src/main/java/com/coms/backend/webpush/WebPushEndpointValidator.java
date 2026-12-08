package com.coms.backend.webpush;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * SSRF guard: the server POSTs to whatever endpoint a member registers, so only the push services
 * browsers actually use are allowed. Everything else (other hosts, IP literals, ports, userinfo,
 * plain http) is refused.
 */
public final class WebPushEndpointValidator {

    private static final int MAX_LENGTH = 1000;
    private static final Pattern HOST = Pattern.compile("[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+");
    private static final List<String> EXACT_HOSTS = List.of(
            "fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com");
    // wns2-*.notify.windows.com is covered by the *.notify.windows.com suffix.
    private static final List<String> HOST_SUFFIXES = List.of(
            ".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com");

    private WebPushEndpointValidator() {
    }

    public static boolean isAllowed(String endpoint) {
        if (endpoint == null || endpoint.isEmpty() || endpoint.length() > MAX_LENGTH) {
            return false;
        }
        URI uri;
        try {
            uri = new URI(endpoint);
        } catch (URISyntaxException e) {
            return false;
        }
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getRawUserInfo() != null
                || uri.getRawFragment() != null || (uri.getPort() != -1 && uri.getPort() != 443)) {
            return false;
        }
        String host = uri.getHost();
        if (host == null) {
            return false;
        }
        host = host.toLowerCase(Locale.ROOT);
        if (!HOST.matcher(host).matches() || host.matches("[0-9.]+")) {
            return false;
        }
        return EXACT_HOSTS.contains(host) || HOST_SUFFIXES.stream().anyMatch(host::endsWith);
    }

    /**
     * Canonical form of an allowed endpoint: lower-case scheme and host, default port dropped. Stored
     * and sent to in this form, and the VAPID audience is its origin, so a mixed-case host cannot
     * yield an audience a provider would not recognise.
     */
    public static String normalize(String endpoint) {
        URI uri = URI.create(endpoint);
        String query = uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery();
        return "https://" + uri.getHost().toLowerCase(Locale.ROOT) + uri.getRawPath() + query;
    }

    /** RFC 6454 origin of a normalized endpoint, used as the VAPID {@code aud} claim. */
    public static String origin(String normalizedEndpoint) {
        URI uri = URI.create(normalizedEndpoint);
        return uri.getScheme() + "://" + uri.getHost();
    }

    /** Subscription keys: p256dh is a P-256 point on the curve, auth is 16 random bytes. */
    public static boolean areKeysValid(String p256dh, String auth) {
        try {
            WebPushCrypto.publicKey(WebPushCrypto.unb64(p256dh));
            return WebPushCrypto.unb64(auth).length == WebPushCrypto.AUTH_SECRET_LENGTH;
        } catch (RuntimeException e) {
            return false;
        }
    }
}
