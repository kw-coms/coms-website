package com.coms.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.List;
import java.util.Objects;

/** File lifecycle for record photos and cohort covers, like AlbumService: new files go if the transaction rolls back, replaced ones only once it commits. */
final class RecordFiles {
    private static final Logger log = LoggerFactory.getLogger(RecordFiles.class);

    private RecordFiles() {}

    /** Removes {@code written} again if the surrounding transaction rolls back. */
    static void deleteOnRollback(StorageService storage, List<String> written) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status == STATUS_ROLLED_BACK) { // UNKNOWN: the commit may have happened, leave them to the sweeper
                    written.forEach(name -> deleteQuietly(storage, name));
                }
            }
        });
    }

    /** Removes {@code names} once the surrounding transaction has committed (at once without one). */
    static void deleteAfterCommit(StorageService storage, List<String> names) {
        List<String> existing = names.stream().filter(Objects::nonNull).toList();
        AfterCommit.run(() -> existing.forEach(name -> deleteQuietly(storage, name)));
    }

    private static void deleteQuietly(StorageService storage, String name) {
        try {
            storage.delete(name);
        } catch (RuntimeException e) {
            // The daily sweep picks it up.
            log.warn("Could not delete record file {}", name, e);
        }
    }
}
