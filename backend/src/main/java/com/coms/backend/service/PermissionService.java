package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.MemberPermissionOverride;
import com.coms.backend.domain.MemberPermissionOverride.Effect;
import com.coms.backend.domain.MemberPermissionOverrideId;
import com.coms.backend.domain.Permission;
import com.coms.backend.domain.RolePermission;
import com.coms.backend.domain.RolePermissionId;
import com.coms.backend.dto.PermissionMatrixResponse;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.MemberPermissionOverrideRepository;
import com.coms.backend.repository.RolePermissionRepository;
import com.coms.backend.security.JwtAuthenticationFilter;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

import static org.springframework.http.HttpStatus.BAD_REQUEST;
import static org.springframework.http.HttpStatus.CONFLICT;

@Service("perm")
public class PermissionService {

    private static final Logger log = LoggerFactory.getLogger(PermissionService.class);

    private static final List<Member.Role> EDITABLE_ROLES = List.of(
            Member.Role.ASSOCIATE,
            Member.Role.USER,
            Member.Role.OFFICER,
            Member.Role.VICE_PRESIDENT
    );

    private final RolePermissionRepository repository;
    private final MemberRepository memberRepository;
    private final MemberPermissionOverrideRepository overrideRepository;
    private final AuditLogService auditLogService;
    private final Clock clock;

    /**
     * Immutable snapshot, swapped in one {@link AtomicReference#set}. A reader always sees either
     * the previous complete matrix or the next one — never a partially-cleared map, which is what
     * a {@code cache.clear(); cache.putAll(refreshed)} two-step would momentarily expose (a revoked
     * permission would read as a cache miss and fall through to the enum default, i.e. fail open).
     */
    private final AtomicReference<Map<RolePermissionId, Boolean>> cacheRef = new AtomicReference<>(Map.of());

    /**
     * Goes up before every whole-matrix swap (a matrix save, {@link #invalidate()}). A lazy
     * single-entry insert lands only if the generation it saw before its database read is still
     * current, so a slow read that started before a revoke cannot put the old allow back after it.
     */
    private final AtomicLong cacheGeneration = new AtomicLong();

    /**
     * Matrix saves are numbered while they hold the row lock, so the numbers follow commit order.
     * Their after-commit swaps can still run out of order; one older than the last applied is dropped.
     */
    private final AtomicLong matrixSaveSequence = new AtomicLong();
    private long lastAppliedMatrixSave;

