package com.coms.backend.webpush;

import com.coms.backend.domain.WebPushVapidKey;
import com.coms.backend.repository.WebPushVapidKeyRepository;
import org.junit.jupiter.api.Test;

import java.security.KeyPair;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class WebPushKeyServiceTest {

    private final WebPushVapidKeyRepository repository = mock(WebPushVapidKeyRepository.class);

    private static WebPushVapidKey row() {
        KeyPair pair = WebPushCrypto.generateKeyPair();
        return new WebPushVapidKey(WebPushCrypto.b64(WebPushCrypto.publicKeyBytes(pair.getPublic())),
                WebPushCrypto.b64(WebPushCrypto.privateKeyBytes(pair.getPrivate())));
    }

    @Test
    void generatesOnceStoresItAndKeepsServingTheSameKey() {
        when(repository.findById(WebPushVapidKey.SINGLETON_ID)).thenReturn(Optional.empty())
                .thenReturn(Optional.of(row()));
        when(repository.insertIfAbsent(anyLong(), any(), any(), any())).thenReturn(1);
        WebPushKeyService service = new WebPushKeyService(repository, "", "");

        String first = service.keys().publicKey();
        String second = service.keys().publicKey();

        assertThat(second).isEqualTo(first);
        verify(repository, times(1)).insertIfAbsent(anyLong(), any(), any(), any());
    }

    @Test
    void anExistingRowIsUsedWithoutWriting() {
        WebPushVapidKey existing = row();
        when(repository.findById(WebPushVapidKey.SINGLETON_ID)).thenReturn(Optional.of(existing));
        WebPushKeyService service = new WebPushKeyService(repository, "", "");

        assertThat(service.keys().publicKey()).isEqualTo(existing.getPublicKey());
        verify(repository, never()).insertIfAbsent(anyLong(), any(), any(), any());
    }

    @Test
    void losingTheInsertRaceServesTheWinnersKeyNotItsOwn() {
        WebPushVapidKey winner = row();
        when(repository.findById(WebPushVapidKey.SINGLETON_ID)).thenReturn(Optional.empty()).thenReturn(Optional.of(winner));
        when(repository.insertIfAbsent(anyLong(), any(), any(), any())).thenReturn(0);
        WebPushKeyService service = new WebPushKeyService(repository, "", "");

        assertThat(service.keys().publicKey()).isEqualTo(winner.getPublicKey());
    }

    @Test
    void environmentKeysWinAndTouchNoTable() {
        WebPushVapidKey configured = row();
        WebPushKeyService service = new WebPushKeyService(repository, configured.getPublicKey(), configured.getPrivateKey());

        assertThat(service.keys().publicKey()).isEqualTo(configured.getPublicKey());
        verify(repository, never()).findById(any());
    }

    @Test
    void aHalfSetOverrideFailsStartupInsteadOfFallingBackToTheDatabase() {
        WebPushVapidKey configured = row();

        assertThatThrownBy(() -> new WebPushKeyService(repository, configured.getPublicKey(), ""))
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> new WebPushKeyService(repository, "", configured.getPrivateKey()))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void keysFromDifferentPairsOrNotOnTheCurveFailStartup() {
        WebPushVapidKey a = row();
        WebPushVapidKey b = row();

        assertThatThrownBy(() -> new WebPushKeyService(repository, a.getPublicKey(), b.getPrivateKey()))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("match");
        assertThatThrownBy(() -> new WebPushKeyService(repository, WebPushCrypto.b64(new byte[65]), a.getPrivateKey()))
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> new WebPushKeyService(repository, "not-a-key", "not-a-key"))
                .isInstanceOf(IllegalStateException.class);
    }
}
