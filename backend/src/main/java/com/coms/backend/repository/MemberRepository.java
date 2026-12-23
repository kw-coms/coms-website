package com.coms.backend.repository;

import com.coms.backend.domain.Member;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface MemberRepository extends JpaRepository<Member, Long> {
    @Query("select m from Member m where "
            + "(:search is null or lower(m.name) like :search escape '!' or m.studentId like :search escape '!' "
            + "or lower(m.email) like :search escape '!' or lower(m.department) like :search escape '!' "
            + "or m.phone like :search escape '!' or m.generation like :search escape '!' "
            + "or (:phoneSearch is not null and cast(function('regexp_replace', m.phone, '[^0-9]', '', 'g') as string) like :phoneSearch)) "
            + "and (:role is null or m.role = :role) "
            + "and (:verified is null or m.emailVerified = :verified)")
    Page<Member> searchAdminMembers(@Param("search") String search,
                                    @Param("phoneSearch") String phoneSearch,
                                    @Param("role") Member.Role role,
                                    @Param("verified") Boolean verified,
                                    Pageable pageable);

    Page<Member> findByLastLoginAtNotNull(Pageable pageable);
    @org.springframework.data.jpa.repository.Query("select distinct m.generation from Member m where m.generation is not null")
    java.util.List<String> distinctGenerations();

    interface NameTag {
        String getProfileId();
        String getStudentId();
        String getGeneration();
        String getName();
        Member.Role getRole();
    }

    /** Everyone, in joining order, without loading password hashes and contact details. */
    @Query("select m.profileId as profileId, m.studentId as studentId, m.generation as generation, m.name as name, m.role as role from Member m order by m.id")
    List<NameTag> findAllNameTags();

    Optional<Member> findByStudentId(String studentId);

    // Serializes concurrent verification-code confirms so attempt counters can't be
    // lost to read-modify-write races (SELECT ... FOR UPDATE).
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select m from Member m where m.id = :id")
    Optional<Member> findWithLockById(@org.springframework.data.repository.query.Param("id") Long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select m from Member m where m.studentId = :studentId")
    Optional<Member> findWithLockByStudentId(@org.springframework.data.repository.query.Param("studentId") String studentId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select m from Member m where upper(m.email) = upper(:email)")
    Optional<Member> findWithLockByEmailIgnoreCase(@org.springframework.data.repository.query.Param("email") String email);

    /** A member's pending password-reset code, read as plain columns: no lock, and no Member left in the persistence context. */
    interface PasswordResetCode {
        Long getId();
        String getEmail();
        String getCodeHash();
        java.time.LocalDateTime getExpiresAt();
    }

    @Query("select m.id as id, m.email as email, m.passwordResetCodeHash as codeHash, m.passwordResetExpiresAt as expiresAt "
            + "from Member m where m.studentId = :studentId")
    Optional<PasswordResetCode> findPasswordResetCodeByStudentId(@Param("studentId") String studentId);

    @Query("select m.id as id, m.email as email, m.passwordResetCodeHash as codeHash, m.passwordResetExpiresAt as expiresAt "
            + "from Member m where upper(m.email) = upper(:email)")
    Optional<PasswordResetCode> findPasswordResetCodeByEmail(@Param("email") String email);

    /**
     * Withdraws a password-reset code whose mail was not sent, unless a newer code has replaced it.
     * Its own transaction: it runs after the request committed, on the mail thread or in an
     * after-commit callback whose transaction can no longer commit anything. version is not raised
     * (see updateLastLogin): an older copy saved over it only brings back a code nobody received.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    @Modifying
    @Query("update Member m set m.passwordResetCodeHash = null, m.passwordResetExpiresAt = null "
            + "where m.id = :id and m.passwordResetCodeHash = :codeHash")
    int clearPasswordResetCodeIfUnchanged(@Param("id") Long id, @Param("codeHash") String codeHash);

    /** {@link #clearPasswordResetCodeIfUnchanged} for an email-verification code. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    @Modifying
    @Query("update Member m set m.emailVerificationCodeHash = null, m.emailVerificationExpiresAt = null "
            + "where m.id = :id and m.emailVerificationCodeHash = :codeHash")
    int clearEmailVerificationCodeIfUnchanged(@Param("id") Long id, @Param("codeHash") String codeHash);
    /**
     * 마지막 회장을 지키는 공통 잠금: 회장 행 전부와 대상 행을 한 문장에서 id 순서로 잠근다
     * (SELECT ... FOR UPDATE). 직급 변경, 회원 삭제, 탈퇴가 모두 이것으로 시작한다. 서로 다른 회장
     * 둘을 동시에 내리거나 지우면 둘 다 "회장 2명"을 보고 통과해서 회장이 0명이 될 수 있었다.
     * 대상 행을 따로 나중에 잠그면, 회장 행을 먼저 쥔 요청과 대상 행을 먼저 쥔 요청이 서로를
     * 기다릴 수 있었다(AB-BA). 모두 id 순서로 한 번에 잡으므로 그런 순환이 생기지 않는다.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select m from Member m where m.role = :role or m.id = :id order by m.id")
    List<Member> lockRoleAndMember(@Param("role") Member.Role role, @Param("id") Long id);

    /** {@link #lockRoleAndMember}와 같고, 대상을 학번으로 찾는다(탈퇴). */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select m from Member m where m.role = :role or m.studentId = :studentId order by m.id")
    List<Member> lockRoleAndStudent(@Param("role") Member.Role role, @Param("studentId") String studentId);

    /** Locks several members in one statement in id order, the same order the account-purge lock uses. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select m from Member m where m.id in :ids order by m.id")
    List<Member> lockAllByIdIn(@Param("ids") Collection<Long> ids);

    Optional<Member> findByEmail(String email);
    Optional<Member> findByEmailIgnoreCase(String email);
    List<Member> findByStudentIdIn(Collection<String> studentIds);
    @org.springframework.data.jpa.repository.Query("select m from Member m where trim(m.name) in :names")
    List<Member> findByNormalizedNameIn(@org.springframework.data.repository.query.Param("names") Collection<String> names);
    List<Member> findByRole(Member.Role role);
    List<Member> findTop20ByNameContainingIgnoreCaseOrStudentIdContainingIgnoreCaseOrderByNameAsc(String name, String studentId);

    // Fan-out only needs recipient ids — avoids loading full Member entities
    // (including the long aspiration/interests text columns) for every member.
    @org.springframework.data.jpa.repository.Query("select m.studentId from Member m where m.studentId is not null")
    List<String> findAllStudentIds();

    // Email notifications go only to addresses marked verified: confirmed by code at signup, or
    // set by an admin who created the account (that path skips the code check). Members under a
    // ban that has not expired by {@code now} get no mail.
    @Query("select m.studentId from Member m where m.studentId in :ids and m.emailVerified = true and m.email is not null and m.email <> ''"
            + " and not exists (select b.id from BannedStudent b where b.studentId = m.studentId and (b.expiresAt is null or b.expiresAt > :now))")
    List<String> findStudentIdsWithVerifiedEmailIn(@Param("ids") Collection<String> studentIds,
                                                    @Param("now") java.time.LocalDateTime now);

    @org.springframework.data.jpa.repository.Query("select m.studentId from Member m where m.studentId is not null and m.role in :roles")
    List<String> findStudentIdsByRoleIn(@org.springframework.data.repository.query.Param("roles") java.util.Collection<Member.Role> roles);
    /**
     * 프로필 화면이 바꾸는 칸만 쓴다. 예전에는 읽어 둔 Member 전체를 저장해서, 그 사이 운영진이
     * 바꾼 직급·비밀번호·토큰 버전을 옛 값으로 되돌렸다. version 을 올려서, 이보다 먼저 읽어 둔
     * 전체 저장(운영진 화면 등)은 낙관적 잠금으로 막힌다.
     */
    @Modifying(flushAutomatically = true)
    @Query("update Member m set m.phone = :phone, m.aspiration = :aspiration, m.interests = :interests, "
            + "m.selectedFontId = :selectedFontId, m.selectedBuiltinFontKey = :selectedBuiltinFontKey, "
            + "m.version = m.version + 1 where m.id = :id")
    int updateProfileColumns(@Param("id") Long id,
                             @Param("phone") String phone,
                             @Param("aspiration") String aspiration,
                             @Param("interests") String interests,
                             @Param("selectedFontId") Long selectedFontId,
                             @Param("selectedBuiltinFontKey") String selectedBuiltinFontKey);

    /**
     * 로그인 기록만 쓴다. version 은 올리지 않는다: 로그인은 잦아서, 올리면 그 사이 운영진이
     * 저장한 직급 변경이 매번 충돌로 튕긴다. 이 두 칸은 옛 값으로 덮여도 해가 없다.
     */
    @Modifying(flushAutomatically = true)
    @Query("update Member m set m.lastLoginAt = :lastLoginAt, m.lastLoginIp = :lastLoginIp where m.id = :id")
    int updateLastLogin(@Param("id") Long id,
                        @Param("lastLoginAt") java.time.LocalDateTime lastLoginAt,
                        @Param("lastLoginIp") String lastLoginIp);

    long countByRole(Member.Role role);
    boolean existsByRole(Member.Role role);
    boolean existsByStudentId(String studentId);

    Optional<Member> findByProfileId(String profileId);
    boolean existsByEmail(String email);
}
