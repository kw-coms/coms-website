package com.coms.backend.controller;

import com.coms.backend.domain.StudyGroup;
import com.coms.backend.dto.StudyGroupDto.*;
import com.coms.backend.service.StudyGroupLookService;
import com.coms.backend.service.StudyGroupService;
import jakarta.validation.Valid;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.multipart.MultipartFile;
import java.time.Duration;
import java.util.List;

@RestController
@RequestMapping("/api/study-groups")
public class StudyGroupController {
    private final StudyGroupService studies;
    private final StudyGroupLookService looks;
    public StudyGroupController(StudyGroupService studies, StudyGroupLookService looks) { this.studies = studies; this.looks = looks; }

    @PutMapping("/{id}/color")
    public View setStudyGroupColor(@PathVariable Long id, @Valid @RequestBody ColorWrite write, Authentication auth) {
        looks.setColor(id, write.color(), auth.getName());
        return studies.view(id, auth.getName());
    }

    @PostMapping(path = "/{id}/picture", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public View uploadStudyGroupPicture(@PathVariable Long id, @RequestParam("file") MultipartFile file, Authentication auth) {
        looks.upload(id, file, auth.getName());
        return studies.view(id, auth.getName());
    }

    @DeleteMapping("/{id}/picture")
    public View removeStudyGroupPicture(@PathVariable Long id, Authentication auth) {
        looks.remove(id, auth.getName());
        return studies.view(id, auth.getName());
    }

    /** 480 or 1280 px wide, full members only; cached like a profile photo. */
    @PreAuthorize("hasRole('USER')")
    @GetMapping("/{id}/picture")
    public ResponseEntity<Resource> getStudyGroupPicture(@PathVariable Long id, @RequestParam(defaultValue = "480") int size,
                                                        @RequestParam(required = false) Long v, Authentication auth, WebRequest request) {
        StudyGroupLookService.PictureFile file = looks.file(id, size > StudyGroupLookService.SMALL, auth.getName());
        CacheControl cache = v != null && v == file.lastModifiedMillis()
                ? CacheControl.maxAge(Duration.ofDays(365)).cachePrivate().immutable() : CacheControl.noCache().cachePrivate();
        return MemberProfileController.image(file.resource(), file.name(), file.lastModifiedMillis(), request, cache);
    }

    @GetMapping
    public List<Card> listStudyGroups(@RequestParam(defaultValue = "recent") String sort,
                                      @RequestParam(defaultValue = "STUDY") StudyGroup.Kind kind, Authentication auth) {
        return studies.list(auth == null ? null : auth.getName(), sort, kind);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public View createStudyGroup(@Valid @RequestBody Write write, @RequestParam(defaultValue = "false") boolean direct, Authentication auth) {
        return studies.create(write, auth.getName(), direct);
    }

    @GetMapping("/{id}")
    public View getStudyGroup(@PathVariable Long id, Authentication auth) { return studies.view(id, auth.getName()); }

    @PutMapping("/{id}")
    public View updateStudyGroup(@PathVariable Long id, @RequestBody Write write, Authentication auth) {
        return studies.update(id, write, auth.getName());
    }

    @PostMapping("/{id}/approve")
    public View approveStudyGroup(@PathVariable Long id, Authentication auth) { return studies.approve(id, auth.getName()); }

    @PostMapping("/{id}/start")
    public View startStudyGroup(@PathVariable Long id, Authentication auth) { return studies.activate(id, auth.getName()); }

    @PostMapping("/{id}/end")
    public View endStudyGroup(@PathVariable Long id, Authentication auth) { return studies.end(id, auth.getName()); }

    @PutMapping("/{id}/leader")
    public View replaceStudyLeader(@PathVariable Long id, @Valid @RequestBody LeaderWrite write, Authentication auth) {
        return studies.appointLeader(id, write.studentId(), auth.getName());
    }

    @PostMapping("/{id}/join")
    public MemberView joinStudyGroup(@PathVariable Long id, @Valid @RequestBody(required = false) JoinWrite write, Authentication auth) {
        return studies.join(id, auth.getName(), write == null ? null : write.invite());
    }

    @PutMapping("/{id}/hidden")
    public View hideStudyGroup(@PathVariable Long id, @Valid @RequestBody HiddenWrite write, Authentication auth) {
        return studies.setHidden(id, write.hidden(), auth.getName());
    }

    @PutMapping("/{id}/materials-open")
    public View openStudyMaterials(@PathVariable Long id, @Valid @RequestBody MaterialsOpenWrite write, Authentication auth) {
        return studies.setMaterialsOpen(id, write.open(), auth.getName());
    }

    @PutMapping("/{id}/members/{studentId}/co-leader")
    public MemberView setStudyCoLeader(@PathVariable Long id, @PathVariable String studentId,
                                       @Valid @RequestBody CoLeaderWrite write, Authentication auth) {
        return studies.setCoLeader(id, studentId, write.coLeader(), auth.getName());
    }

    @PostMapping("/{id}/invite-code")
    public View rotateInviteCode(@PathVariable Long id, Authentication auth) { return studies.rotateInviteCode(id, auth.getName()); }

    @DeleteMapping("/{id}/members/me")
    public ResponseEntity<Void> leaveStudyGroup(@PathVariable Long id, Authentication auth) {
        studies.leave(id, auth.getName());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{id}/members")
    public List<MemberView> listStudyMembers(@PathVariable Long id, Authentication auth) {
        return studies.memberList(id, auth.getName());
    }

    @PostMapping("/{id}/members")
    public MemberView addStudyMember(@PathVariable Long id, @Valid @RequestBody MemberAdd write, Authentication auth) {
        return studies.addMember(id, write.studentId(), auth.getName());
    }

    @GetMapping("/{id}/member-candidates")
    public List<MemberCandidate> findStudyMemberCandidates(@PathVariable Long id, @RequestParam String query, Authentication auth) {
        return studies.memberCandidates(id, query, auth.getName());
    }

    @GetMapping("/{id}/participants")
    public List<Participant> listStudyParticipants(@PathVariable Long id, Authentication auth) {
        return studies.participants(id, auth.getName());
    }

    @PutMapping("/{id}/members/{studentId}")
    public ResponseEntity<MemberView> decideStudyMember(@PathVariable Long id, @PathVariable String studentId,
                                             @Valid @RequestBody MembershipDecision decision, Authentication auth) {
        MemberView result = studies.decideMember(id, studentId, decision.approved(), auth.getName());
        return result == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(result);
    }

    @DeleteMapping("/{id}/members/{studentId}")
    public ResponseEntity<Void> removeStudyMember(@PathVariable Long id, @PathVariable String studentId, Authentication auth) {
        studies.removeMember(id, studentId, auth.getName());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/members/{studentId}/restore")
    public MemberView restoreStudyMember(@PathVariable Long id, @PathVariable String studentId, Authentication auth) {
        return studies.restoreMember(id, studentId, auth.getName());
    }

    @GetMapping("/{id}/interest")
    public InterestSummary getStudyInterest(@PathVariable Long id, Authentication auth) { return studies.interest(id, auth.getName()); }

    @PutMapping("/{id}/interest")
    public InterestOwn setStudyInterest(@PathVariable Long id, @RequestBody InterestWrite write, Authentication auth) {
        return studies.setInterest(id, write, auth.getName());
    }

    @DeleteMapping("/{id}/interest")
    public ResponseEntity<Void> clearStudyInterest(@PathVariable Long id, Authentication auth) {
        studies.clearInterest(id, auth.getName());
        return ResponseEntity.noContent().build();
    }
}
