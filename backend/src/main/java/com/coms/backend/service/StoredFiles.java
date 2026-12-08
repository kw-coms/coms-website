package com.coms.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.List;

/**
 * Files that follow a row's transaction, as album photos do: files written for a row go again if the transaction
 * does not commit, and files a row stops pointing at go only once it has committed, so a rollback never loses them.
 */
final class StoredFiles {
    private static final Logger log = LoggerFactory.getLogger(StoredFiles.class);

    private StoredFiles() {}

    /** Stores each JPEG under {@code prefix}; inside a transaction they are removed again on rollback. */
    static List<String> store(StorageService storage, String prefix, List<byte[]> jpegs) {
        List<String> written = new ArrayList<>();
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    if (status != STATUS_COMMITTED) written.forEach(name -> deleteQuietly(storage, name));
                }
            });
        }
        try {
            for (byte[] jpeg : jpegs) written.add(storage.storeBytes(jpeg, "jpg", prefix));
        } catch (IOException e) {
            written.forEach(name -> deleteQuietly(storage, name));
            throw new UncheckedIOException(e);
        }
        return written;
    }

    static void deleteAfterCommit(StorageService storage, List<String> names) {
        List<String> present = names.stream().filter(name -> name != null && !name.isBlank()).toList();
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    present.forEach(name -> deleteQuietly(storage, name));
                }
            });
        } else {
            present.forEach(name -> deleteQuietly(storage, name));
        }
    }

    private static void deleteQuietly(StorageService storage, String name) {
        try {
            storage.delete(name);
        } catch (RuntimeException e) {
            log.warn("Could not delete stored file {}", name, e);
        }
    }
}
