package com.coms.backend.service;

import com.coms.backend.domain.*;
import com.coms.backend.repository.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

@Service
@Transactional(readOnly = true)
public class StudyAccessService {
    private final StudyGroupRepository groups;
    private final StudyGroupMemberRepository members;
    private final MemberRepository accounts;
    private final PermissionService permissions;

    public StudyAccessService(StudyGroupRepository groups, StudyGroupMemberRepository members,
                              MemberRepository accounts, PermissionService permissions) {
        this.groups = groups;
        this.members = members;
        this.accounts = accounts;
        this.permissions = permissions;
    }

    public StudyGroup requireGroup(Long id) {
        return groups.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "스터디를 찾을 수 없습니다."));
    }

    /** Study-only features (materials, interest survey, course progress) do not exist for CLUB groups. */
    public StudyGroup requireStudy(Long id) {
        StudyGroup group = requireGroup(id);
        if (group.getKind() != StudyGroup.Kind.STUDY) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "스터디를 찾을 수 없습니다.");
        return group;
    }

    /** Locks any kind of group (club or study); polls, events and attendance are shared by both. */
    StudyGroup lockAnyGroup(Long id) {
        return groups.findByIdForUpdate(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "모임을 찾을 수 없습니다."));
    }

    /**
     * Who runs a group: its leader and, in a STUDY, its co-leaders. This is the only place that gives a co-leader anything;
     * what stays with the leader and the officers asks {@link #requireOwner} instead.
     */
    public boolean runs(Long groupId, String studentId) {
        return studentId != null && groups.findById(groupId).map(g -> runs(g, studentId)).orElse(false);
    }

    private boolean runs(StudyGroup group, String studentId) {
        return (studentId.equals(group.getLeaderStudentId())
                || members.findByGroupIdAndStudentId(group.getId(), studentId).map(row -> coLeads(group, row)).orElse(false))
                && isFullMember(studentId);
    }

    private boolean isFullMember(String studentId) {
        return accounts.findByStudentId(studentId).map(account -> account.getRole().isAtLeast(Member.Role.USER)).orElse(false);
    }

    /** The row alone; the account must also still have USER rank. */
    private static boolean coLeads(StudyGroup group, StudyGroupMember row) {
        return group.getKind() == StudyGroup.Kind.STUDY && row.getRole() == StudyGroupMember.Role.CO_LEADER
                && row.getStatus() == StudyGroupMember.Status.APPROVED;
    }

    /** Polls and the schedule are managed by whoever runs the group; any other member of it gets 403, an outsider 404. */
    public StudyGroup requireRunner(Long groupId, String studentId) {
        requireRoomMember(groupId, studentId);
        StudyGroup group = requireGroup(groupId);
        if (!runs(group, studentId)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "리더만 할 수 있습니다.");
        return group;
    }

    /** The co-leaders by group, longest-standing first, for a whole list in two queries; a group without one has no entry. */
    public Map<Long, List<Member>> coLeadersOf(Collection<StudyGroup> of) {
        Map<Long, StudyGroup> byId = of.stream().collect(Collectors.toMap(StudyGroup::getId, g -> g));
        List<StudyGroupMember> rows = byId.isEmpty() ? List.of() : members.findByGroupIdInAndRoleOrderByJoinedAtAscIdAsc(byId.keySet(), StudyGroupMember.Role.CO_LEADER)
                .stream().filter(row -> coLeads(byId.get(row.getGroupId()), row)).toList();
        if (rows.isEmpty()) return Map.of();
        Map<String, Member> people = accounts.findByStudentIdIn(rows.stream().map(StudyGroupMember::getStudentId).distinct().toList()).stream()
                .filter(account -> account.getRole().isAtLeast(Member.Role.USER)).collect(Collectors.toMap(Member::getStudentId, m -> m));
        return rows.stream().filter(row -> people.containsKey(row.getStudentId()))
                .collect(Collectors.groupingBy(StudyGroupMember::getGroupId, Collectors.mapping(row -> people.get(row.getStudentId()), Collectors.toList())));
    }

    /** Student ids of whoever runs each group, for a whole list. */
    public Map<Long, Set<String>> runnersOf(Collection<Long> groupIds) {
        if (groupIds.isEmpty()) return Map.of();
        List<StudyGroup> found = groups.findAllById(groupIds);
        Map<Long, List<Member>> coLeaders = coLeadersOf(found);
        return found.stream().collect(Collectors.toMap(StudyGroup::getId, g -> Stream.concat(Stream.ofNullable(g.getLeaderStudentId()),
                coLeaders.getOrDefault(g.getId(), List.of()).stream().map(Member::getStudentId)).collect(Collectors.toSet())));
    }

    /**
     * Who hears what happens in a group: whoever can still run it. {@link #runnersOf} also names a leader who lost USER rank,
     * because the materials they uploaded stay the leader's.
     */
    public Set<String> runnersToTell(Long groupId) {
        return runnersOf(List.of(groupId)).getOrDefault(groupId, Set.of()).stream().filter(this::isFullMember).collect(Collectors.toSet());
    }

    /** The groups a member of USER rank or above is in and runs, by name. */
    public List<StudyGroup> groupsRunBy(String studentId) {
        if (accounts.findByStudentId(studentId).filter(account -> account.getRole().isAtLeast(Member.Role.USER)).isEmpty()) return List.of();
        Map<Long, StudyGroupMember> mine = members.findByStudentIdAndStatus(studentId, StudyGroupMember.Status.APPROVED).stream()
                .collect(Collectors.toMap(StudyGroupMember::getGroupId, row -> row));
        return groups.findAllById(mine.keySet()).stream().filter(g -> studentId.equals(g.getLeaderStudentId()) || coLeads(g, mine.get(g.getId())))
                .sorted(Comparator.comparing(StudyGroup::getName)).toList();
    }

    /**
     * What a co-leader never gets: appointing co-leaders, handing the study over, ending it, opening its materials.
     * The current leader of a STUDY or an activity officer; a CLUB leaves all of it to officers.
     */
    public void requireOwner(StudyGroup group, Member actor) {
        boolean leader = group.getKind() == StudyGroup.Kind.STUDY && actor.getStudentId().equals(group.getLeaderStudentId())
                && actor.getRole().isAtLeast(Member.Role.USER);
        if (!leader && !permissions.has(actor, Permission.ACTIVITY_WRITE)) throw ownerOnly();
    }

    static ResponseStatusException ownerOnly() {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, "스터디장이나 활동 관리 권한이 있는 운영진만 할 수 있습니다.");
    }

    /** Who may see the group's private schedule: APPROVED members whose account still has USER rank or above. */
    public Set<String> fullMemberIds(Long groupId) {
        List<String> approved = approvedMembers(groupId).stream().map(StudyGroupMember::getStudentId).toList();
        if (approved.isEmpty()) return Set.of();
        return accounts.findByStudentIdIn(approved).stream().filter(m -> m.getRole().isAtLeast(Member.Role.USER))
                .map(Member::getStudentId).collect(java.util.stream.Collectors.toSet());
    }

    public Member requireMember(String studentId) {
        return accounts.findByStudentId(studentId).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."));
    }

    public boolean isManager(Long groupId, String studentId) {
        if (studentId == null) return false;
        return isManager(requireGroup(groupId), studentId);
    }

    private boolean isManager(StudyGroup group, String studentId) {
        if (studentId == null) return false;
        Member actor = requireMember(studentId);
        if (!actor.getRole().isAtLeast(Member.Role.USER)) return false;
        return runs(group, studentId) || permissions.has(actor, Permission.ACTIVITY_WRITE);
    }

    public StudyGroup requireManager(Long groupId, String studentId) {
        StudyGroup group = requireGroup(groupId);
        if (!isManager(group, studentId)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "스터디 관리 권한이 없습니다.");
        return group;
    }

    public boolean isApprovedMember(Long groupId, String studentId) {
        return studentId != null && isFullMember(studentId)
                && members.findByGroupIdAndStudentId(groupId, studentId)
                .map(row -> row.getStatus() == StudyGroupMember.Status.APPROVED).orElse(false);
    }

    public boolean canReadMaterials(Long groupId, String studentId) {
        if (studentId == null) return false;
        return isApprovedMember(groupId, studentId) || isManager(groupId, studentId);
    }

    /**
     * The one rule for reading a study's file: the group's own people, and any full member once the leader opened the
     * rounds' files. ArchiveFileRepository.findVisible says the same in SQL. Changing a file still needs {@link #requireParticipant}.
     */
    public boolean canReadFile(ArchiveFile file, String studentId) {
        if (file.getStudyGroupId() == null || studentId == null) return false;
        return canReadMaterials(file.getStudyGroupId(), studentId)
                || file.getStudySessionId() != null && opensRoundFiles(requireGroup(file.getStudyGroupId()), studentId);
    }

    public boolean opensRoundFiles(StudyGroup group, String studentId) {
        return group.getKind() == StudyGroup.Kind.STUDY && group.isMaterialsOpen() && isPublished(group) && studentId != null && isFullMember(studentId);
    }

    /** Whether anyone outside the study may read about its rounds and people at all: approved by an officer and not hidden. */
    public static boolean isPublished(StudyGroup group) {
        return !group.isHidden() && group.getStatus() != StudyGroup.Status.PROPOSED;
    }

    /** The log and who took part: every full member, in the study or not; an unpublished study looks missing to outsiders. */
    public StudyGroup requireStudyReader(Long groupId, String studentId) {
        StudyGroup group = requireStudy(groupId);
        if (!isPublished(group) && !canReadMaterials(groupId, studentId)) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "스터디를 찾을 수 없습니다.");
        if (!isFullMember(studentId)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "정회원부터 볼 수 있습니다.");
        return group;
    }

    /** {@link #canReadMaterials} for a whole list: which of these studies the member is in or looks after. */
    public Set<Long> insideOf(Collection<Long> groupIds, Member member) {
        if (groupIds.isEmpty() || member == null || !member.getRole().isAtLeast(Member.Role.USER)) return Set.of();
        if (permissions.has(member, Permission.ACTIVITY_WRITE)) return Set.copyOf(groupIds);
        return members.findByStudentIdAndStatus(member.getStudentId(), StudyGroupMember.Status.APPROVED).stream()
                .map(StudyGroupMember::getGroupId).filter(groupIds::contains).collect(Collectors.toSet());
    }

    /**
     * Chat and notices: the leader and APPROVED members of USER rank or above, nobody else. An officer who
     * is not a member gets the same 404 as a stranger (officers moderate by hiding or ending the group).
     */
    public Member requireRoomMember(Long groupId, String studentId) {
        Member actor = studentId == null ? null : accounts.findByStudentId(studentId).orElse(null);
        boolean ok = actor != null && actor.getRole().isAtLeast(Member.Role.USER) && groups.existsById(groupId)
                && members.findByGroupIdAndStudentId(groupId, studentId).map(row -> row.getStatus() == StudyGroupMember.Status.APPROVED).orElse(false);
        if (!ok) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "모임을 찾을 수 없습니다.");
        return actor;
    }

    public StudyGroup requireParticipant(Long groupId, String studentId) {
        StudyGroup group = requireGroup(groupId);
        if (!canReadMaterials(groupId, studentId)) throw participantOnly();
        return group;
    }

    boolean requireParticipantAndCheckManager(StudyGroup group, String studentId) {
        boolean manager = isManager(group, studentId);
        if (!manager && !isApprovedMember(group.getId(), studentId)) throw participantOnly();
        return manager;
    }

    private static ResponseStatusException participantOnly() {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, "승인된 스터디 멤버만 볼 수 있습니다.");
    }

    public List<StudyGroupMember> approvedMembers(Long groupId) {
        return members.findByGroupIdAndStatus(groupId, StudyGroupMember.Status.APPROVED);
    }
}
