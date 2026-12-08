package com.coms.backend.repository;

import com.coms.backend.domain.GroupReadState;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;

public interface GroupReadStateRepository extends JpaRepository<GroupReadState, Long> {
    Optional<GroupReadState> findByGroupIdAndStudentId(Long groupId, String studentId);
    void deleteByStudentId(String studentId);
}
