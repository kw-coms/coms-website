package com.coms.backend.service;

import com.coms.backend.domain.ClubProject;
import com.coms.backend.domain.ClubProjectImage;
import com.coms.backend.repository.ClubProjectFileRepository;
import com.coms.backend.repository.ClubProjectImageRepository;
import com.coms.backend.repository.ClubProjectRepository;
import com.coms.backend.repository.MemberRepository;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionSynchronizationUtils;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.lang.reflect.Field;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class ClubProjectImageCleanupTest {
    @Test
    void secondUploadFailureDeletesTheFirstStoredBlob() throws Exception {
        ClubProjectRepository projects = mock(ClubProjectRepository.class);
        ClubProjectImageRepository images = mock(ClubProjectImageRepository.class);
        StorageService storage = mock(StorageService.class);
        ClubProject project = new ClubProject();
        Field id = ClubProject.class.getDeclaredField("id");
        id.setAccessible(true);
        id.set(project, 10L);
        when(projects.findById(10L)).thenReturn(Optional.of(project));
        when(images.findByClubProjectIdOrderByPositionAsc(10L)).thenReturn(List.of());
        when(images.save(any())).thenReturn(mock(ClubProjectImage.class));
        when(storage.storeImage(any(), any())).thenReturn("first-blob")
                .thenThrow(new IOException("disk full"));
        ClubProjectService service = new ClubProjectService(projects, mock(ClubProjectFileRepository.class),
                images, mock(com.coms.backend.repository.ClubProjectLikeRepository.class),
                mock(com.coms.backend.repository.ClubProjectCommentRepository.class),
                mock(MemberRepository.class), mock(ClubProjectCategoryService.class), storage,
                mock(CommunityTextService.class));
        byte[] png = java.util.Base64.getDecoder().decode(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lWQAAAAASUVORK5CYII=");
        var upload = new MockMultipartFile("images", "image.png", "image/png", png);

        assertThatThrownBy(() -> service.addImages(10L, List.of(upload, upload), null, true))
                .isInstanceOf(ResponseStatusException.class);
        verify(storage).delete("first-blob");
    }

    @Test
    void aBlobThatCannotBeRemovedAfterCommitDoesNotFailTheDeletionOrSkipTheRest() throws Exception {
        ClubProjectRepository projects = mock(ClubProjectRepository.class);
        ClubProjectImageRepository images = mock(ClubProjectImageRepository.class);
        ClubProjectFileRepository files = mock(ClubProjectFileRepository.class);
        StorageService storage = mock(StorageService.class);
        when(projects.findById(10L)).thenReturn(Optional.of(new ClubProject()));
        ClubProjectImage first = mock(ClubProjectImage.class);
        ClubProjectImage second = mock(ClubProjectImage.class);
        when(first.getStoredName()).thenReturn("first-blob");
        when(second.getStoredName()).thenReturn("second-blob");
        when(images.findByClubProjectIdOrderByPositionAsc(10L)).thenReturn(List.of(first, second));
        when(files.findByClubProjectIdOrderByPositionAsc(10L)).thenReturn(List.of());
        doThrow(new IllegalStateException("disk went away")).when(storage).delete("first-blob");
        ClubProjectService service = new ClubProjectService(projects, files,
                images, mock(com.coms.backend.repository.ClubProjectLikeRepository.class),
                mock(com.coms.backend.repository.ClubProjectCommentRepository.class),
                mock(MemberRepository.class), mock(ClubProjectCategoryService.class), storage,
                mock(CommunityTextService.class));

        TransactionSynchronizationManager.initSynchronization();
        try {
            service.delete(10L);
            // What the transaction manager does once the rows are committed.
            TransactionSynchronizationUtils.triggerAfterCommit();
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }

        verify(storage).delete("second-blob");
    }
}
