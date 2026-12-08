package com.coms.backend.repository;

import com.coms.backend.domain.RoomPresencePref;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;

public interface RoomPresencePrefRepository extends JpaRepository<RoomPresencePref, String> {
    List<RoomPresencePref> findByStudentIdIn(Collection<String> studentIds);
}
