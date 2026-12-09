package com.coms.backend.repository;

import com.coms.backend.domain.CommunityPost;
import com.coms.backend.domain.CommunityPostVote;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface CommunityPostVoteRepository extends JpaRepository<CommunityPostVote, Long> {
    List<CommunityPostVote> findByPostIdIn(Collection<Long> postIds);
    Optional<CommunityPostVote> findByPostAndStudentId(CommunityPost post, String studentId);
    void deleteByPost(CommunityPost post);

    /**
     * Insert that tolerates a concurrent duplicate: a plain insert that hits the unique constraint
     * aborts the whole PostgreSQL transaction, so the loser cannot catch it and carry on.
     * Returns 0 when the member's vote already exists.
     */
    @Modifying
    @Query(value = "insert into community_post_votes (post_id, student_id, vote_value, created_at, updated_at) "
            + "values (:postId, :studentId, :value, current_timestamp, current_timestamp) "
            + "on conflict do nothing", nativeQuery = true)
    int insertIfAbsent(@Param("postId") Long postId, @Param("studentId") String studentId, @Param("value") int value);
    void deleteByStudentId(String studentId);

    @Query("select coalesce(sum(v.value), 0) from CommunityPostVote v where v.post.authorStudentId = :studentId")
    long sumVoteValueByPostAuthor(@Param("studentId") String studentId);

    @Query("select v.post.authorStudentId as studentId, coalesce(sum(v.value), 0) as total from CommunityPostVote v where v.post.authorStudentId in :studentIds group by v.post.authorStudentId")
    List<AuthorVoteSum> sumVoteValueByPostAuthors(@Param("studentIds") Collection<String> studentIds);

    @Query("select coalesce(sum(v.value), 0) from CommunityPostVote v "
            + "where v.post.authorStudentId = :studentId and v.post.category <> :excluded")
    long sumVoteValueByPostAuthorExcludingCategory(@Param("studentId") String studentId,
                                                   @Param("excluded") CommunityPost.Category excluded);

    @Query("select v.post.authorStudentId as studentId, coalesce(sum(v.value), 0) as total from CommunityPostVote v "
            + "where v.post.authorStudentId in :studentIds and v.post.category <> :excluded "
            + "group by v.post.authorStudentId")
    List<AuthorVoteSum> sumVoteValueByPostAuthorsExcludingCategory(@Param("studentIds") Collection<String> studentIds,
                                                                   @Param("excluded") CommunityPost.Category excluded);

    interface AuthorVoteSum {
        String getStudentId();
        long getTotal();
    }
}
