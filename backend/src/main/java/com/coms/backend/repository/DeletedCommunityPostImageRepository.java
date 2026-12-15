package com.coms.backend.repository;

import com.coms.backend.domain.DeletedCommunityPostImage;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;

public interface DeletedCommunityPostImageRepository extends JpaRepository<DeletedCommunityPostImage, Long> {
    List<DeletedCommunityPostImage> findByDeletedPostIdOrderByPositionAsc(Long deletedPostId);
    List<DeletedCommunityPostImage> findByDeletedPostIdInOrderByPositionAsc(Collection<Long> deletedPostIds);
    boolean existsByStoredName(String storedName);
    void deleteByDeletedPostId(Long deletedPostId);
    /** Bytes of this author's archived attachments whose post has not been restored: the files are still on disk. */
    @Query("select coalesce(sum(e.fileSize), 0) from DeletedCommunityPostImage e where e.deletedPostId in "
            + "(select d.id from DeletedCommunityPost d where d.authorStudentId = :studentId and d.restoredAt is null)")
    long sumFileSizeByAuthor(@Param("studentId") String studentId);
}
