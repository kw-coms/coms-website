package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.Permission;
import com.coms.backend.domain.RolePermission;
import com.coms.backend.domain.RolePermissionId;
import com.coms.backend.dto.MyPermissionsResponse;
import com.coms.backend.dto.PermissionMatrixResponse;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.MemberPermissionOverrideRepository;
import com.coms.backend.repository.RolePermissionRepository;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.security.authentication.TestingAuthenticationToken;

import java.lang.reflect.Field;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class PermissionServiceTest {

    private final RolePermissionRepository repository = mock(RolePermissionRepository.class);
    private final MemberRepository memberRepository = mock(MemberRepository.class);
    private final MemberPermissionOverrideRepository overrideRepository = mock(MemberPermissionOverrideRepository.class);
    private final AuditLogService auditLogService = mock(AuditLogService.class);
    private final Clock clock = Clock.system(ZoneId.of("Asia/Seoul"));
    private final PermissionService service = new PermissionService(repository, memberRepository, overrideRepository, auditLogService, clock);

    @Test
    void forgedAdminAuthorityWithoutMemberFailsClosed() {
        var authentication = new TestingAuthenticationToken("2026000001", "password", "ROLE_ADMIN");

        assertThat(service.has(authentication, Permission.ARCHIVE_DELETE)).isFalse();

        verify(repository, never()).findById(any());
        verify(memberRepository).findByStudentId("2026000001");
    }

    @Test
    void databaseValueIsCachedAndOverridesEnumDefault() {
        RolePermission row = row(Member.Role.USER, Permission.ARCHIVE_DELETE, true, "admin");
        when(repository.findById(new RolePermissionId(Member.Role.USER, Permission.ARCHIVE_DELETE)))
                .thenReturn(Optional.of(row));

        Member user = member(Member.Role.USER);

        assertThat(service.has(user, Permission.ARCHIVE_DELETE)).isTrue();
        assertThat(service.has(user, Permission.ARCHIVE_DELETE)).isTrue();

        verify(repository).findById(new RolePermissionId(Member.Role.USER, Permission.ARCHIVE_DELETE));
    }

    @Test
    void missingDatabaseRowFailsClosedInsteadOfFallingBackToEnumDefault() {
        // A missing row used to silently fall back to the enum default (fail open). It now denies
        // regardless of what the enum default would have allowed — selfHealMissingRows() is what's
        // supposed to keep rows from going missing in the first place.
        when(repository.findById(new RolePermissionId(Member.Role.OFFICER, Permission.NOTICE_WRITE)))
                .thenReturn(Optional.empty());
        when(repository.findById(new RolePermissionId(Member.Role.USER, Permission.NOTICE_WRITE)))
                .thenReturn(Optional.empty());

        assertThat(service.has(member(Member.Role.OFFICER), Permission.NOTICE_WRITE)).isFalse();
        assertThat(service.has(member(Member.Role.USER), Permission.NOTICE_WRITE)).isFalse();
    }

    @Test
    void selfHealInsertsOnlyTheMissingRowsWithEnumDefaultsAndLogsThem() {
        // Every pair except USER/NOTICE_WRITE already exists — pretend that one row got dropped.
        List<RolePermission> existingRows = new ArrayList<>();
        for (Member.Role role : PermissionService.editableRoles()) {
            for (Permission permission : Permission.values()) {
                if (role == Member.Role.USER && permission == Permission.NOTICE_WRITE) {
                    continue;
                }
                existingRows.add(row(role, permission, permission.defaultRoles().contains(role), "seed"));
            }
        }
        when(repository.findAll()).thenReturn(existingRows);
        when(repository.saveAll(any())).thenAnswer(invocation -> invocation.getArgument(0));

        service.selfHealMissingRows();

        verify(repository).saveAll(argThat((Iterable<RolePermission> rows) -> {
            List<RolePermission> list = new ArrayList<>();
            rows.forEach(list::add);
            assertThat(list).hasSize(1);
            assertThat(list.get(0).getId()).isEqualTo(new RolePermissionId(Member.Role.USER, Permission.NOTICE_WRITE));
            // NOTICE_WRITE defaults to OFFICER/VICE_PRESIDENT, not USER.
            assertThat(list.get(0).isAllowed()).isFalse();
            return true;
        }));
    }

    @Test
    void selfHealDoesNothingWhenEveryRowAlreadyExists() {
        List<RolePermission> existingRows = new ArrayList<>();
        for (Member.Role role : PermissionService.editableRoles()) {
            for (Permission permission : Permission.values()) {
                existingRows.add(row(role, permission, permission.defaultRoles().contains(role), "seed"));
            }
        }
        when(repository.findAll()).thenReturn(existingRows);

        service.selfHealMissingRows();

        verify(repository, never()).saveAll(any());
    }

    @Test
    void cacheSwapIsAtomicNoReaderEverObservesAnEmptyOrPartialSnapshot() throws Exception {
        when(repository.saveAll(any())).thenAnswer(invocation -> invocation.getArgument(0));
        int totalPairs = PermissionService.editableRoles().size() * Permission.values().length;

        // Seed a full matrix so the cache starts out complete.
        service.replace(fullMatrix(false), "seed", null);

        Field field = PermissionService.class.getDeclaredField("cacheRef");
        field.setAccessible(true);
        AtomicReference<?> cacheRef = (AtomicReference<?>) field.get(service);

        AtomicBoolean sawEmptyOrPartial = new AtomicBoolean(false);
        AtomicBoolean running = new AtomicBoolean(true);
        Thread reader = new Thread(() -> {
            while (running.get()) {
                Map<?, ?> snapshot = (Map<?, ?>) cacheRef.get();
                if (snapshot.size() != totalPairs) {
                    sawEmptyOrPartial.set(true);
                }
            }
        });
        reader.start();
        try {
            for (int i = 0; i < 200; i++) {
                service.replace(fullMatrix(i % 2 == 0), "writer", null);
            }
        } finally {
            running.set(false);
            reader.join();
        }

        assertThat(sawEmptyOrPartial.get())
                .as("a concurrent reader must never see an empty or partially-refreshed cache snapshot")
                .isFalse();
    }

    @Test
    void slowReadThatStartedBeforeARevokeDoesNotCacheTheOldAllow() throws Exception {
        RolePermissionId id = new RolePermissionId(Member.Role.USER, Permission.ARCHIVE_DELETE);
        CountDownLatch readStarted = new CountDownLatch(1);
        CountDownLatch revokeApplied = new CountDownLatch(1);
        when(repository.findById(id)).thenAnswer(invocation -> {
            readStarted.countDown();
            revokeApplied.await(5, TimeUnit.SECONDS);
            // The row as it was when the read began, before the revoke committed.
            return Optional.of(row(Member.Role.USER, Permission.ARCHIVE_DELETE, true, "before"));
        });
        when(repository.saveAll(any())).thenAnswer(invocation -> invocation.getArgument(0));

        ExecutorService checker = Executors.newSingleThreadExecutor();
        try {
            Future<Boolean> inFlight = checker.submit(() -> service.allows(Member.Role.USER, Permission.ARCHIVE_DELETE));
            assertThat(readStarted.await(5, TimeUnit.SECONDS)).isTrue();
            service.replace(fullMatrix(false), "admin", null);
            revokeApplied.countDown();
            // The check that was already in flight answers with what it read.
            assertThat(inFlight.get(5, TimeUnit.SECONDS)).isTrue();
        } finally {
            checker.shutdownNow();
        }

        // But it must not have put that allow into the cache after the revoke.
        assertThat(service.allows(Member.Role.USER, Permission.ARCHIVE_DELETE)).isFalse();
        verify(repository, times(1)).findById(id);
    }

    @Test
    void everyCacheSwapInstallsANewMapEvenWhenTheCacheIsAlreadyEmpty() throws Exception {
        // cacheSingle's compare-and-set goes by identity. Map.of() is one shared instance, so an
        // invalidate on a cold cache used to put back the very same object, and an in-flight insert
        // whose generation check had already passed would then cache the allow that was just revoked.
        Field field = PermissionService.class.getDeclaredField("cacheRef");
        field.setAccessible(true);
        AtomicReference<?> cacheRef = (AtomicReference<?>) field.get(service);
        Object cold = cacheRef.get();

        service.invalidate();
        Object afterFirst = cacheRef.get();
        service.invalidate();

        assertThat(afterFirst).isNotSameAs(cold);
        assertThat(cacheRef.get()).isNotSameAs(afterFirst);
    }

    @Test
    void aGrantWhoseAfterCommitRunsLateDoesNotUndoTheRevokeThatCommittedAfterIt() {
        when(repository.saveAll(any())).thenAnswer(invocation -> invocation.getArgument(0));

        TransactionSynchronization grantCommitted = afterCommitOf(() -> service.replace(fullMatrix(true), "admin", null));
        TransactionSynchronization revokeCommitted = afterCommitOf(() -> service.replace(fullMatrix(false), "admin", null));

        // The grant committed first, but its thread reaches the cache only after the revoke's did.
        revokeCommitted.afterCommit();
        grantCommitted.afterCommit();

        assertThat(service.allows(Member.Role.USER, Permission.ARCHIVE_DELETE)).isFalse();
    }

    /** Runs {@code save} as if inside a transaction and hands back the callback it registered. */
    private static TransactionSynchronization afterCommitOf(Runnable save) {
        TransactionSynchronizationManager.initSynchronization();
        try {
            save.run();
            return TransactionSynchronizationManager.getSynchronizations().getFirst();
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    private Map<Member.Role, Set<Permission>> fullMatrix(boolean allowed) {
        EnumMap<Member.Role, Set<Permission>> matrix = new EnumMap<>(Member.Role.class);
        for (Member.Role role : PermissionService.editableRoles()) {
            matrix.put(role, allowed ? EnumSet.allOf(Permission.class) : EnumSet.noneOf(Permission.class));
        }
        return matrix;
    }

    @Test
    void invalidateForcesARepositoryReReadOnTheNextCheck() {
        RolePermissionId id = new RolePermissionId(Member.Role.USER, Permission.ARCHIVE_DELETE);
        when(repository.findById(id))
                .thenReturn(Optional.of(row(Member.Role.USER, Permission.ARCHIVE_DELETE, true, "admin")));

        assertThat(service.allows(Member.Role.USER, Permission.ARCHIVE_DELETE)).isTrue();
        assertThat(service.allows(Member.Role.USER, Permission.ARCHIVE_DELETE)).isTrue();
        verify(repository, times(1)).findById(id);

        service.invalidate();

        assertThat(service.allows(Member.Role.USER, Permission.ARCHIVE_DELETE)).isTrue();
        verify(repository, times(2)).findById(id);
    }

    @Test
    void replacePersistsAllEditableRowsRefreshesCacheAndRecordsAuditDiff() {
        when(repository.findById(new RolePermissionId(Member.Role.USER, Permission.ARCHIVE_DELETE)))
                .thenReturn(Optional.of(row(Member.Role.USER, Permission.ARCHIVE_DELETE, false, "before")));
        when(repository.saveAll(any())).thenAnswer(invocation -> invocation.getArgument(0));
        assertThat(service.has(member(Member.Role.USER), Permission.ARCHIVE_DELETE)).isFalse();

        PermissionMatrixResponse response = service.replace(Map.of(
                Member.Role.ASSOCIATE, Set.of(),
                Member.Role.USER, Set.of(Permission.ARCHIVE_DELETE),
                Member.Role.OFFICER, Set.of(Permission.NOTICE_WRITE),
                Member.Role.VICE_PRESIDENT, Set.of(Permission.ARCHIVE_DELETE)
        ), "2026000001", null);

        assertThat(response.allowed().get("USER")).containsExactly("archive.delete");
        assertThat(service.has(member(Member.Role.USER), Permission.ARCHIVE_DELETE)).isTrue();
        verify(repository).saveAll(argThat((Iterable<RolePermission> rows) -> {
            assertThat(rows).hasSize(PermissionService.editableRoles().size() * Permission.values().length);
            assertThat(rows).anySatisfy(row ->
                    assertThat(row.getId()).isEqualTo(new RolePermissionId(Member.Role.USER, Permission.ARCHIVE_DELETE)));
            return true;
        }));
        verify(auditLogService).record(
                eq("2026000001"),
                eq("ADMIN_PERMISSIONS_UPDATE"),
                eq("ROLE_PERMISSIONS"),
                eq(null),
                argThat(detail -> detail.contains("added=USER:archive.delete") && detail.contains("removed=")),
                eq(null)
        );
    }

    @Test
    void replacementVersionUsesSeoulClockAndMicrosecondPrecision() {
        Clock boundary = Clock.fixed(Instant.parse("2026-11-30T15:30:00.123456789Z"), ZoneId.of("Asia/Seoul"));
        PermissionService fixedService = new PermissionService(repository, memberRepository, overrideRepository, auditLogService, boundary);
        when(repository.saveAll(any())).thenAnswer(invocation -> invocation.getArgument(0));

        PermissionMatrixResponse response = fixedService.replace(Map.of(
                Member.Role.ASSOCIATE, Set.of(), Member.Role.USER, Set.of(),
                Member.Role.OFFICER, Set.of(), Member.Role.VICE_PRESIDENT, Set.of()), "2026000001", null);

        assertThat(response.updatedAt()).isEqualTo(LocalDateTime.of(2026, 12, 1, 0, 30, 0, 123456000));
    }

    @Test
    void matrixOutputsOnlyFourEditableRolesWithDottedPermissionKeysAndMetadata() {
        LocalDateTime updatedAt = LocalDateTime.of(2026, 9, 4, 12, 30);
        when(repository.findAll()).thenReturn(java.util.List.of(
                row(Member.Role.USER, Permission.CLUB_ROOM_VIEW, true, updatedAt, "2026000001"),
                row(Member.Role.VICE_PRESIDENT, Permission.ARCHIVE_DELETE, true, updatedAt.plusMinutes(1), "2026000002")
        ));

        PermissionMatrixResponse response = service.matrix();

        assertThat(response.roles()).containsExactly("ASSOCIATE", "USER", "OFFICER", "VICE_PRESIDENT");
        assertThat(response.permissions()).extracting(PermissionMatrixResponse.PermissionDescriptor::key)
                .containsExactly(
                        "club_room.view",
                        "community.anonymous_board",
                        "community.moderate",
                        "notice.write",
                        "activity.write",
                        "project.write",
                        "archive.delete",
                        "archive.author_change",
                        "archive.edit_any",
                        "archive.visibility",
                        "site_settings.edit",
                        "operations.panel"
                );
        assertThat(response.allowed().get("USER")).contains("club_room.view", "community.anonymous_board");
        assertThat(response.updatedAt()).isEqualTo(updatedAt.plusMinutes(1));
        assertThat(response.updatedBy()).isEqualTo("2026000002");
    }

    @Test
    void effectiveGivesAdminEveryPermissionAsDottedKeysInMyResponse() {
        MyPermissionsResponse response = MyPermissionsResponse.from(member(Member.Role.ADMIN), service.effective(member(Member.Role.ADMIN)));

        assertThat(response.role()).isEqualTo("ADMIN");
        assertThat(response.permissions()).containsExactlyInAnyOrder(
                "club_room.view",
                "community.anonymous_board",
                "community.moderate",
                "notice.write",
                "activity.write",
                "project.write",
                "archive.delete",
                "archive.author_change",
                "archive.edit_any",
                "archive.visibility",
                "site_settings.edit",
                "operations.panel"
        );
    }

    private Member member(Member.Role role) {
        Member member = new Member();
        member.setStudentId("2026000001");
        member.setName("테스터");
        member.setEmail(role.name().toLowerCase() + "@example.com");
        member.setPassword("pw");
        member.setRole(role);
        return member;
    }

    private RolePermission row(Member.Role role, Permission permission, boolean allowed, String updatedBy) {
        return row(role, permission, allowed, LocalDateTime.now(clock), updatedBy);
    }

    private RolePermission row(Member.Role role, Permission permission, boolean allowed, LocalDateTime updatedAt, String updatedBy) {
        RolePermission row = new RolePermission(new RolePermissionId(role, permission));
        row.setAllowed(allowed);
        row.setUpdatedAt(updatedAt);
        row.setUpdatedBy(updatedBy);
        return row;
    }
}
