package com.coms.backend.discord;

import com.coms.backend.domain.EligibleMember;
import com.coms.backend.dto.MemberResponse;
import com.coms.backend.repository.EligibleMemberRepository;
import com.coms.backend.service.AuthService;
import java.time.*;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class DiscordLinkTest {
    private final EligibleMember row = new EligibleMember();

    @Test void followsRosterCutoffAndPreservesActualGeneration() {
        row.setGeneration("054기");
        row.setAdmissionYear(2019);
        assertEquals(new RosterRoles("54기","졸업생"), RosterRoles.from(row,2026));
        row.setAdmissionYear(2020);
        assertEquals(new RosterRoles("54기","재학생"), RosterRoles.from(row,2026));
    }

    @Test void manualStatusWinsOnEveryRefreshAndCanBeReset() {
        row.setAdmissionYear(2022);
        row.setGeneration("55");
        row.setDepartment("정보과학교육원 컴퓨터공학");
        row.setAcademicStatus(EligibleMember.AcademicStatus.GRADUATE);
        assertEquals(new RosterRoles("55기","졸업생","정과원 · 컴퓨터공학"), RosterRoles.from(row,2026));
        assertEquals("졸업생", RosterRoles.from(row,2027).status());
        row.setAcademicStatus(EligibleMember.AcademicStatus.STUDENT);
        assertEquals("재학생", RosterRoles.from(row,2035).status());
        row.setAcademicStatus(EligibleMember.AcademicStatus.AUTO);
        assertEquals("졸업생", RosterRoles.from(row,2035).status());
    }

    @Test void rejectsUnknownAndInvalidRows() {
        assertThrows(ResponseStatusException.class, () -> RosterRoles.from(row,2026));
        row.setGeneration("0기");
        row.setStudentId("2026000000");
        assertThrows(ResponseStatusException.class, () -> RosterRoles.from(row,2026));
    }

    @Test void callbackConsumesStateBeforeCallingDiscord() {
        var auth = mock(AuthService.class);
        var repo = mock(EligibleMemberRepository.class);
        var db = mock(JdbcTemplate.class);
        var api = mock(DiscordGateway.class);
        var principal = mock(Authentication.class);
        var clock = Clock.fixed(Instant.parse("2026-12-01T00:00:00Z"),ZoneOffset.UTC);
        var controller = new DiscordController(auth,repo,db,api,clock);
        when(api.enabled()).thenReturn(true);
        when(principal.getName()).thenReturn("2026000000");
        var member = mock(MemberResponse.class);
        when(auth.getMe("2026000000")).thenReturn(member);
        when(member.id()).thenReturn(11L);
        when(member.studentId()).thenReturn("2026000000");
        var body = new DiscordController.Callback("code","nonce");
        assertThrows(ResponseStatusException.class, () -> controller.finish(principal,body));
        when(member.emailVerified()).thenReturn(true);
        assertThrows(ResponseStatusException.class, () -> controller.finish(principal,body));
        row.setStudentId("2026000000");
        when(repo.findByStudentId("2026000000")).thenReturn(Optional.of(row));
        when(db.update(startsWith("UPDATE discord_links SET nonce"),eq(11L),eq("nonce"),eq(clock.millis()))).thenReturn(1,0);
        when(api.identify("code")).thenReturn("11111111111111111");
        when(db.update(startsWith("UPDATE discord_links SET discord_id"),eq("11111111111111111"),eq(11L),eq("11111111111111111"))).thenReturn(1);
        var target = new RosterRoles("60기","재학생");
        assertEquals(target,controller.finish(principal,body));
        assertThrows(ResponseStatusException.class, () -> controller.finish(principal,body));
        verify(api).identify("code");
        verify(api).sync("11111111111111111",target);
    }

    @Test void statusTellsTheMemberWhatTheyGetAndWhatIsMissing() {
        var auth = mock(AuthService.class);
        var repo = mock(EligibleMemberRepository.class);
        var db = mock(JdbcTemplate.class);
        var api = mock(DiscordGateway.class);
        var principal = mock(Authentication.class);
        var clock = Clock.fixed(Instant.parse("2026-12-01T00:00:00Z"),ZoneOffset.UTC);
        var controller = new DiscordController(auth,repo,db,api,clock);
        assertEquals(new DiscordController.DiscordStatus(false,false,null,null),controller.status(principal));
        verifyNoInteractions(auth,db);

        when(api.enabled()).thenReturn(true);
        when(principal.getName()).thenReturn("2026000000");
        var member = mock(MemberResponse.class);
        when(auth.getMe("2026000000")).thenReturn(member);
        when(member.id()).thenReturn(11L);
        when(member.studentId()).thenReturn("2026000000");
        assertEquals(new DiscordController.DiscordStatus(true,false,null,DiscordController.Blocker.EMAIL),controller.status(principal));
        when(member.emailVerified()).thenReturn(true);
        assertEquals(new DiscordController.DiscordStatus(true,false,null,DiscordController.Blocker.ROSTER),controller.status(principal));
        row.setStudentId("2026000000");
        when(repo.findByStudentId("2026000000")).thenReturn(Optional.of(row));
        when(db.queryForObject(startsWith("SELECT EXISTS"),eq(Boolean.class),eq(11L))).thenReturn(true);
        assertEquals(new DiscordController.DiscordStatus(true,true,new RosterRoles("60기","재학생"),null),controller.status(principal));
        verify(api,never()).identify(any());
        verify(db,never()).update(anyString(),any(Object[].class));
    }
}
