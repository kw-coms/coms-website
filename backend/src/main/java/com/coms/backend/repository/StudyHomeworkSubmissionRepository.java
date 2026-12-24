package com.coms.backend.repository;

import com.coms.backend.domain.StudyHomeworkSubmission;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.*;

public interface StudyHomeworkSubmissionRepository extends JpaRepository<StudyHomeworkSubmission, Long> {
    Optional<StudyHomeworkSubmission> findBySessionIdAndStudentId(Long sessionId, String studentId);
    List<StudyHomeworkSubmission> findBySessionIdIn(Collection<Long> sessionIds);
    void deleteBySessionIdAndStudentId(Long sessionId, String studentId);
    void deleteBySessionId(Long sessionId);
    void deleteByStudentId(String studentId);
}
