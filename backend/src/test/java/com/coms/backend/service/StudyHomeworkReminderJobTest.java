package com.coms.backend.service;

import org.junit.jupiter.api.Test;
import java.util.List;
import static org.mockito.Mockito.*;

class StudyHomeworkReminderJobTest {
    @Test void aFailingRoundDoesNotStopTheOthers() {
        StudyHomeworkService homework = mock(StudyHomeworkService.class);
        when(homework.dueSoon()).thenReturn(List.of(1L, 2L, 3L));
        when(homework.remind(2L)).thenThrow(new IllegalStateException("boom"));
        new StudyHomeworkReminderJob(homework).run();
        verify(homework).remind(1L);
        verify(homework).remind(3L);
    }
}
