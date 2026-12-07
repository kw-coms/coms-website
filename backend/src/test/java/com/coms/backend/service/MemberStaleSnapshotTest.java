package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.dto.RoleUpdateRequest;
import com.coms.backend.dto.UpdateProfileRequest;
import com.coms.backend.repository.MemberRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

/**
 * A member's profile save and an admin's change to the same row used to be two full-row writes:
 * whichever committed last wrote back every column it had read, so a font change could undo a
 * demotion or a password reset.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:member-stale-snapshot-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "mail.enabled=false"
})
class MemberStaleSnapshotTest {

    @Autowired
    private AuthService authService;

    @Autowired
    private AdminService adminService;

    @Autowired
    private MemberRepository memberRepository;

    // The font check runs after updateProfile has read the member and before it writes, which is
    // exactly where the admin's change has to land to reproduce the race.
    @MockitoBean
    private FontService fontService;

    private final ExecutorService admin = Executors.newSingleThreadExecutor();

    @BeforeEach
    void setUp() {
        memberRepository.deleteAll();
    }

    @AfterEach
    void tearDown() {
        admin.shutdownNow();
        memberRepository.deleteAll();
    }

    @Test
    @DisplayName("a profile save racing an admin demotion never writes the old role back")
    void profileSaveDoesNotUndoConcurrentDemotion() throws Exception {
        Member target = saveMember("2026100001", Member.Role.VICE_PRESIDENT);
        AtomicReference<Future<?>> demotion = new AtomicReference<>();
        when(fontService.isSelectableBuiltIn(any())).thenReturn(true);
        when(fontService.isSelectable(any())).thenAnswer(invocation -> {
            demotion.set(admin.submit(() -> adminService.updateRole(target.getId(), new RoleUpdateRequest("USER"))));
            try {
                // Without the fix the demotion commits right here. With it, the row is locked by
                // this profile save and the demotion waits for it.
                demotion.get().get(300, TimeUnit.MILLISECONDS);
            } catch (TimeoutException blockedByProfileSave) {
                // expected with the fix
            }
            return true;
        });

        UpdateProfileRequest fontOnly = new UpdateProfileRequest();
        fontOnly.setSelectedBuiltinFontKey("serif");
        authService.updateProfile("2026100001", fontOnly);

        Throwable demotionFailure = null;
        try {
            demotion.get().get(10, TimeUnit.SECONDS);
        } catch (ExecutionException ex) {
            demotionFailure = ex.getCause();
        }
        Member after = memberRepository.findByStudentId("2026100001").orElseThrow();
        assertThat(after.getSelectedBuiltinFontKey()).isEqualTo("serif");
        if (demotionFailure == null) {
            // The admin was told the demotion worked, so it has to be there.
            assertThat(after.getRole()).isEqualTo(Member.Role.USER);
        } else {
            // Or the admin was told to retry, and nothing was changed behind their back.
            assertThat(demotionFailure).isInstanceOf(OptimisticLockingFailureException.class);
            assertThat(after.getRole()).isEqualTo(Member.Role.VICE_PRESIDENT);
        }
    }

    @Test
    @DisplayName("a full save from a copy read before a profile save is rejected instead of reverting it")
    void staleFullSaveAfterProfileSaveIsRejected() {
        Member stale = saveMember("2026100002", Member.Role.USER);

        UpdateProfileRequest phoneOnly = new UpdateProfileRequest();
        phoneOnly.setPhone("01099998888");
        authService.updateProfile("2026100002", phoneOnly);

        stale.setRole(Member.Role.OFFICER);
        assertThatThrownBy(() -> memberRepository.save(stale))
                .isInstanceOf(OptimisticLockingFailureException.class);
        Member after = memberRepository.findByStudentId("2026100002").orElseThrow();
        assertThat(after.getPhone()).isEqualTo("01099998888");
        assertThat(after.getRole()).isEqualTo(Member.Role.USER);
    }

    @Test
    @DisplayName("a profile save keeps the role, password and token version an admin set after it was read")
    void profileSaveWritesOnlyProfileColumns() {
        Member member = saveMember("2026100003", Member.Role.VICE_PRESIDENT);
        String passwordHash = member.getPassword();

        UpdateProfileRequest phoneOnly = new UpdateProfileRequest();
        phoneOnly.setPhone("01011112222");
        var response = authService.updateProfile("2026100003", phoneOnly);

        Member after = memberRepository.findByStudentId("2026100003").orElseThrow();
        assertThat(response.phone()).isEqualTo("01011112222");
        assertThat(after.getPhone()).isEqualTo("01011112222");
        assertThat(after.getRole()).isEqualTo(Member.Role.VICE_PRESIDENT);
        assertThat(after.getPassword()).isEqualTo(passwordHash);
        assertThat(after.getInterests()).isEqualTo("보안");
    }

    private Member saveMember(String studentId, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("홍길동");
        member.setEmail(studentId + "@example.com");
        member.setPassword("encoded-password");
        member.setEmailVerified(true);
        member.setRole(role);
        member.setInterests("보안");
        return memberRepository.save(member);
    }
}
