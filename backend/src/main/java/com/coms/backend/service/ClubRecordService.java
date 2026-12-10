package com.coms.backend.service;

import com.coms.backend.domain.ClubRecord;
import com.coms.backend.domain.ClubRecordMember;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Permission;
import com.coms.backend.dto.ClubRecordDtos;
import com.coms.backend.repository.ClubCohortRepository;
import com.coms.backend.repository.ClubRecordMemberRepository;
import com.coms.backend.repository.ClubRecordRepository;
import com.coms.backend.repository.MemberRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 수상·대회 기록. Approved records are public history. Staff (the permission that manages club activities)
 * write and approve; regular members (정회원) send their own for approval. Photos go through the album
 * image pipeline, so only a re-encoded JPEG and its thumbnail are ever stored.
 */
@Service
public class ClubRecordService {
    private static final Logger log = LoggerFactory.getLogger(ClubRecordService.class);
    static final String FILE_PREFIX = "record-";
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final int MAX_PENDING_PER_MEMBER = 10;

    /** {@code approved}: a public record's photo may be cached by anyone; an unapproved one never. */
    public record PhotoFile(Resource resource, boolean approved, String etag) {
    }

    private final ClubRecordRepository records;
    private final ClubRecordMemberRepository recordMembers;
    private final MemberRepository members;
    private final PermissionService permissions;
    private final StorageService storage;
    private final AlbumImageProcessor images;
    private final NotificationService notifications;
    private final ClubCohortRepository cohorts;
    private final CohortListCache listCache;

    public ClubRecordService(ClubRecordRepository records, ClubRecordMemberRepository recordMembers, MemberRepository members,
                             PermissionService permissions, StorageService storage, AlbumImageProcessor images,
                             NotificationService notifications, ClubCohortRepository cohorts, CohortListCache listCache) {
        this.records = records;
        this.recordMembers = recordMembers;
        this.members = members;
        this.permissions = permissions;
        this.storage = storage;
        this.images = images;
        this.notifications = notifications;
        this.cohorts = cohorts;
        this.listCache = listCache;
    }

    @Transactional(readOnly = true)
    public ClubRecordDtos.Overview overview(Authentication authentication) {
        Member viewer = viewer(authentication);
        List<ClubRecord> approved = records.findByStatusOrderByAwardedOnDescIdDesc(ClubRecord.Status.APPROVED);
        return new ClubRecordDtos.Overview(items(approved, viewer), stats(approved));
    }

    @Transactional(readOnly = true)
    public List<ClubRecordDtos.Item> manage(Authentication authentication) {
        Member staff = requireStaff(authentication);
        return items(records.findAllByOrderByAwardedOnDescIdDesc(), staff);
    }

    @Transactional(readOnly = true)
    public List<ClubRecordDtos.Item> mine(Authentication authentication) {
        Member member = requireActor(authentication);
        return items(records.findBySubmittedByMemberIdOrderByCreatedAtDescIdDesc(member.getId()), member);
    }

    /** Approved records of one member, for their profile. An unknown student ID gets the same empty list as one with no awards. */
    @Transactional(readOnly = true)
    public List<ClubRecordDtos.Item> forMember(Authentication authentication, String studentId) {
        Member viewer = requireActor(authentication);
        Member target = members.findByStudentId(studentId).orElse(null);
        if (target == null) {
            return List.of();
        }
        Set<Long> ids = recordMembers.findByMemberId(target.getId()).stream()
                .map(ClubRecordMember::getRecordId).collect(Collectors.toSet());
        return ids.isEmpty() ? List.of() : items(records.findApprovedByIds(ids), viewer);
    }

    @Transactional
    public ClubRecordDtos.Item create(Authentication authentication, ClubRecordDtos.RecordRequest request) {
        Member staff = requireStaff(authentication);
        ClubRecord record = new ClubRecord();
        apply(record, request);
        record.setStatus(ClubRecord.Status.APPROVED);
        return save(record, request, staff);
    }

