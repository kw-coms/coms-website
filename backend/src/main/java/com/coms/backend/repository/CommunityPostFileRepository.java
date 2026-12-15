package com.coms.backend.repository;

import com.coms.backend.domain.CommunityPostFile;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;

public interface CommunityPostFileRepository extends JpaRepository<CommunityPostFile, Long> {
    List<CommunityPostFile> findByPostIdOrderByPositionAsc(Long postId);
    List<CommunityPostFile> findByPostIdInOrderByPositionAsc(Collection<Long> postIds);
    void deleteByPostId(Long postId);

    @Query("select coalesce(sum(e.fileSize), 0) from CommunityPostFile e where e.postId in (select p.id from CommunityPost p where p.authorStudentId = :studentId)")
    long sumFileSizeByAuthor(@Param("studentId") String studentId);
}
