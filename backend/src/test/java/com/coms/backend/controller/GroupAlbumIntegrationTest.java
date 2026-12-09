package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.AlbumPhotoRepository;
import com.coms.backend.repository.AlbumRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NotificationRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:group-album-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/group-albums"
})
@AutoConfigureMockMvc
@Transactional
class GroupAlbumIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String LEADER = "2026121001";
    private static final String MEMBER = "2026121002";
    private static final String OTHER = "2026121003";
    private static final String OUTSIDER = "2026121004";
    private static final String OFFICER = "2026121005";
    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider tokens;
    @Autowired MemberRepository members;
    @Autowired AlbumRepository albums;
    @Autowired AlbumPhotoRepository photos;
    @Autowired NotificationRepository notifications;
    private final ObjectMapper json = new ObjectMapper();

    @BeforeEach void setUp() {
        for (String id : new String[] {LEADER, MEMBER, OTHER, OUTSIDER}) save(id, Member.Role.USER);
        save(OFFICER, Member.Role.ADMIN);
    }

    @Test void onlyGroupMembersSeeAGroupAlbumAndEveryoneElseGetsNotFound() throws Exception {
        long group = createGroup("CLUB");
        join(group, MEMBER);
        long album = createAlbum(group, MEMBER, "봄 소풍");
        long photo = upload(album, MEMBER).get("uploaded").get(0).get("id").asLong();

        // a guest cannot tell a group album from an id that was never used: same status, same body
        String anonymousMissing = mvc.perform(get("/api/albums/{id}", 999999)).andExpect(status().isUnauthorized()).andReturn().getResponse().getContentAsString();
        assertThat(mvc.perform(get("/api/albums/{id}", album)).andExpect(status().isUnauthorized()).andReturn().getResponse().getContentAsString())
                .isEqualTo(anonymousMissing);
        mvc.perform(get("/api/albums/photos/{id}/image", 999999)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/albums/photos/{id}/image", photo)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/albums").param("groupId", String.valueOf(group))).andExpect(status().isUnauthorized());
        for (String viewer : new String[] {OUTSIDER, OFFICER}) {
            mvc.perform(withCookie(get("/api/albums/{id}", album), viewer)).andExpect(status().isNotFound());
            mvc.perform(withCookie(get("/api/albums/photos/{id}/image", photo), viewer)).andExpect(status().isNotFound());
            mvc.perform(withCookie(get("/api/albums/photos/{id}/thumb", photo), viewer)).andExpect(status().isNotFound());
            mvc.perform(withCookie(get("/api/albums").param("groupId", String.valueOf(group)), viewer)).andExpect(status().isNotFound());
            if (viewer != null) upload(album, viewer, false).andExpect(status().isNotFound());
        }
        for (String viewer : new String[] {MEMBER, LEADER}) {
            mvc.perform(withCookie(get("/api/albums/{id}", album), viewer)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.album.groupId").value(group)).andExpect(jsonPath("$.album.groupName").value("그룹"))
                    .andExpect(jsonPath("$.album.publicAlbum").value(false)).andExpect(jsonPath("$.canUpload").value(true))
                    .andExpect(jsonPath("$.photos.length()").value(1));
            mvc.perform(withCookie(get("/api/albums/photos/{id}/thumb", photo), viewer)).andExpect(status().isOk())
                    .andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("no-store")));
            mvc.perform(withCookie(get("/api/albums").param("groupId", String.valueOf(group)), viewer)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].photoCount").value(1));
        }
    }

    @Test void theClubListNeverShowsGroupAlbumsAndTheyCannotBePublic() throws Exception {
        long group = createGroup("STUDY");
        long album = createAlbum(group, LEADER, "스터디 사진첩");
        for (String viewer : new String[] {LEADER, OFFICER, OUTSIDER, null}) {
            mvc.perform(withCookie(get("/api/albums"), viewer)).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
        }
        mvc.perform(patch("/api/albums/{id}", album).cookie(cookie(LEADER)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"공개로\",\"publicAlbum\":true}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.publicAlbum").value(false));
        // a public flag in the create body is ignored too
        mvc.perform(post("/api/albums").cookie(cookie(LEADER)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"또\",\"groupId\":" + group + ",\"publicAlbum\":true}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.publicAlbum").value(false));
        assertThat(albums.findByPublicAlbumTrueAndStudyGroupIdIsNullOrderByCreatedAtDescIdDesc()).isEmpty();
        // not combinable with an activity
        mvc.perform(post("/api/albums").cookie(cookie(LEADER)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"x\",\"groupId\":" + group + ",\"activityId\":1}")).andExpect(status().isBadRequest());
    }

    @Test void membersCreateButOutsidersAndOfficersCannotAndMembersAreNotifiedOnce() throws Exception {
        long group = createGroup("CLUB");
        join(group, MEMBER);
        join(group, OTHER);
        for (String denied : new String[] {OUTSIDER, OFFICER}) {
            mvc.perform(post("/api/albums").cookie(cookie(denied)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"title\":\"몰래\",\"groupId\":" + group + "}")).andExpect(status().isNotFound());
        }
        long before = notifications.count();
        long album = createAlbum(group, MEMBER, "첫 사진첩");
        assertThat(notifications.count() - before).isEqualTo(2); // leader and OTHER, not the creator
        upload(album, MEMBER);
        upload(album, OTHER);
        assertThat(notifications.count() - before).isEqualTo(2); // no notice per upload
    }

    @Test void leaderRemovesAnyonesPhotoAndAlbumButAPlainMemberOnlyOwnThings() throws Exception {
        long group = createGroup("CLUB");
        join(group, MEMBER);
        join(group, OTHER);
        long album = createAlbum(group, MEMBER, "모임 사진");
        long photo = upload(album, MEMBER).get("uploaded").get(0).get("id").asLong();
        long photo2 = upload(album, OTHER).get("uploaded").get(0).get("id").asLong();

        mvc.perform(delete("/api/albums/photos/{id}", photo).cookie(cookie(OTHER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/albums/photos/{id}", photo).cookie(cookie(OFFICER)).header("Origin", ORIGIN)).andExpect(status().isNotFound());
        mvc.perform(delete("/api/albums/photos/{id}", photo).cookie(cookie(LEADER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        mvc.perform(delete("/api/albums/photos/{id}", photo2).cookie(cookie(OTHER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());

        mvc.perform(patch("/api/albums/{id}", album).cookie(cookie(OTHER)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"바꿈\",\"publicAlbum\":false}")).andExpect(status().isForbidden());
        mvc.perform(delete("/api/albums/{id}", album).cookie(cookie(OTHER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/albums/{id}", album).cookie(cookie(OUTSIDER)).header("Origin", ORIGIN)).andExpect(status().isNotFound());
        mvc.perform(delete("/api/albums/{id}", album).cookie(cookie(OFFICER)).header("Origin", ORIGIN)).andExpect(status().isNotFound());
        mvc.perform(patch("/api/albums/{id}", album).cookie(cookie(MEMBER)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"내가 바꿈\",\"publicAlbum\":false}")).andExpect(status().isOk());

        long second = createAlbum(group, MEMBER, "두 번째");
        mvc.perform(delete("/api/albums/{id}", second).cookie(cookie(LEADER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        mvc.perform(delete("/api/albums/{id}", album).cookie(cookie(MEMBER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        assertThat(albums.findById(album)).isEmpty();
    }

    @Test void notMembersAreNotFoundWithTheSameBodyAsAMissingAlbum() throws Exception {
        long group = createGroup("CLUB");
        join(group, MEMBER);
        long album = createAlbum(group, MEMBER, "비공개");
        long photo = upload(album, MEMBER).get("uploaded").get(0).get("id").asLong();
        save("2026121006", Member.Role.ASSOCIATE);
        save("2026121007", Member.Role.USER);
        mvc.perform(post("/api/study-groups/{id}/join", group).cookie(cookie("2026121007")).header("Origin", ORIGIN)).andExpect(status().isOk()); // PENDING
        join(group, OTHER);
        mvc.perform(delete("/api/study-groups/{id}/members/me", group).cookie(cookie(OTHER)).header("Origin", ORIGIN)).andExpect(status().isNoContent()); // left
        Member demoted = members.findByStudentId(MEMBER).orElseThrow();
        String missing = mvc.perform(get("/api/albums/{id}", 999999).cookie(cookie(OUTSIDER))).andExpect(status().isNotFound())
                .andReturn().getResponse().getContentAsString();
        String missingPhoto = mvc.perform(get("/api/albums/photos/{id}/image", 999999).cookie(cookie(OUTSIDER))).andExpect(status().isNotFound())
                .andReturn().getResponse().getContentAsString();
        for (String denied : new String[] {"2026121006", "2026121007", OTHER, OUTSIDER, OFFICER}) {
            assertThat(mvc.perform(get("/api/albums/{id}", album).cookie(cookie(denied))).andExpect(status().isNotFound())
                    .andReturn().getResponse().getContentAsString()).isEqualTo(missing);
            for (String kind : new String[] {"image", "thumb"}) {
                assertThat(mvc.perform(get("/api/albums/photos/{id}/{k}", photo, kind).cookie(cookie(denied))).andExpect(status().isNotFound())
                        .andReturn().getResponse().getContentAsString()).isEqualTo(missingPhoto);
            }
            assertThat(upload(album, denied, false).andReturn().getResponse().getStatus()).as(denied).isEqualTo("2026121006".equals(denied) ? 403 : 404); // the upload filter turns an ASSOCIATE away before any album is looked up
        }
        // a member demoted below USER loses access at once
        demoted.setRole(Member.Role.ASSOCIATE);
        members.saveAndFlush(demoted);
        mvc.perform(get("/api/albums/{id}", album).cookie(cookie(MEMBER))).andExpect(status().isNotFound());
        mvc.perform(get("/api/albums/photos/{id}/image", photo).cookie(cookie(MEMBER))).andExpect(status().isNotFound());
        upload(album, MEMBER, false).andExpect(status().isForbidden()); // turned away by the upload filter
    }

    @Test void aFormerLeaderAndTheCreatorCannotRemoveOthersPhotosButTheCurrentLeaderCan() throws Exception {
        long group = createGroup("CLUB");
        join(group, MEMBER);
        join(group, OTHER);
        long album = createAlbum(group, MEMBER, "모임 사진");
        long photo = upload(album, OTHER).get("uploaded").get(0).get("id").asLong();
        // the creator is not the leader: no right to remove another member's photo
        mvc.perform(delete("/api/albums/photos/{id}", photo).cookie(cookie(MEMBER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        // hand leadership over: the former leader loses manage rights, the new one gains them
        mvc.perform(put("/api/study-groups/{id}/leader", group).cookie(cookie(OFFICER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"studentId\":\"" + OTHER + "\"}")).andExpect(status().isOk());
        mvc.perform(delete("/api/albums/photos/{id}", photo).cookie(cookie(LEADER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/albums/{id}", album).cookie(cookie(LEADER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        mvc.perform(get("/api/albums/{id}", album).cookie(cookie(LEADER))).andExpect(jsonPath("$.canManage").value(false))
                .andExpect(jsonPath("$.canModeratePhotos").value(false));
        mvc.perform(get("/api/albums/{id}", album).cookie(cookie(OTHER))).andExpect(jsonPath("$.canManage").value(true));
        mvc.perform(delete("/api/albums/{id}", album).cookie(cookie(OTHER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
    }

    @Test void theNoticeSkipsPendingAndAssociateMembers() throws Exception {
        long group = createGroup("CLUB");
        join(group, MEMBER);
        join(group, OTHER);
        mvc.perform(post("/api/study-groups/{id}/join", group).cookie(cookie(OUTSIDER)).header("Origin", ORIGIN)).andExpect(status().isOk()); // PENDING
        Member associate = members.findByStudentId(OTHER).orElseThrow();
        associate.setRole(Member.Role.ASSOCIATE);
        members.saveAndFlush(associate);
        long before = notifications.count();
        createAlbum(group, LEADER, "공지 확인");
        assertThat(notifications.count() - before).isEqualTo(1); // only MEMBER
    }

    @Test void clubQueriesNeverReturnGroupAlbumsAndTheDateIsRangeChecked() throws Exception {
        long group = createGroup("CLUB");
        createAlbum(group, LEADER, "모임만");
        mvc.perform(get("/api/albums").param("activityId", "1").cookie(cookie(LEADER))).andExpect(jsonPath("$.length()").value(0));
        assertThat(albums.findByPublicAlbumTrueAndStudyGroupIdIsNullOrderByCreatedAtDescIdDesc()).isEmpty(); // what the cohort highlights read
        mvc.perform(post("/api/albums").cookie(cookie(LEADER)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"옛날\",\"groupId\":" + group + ",\"eventDate\":\"1900-01-01\"}")).andExpect(status().isBadRequest());
        long id = createAlbum(group, LEADER, "날짜 수정");
        mvc.perform(patch("/api/albums/{id}", id).cookie(cookie(LEADER)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"날짜 수정\",\"publicAlbum\":false,\"eventDate\":\"2026-12-24\"}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.eventDate").value("2026-12-24"));
        // an update that leaves the date out keeps the stored one
        mvc.perform(patch("/api/albums/{id}", id).cookie(cookie(LEADER)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"제목만\",\"publicAlbum\":false}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("제목만")).andExpect(jsonPath("$.eventDate").value("2026-12-24"));
    }

    private long createGroup(String kind) throws Exception {
        String content = json.createObjectNode().put("name", "그룹").put("kind", kind).put("leaderStudentId", LEADER).toString();
        return body(mvc.perform(post("/api/study-groups").param("direct", "true").cookie(cookie(OFFICER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(content)).andExpect(status().isCreated())).get("id").asLong();
    }

    private void join(long id, String studentId) throws Exception {
        mvc.perform(post("/api/study-groups/{id}/join", id).cookie(cookie(studentId)).header("Origin", ORIGIN)).andExpect(status().isOk());
        mvc.perform(put("/api/study-groups/{id}/members/{sid}", id, studentId).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"approved\":true}")).andExpect(status().isOk());
    }

    private long createAlbum(long group, String as, String title) throws Exception {
        return body(mvc.perform(post("/api/albums").cookie(cookie(as)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"" + title + "\",\"groupId\":" + group + ",\"eventDate\":\"2026-12-01\"}")).andExpect(status().isOk())).get("id").asLong();
    }

    private JsonNode upload(long album, String as) throws Exception {
        return body(upload(album, as, true).andExpect(status().isOk()));
    }

    private ResultActions upload(long album, String as, boolean ignored) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        javax.imageio.ImageIO.write(new BufferedImage(64, 48, BufferedImage.TYPE_INT_RGB), "jpg", out);
        var request = multipart("/api/albums/" + album + "/photos").file(new MockMultipartFile("files", "a.jpg", "image/jpeg", out.toByteArray()))
                .header("Origin", ORIGIN).cookie(cookie(as));
        request.with(r -> {
            r.setContent(new byte[1024]); // MockMvc computes no multipart Content-Length; browsers always send one
            return r;
        });
        return mvc.perform(request);
    }

    private org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder withCookie(
            org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder builder, String studentId) {
        return studentId == null ? builder : builder.cookie(cookie(studentId));
    }

    private JsonNode body(ResultActions result) throws Exception {
        return json.readTree(result.andReturn().getResponse().getContentAsString());
    }

    private Cookie cookie(String studentId) { return new Cookie("token", tokens.generateToken(studentId, 0)); }

    private void save(String id, Member.Role role) {
        Member member = new Member();
        member.setStudentId(id);
        member.setName(id);
        member.setEmail(id + "@example.com");
        member.setPassword("test");
        member.setRole(role);
        member.setEmailVerified(true);
        members.save(member);
    }
}
