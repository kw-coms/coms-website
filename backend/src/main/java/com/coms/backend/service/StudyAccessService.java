package com.coms.backend.service;

import com.coms.backend.domain.*;
import com.coms.backend.repository.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;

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

    /** Polls and the schedule manage by the current leader only; any other member of the group gets 403, an outsider 404. */
    public StudyGroup requireLeader(Long groupId, String studentId) {
        requireRoomMember(groupId, studentId);
        StudyGroup group = requireGroup(groupId);
        if (!studentId.equals(group.getLeaderStudentId())) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "리더만 할 수 있습니다.");
        return group;
    }

    public boolean isLeader(Long groupId, String studentId) {
        return studentId != null && groups.findById(groupId).map(g -> studentId.equals(g.getLeaderStudentId())).orElse(false);
    }

    /** Current leader by group, for a whole list in one query; a group without a leader has no entry. */
    public Map<Long, String> leadersOf(Collection<Long> groupIds) {
        if (groupIds.isEmpty()) return Map.of();
        return groups.findAllById(groupIds).stream().filter(g -> g.getLeaderStudentId() != null)
                .collect(java.util.stream.Collectors.toMap(StudyGroup::getId, StudyGroup::getLeaderStudentId));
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
        boolean leader = studentId.equals(group.getLeaderStudentId());
        return leader || permissions.has(actor, Permission.ACTIVITY_WRITE);
    }

    public StudyGroup requireManager(Long groupId, String studentId) {
        StudyGroup group = requireGroup(groupId);
        if (!isManager(group, studentId)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "스터디 관리 권한이 없습니다.");
        return group;
    }

    public boolean isApprovedMember(Long groupId, String studentId) {
        return studentId != null && accounts.findByStudentId(studentId)
                .map(account -> account.getRole().isAtLeast(Member.Role.USER)).orElse(false)
                && members.findByGroupIdAndStudentId(groupId, studentId)
                .map(row -> row.getStatus() == StudyGroupMember.Status.APPROVED).orElse(false);
    }

    public boolean canReadMaterials(Long groupId, String studentId) {
        if (studentId == null) return false;
        return isApprovedMember(groupId, studentId) || isManager(groupId, studentId);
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