    @Transactional
    public ClubRecordDtos.Item submit(Authentication authentication, ClubRecordDtos.RecordRequest request) {
        Member member = requireMember(authentication);
        // Row lock to commit: the member's parallel submissions take turns, so the count below holds.
        members.findWithLockById(member.getId()).orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN));
        long open = records.countBySubmittedByMemberIdAndStatus(member.getId(), ClubRecord.Status.PENDING);
        if (open >= MAX_PENDING_PER_MEMBER) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "승인을 기다리는 기록이 너무 많습니다. 운영진이 확인한 뒤 다시 올려 주세요.");
        }
        ClubRecord record = new ClubRecord();
        apply(record, request);
        record.setStatus(ClubRecord.Status.PENDING);
        record.setSubmittedByMemberId(member.getId());
        return save(record, request, member);
    }

    @Transactional
    public ClubRecordDtos.Item update(Authentication authentication, Long id, ClubRecordDtos.RecordRequest request) {
        Member staff = requireStaff(authentication);
        ClubRecord record = lock(id);
        apply(record, request);
        record.touch();
        return save(record, request, staff);
    }

    @Transactional
    public ClubRecordDtos.Item approve(Authentication authentication, Long id) {
        listCache.evictAfterCommit();
        Member staff = requireStaff(authentication);
        ClubRecord record = lockPending(id);
        record.setStatus(ClubRecord.Status.APPROVED);
        record.setRejectReason(null);
        record.touch();
        records.save(record);
        notifySubmitter(record, staff, "제출한 수상 기록 '" + record.getTitle() + "'이(가) 승인되어 공개되었습니다.");
        return items(List.of(record), staff).get(0);
    }

    @Transactional
    public ClubRecordDtos.Item reject(Authentication authentication, Long id, ClubRecordDtos.RejectRequest request) {
        listCache.evictAfterCommit();
        Member staff = requireStaff(authentication);
        ClubRecord record = lockPending(id);
        String reason = blankToNull(request == null ? null : request.reason());
        record.setStatus(ClubRecord.Status.REJECTED);
        record.setRejectReason(reason);
        record.touch();
        records.save(record);
        notifySubmitter(record, staff, "제출한 수상 기록 '" + record.getTitle() + "'이(가) 반려되었습니다."
                + (reason == null ? "" : " 사유: " + reason));
        return items(List.of(record), staff).get(0);
    }

    /** Staff delete any record; a member only their own unapproved submission. */
    @Transactional
    public void delete(Authentication authentication, Long id) {
        listCache.evictAfterCommit();
        Member member = requireActor(authentication);
        ClubRecord record = lock(id);
        requireCanEdit(member, record);
        recordMembers.deleteByRecordId(id);
        records.delete(record);
        RecordFiles.deleteAfterCommit(storage, java.util.Arrays.asList(record.getPhotoName(), record.getThumbName()));
    }

    @Transactional
    public ClubRecordDtos.Item setPhoto(Authentication authentication, Long id, MultipartFile file) {
        listCache.evictAfterCommit();
        Member member = requireActor(authentication);
        ClubRecord record = lock(id);
        requireCanEdit(member, record);
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "올릴 사진을 골라 주세요.");
        }
        AlbumImageProcessor.Processed processed = images.processUpload(file);
        List<String> superseded = java.util.Arrays.asList(record.getPhotoName(), record.getThumbName());
        List<String> written = new ArrayList<>();
        try {
            String photo = storage.storeBytes(processed.display(), "jpg", FILE_PREFIX);
            written.add(photo);
            String thumb = storage.storeBytes(processed.thumb(), "jpg", FILE_PREFIX);
            written.add(thumb);
            record.setPhotoName(photo);
            record.setThumbName(thumb);
        } catch (IOException e) {
            written.forEach(this::deleteQuietly);
            log.warn("Record photo store failed", e);
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "사진을 저장하지 못했습니다.");
        }
        RecordFiles.deleteOnRollback(storage, written);
        record.touch();
        records.save(record);
        RecordFiles.deleteAfterCommit(storage, superseded);
        return items(List.of(record), member).get(0);
    }

    @Transactional
    public ClubRecordDtos.Item removePhoto(Authentication authentication, Long id) {
        listCache.evictAfterCommit();
        Member member = requireActor(authentication);
        ClubRecord record = lock(id);
        requireCanEdit(member, record);
        List<String> superseded = java.util.Arrays.asList(record.getPhotoName(), record.getThumbName());
        record.setPhotoName(null);
        record.setThumbName(null);
        record.touch();
        records.save(record);
        RecordFiles.deleteAfterCommit(storage, superseded);
        return items(List.of(record), member).get(0);
    }

    /** An approved record's photo is public; an unapproved one is for the staff and its submitter only, and does not exist for anyone else. */
    @Transactional(readOnly = true)
    public PhotoFile photo(Authentication authentication, Long id, boolean thumb) {
        ClubRecord record = find(id);
        String name = thumb ? record.getThumbName() : record.getPhotoName();
        if (name == null) {
            throw notFound();
        }
        if (record.getStatus() != ClubRecord.Status.APPROVED && !staffOrSubmitter(viewer(authentication), record)) {
            throw notFound();
        }
        return new PhotoFile(storage.load(name), record.getStatus() == ClubRecord.Status.APPROVED, name);
    }

    /**
     * Withdrawal: a member's unapproved submissions go with them; on approved records the team result stays,
     * only the link and the name are removed.
     */
    @Transactional
    public void deleteDataForMember(Long memberId) {
        for (ClubRecord candidate : records.findBySubmittedByMemberIdAndStatusNot(memberId, ClubRecord.Status.APPROVED)) {
            // Same lock as approve: a record approved a moment ago stays (only its link is cleared below).
            ClubRecord record = records.findWithLockById(candidate.getId()).orElse(null);
            if (record == null || record.getStatus() == ClubRecord.Status.APPROVED) {
                continue;
            }
            recordMembers.deleteByRecordId(record.getId());
            records.delete(record);
            RecordFiles.deleteAfterCommit(storage, java.util.Arrays.asList(record.getPhotoName(), record.getThumbName()));
        }
        records.clearSubmitter(memberId);
        recordMembers.anonymizeMember(memberId);
        listCache.evictAfterCommit();
    }

    // ---- shared with the cohort archive ------------------------------------------------------

    /** Approved records with the viewer's visibility rules applied. */
    @Transactional(readOnly = true)
    public List<ClubRecordDtos.Item> itemsFor(List<ClubRecord> approved, Member viewer) {
        return items(approved, viewer);
    }

    // ---- internals --------------------------------------------------------------------------

    private ClubRecord find(Long id) {
        return records.findById(id).orElseThrow(ClubRecordService::notFound);
    }

    /** Takes the record's row lock; the state it is checked against afterwards cannot change under the caller. */
    private ClubRecord lock(Long id) {
        return records.findWithLockById(id).orElseThrow(ClubRecordService::notFound);
    }

    private ClubRecord lockPending(Long id) {
        ClubRecord record = lock(id);
        if (record.getStatus() != ClubRecord.Status.PENDING) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "승인 대기 중인 기록만 처리할 수 있습니다.");
        }
        return record;
    }

    private boolean staffOrSubmitter(Member member, ClubRecord record) {
        return member != null && (isStaff(member) || member.getId().equals(record.getSubmittedByMemberId()));
    }

    private void apply(ClubRecord record, ClubRecordDtos.RecordRequest request) {
        record.setTitle(request.title().trim());
        record.setCategory(parse(ClubRecord.Category.class, request.category(), "분류"));
        LocalDate today = LocalDate.now(SEOUL);
        if (request.awardedOn().isAfter(today)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "수상일은 오늘 이전이어야 합니다.");
        }
        record.setAwardedOn(request.awardedOn());
        record.setAward(request.award().trim());
        record.setMedal(request.medal() == null || request.medal().isBlank()
                ? ClubRecord.Medal.NONE : parse(ClubRecord.Medal.class, request.medal(), "메달"));
        record.setTeamName(blankToNull(request.teamName()));
        String link = blankToNull(request.linkUrl());
        if (link != null && !link.matches("(?i)^https?://[^\\s]+$")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "링크는 http:// 또는 https:// 로 시작해야 합니다.");
        }
        record.setLinkUrl(link);
    }

    private ClubRecordDtos.Item save(ClubRecord record, ClubRecordDtos.RecordRequest request, Member actor) {
        listCache.evictAfterCommit();
        List<ClubRecordMember> team = resolveTeam(request.members());
        ClubRecord saved = records.saveAndFlush(record);
        recordMembers.deleteByRecordId(saved.getId());
        recordMembers.flush();
        int position = 0;
        for (ClubRecordMember row : team) {
            row.setRecordId(saved.getId());
            row.setPosition(position++);
            recordMembers.save(row);
        }
        return items(List.of(saved), actor).get(0);
    }

    private List<ClubRecordMember> resolveTeam(List<ClubRecordDtos.MemberRef> refs) {
        List<ClubRecordMember> team = new ArrayList<>();
        Set<Long> seen = new HashSet<>();
        for (ClubRecordDtos.MemberRef ref : refs == null ? List.<ClubRecordDtos.MemberRef>of() : refs) {
            ClubRecordMember row = new ClubRecordMember();
            String studentId = blankToNull(ref.studentId());
            if (studentId != null) {
                Member linked = members.findByStudentId(studentId)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "팀원 정보를 확인해 주세요."));
                if (!seen.add(linked.getId())) {
                    continue;
                }
                row.setMemberId(linked.getId());
                row.setDisplayName(linked.getName());
            } else {
                String name = blankToNull(ref.name());
                if (name == null) {
                    continue;
                }
                row.setDisplayName(name);
            }
            team.add(row);
        }
        return team;
    }

    private List<ClubRecordDtos.Item> items(List<ClubRecord> rows, Member viewer) {
        if (rows.isEmpty()) {
            return List.of();
        }
        List<Long> ids = rows.stream().map(ClubRecord::getId).toList();
        Map<Long, List<ClubRecordMember>> byRecord = recordMembers.findByRecordIdInOrderByPositionAscIdAsc(ids).stream()
                .collect(Collectors.groupingBy(ClubRecordMember::getRecordId, LinkedHashMap::new, Collectors.toList()));
        Set<Long> linkedIds = byRecord.values().stream().flatMap(Collection::stream)
                .map(ClubRecordMember::getMemberId).filter(java.util.Objects::nonNull).collect(Collectors.toSet());
        Map<Long, Member> linked = new LinkedHashMap<>();
        if (trusted(viewer) && !linkedIds.isEmpty()) {
            members.findAllById(linkedIds).forEach(m -> linked.put(m.getId(), m));
        }
        boolean staff = viewer != null && isStaff(viewer);
        return rows.stream().map(r -> {
            boolean sees = staff || (viewer != null && viewer.getId().equals(r.getSubmittedByMemberId()));
            List<ClubRecordDtos.Member> team = byRecord.getOrDefault(r.getId(), List.of()).stream().map(m -> {
                Member person = m.getMemberId() == null ? null : linked.get(m.getMemberId());
                return new ClubRecordDtos.Member(sees && person != null ? person.getStudentId() : null, m.getDisplayName(),
                        person == null ? null : person.getProfileId(),
                        person == null ? null : CommunityDisplayNames.generationNumber(person.getGeneration(), person.getStudentId()));
            }).toList();
            return new ClubRecordDtos.Item(r.getId(), r.getTitle(), r.getCategory().name(), r.getAwardedOn(), r.getAward(),
                    r.getMedal().name(), r.getTeamName(), r.getLinkUrl(), r.getPhotoName() != null,
                    r.getPhotoName() == null ? null : r.getUpdatedAt().atZone(SEOUL).toInstant().toEpochMilli(), team,
                    r.getStatus().name(), sees ? r.getRejectReason() : null);
        }).toList();
    }

    static ClubRecordDtos.Stats stats(List<ClubRecord> approved) {
        int year = LocalDate.now(SEOUL).getYear();
        int thisYear = 0;
        int[] medals = new int[3];
        for (ClubRecord r : approved) {
            if (r.getAwardedOn().getYear() == year) {
                thisYear++;
            }
            switch (r.getMedal()) {
                case GOLD -> medals[0]++;
                case SILVER -> medals[1]++;
                case BRONZE -> medals[2]++;
                default -> { }
            }
        }
        return new ClubRecordDtos.Stats(approved.size(), thisYear, medals[0], medals[1], medals[2]);
    }

    private void notifySubmitter(ClubRecord record, Member actor, String message) {
        Long submitter = record.getSubmittedByMemberId();
        if (submitter == null || submitter.equals(actor.getId())) {
            return;
        }
        members.findById(submitter).ifPresent(m -> AfterCommit.run(() -> notifications.notifyRecord(m.getStudentId(), message)));
    }

    private void requireCanEdit(Member member, ClubRecord record) {
        boolean staff = isStaff(member);
        boolean submitter = member.getId().equals(record.getSubmittedByMemberId());
        if (!staff && !submitter && record.getStatus() != ClubRecord.Status.APPROVED) {
            throw notFound(); // someone else's unapproved record does not exist for them
        }
        boolean own = submitter && record.getStatus() != ClubRecord.Status.APPROVED;
        if (!own && !staff) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "운영진만 할 수 있습니다.");
        }
    }

    /** Files nothing points at any more (a rolled-back upload, a failed delete, a crash) go once they are a day old. */
    @Scheduled(cron = "${coms.retention.record-orphans-cron:0 40 4 * * *}", zone = "Asia/Seoul")
    public void sweepOrphanFiles() {
        Set<String> referenced = new HashSet<>(records.allPhotoNames());
        referenced.addAll(records.allThumbNames());
        referenced.addAll(cohorts.allCoverNames());
        referenced.addAll(cohorts.allCoverThumbNames());
        int removed = 0;
        for (String name : storage.listOlderThan(FILE_PREFIX, java.time.Duration.ofDays(1))) {
            if (!referenced.contains(name)) {
                deleteQuietly(name);
                removed++;
            }
        }
        if (removed > 0) {
            log.info("Removed {} orphaned record files", removed);
        }
    }

    private void deleteQuietly(String name) {
        if (name == null) {
            return;
        }
        try {
            storage.delete(name);
        } catch (RuntimeException e) {
            log.warn("Could not delete record file {}", name, e);
        }
    }

    private static <E extends Enum<E>> E parse(Class<E> type, String value, String label) {
        try {
            return Enum.valueOf(type, value.trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, label + " 값이 올바르지 않습니다.");
        }
    }

    private Member viewer(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated() || authentication instanceof AnonymousAuthenticationToken) {
            return null;
        }
        return members.findByStudentId(authentication.getName()).orElse(null);
    }

    private Member requireMember(Authentication authentication) {
        Member member = viewer(authentication);
        if (member == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        if (!member.getRole().isAtLeast(Member.Role.USER)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "정회원만 할 수 있습니다.");
        }
        return member;
    }

    /** A regular member, or anyone the staff permission was explicitly granted to (even an associate). */
    private Member requireActor(Authentication authentication) {
        Member member = viewer(authentication);
        if (member == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        if (!trusted(member)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "정회원만 할 수 있습니다.");
        }
        return member;
    }

    /** Only these see who the team members are (their student IDs and profile links). */
    boolean trusted(Member member) {
        return member != null && (member.getRole().isAtLeast(Member.Role.USER) || isStaff(member));
    }

    private Member requireStaff(Authentication authentication) {
        Member member = viewer(authentication);
        if (member == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        if (!isStaff(member)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "운영진만 할 수 있습니다.");
        }
        return member;
    }

    boolean isStaff(Member member) {
        return member != null && permissions.has(member, Permission.ACTIVITY_WRITE);
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "찾을 수 없습니다.");
    }
}
