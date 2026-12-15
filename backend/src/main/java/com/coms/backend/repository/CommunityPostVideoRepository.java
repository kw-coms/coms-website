package com.coms.backend.repository;

import com.coms.backend.domain.CommunityPostVideo;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;

public interface CommunityPostVideoRepository extends JpaRepository<CommunityPostVideo, Long> {
    List<CommunityPostVideo> findByPostIdOrderByPositionAsc(Long postId);
    List<CommunityPostVideo> findByPostIdInOrderByPositionAsc(Collection<Long> postIds);
    void deleteByPostId(Long postId);

    @Query("select coalesce(sum(e.fileSize), 0) from CommunityPostVideo e where e.postId in (select p.id from CommunityPost p where p.authorStudentId = :studentId)")
    long sumFileSizeByAuthor(@Param("studentId") String studentId);
}
