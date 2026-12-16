package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.dto.CtfDto.CtfArtifact;
import com.coms.backend.dto.CtfDto.CtfSubmission;
import com.coms.backend.repository.MemberRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.server.ResponseStatusException;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** Keys here are random bytes made for each run; no real key or flag is in the repository. */
class CtfLabFlagsTest {
    @TempDir Path dir;

    @Test void aFlagIsCOMSAroundThirtyTwoHexOfTheHmacOverLabMemberAndInstance() throws Exception {
        byte[] key = randomKey(32);
        var flags = new CtfLabFlags(write("key", key));
        assertThat(flags.ready()).isTrue();
        String flag = flags.flag("sample", 42, "0123456789abcdef");
        assertThat(flag).matches("COMS\\{[0-9a-f]{32}}");
        assertThat(CtfService.FLAG.matcher(flag).matches()).isTrue();
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key, "HmacSHA256"));
        String expected = HexFormat.of().formatHex(mac.doFinal("sample|42|0123456789abcdef".getBytes(StandardCharsets.UTF_8))).substring(0, 32);
        assertThat(flag).isEqualTo("COMS{" + expected + "}");
        assertThat(flags.flag("sample", 42, "0123456789abcdef")).isEqualTo(flag);
        // Each part of the message changes the flag, and so does the key.
        assertThat(List.of(flags.flag("sample", 43, "0123456789abcdef"), flags.flag("sample", 42, "0123456789abcdee"),
                flags.flag("other", 42, "0123456789abcdef"), new CtfLabFlags(write("other", randomKey(32))).flag("sample", 42, "0123456789abcdef")))
                .doesNotContain(flag).doesNotHaveDuplicates();
    }

    @Test void aMissingShortOrDirectoryKeyGivesNoFlags() throws Exception {
        Files.createDirectory(dir.resolve("folder"));
        for (Path unusable : List.of(dir.resolve("absent"), write("short", randomKey(CtfLabFlags.MIN_KEY_BYTES - 1)), dir.resolve("folder"))) {
            var flags = new CtfLabFlags(unusable);
            assertThat(flags.ready()).as(unusable.toString()).isFalse();
            assertThatThrownBy(() -> flags.flag("sample", 1, "0123456789abcdef")).isInstanceOf(IllegalStateException.class);
        }
    }

    /** Like a challenge without a digest: 503, not a wrong answer, and the flag is not even looked at. */
    @Test void aLabChallengeIsNotGradedWithoutTheKeyFile() {
        var catalog = mock(CtfCatalog.class);
        when(catalog.get("lab-challenge")).thenReturn(new CtfCatalog.Source("lab-challenge", 1, "실습", "WEB", "BEGINNER", 3, "요약", "설명", "힌트",
                "COMS{...}", List.of(new CtfArtifact("안내", "실습을 시작하세요")), null));
        var members = mock(MemberRepository.class);
        var member = new Member();
        member.setStudentId("2099000001");
        member.setRole(Member.Role.ASSOCIATE);
        when(members.findByStudentId("2099000001")).thenReturn(Optional.of(member));
        var jdbc = mock(JdbcClient.class);
        var labCatalog = new CtfLabCatalog(List.of(new CtfLabCatalog.Lab("sample", "lab-challenge")));
        var labs = new CtfLabService(true, 8, labCatalog, new CtfLabFlags(dir.resolve("absent")), mock(LabdClient.class), jdbc,
                mock(org.springframework.transaction.PlatformTransactionManager.class), Clock.systemUTC());
        var ctf = new CtfService(catalog, jdbc, members, mock(PermissionService.class), Clock.systemUTC(), labCatalog, labs);
        // Built at run time so no flag-shaped literal sits in the repository; the 503 comes before the flag is read.
        String wellFormed = "COMS{" + "a".repeat(32) + "}";
        assertThatThrownBy(() -> ctf.submit("2099000001", "lab-challenge", new CtfSubmission(wellFormed)))
                .isInstanceOfSatisfying(ResponseStatusException.class, refused -> assertThat(refused.getStatusCode().value()).isEqualTo(503));
        verifyNoInteractions(jdbc);
    }

    /** The detail's labId: only when labs are on and the catalog pairs a lab with the challenge. */
    @Test void theDetailNamesALabOnlyWhenLabsAreOnAndTheChallengeHasOne() {
        var jdbc = mock(JdbcClient.class);
        var labCatalog = new CtfLabCatalog(List.of(new CtfLabCatalog.Lab("sample", "lab-challenge")));
        CtfService on = service(true, labCatalog, jdbc);
        CtfService off = service(false, labCatalog, jdbc);
        assertThat(on.labIdFor("lab-challenge")).isEqualTo("sample");
        assertThat(on.labIdFor("other-challenge")).isNull();
        assertThat(off.labIdFor("lab-challenge")).isNull();
        assertThat(off.labIdFor("other-challenge")).isNull();
    }

    private CtfService service(boolean enabled, CtfLabCatalog labCatalog, JdbcClient jdbc) {
        var labs = new CtfLabService(enabled, 8, labCatalog, new CtfLabFlags(dir.resolve("absent")), new FakeLabdClient(), jdbc,
                mock(org.springframework.transaction.PlatformTransactionManager.class), Clock.systemUTC());
        return new CtfService(mock(CtfCatalog.class), jdbc, mock(MemberRepository.class), mock(PermissionService.class), Clock.systemUTC(), labCatalog, labs);
    }

    private Path write(String name, byte[] bytes) throws Exception {
        return Files.write(dir.resolve(name), bytes);
    }

    private static byte[] randomKey(int length) {
        byte[] key = new byte[length];
        new SecureRandom().nextBytes(key);
        return key;
    }
}
