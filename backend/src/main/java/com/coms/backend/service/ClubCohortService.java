package com.coms.backend.service;

import com.coms.backend.domain.Album;
import com.coms.backend.domain.ClubActivity;
import com.coms.backend.domain.ClubCohort;
import com.coms.backend.domain.ClubProject;
import com.coms.backend.domain.ClubRecord;
import com.coms.backend.domain.ClubRecordMember;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Permission;
import com.coms.backend.domain.StudyGroup;
import com.coms.backend.dto.ClubRecordDtos;
import com.coms.backend.repository.AlbumRepository;
import com.coms.backend.repository.ClubActivityRepository;
import com.coms.backend.repository.ClubCohortRepository;
import com.coms.backend.repository.ClubProjectRepository;
import com.coms.backend.repository.ClubRecordMemberRepository;
import com.coms.backend.repository.ClubRecordRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.StudyGroupRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Collectors;

/**
 * 기수 아카이브. Every number is computed from data that already exists: members' 기수, the projects and
 * study groups those members own, the awards they won. Events and albums can only be placed in time, so they
 * are counted only for a 기수 whose year the staff have entered; otherwise the number is left out, never zero.
 */
@Service
public class ClubCohortService {
    private static final Logger log = LoggerFactory.getLogger(ClubCohortService.class);
    private static final int HIGHLIGHT_LIMIT = 12;

    private final ClubCohortRepository cohorts;
    private final MemberRepository members;
    private final ClubProjectRepository projects;
    private final StudyGroupRepository groups;
    private final ClubActivityRepository activities;
    private final AlbumRepository albums;
    private final ClubRecordRepository records;
    private final ClubRecordMemberRepository recordMembers;
    private final ClubRecordService recordService;
    private final PermissionService permissions;
    private final StorageService storage;
    private final AlbumImageProcessor images;

    public ClubCohortService(ClubCohortRepository cohorts, MemberRepository members, ClubProjectRepository projects,
                             StudyGroupRepository groups, ClubActivityRepository activities, AlbumRepository albums,
                             ClubRecordRepository records, ClubRecordMemberRepository recordMembers,
                             ClubRecordService recordService, PermissionService permissions, StorageService storage,
                             AlbumImageProcessor images) {
        this.cohorts = cohorts;
        this.members = members;
        this.projects = projects;
        this.groups = groups;
        this.activities = activities;
        this.albums = albums;
        this.records = records;
        this.recordMembers = recordMembers;
        this.recordService = recordService;
        this.permissions = permissions;
        this.storage = storage;
        this.images = images;
    }

    /**
     * Everything the numbers are computed from, loaded once per request. A visitor gets only what the public
     * pages show them: activities on the public timeline, groups that are recruiting or running, approved
     * projects and awards, public albums. Regular members (USER and above) also get the rest of what /activities lists.
     */
    private final class Data {
        final List<Member> allMembers = members.findAll();
        final Map<String, String> generationOf = new HashMap<>();
        final Map<Long, String> generationById = new HashMap<>();
        final List<ClubRecord> approved = records.findByStatusOrderByAwardedOnDescIdDesc(ClubRecord.Status.APPROVED);
        final Map<Long, Set<String>> recordGenerations = new HashMap<>();
        final List<ClubProject> approvedProjects = projects.findAllByOrderByPositionAscIdAsc().stream()
                .filter(p -> p.getReviewStatus() == ClubProject.ReviewStatus.APPROVED).toList();
        final List<StudyGroup> studyGroups;
        final List<ClubActivity> events;

        Data(boolean member) {
            studyGroups = groups.findAll().stream()
                    .filter(g -> !g.isHidden()) // hidden groups are for their participants and the staff: never counted here
                    .filter(g -> member ? g.getStatus() != StudyGroup.Status.PROPOSED
                            : g.getStatus() == StudyGroup.Status.RECRUITING || g.getStatus() == StudyGroup.Status.ACTIVE).toList();
            events = activities.findAll().stream()
                    .filter(a -> a.getKind() == ClubActivity.Kind.ACTIVITY && a.getEventDate() != null)
                    .filter(a -> member || a.isShowOnTimeline()).toList();
            for (Member m : allMembers) {
                String g = normalize(m.getGeneration());
                if (g != null) {
                    generationOf.put(m.getStudentId(), g);
                    generationById.put(m.getId(), g);
                }
            }
            for (ClubRecordMember rm : recordMembers.findAll()) {
                String g = rm.getMemberId() == null ? null : generationById.get(rm.getMemberId());
                if (g != null) {
                    recordGenerations.computeIfAbsent(rm.getRecordId(), k -> new HashSet<>()).add(g);
                }
            }
        }

        List<ClubProject> projectsOf(String g) {
            return approvedProjects.stream().filter(p -> g.equals(generationOf.get(p.getOwnerStudentId()))).toList();
        }

        List<StudyGroup> groupsOf(String g) {
            return studyGroups.stream()
                    .filter(s -> g.equals(generationOf.get(s.getLeaderStudentId() != null ? s.getLeaderStudentId() : s.getCreatedBy())))
                    .toList();
        }

