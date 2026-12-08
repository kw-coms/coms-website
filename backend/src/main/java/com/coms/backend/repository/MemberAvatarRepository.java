package com.coms.backend.repository;

import com.coms.backend.domain.MemberAvatar;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface MemberAvatarRepository extends JpaRepository<MemberAvatar, String> {
    @Query("select a.smallName from MemberAvatar a")
    List<String> allSmallNames();

    @Query("select a.largeName from MemberAvatar a")
    List<String> allLargeNames();
}
