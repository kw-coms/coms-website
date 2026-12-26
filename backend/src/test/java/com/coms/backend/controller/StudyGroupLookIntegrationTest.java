package com.coms.backend.controller;

import com.coms.backend.domain.*;
import com.coms.backend.repository.*;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.StorageService;
import com.coms.backend.service.StudyGroupLookService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.AbstractMockHttpServletRequestBuilder;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** The colour and picture of a study or club. Not @Transactional: old files go only after a real commit. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:study-look-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/study-look"
})
@AutoConfigureMockMvc
class StudyGroupLookIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String LEADER = "2026122701";
    private static final String CO = "2026122702";
    private static final String MEMBER = "2026122703";
    private static final String OUTSIDER = "2026122704";
    private static final String ASSOCIATE = "2026122705";
    private static final String OFFICER = "2026122706";
    private static final String BUSY = "2026122707";
    private static final String BASE = "/api/study-groups/";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider tokens;
    @Autowired MemberRepository members;
    @Autowired StudyGroupRepository groups;
    @Autowired StudyGroupMemberRepository memberships;
    @Autowired StorageService storage;
    @Autowired StudyGroupLookService looks;
    private final ObjectMapper json = new ObjectMapper();
    private long study;
    private long club;

    @BeforeEach void setUp() {
        for (String id : List.of(LEADER, CO, MEMBER, OUTSIDER)) save(id, Member.Role.USER);
        save(ASSOCIATE, Member.Role.ASSOCIATE);
        save(OFFICER, Member.Role.OFFICER);
        study = group(StudyGroup.Kind.STUDY);
        club = group(StudyGroup.Kind.CLUB);
        for (long id : List.of(study, club)) {
            join(id, CO, StudyGroupMember.Role.CO_LEADER);
            join(id, MEMBER, StudyGroupMember.Role.MEMBER);
        }
    }

    @AfterEach void clean() {
        memberships.deleteAll();
        groups.deleteAll();
        members.deleteAll();
    }

    @Test void onlyWhoeverRunsTheGroupDressesIt() throws Exception {
        // In a CLUB the co-leader row means nothing: the leader and the officers only.
        for (String who : List.of(MEMBER, OUTSIDER, ASSOCIATE)) {
            refused(study, who, 403);
            refused(club, who, 403);
        }
        refused(club, CO, 403);
        refused(study, null, 401);
        for (String who : List.of(LEADER, CO, OFFICER)) dressed(study, who);
        for (String who : List.of(LEADER, OFFICER)) dressed(club, who);
        send(put(BASE + study + "/color"), LEADER, color("hotpink")).andExpect(status().isBadRequest());
        send(put(BASE + study + "/color"), LEADER, color(null)).andExpect(status().isBadRequest());
        send(multipart(BASE + study + "/picture").file(new MockMultipartFile("file", "a.jpg", "image/jpeg", "<svg/>".getBytes(StandardCharsets.UTF_8))), LEADER, null)
                .andExpect(status().isBadRequest());
        // A real picture that is only too big, so nothing but the size can refuse it.
        byte[] big = java.util.Arrays.copyOf(photo().getBytes(), 5 * 1024 * 1024 + 1);
        assertThat(body(send(multipart(BASE + study + "/picture").file(new MockMultipartFile("file", "a.jpg", "image/jpeg", big)), LEADER, null)
                .andExpect(status().isBadRequest())).toString()).contains("5MB 이하만");
        StudyGroup ended = groups.findById(study).orElseThrow();
        ended.setStatus(StudyGroup.Status.ENDED);
        groups.saveAndFlush(ended);
        dressed(study, LEADER);
    }

    @Test void thePictureIsForFullMembersAndAHiddenGroupOnlyForWhoSeesIt() throws Exception {
        assertThat(view(study, OUTSIDER).get("picture").isNull()).isTrue();
        dressed(study, LEADER);
        String small = view(study, OUTSIDER).get("picture").get("small").asText();
        String large = view(study, OUTSIDER).get("picture").get("large").asText();
        for (String who : List.of(LEADER, CO, MEMBER, OUTSIDER, OFFICER)) {
            send(get(small), who, null).andExpect(status().isOk()).andExpect(content().contentType(MediaType.IMAGE_JPEG))
                    .andExpect(header().string("Cache-Control", "max-age=31536000, private, immutable"));
            assertThat(card(who).get("picture").get("small").asText()).isEqualTo(small);
        }
        assertThat(size(small)).isEqualTo("480x270");
        assertThat(size(large)).isEqualTo("1280x720");
        send(get(small), ASSOCIATE, null).andExpect(status().isForbidden());
        send(get(small), null, null).andExpect(status().isUnauthorized());
        for (String who : new String[] {ASSOCIATE, null}) {
            assertThat(card(who).get("picture").isNull()).isTrue();
            assertThat(card(who).get("color").asText()).isEqualTo("teal");
        }
        assertThat(view(study, ASSOCIATE).get("picture").isNull()).isTrue();

        send(put(BASE + study + "/hidden"), OFFICER, json.createObjectNode().put("hidden", true)).andExpect(status().isOk());
        for (String who : List.of(LEADER, CO, MEMBER, OFFICER)) send(get(small), who, null).andExpect(status().isOk());
        send(get(small), OUTSIDER, null).andExpect(status().isNotFound());
        // Asked to join: sees the hidden study as its page allows. Sent away: does not, not even with the old address.
        join(study, OUTSIDER, StudyGroupMember.Role.MEMBER, StudyGroupMember.Status.PENDING);
        send(get(small), OUTSIDER, null).andExpect(status().isOk());
        StudyGroupMember row = memberships.findByGroupIdAndStudentId(study, OUTSIDER).orElseThrow();
        row.setStatus(StudyGroupMember.Status.REMOVED);
        memberships.saveAndFlush(row);
        send(get(small), OUTSIDER, null).andExpect(status().isNotFound());
    }

    @Test void anAccountUploadsTwentyTimesADayWhateverBecomesOfTheFiles() throws Exception {
        save(BUSY, Member.Role.OFFICER);
        for (int i = 0; i < 20; i++) send(multipart(BASE + study + "/picture").file(new MockMultipartFile("file", "a.jpg", "image/jpeg", new byte[] {1})), BUSY, null).andExpect(status().isBadRequest());
        send(multipart(BASE + study + "/picture").file(photo()), BUSY, null).andExpect(status().isTooManyRequests());
        // Somebody else's day is their own.
        dressed(study, CO);
    }

    @Test void theUploadLosesItsLocationAndAReplacedPictureLeavesNoFile() throws Exception {
        dressed(study, LEADER);
        List<String> first = names();
        assertThat(first).allSatisfy(name -> assertThat(storage.load(name).exists()).isTrue());
        assertThat(new String(storage.load(first.get(1)).getContentAsByteArray(), StandardCharsets.ISO_8859_1)).doesNotContain("Exif").doesNotContain("secret-location");
        String before = view(study, LEADER).get("picture").get("small").asText();
        dressed(study, LEADER);
        assertThat(view(study, LEADER).get("picture").get("small").asText()).isNotEqualTo(before);
        assertThat(first).allSatisfy(name -> assertThatThrownBy(() -> storage.load(name)).hasMessageContaining("404"));
        List<String> second = names();
        // Both files in use and a forgotten one, all two days old: only the forgotten one goes.
        java.nio.file.Path stored = java.nio.file.Path.of("build/test-uploads/study-look"), forgotten = stored.resolve("study-picture-forgotten.jpg");
        java.nio.file.Files.write(forgotten, new byte[] {1});
        for (String name : List.of(second.get(0), second.get(1), "study-picture-forgotten.jpg"))
            java.nio.file.Files.setLastModifiedTime(stored.resolve(name), java.nio.file.attribute.FileTime.from(java.time.Instant.now().minus(java.time.Duration.ofDays(2))));
        assertThat(looks.sweepOrphanFiles()).isPositive();
        assertThat(forgotten).doesNotExist();
        assertThat(second).allSatisfy(name -> assertThat(storage.load(name).exists()).isTrue());
        send(delete(BASE + study + "/picture"), LEADER, null).andExpect(status().isOk()).andExpect(jsonPath("$.picture").doesNotExist());
        assertThat(second).allSatisfy(name -> assertThatThrownBy(() -> storage.load(name)).hasMessageContaining("404"));
    }

    @Test void changingTheLookKeepsTheVersionAnOpenEditFormHolds() throws Exception {
        JsonNode opened = view(study, LEADER);
        dressed(study, LEADER);
        JsonNode after = view(study, LEADER);
        assertThat(after.get("version")).isEqualTo(opened.get("version"));
        assertThat(after.get("updatedAt")).isEqualTo(opened.get("updatedAt"));
        send(put(BASE + study), LEADER, json.createObjectNode().put("name", "자료구조").put("term", "2026 2학기").put("version", opened.get("version").asLong()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.color").value("teal")).andExpect(jsonPath("$.picture.small").exists());
    }

    private void dressed(long group, String who) throws Exception {
        send(put(BASE + group + "/color"), who, color("teal")).andExpect(status().isOk()).andExpect(jsonPath("$.color").value("teal"));
        send(multipart(BASE + group + "/picture").file(photo()), who, null).andExpect(status().isOk()).andExpect(jsonPath("$.picture.small").exists());
    }

    private void refused(long group, String who, int code) throws Exception {
        send(put(BASE + group + "/color"), who, color("teal")).andExpect(status().is(code));
        send(multipart(BASE + group + "/picture").file(photo()), who, null).andExpect(status().is(code));
        send(delete(BASE + group + "/picture"), who, null).andExpect(status().is(code));
    }

    private List<String> names() {
        StudyGroup stored = groups.findById(study).orElseThrow();
        return List.of(stored.getPictureSmallName(), stored.getPictureLargeName());
    }

    private String size(String url) throws Exception {
        BufferedImage image = ImageIO.read(new ByteArrayInputStream(send(get(url), LEADER, null).andReturn().getResponse().getContentAsByteArray()));
        return image.getWidth() + "x" + image.getHeight();
    }

    /** A portrait JPEG with an Exif block carrying GPS-looking bytes right after SOI. */
    private static MockMultipartFile photo() throws Exception {
        ByteArrayOutputStream jpeg = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(1600, 2400, BufferedImage.TYPE_INT_RGB), "jpg", jpeg);
        byte[] payload = "Exif\0\0MM\0*GPS 37.5665N secret-location".getBytes(StandardCharsets.ISO_8859_1);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(jpeg.toByteArray(), 0, 2);
        out.write(new byte[] {(byte) 0xFF, (byte) 0xE1, 0, (byte) (payload.length + 2)});
        out.write(payload);
        out.write(jpeg.toByteArray(), 2, jpeg.size() - 2);
        return new MockMultipartFile("file", "a.jpg", "image/jpeg", out.toByteArray());
    }

    private com.fasterxml.jackson.databind.node.ObjectNode color(String token) { return json.createObjectNode().put("color", token); }
    private JsonNode view(long group, String who) throws Exception { return body(send(get(BASE + group), who, null).andExpect(status().isOk())); }
    private JsonNode card(String who) throws Exception {
        for (JsonNode card : body(send(get("/api/study-groups"), who, null).andExpect(status().isOk()))) if (card.get("id").asLong() == study) return card;
        throw new AssertionError("the study is not listed for " + who);
    }
    private JsonNode body(ResultActions result) throws Exception { return json.readTree(result.andReturn().getResponse().getContentAsByteArray()); }

    private ResultActions send(AbstractMockHttpServletRequestBuilder<?> request, String who, JsonNode content) throws Exception {
        if (who != null) request.cookie(new Cookie("token", tokens.generateToken(who, 0)));
        if (content != null) request.contentType(MediaType.APPLICATION_JSON).content(content.toString());
        return mvc.perform(request.header("Origin", ORIGIN));
    }

    private long group(StudyGroup.Kind kind) {
        StudyGroup group = new StudyGroup();
        group.setName("자료구조");
        group.setKind(kind);
        group.setTerm("2026 2학기");
        group.setLeaderStudentId(LEADER);
        group.setCreatedBy(LEADER);
        group.setStatus(StudyGroup.Status.ACTIVE);
        long id = groups.saveAndFlush(group).getId();
        join(id, LEADER, StudyGroupMember.Role.LEADER);
        return id;
    }

    private void join(long group, String studentId, StudyGroupMember.Role role) { join(group, studentId, role, StudyGroupMember.Status.APPROVED); }

    private void join(long group, String studentId, StudyGroupMember.Role role, StudyGroupMember.Status status) {
        StudyGroupMember row = new StudyGroupMember();
        row.setGroupId(group);
        row.setStudentId(studentId);
        row.setRole(role);
        row.setStatus(status);
        memberships.saveAndFlush(row);
    }

    private void save(String id, Member.Role role) {
        Member member = new Member();
        member.setStudentId(id);
        member.setName("이름 " + id);
        member.setEmail(id + "@example.com");
        member.setEmailVerified(true);
        member.setPassword("unused");
        member.setRole(role);
        members.saveAndFlush(member);
    }
}
