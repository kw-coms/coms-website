package com.coms.backend.service;

import com.coms.backend.domain.ClubEvent;
import com.coms.backend.domain.ClubEventEntryFile;
import com.coms.backend.domain.Member;
import com.coms.backend.repository.ClubEventEntryFileRepository;
import com.coms.backend.repository.ClubEventEntryRepository;
import com.coms.backend.repository.ClubEventRepository;
import com.coms.backend.repository.ClubEventRsvpRepository;
import com.coms.backend.repository.ClubEventVoteRepository;
import com.coms.backend.repository.MemberRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;

/**
 * Event and entry deletion removes the stored files only after the rows are gone for good. Not
 * {@code @Transactional}: the point is what happens on a real commit and a real rollback.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:club-event-delete-files-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/club-event-delete-files"
})
@WithMockUser(username = "2026123456", roles = "ADMIN")
class ClubEventDeleteFilesTest {

    @Autowired
    private ClubEventService clubEventService;

    @Autowired
    private Clock clock;

    @MockitoSpyBean
    private ClubEventRepository clubEventRepository;

    @MockitoSpyBean
    private StorageService storageService;

    @Autowired
    private ClubEventEntryRepository entryRepository;

    @Autowired
    private ClubEventEntryFileRepository entryFileRepository;

    @Autowired
    private ClubEventVoteRepository voteRepository;

    @Autowired
    private ClubEventRsvpRepository rsvpRepository;

    @Autowired
    private MemberRepository memberRepository;

    @BeforeEach
    void setUp() {
        cleanUp();
        Member admin = new Member();
        admin.setStudentId("2026123456");
        admin.setName("관리자");
        admin.setEmail("2026123456@kw.ac.kr");
        admin.setPassword("encoded");
        admin.setEmailVerified(true);
        admin.setRole(Member.Role.ADMIN);
        memberRepository.save(admin);
    }

    @AfterEach
    void cleanUp() {
        reset(clubEventRepository);
        voteRepository.deleteAll();
        rsvpRepository.deleteAll();
        entryFileRepository.deleteAll();
        entryRepository.deleteAll();
        clubEventRepository.deleteAll();
        memberRepository.deleteAll();
    }

    @Test
    void failedEventDeletionKeepsTheEntryFiles() throws Exception {
        var event = eventWithEntry();
        String stored = storedNameOfOnlyEntry(event.id());
        clearInvocations(storageService);
        doThrow(new IllegalStateException("database went away")).when(clubEventRepository).delete(any(ClubEvent.class));

        assertThatThrownBy(() -> clubEventService.deleteEvent(event.id()))
                .isInstanceOf(IllegalStateException.class);

        // The rollback kept the event and its entry, so their files must still be there.
        assertThat(clubEventRepository.findById(event.id())).isPresent();
        verify(storageService, never()).delete(any());
        assertThat(storageService.load(stored).exists()).isTrue();
    }

    @Test
    void committedEventDeletionRemovesTheEntryFiles() throws Exception {
        var event = eventWithEntry();
        String stored = storedNameOfOnlyEntry(event.id());

        clubEventService.deleteEvent(event.id());

        assertThat(clubEventRepository.findById(event.id())).isEmpty();
        verify(storageService).delete(stored);
    }

    @Test
    void aFileThatCannotBeRemovedDoesNotFailTheCommittedDeletionOrSkipTheRest() throws Exception {
        var event = eventWithEntry("spring.pdf", "summer.pdf");
        Long entryId = entryRepository.findByClubEventIdOrderByPositionAscCreatedAtAsc(event.id()).get(0).getId();
        List<String> stored = entryFileRepository.findByEntryIdOrderByPositionAsc(entryId).stream()
                .map(ClubEventEntryFile::getStoredName).toList();
        assertThat(stored).hasSize(2);
        clearInvocations(storageService);
        doThrow(new IllegalStateException("disk went away")).when(storageService).delete(stored.get(0));

        clubEventService.deleteEvent(event.id());

        assertThat(clubEventRepository.findById(event.id())).isEmpty();
        verify(storageService).delete(stored.get(1));
    }

    private com.coms.backend.dto.ClubEventResponse eventWithEntry(String... filenames) throws Exception {
        LocalDateTime now = LocalDateTime.now(clock);
        var event = clubEventService.createEvent("회지 인기투표", null,
                now.minusHours(1), now.plusDays(1), "2026123456");
        List<org.springframework.web.multipart.MultipartFile> files = java.util.Arrays.stream(
                        filenames.length == 0 ? new String[]{"spring.pdf"} : filenames)
                .map(name -> (org.springframework.web.multipart.MultipartFile) new MockMultipartFile(
                        "file", name, "application/pdf", "%PDF-event".getBytes()))
                .toList();
        clubEventService.addEntry(event.id(), "봄호", "편집팀", null, null, null, null, null, files, "2026123456");
        return event;
    }

    private String storedNameOfOnlyEntry(Long eventId) {
        var entries = entryRepository.findByClubEventIdOrderByPositionAscCreatedAtAsc(eventId);
        assertThat(entries).hasSize(1);
        return entries.get(0).getStoredName();
    }
}