    public PermissionService(RolePermissionRepository repository,
                             MemberRepository memberRepository,
                             MemberPermissionOverrideRepository overrideRepository,
                             AuditLogService auditLogService,
                             Clock clock) {
        this.repository = repository;
        this.memberRepository = memberRepository;
        this.overrideRepository = overrideRepository;
        this.auditLogService = auditLogService;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public boolean has(Authentication authentication, Permission permission) {
        if (authentication == null || !authentication.isAuthenticated()) {
            return false;
        }
        return memberOfThisRequest(authentication.getName())
                .or(() -> memberRepository.findByStudentId(authentication.getName()))
                .map(member -> has(member, permission))
                .orElse(false);
    }

    /**
     * The member {@link JwtAuthenticationFilter} read and checked for the current request, when that
     * is who is asking. A request was reading the same row once in the filter and again for every
     * {@code @perm.has} (controller and service each carry one). Only the current request's own read
     * is reused, so a role change still shows on the next request; outside a request, or for anyone
     * else, the database is read as before.
     */
    private static Optional<Member> memberOfThisRequest(String studentId) {
        RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
        if (attributes != null
                && attributes.getAttribute(JwtAuthenticationFilter.AUTHENTICATED_MEMBER_ATTRIBUTE,
                        RequestAttributes.SCOPE_REQUEST) instanceof Member member
                && member.getStudentId().equals(studentId)) {
            return Optional.of(member);
        }
        return Optional.empty();
    }

    @Transactional(readOnly = true)
    public boolean has(Authentication authentication, String permission) {
        return has(authentication, Permission.fromToken(permission));
    }

    @Transactional(readOnly = true)
    public boolean has(Member member, Permission permission) {
        if (member == null || permission == null) {
            return false;
        }
        if (member.getRole() == Member.Role.ADMIN) {
            return true;
        }
        return overrideRepository.findById(new MemberPermissionOverrideId(member.getStudentId(), permission.key()))
                .map(row -> row.getEffect() == Effect.GRANT)
                .orElseGet(() -> allows(member.getRole(), permission));
    }

    /**
     * 회장(ADMIN)은 항상 통과. 그 외에는 DB 행(캐시 우선). 행이 없으면 — 스키마 드리프트든 아직
     * 시드되지 않았든 — enum 기본값으로 돌아가지 않고 거부한다({@link #selfHealMissingRows()}가
     * 부팅 시 모든 행을 채워 넣으므로 정상 운영 중에는 이 경로를 타지 않는다).
     */
    @Transactional(readOnly = true)
    public boolean allows(Member.Role role, Permission permission) {
        if (role == null || permission == null) {
            return false;
        }
        if (role == Member.Role.ADMIN) {
            return true;
        }
        RolePermissionId id = new RolePermissionId(role, permission);
        Map<RolePermissionId, Boolean> snapshot = cacheRef.get();
        Boolean cached = snapshot.get(id);
        if (cached != null) {
            return cached;
        }
        long readGeneration = cacheGeneration.get();
        return repository.findById(id)
                .map(row -> {
                    cacheSingle(readGeneration, id, row.isAllowed());
                    return row.isAllowed();
                })
                .orElse(false);
    }

    /**
     * Copy-on-write insert of a single lazily-resolved entry, only while the generation read before
     * the database lookup is still current. A swap in between (a revoke) means the value may be the
     * allow that was just removed, so it is dropped; the next caller reads the database again.
     *
     * <p>Order matters: the map is read before the generation is checked, and {@link #swapCache}
     * bumps the generation before it sets the map. If the swap lands after the check, the
     * compare-and-set below fails because the map changed, and the retry sees the new generation.
     */
    private void cacheSingle(long readGeneration, RolePermissionId id, boolean allowed) {
        while (true) {
            Map<RolePermissionId, Boolean> current = cacheRef.get();
            if (cacheGeneration.get() != readGeneration) {
                return;
            }
            Map<RolePermissionId, Boolean> next = new HashMap<>(current);
            next.put(id, allowed);
            if (cacheRef.compareAndSet(current, Map.copyOf(next))) {
                return;
            }
        }
    }

    private void swapCache(Map<RolePermissionId, Boolean> entries) {
        cacheGeneration.incrementAndGet();
        // Always a new instance. The compare-and-set in cacheSingle goes by identity, and Map.of() /
        // Map.copyOf(empty) hand back one shared empty map: an empty-to-empty swap (invalidate on a
        // cold cache) would look like no swap at all and let an old allow through.
        cacheRef.set(Collections.unmodifiableMap(new HashMap<>(entries)));
    }

    /**
     * 해당 권한을 가진 직급 목록 — 회장은 언제나 포함. 알림 수신자처럼
     * "권한 보유자 전체"를 역질의해야 하는 곳에서 쓴다.
     */
    @Transactional(readOnly = true)
    public List<Member.Role> rolesWith(Permission permission) {
        List<Member.Role> roles = new ArrayList<>();
        for (Member.Role role : EDITABLE_ROLES) {
            if (allows(role, permission)) {
                roles.add(role);
            }
        }
        roles.add(Member.Role.ADMIN);
        return roles;
    }

    @Transactional(readOnly = true)
    public List<String> studentIdsWith(Permission permission) {
        Set<String> ids = new HashSet<>(memberRepository.findStudentIdsByRoleIn(rolesWith(permission)));
        Set<String> adminIds = new HashSet<>(memberRepository.findStudentIdsByRoleIn(List.of(Member.Role.ADMIN)));
        for (MemberPermissionOverride row : overrideRepository.findAll()) {
            if (!row.getId().permissionKey().equals(permission.key())) continue;
            if (row.getEffect() == Effect.GRANT) ids.add(row.getId().studentId());
            else ids.remove(row.getId().studentId());
        }
        ids.addAll(adminIds);
        return new ArrayList<>(ids);
    }

    @Transactional(readOnly = true)
    public Set<Permission> effective(Member member) {
        EnumSet<Permission> permissions = EnumSet.noneOf(Permission.class);
        if (member == null) {
            return permissions;
        }
        if (member.getRole() == Member.Role.ADMIN) {
            permissions.addAll(Arrays.asList(Permission.values()));
            return permissions;
        }
        for (Permission permission : Permission.values()) {
            if (allows(member.getRole(), permission)) permissions.add(permission);
        }
        for (MemberPermissionOverride row : overrideRepository.findByIdStudentId(member.getStudentId())) {
            Permission permission = Permission.fromKey(row.getId().permissionKey());
            if (row.getEffect() == Effect.GRANT) permissions.add(permission);
            else permissions.remove(permission);
        }
        return permissions;
    }

    @Transactional(readOnly = true)
    public Set<Permission> rolePermissions(Member.Role role) {
        EnumSet<Permission> result = EnumSet.noneOf(Permission.class);
        for (Permission permission : Permission.values()) {
            if (allows(role, permission)) result.add(permission);
        }
        return result;
    }

    @Transactional(readOnly = true)
    public List<MemberPermissionOverride> overrides(String studentId) {
        return overrideRepository.findByIdStudentId(studentId);
    }

    @Transactional(readOnly = true)
    public List<MemberPermissionOverride> overrides() {
        return overrideRepository.findAll();
    }

    @Transactional
    public void replaceOverrides(Member member, Map<Permission, Effect> next, String updatedBy) {
        if (member.getRole() == Member.Role.ADMIN) {
            throw new ResponseStatusException(BAD_REQUEST, "회장 권한은 편집할 수 없습니다.");
        }
        Member locked = memberRepository.findWithLockById(member.getId())
                .orElseThrow(() -> new ResponseStatusException(org.springframework.http.HttpStatus.NOT_FOUND));
        if (locked.getRole() == Member.Role.ADMIN) {
            throw new ResponseStatusException(BAD_REQUEST, "회장 권한은 편집할 수 없습니다.");
        }
        List<MemberPermissionOverride> previous = overrideRepository.findByIdStudentId(member.getStudentId());
        Map<String, Effect> old = new LinkedHashMap<>();
        previous.forEach(row -> old.put(row.getId().permissionKey(), row.getEffect()));
        Map<String, Effect> requested = new LinkedHashMap<>();
        next.forEach((key, effect) -> requested.put(key.key(), effect));
        if (old.equals(requested)) return;
        overrideRepository.deleteAll(previous);
        overrideRepository.flush();
        overrideRepository.saveAll(next.entrySet().stream()
                .map(entry -> new MemberPermissionOverride(member.getStudentId(), entry.getKey(), entry.getValue(), updatedBy))
                .toList());
        auditLogService.record(updatedBy, "MEMBER_PERMISSION_OVERRIDE_UPDATE", "MEMBER",
                member.getStudentId(), "before=" + old + "\nafter=" + requested, null);
    }

    @Transactional(readOnly = true)
    public PermissionMatrixResponse matrix() {
        return matrixFromRows(repository.findAll());
    }

    @Transactional
    public PermissionMatrixResponse replace(Map<Member.Role, Set<Permission>> allowed,
                                            String updatedBy,
                                            LocalDateTime expectedUpdatedAt) {
        validateReplacement(allowed);
        // Lock the rows for the duration of the transaction so two concurrent PUTs can't both read
        // the same "current" matrix and both believe their expectedUpdatedAt still matches.
        List<RolePermission> lockedRows = repository.findAllForUpdate();
        LocalDateTime currentMaxUpdatedAt = maxUpdatedAt(lockedRows);
        if (!Objects.equals(currentMaxUpdatedAt, expectedUpdatedAt)) {
            throw new ResponseStatusException(CONFLICT, "다른 관리자가 먼저 저장했습니다. 새로 고침 후 다시 시도해주세요.");
        }
        Map<Member.Role, Set<Permission>> previous = currentAllowed(lockedRows);
        long saveSequence = matrixSaveSequence.incrementAndGet();
        // Truncated to microseconds: PostgreSQL/H2 TIMESTAMP columns round-trip at microsecond
        // precision, so a nanosecond-precision LocalDateTime.now() would never compare equal to the
        // value a later expectedUpdatedAt reads back from the database.
        LocalDateTime now = LocalDateTime.now(clock).truncatedTo(ChronoUnit.MICROS);
        List<RolePermission> rows = new ArrayList<>();
        Map<RolePermissionId, Boolean> refreshed = new HashMap<>();

        for (Member.Role role : EDITABLE_ROLES) {
            for (Permission permission : Permission.values()) {
                RolePermissionId id = new RolePermissionId(role, permission);
                boolean isAllowed = allowed.get(role).contains(permission);
                RolePermission row = new RolePermission(id);
                row.setAllowed(isAllowed);
                row.setUpdatedAt(now);
                row.setUpdatedBy(updatedBy);
                rows.add(row);
                refreshed.put(id, isAllowed);
            }
        }

        Iterable<RolePermission> saved = repository.saveAll(rows);
        List<RolePermission> savedRows = iterableToList(saved);
        refreshCacheAfterCommit(saveSequence, refreshed);
        auditReplacement(previous, allowed, updatedBy);
        return matrixFromRows(savedRows);
    }

    /**
     * Clears the in-memory permission matrix cache. Callers include
     * {@link CacheMaintenanceService#clearAll()} so an admin's "clear all caches" action also
     * forces a fresh DB read for role permission checks.
     */
    public void invalidate() {
        swapCache(Map.of());
    }

    /**
     * Swaps in the freshly-saved rows only after the surrounding transaction commits — if it were
     * applied eagerly and the transaction then rolled back, the cache would keep serving a matrix
     * that was never actually persisted. Outside a transaction (no active synchronization) the swap
     * happens immediately, matching the old behaviour. Either way the swap is a single
     * {@link AtomicReference#set}, so no reader ever observes an empty or partially-refreshed map.
     */
    private void refreshCacheAfterCommit(long saveSequence, Map<RolePermissionId, Boolean> refreshed) {
        Map<RolePermissionId, Boolean> snapshot = Map.copyOf(refreshed);
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    applyMatrixSave(saveSequence, snapshot);
                }
            });
        } else {
            applyMatrixSave(saveSequence, snapshot);
        }
    }

    // A save that committed first can reach its after-commit swap after a later save already
    // swapped in its own matrix. Applying it then would bring back what the later save revoked.
    private synchronized void applyMatrixSave(long saveSequence, Map<RolePermissionId, Boolean> snapshot) {
        if (saveSequence <= lastAppliedMatrixSave) {
            return;
        }
        lastAppliedMatrixSave = saveSequence;
        swapCache(snapshot);
    }

    private LocalDateTime maxUpdatedAt(List<RolePermission> rows) {
        return rows.stream()
                .filter(Objects::nonNull)
                .map(RolePermission::getUpdatedAt)
                .filter(Objects::nonNull)
                .max(Comparator.naturalOrder())
                .orElse(null);
    }

    /**
     * Verifies every editable role has a row for every {@link Permission} and inserts the enum
     * default for any pair that's missing (e.g. after manual schema drift), logging what it healed.
     * {@code allows()}/{@code has()} fail closed for a missing row, so without this a deleted row
     * would silently deny a permission forever instead of just until the next boot — package-visible
     * (not private) so tests can also invoke it directly after deleting a row mid-run.
     */
    @EventListener(ApplicationReadyEvent.class)
    @Transactional
    public void selfHealMissingRows() {
        Set<RolePermissionId> existing = new HashSet<>();
        for (RolePermission row : repository.findAll()) {
            if (row == null || row.getId().getPermission() == null) continue;
            existing.add(row.getId());
        }

        LocalDateTime now = LocalDateTime.now(clock);
        List<RolePermission> missingRows = new ArrayList<>();
        List<String> missingKeys = new ArrayList<>();
        for (Member.Role role : EDITABLE_ROLES) {
            for (Permission permission : Permission.values()) {
                RolePermissionId id = new RolePermissionId(role, permission);
                if (existing.contains(id)) {
                    continue;
                }
                RolePermission row = new RolePermission(id);
                row.setAllowed(permission.defaultRoles().contains(role));
                row.setUpdatedAt(now);
                missingRows.add(row);
                missingKeys.add(role.name() + ":" + permission.key());
            }
        }

        if (!missingRows.isEmpty()) {
            repository.saveAll(missingRows);
            log.warn("Self-healed {} missing role_permissions row(s) with enum defaults: {}",
                    missingRows.size(), missingKeys);
        }
    }

    public static List<Member.Role> editableRoles() {
        return EDITABLE_ROLES;
    }

    private void validateReplacement(Map<Member.Role, Set<Permission>> allowed) {
        if (allowed == null || allowed.size() != EDITABLE_ROLES.size()) {
            throw new ResponseStatusException(BAD_REQUEST, "권한 매트릭스는 네 개 역할을 모두 포함해야 합니다.");
        }
        if (!allowed.keySet().containsAll(EDITABLE_ROLES)) {
            throw new ResponseStatusException(BAD_REQUEST, "권한 매트릭스는 편집 가능한 역할만 포함해야 합니다.");
        }
        if (allowed.containsKey(Member.Role.ADMIN)) {
            throw new ResponseStatusException(BAD_REQUEST, "회장 권한은 편집할 수 없습니다.");
        }
        if (allowed.values().stream().anyMatch(value -> value == null || value.stream().anyMatch(permission -> permission == null))) {
            throw new ResponseStatusException(BAD_REQUEST, "권한 값이 올바르지 않습니다.");
        }
    }

    private PermissionMatrixResponse matrixFromRows(List<RolePermission> rows) {
        List<RolePermission> safeRows = rows == null ? List.of() : rows;
        Map<RolePermissionId, RolePermission> byId = new LinkedHashMap<>();
        for (RolePermission row : safeRows) {
            if (row != null && row.getId().getPermission() != null && row.getId().getRole() != Member.Role.ADMIN) {
                byId.put(row.getId(), row);
            }
        }

        Map<String, List<String>> allowed = new LinkedHashMap<>();
        for (Member.Role role : EDITABLE_ROLES) {
            List<String> keys = Arrays.stream(Permission.values())
                    .filter(permission -> isAllowed(role, permission, byId.get(new RolePermissionId(role, permission))))
                    .map(Permission::key)
                    .toList();
            allowed.put(role.name(), keys);
        }

        RolePermission latest = safeRows.stream()
                .filter(row -> row != null && row.getId().getPermission() != null && row.getUpdatedAt() != null)
                .max(Comparator.comparing(RolePermission::getUpdatedAt))
                .orElse(null);

        return new PermissionMatrixResponse(
                EDITABLE_ROLES.stream().map(Enum::name).toList(),
                Arrays.stream(Permission.values())
                        .map(permission -> new PermissionMatrixResponse.PermissionDescriptor(
                                permission.key(),
                                permission.label(),
                                permission.description()
                        ))
                        .toList(),
                allowed,
                latest == null ? null : latest.getUpdatedAt(),
                latest == null ? null : latest.getUpdatedBy()
        );
    }

    private boolean isAllowed(Member.Role role, Permission permission, RolePermission row) {
        return row == null ? permission.defaultRoles().contains(role) : row.isAllowed();
    }

    private Map<Member.Role, Set<Permission>> currentAllowed(List<RolePermission> rows) {
        Map<RolePermissionId, RolePermission> byId = new LinkedHashMap<>();
        if (rows != null) {
            for (RolePermission row : rows) {
                if (row == null || row.getId().getPermission() == null) continue;
                byId.put(row.getId(), row);
            }
        }
        Map<Member.Role, Set<Permission>> allowed = new EnumMap<>(Member.Role.class);
        for (Member.Role role : EDITABLE_ROLES) {
            EnumSet<Permission> rolePermissions = EnumSet.noneOf(Permission.class);
            for (Permission permission : Permission.values()) {
                if (isAllowed(role, permission, byId.get(new RolePermissionId(role, permission)))) {
                    rolePermissions.add(permission);
                }
            }
            allowed.put(role, rolePermissions);
        }
        return allowed;
    }

    private void auditReplacement(Map<Member.Role, Set<Permission>> previous,
                                  Map<Member.Role, Set<Permission>> next,
                                  String updatedBy) {
        List<String> added = new ArrayList<>();
        List<String> removed = new ArrayList<>();
        for (Member.Role role : EDITABLE_ROLES) {
            for (Permission permission : Permission.values()) {
                boolean wasAllowed = previous.getOrDefault(role, Set.of()).contains(permission);
                boolean isAllowed = next.getOrDefault(role, Set.of()).contains(permission);
                if (!wasAllowed && isAllowed) {
                    added.add(role.name() + ":" + permission.key());
                } else if (wasAllowed && !isAllowed) {
                    removed.add(role.name() + ":" + permission.key());
                }
            }
        }
        auditLogService.record(
                updatedBy,
                "ADMIN_PERMISSIONS_UPDATE",
                "ROLE_PERMISSIONS",
                null,
                "added=" + String.join(",", added) + "\nremoved=" + String.join(",", removed),
                null
        );
    }

    private List<RolePermission> iterableToList(Iterable<RolePermission> rows) {
        List<RolePermission> list = new ArrayList<>();
        rows.forEach(list::add);
        return list;
    }
}
