package com.coms.backend.webpush;

import com.coms.backend.domain.WebPushVapidKey;
import com.coms.backend.repository.WebPushVapidKeyRepository;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.transaction.PlatformTransactionManager;

import java.security.KeyPair;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class WebPushKeyServiceTest {

    private final WebPushVapidKeyRepository repository = mock(WebPushVapidKeyRepository.class);
    private final PlatformTransactionManager tx = mock(PlatformTransactionManager.class);

    private static WebPushVapidKey row() {
        KeyPair pair = WebPushCrypto.generateKeyPair();
        return new WebPushVapidKey(WebPushCrypto.b64(WebPushCrypto.publicKeyBytes(pair.getPublic())),
                WebPushCrypto.b64(WebPushCrypto.privateKeyBytes(pair.getPrivate())));
    }

    @Test
    void generatesOnceStoresItAndKeepsServingTheSameKey() {
        when(repository.findById(WebPushVapidKey.SINGLETON_ID)).thenReturn(Optional.empty())
                .thenReturn(Optional.of(row()));
        WebPushKeyService service = new WebPushKeyService(repository, tx, "", "");

        String first = service.keys().publicKey();
        String second = service.keys().publicKey();

        assertThat(second).isEqualTo(first);
        verify(repository, times(1)).saveAndFlush(any(WebPushVapidKey.class));
    }

    @Test
    void anExistingRowIsUsedWithoutWriting() {
        WebPushVapidKey existing = row();
        when(repository.findById(WebPushVapidKey.SINGLETON_ID)).thenReturn(Optional.of(existing));
        WebPushKeyService service = new WebPushKeyService(repository, tx, "", "");

        assertThat(service.keys().publicKey()).isEqualTo(existing.getPublicKey());
        verify(repository, never()).saveAndFlush(any());
    }

    @Test
    void losingTheInsertRaceFallsBackToTheWinnersKey() {
        WebPushVapidKey winner = row();
        when(repository.findById(WebPushVapidKey.SINGLETON_ID)).thenReturn(Optional.empty()).thenReturn(Optional.of(winner));
        when(repository.saveAndFlush(any())).thenThrow(new DataIntegrityViolationException("duplicate"));
        WebPushKeyService service = new WebPushKeyService(repository, tx, "", "");

        assertThat(service.keys().publicKey()).isEqualTo(winner.getPublicKey());
    }

    @Test
    void environmentKeysWinAndTouchNoTable() {
        WebPushVapidKey configured = row();
        WebPushKeyService service = new WebPushKeyService(repository, tx, configured.getPublicKey(), configured.getPrivateKey());

        assertThat(service.keys().publicKey()).isEqualTo(configured.getPublicKey());
        verify(repository, never()).findById(any());
    }
}