        List<ClubActivity> eventsOf(Integer year) {
            return year == null ? List.of() : events.stream().filter(a -> a.getEventDate().getYear() == year).toList();
        }

        List<ClubRecord> awardsOf(String g, Integer year) {
            return approved.stream().filter(r -> recordGenerations.getOrDefault(r.getId(), Set.of()).contains(g)
                    || (year != null && r.getAwardedOn().getYear() == year)).toList();
        }
    }

    /** The public pages are hit by anyone, so each answer is kept for a minute per audience (visitor or regular member). */
    private static final long CACHE_NANOS = java.time.Duration.ofSeconds(60).toNanos();
    private record Cached(long at, Object value) {
    }
    private final Map<String, Cached> cache = new java.util.concurrent.ConcurrentHashMap<>();

    @SuppressWarnings("unchecked")
    private <T> T cached(String key, java.util.function.Supplier<T> load) {
        Cached hit = cache.get(key);
        long now = System.nanoTime();
        if (hit != null && now - hit.at() < CACHE_NANOS) {
            return (T) hit.value();
        }
        T value = load.get();
        cache.put(key, new Cached(now, value));
        return value;
    }

    private static boolean isMember(Member viewer) {
        return viewer != null && viewer.getRole().isAtLeast(Member.Role.USER);
    }

    @Transactional(readOnly = true)
    public List<ClubRecordDtos.CohortCard> list(Authentication authentication) {
        boolean member = isMember(viewer(authentication));
        return cached("list:" + member, () -> {
            Data data = new Data(member);
            Map<String, ClubCohort> saved = cohorts.findAll().stream().collect(Collectors.toMap(ClubCohort::getGeneration, c -> c));
            Set<String> generations = new TreeSet<>(Comparator.comparingInt((String s) -> Integer.parseInt(s)).reversed());
            generations.addAll(data.generationOf.values());
            generations.addAll(saved.keySet());
            return generations.stream().map(g -> card(g, saved.get(g), data)).toList();
        });
    }

    @Transactional(readOnly = true)
    public ClubRecordDtos.CohortDetail detail(Authentication authentication, String generation) {
        String g = require(generation);
        Member viewer = viewer(authentication);
        boolean member = isMember(viewer);
        return cached("detail:" + g + ":" + member, () -> buildDetail(g, member ? viewer : null));
    }

