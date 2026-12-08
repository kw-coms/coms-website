package com.coms.backend.repository;

import com.coms.backend.domain.MemberAvatar;
import org.springframework.data.jpa.repository.JpaRepository;

public interface MemberAvatarRepository extends JpaRepository<MemberAvatar, String> {
}