    /** {@code viewer} is a regular member, or null for everyone else. */
    private ClubRecordDtos.CohortDetail buildDetail(String g, Member viewer) {
        Data data = new Data(viewer != null);
        ClubCohort saved = cohorts.findByGeneration(g).orElse(null);
        if (saved == null && !data.generationOf.containsValue(g)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "찾을 수 없습니다.");
        }
        Integer year = saved == null ? null : saved.getYear();
        List<ClubActivity> events = data.eventsOf(year);
        Set<Long> eventIds = events.stream().map(ClubActivity::getId).collect(Collectors.toSet());
        List<ClubRecordDtos.Highlight> eventRows = events.stream()
                .sorted(Comparator.comparing(ClubActivity::getEventDate).reversed()).limit(HIGHLIGHT_LIMIT)
                .map(a -> new ClubRecordDtos.Highlight(a.getId(), a.getTitle(), a.getEventDate().toString(), "/activities")).toList();
        List<ClubRecordDtos.Highlight> albumRows = albums.findByPublicAlbumTrueOrderByCreatedAtDescIdDesc().stream()
                .filter(a -> a.getActivityId() != null && eventIds.contains(a.getActivityId())).limit(HIGHLIGHT_LIMIT)
                .map(a -> new ClubRecordDtos.Highlight(a.getId(), a.getTitle(), null, "/albums/" + a.getId())).toList();
        List<ClubRecordDtos.Highlight> projectRows = data.projectsOf(g).stream().limit(HIGHLIGHT_LIMIT)
                .map(p -> new ClubRecordDtos.Highlight(p.getId(), p.getTitle(), p.getCategory(), "/projects")).toList();
        List<ClubRecord> awards = data.awardsOf(g, year);
        return new ClubRecordDtos.CohortDetail(card(g, saved, data), projectRows,
                recordService.itemsFor(awards.stream().limit(HIGHLIGHT_LIMIT).toList(), viewer), eventRows, albumRows);
    }

    @Transactional
    public ClubRecordDtos.CohortCard update(Authentication authentication, String generation, ClubRecordDtos.CohortRequest request) {
        requireStaff(authentication);
        ClubCohort cohort = lockedCohort(require(generation));
        String summary = request.summary() == null || request.summary().isBlank() ? null : request.summary().trim();
        Integer year = request.year();
        if (year != null && (year < 1990 || year > 2100)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "연도가 올바르지 않습니다.");
        }
        cohort.setSummary(summary);
        cohort.setYear(year);
        cohort.touch();
        cache.clear();
        return card(cohort.getGeneration(), cohorts.save(cohort), new Data(true));
    }

    @Transactional
    public ClubRecordDtos.CohortCard setCover(Authentication authentication, String generation, MultipartFile file) {
        requireStaff(authentication);
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "올릴 사진을 골라 주세요.");
        }
        AlbumImageProcessor.Processed processed = images.processUpload(file);
        ClubCohort cohort = lockedCohort(require(generation));
        List<String> superseded = java.util.Arrays.asList(cohort.getCoverName(), cohort.getCoverThumbName());
        List<String> written = new java.util.ArrayList<>();
        try {
            String cover = storage.storeBytes(processed.display(), "jpg", ClubRecordService.FILE_PREFIX);
            written.add(cover);
            String thumb = storage.storeBytes(processed.thumb(), "jpg", ClubRecordService.FILE_PREFIX);
            written.add(thumb);
            cohort.setCoverName(cover);
            cohort.setCoverThumbName(thumb);
        } catch (IOException e) {
            written.forEach(this::deleteQuietly);
            log.warn("Cohort cover store failed", e);
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "사진을 저장하지 못했습니다.");
        }
        RecordFiles.deleteOnRollback(storage, written);
        cohort.touch();
        cohorts.save(cohort);
        RecordFiles.deleteAfterCommit(storage, superseded);
        cache.clear();
        return card(cohort.getGeneration(), cohort, new Data(true));
    }

    @Transactional
    public ClubRecordDtos.CohortCard removeCover(Authentication authentication, String generation) {
        requireStaff(authentication);
        ClubCohort cohort = lockedCohort(require(generation));
        RecordFiles.deleteAfterCommit(storage, java.util.Arrays.asList(cohort.getCoverName(), cohort.getCoverThumbName()));
        cohort.setCoverName(null);
        cohort.setCoverThumbName(null);
        cohort.touch();
        cache.clear();
        return card(cohort.getGeneration(), cohorts.save(cohort), new Data(true));
    }

    @Transactional(readOnly = true)
    public org.springframework.core.io.Resource cover(String generation, boolean thumb) {
        ClubCohort cohort = cohorts.findByGeneration(require(generation)).orElse(null);
        String name = cohort == null ? null : thumb ? cohort.getCoverThumbName() : cohort.getCoverName();
        if (name == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "찾을 수 없습니다.");
        }
        return storage.load(name);
    }

    /**
     * The row under its lock, so a cover upload and a summary save take turns instead of overwriting each other.
     * A 기수 nobody has saved yet is created here; two staff creating it at once is stopped by the unique key.
     */
    private ClubCohort lockedCohort(String generation) {
        ClubCohort existing = cohorts.findWithLockByGeneration(generation).orElse(null);
        if (existing != null) {
            return existing;
        }
        ClubCohort created = new ClubCohort();
        created.setGeneration(generation);
        try {
            return cohorts.saveAndFlush(created);
        } catch (org.springframework.dao.DataIntegrityViolationException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "다른 운영진이 같은 기수를 저장하고 있습니다. 잠시 뒤 다시 시도해 주세요.");
        }
    }

    private ClubRecordDtos.CohortCard card(String g, ClubCohort saved, Data data) {
        Integer year = saved == null ? null : saved.getYear();
        int memberCount = (int) data.allMembers.stream().filter(m -> g.equals(normalize(m.getGeneration()))).count();
        return new ClubRecordDtos.CohortCard(g, year, saved == null ? null : saved.getSummary(),
                saved != null && saved.getCoverName() != null,
                saved != null && saved.getCoverName() != null ? saved.getUpdatedAt().atZone(java.time.ZoneId.of("Asia/Seoul")).toInstant().toEpochMilli() : null, memberCount, data.projectsOf(g).size(),
                data.groupsOf(g).size(), year == null ? null : data.eventsOf(year).size(), data.awardsOf(g, year).size());
    }

    private static String require(String generation) {
        String g = normalize(generation);
        if (g == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "기수는 1에서 99 사이의 숫자여야 합니다.");
        }
        return g;
    }

    /** "07" and "7" are the same 기수; anything that is not 1..99 is not one. */
    static String normalize(String generation) {
        if (generation == null || !generation.trim().matches("\\d{1,3}")) {
            return null;
        }
        int value = Integer.parseInt(generation.trim());
        return value < 1 || value > 99 ? null : String.valueOf(value);
    }

    private void deleteQuietly(String name) {
        if (name == null) {
            return;
        }
        try {
            storage.delete(name);
        } catch (RuntimeException e) {
            log.warn("Could not delete cohort file {}", name, e);
        }
    }

    private Member viewer(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated() || authentication instanceof AnonymousAuthenticationToken) {
            return null;
        }
        return members.findByStudentId(authentication.getName()).orElse(null);
    }

    private void requireStaff(Authentication authentication) {
        Member member = viewer(authentication);
        if (member == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        if (!permissions.has(member, Permission.ACTIVITY_WRITE)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "운영진만 할 수 있습니다.");
        }
    }
}
