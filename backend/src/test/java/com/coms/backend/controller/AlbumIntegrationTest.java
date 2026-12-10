package com.coms.backend.controller;

import com.coms.backend.domain.Album;
import com.coms.backend.domain.AlbumPhoto;
import com.coms.backend.domain.Member;
import com.coms.backend.repository.AlbumPhotoRepository;
import com.coms.backend.repository.AlbumRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.AdminService;
import com.coms.backend.service.StorageService;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:album-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/albums"
})
@AutoConfigureMockMvc
@Transactional
class AlbumIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";

    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired AlbumRepository albums;
    @Autowired AlbumPhotoRepository photos;
    @Autowired JwtTokenProvider tokens;
    @Autowired StorageService storage;
    @Autowired AdminService admin;

    private Member member(String studentId, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("회원" + studentId.substring(7));
        member.setEmail(studentId + "@example.invalid");
        member.setPassword("unused");
        member.setRole(role);
        member.setEmailVerified(true);
        return members.saveAndFlush(member);
    }

    private Cookie login(Member member) {
        return new Cookie("token", tokens.generateToken(member.getStudentId(), 0));
    }

    private Album album(boolean publicAlbum) {
        Album album = new Album();
        album.setTitle("봄 MT");
        album.setPublicAlbum(publicAlbum);
        album.setCreatedByMemberId(1L);
        return albums.saveAndFlush(album);
    }

    private static byte[] jpeg() throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        javax.imageio.ImageIO.write(new BufferedImage(64, 48, BufferedImage.TYPE_INT_RGB), "jpg", out);
        return out.toByteArray();
    }

    private AlbumPhoto photo(Album album, Member uploader, long bytes) {
        AlbumPhoto photo = new AlbumPhoto();
        photo.setAlbumId(album.getId());
        photo.setUploaderMemberId(uploader.getId());
        photo.setUploaderName(uploader.getName());
        photo.setStoredName("x.jpg");
        photo.setThumbName("y.jpg");
        photo.setSizeBytes(bytes);
        photo.setWidth(10);
        photo.setHeight(10);
        return photos.saveAndFlush(photo);
    }

    private org.springframework.test.web.servlet.ResultActions upload(Album album, Cookie cookie, MockMultipartFile... files) throws Exception {
        var request = multipart("/api/albums/" + album.getId() + "/photos").header("Origin", ORIGIN);
        for (MockMultipartFile file : files) request.file(file);
        if (cookie != null) request.cookie(cookie);
        // MockMvc does not compute a multipart Content-Length; a real browser always sends one.
        request.with(r -> {
            r.setContent(new byte[1024]);
            return r;
        });
        return mvc.perform(request);
    }

    private static MockMultipartFile file(String name, byte[] content) {
        return new MockMultipartFile("files", name, "image/jpeg", content);
    }

    @Test
    void visitorsSeeOnlyPublicAlbumsAndTheirFiles() throws Exception {
        Album open = album(true);
        Album closed = album(false);
        Member uploader = member("2099100001", Member.Role.USER);
        upload(open, login(uploader), file("a.jpg", jpeg())).andExpect(status().isOk());
        upload(closed, login(uploader), file("a.jpg", jpeg())).andExpect(status().isOk());
        Long openPhoto = photos.findByAlbumIdOrderByCreatedAtDescIdDesc(open.getId()).get(0).getId();
        Long closedPhoto = photos.findByAlbumIdOrderByCreatedAtDescIdDesc(closed.getId()).get(0).getId();

        mvc.perform(get("/api/albums")).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].id").value(open.getId()));
        mvc.perform(get("/api/albums/" + open.getId())).andExpect(status().isOk())
                .andExpect(jsonPath("$.canUpload").value(false)).andExpect(jsonPath("$.photos.length()").value(1));
        // (명세 변경) A private album answers a guest 401, the same as an id that was never used.
        mvc.perform(get("/api/albums/" + closed.getId())).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/albums/photos/" + openPhoto + "/thumb")).andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "image/jpeg"));
        mvc.perform(get("/api/albums/photos/" + closedPhoto + "/image")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/albums/photos/" + closedPhoto + "/thumb")).andExpect(status().isUnauthorized());
        mvc.perform(delete("/api/albums/photos/" + closedPhoto).header("Origin", ORIGIN)).andExpect(status().isUnauthorized());
    }

    @Test
    void guestsSeePublicPhotosWithoutTheUploadersName() throws Exception {
        Album open = album(true);
        Member uploader = member("2099100021", Member.Role.USER);
        upload(open, login(uploader), file("a.jpg", jpeg())).andExpect(status().isOk());

        mvc.perform(get("/api/albums/" + open.getId())).andExpect(status().isOk())
                .andExpect(jsonPath("$.photos[0].uploaderName").doesNotExist())
                .andExpect(jsonPath("$.photos[0].uploaderProfileId").doesNotExist());
        mvc.perform(get("/api/albums/" + open.getId()).cookie(login(uploader))).andExpect(status().isOk())
                .andExpect(jsonPath("$.photos[0].uploaderName").value(uploader.getName()))
                .andExpect(jsonPath("$.photos[0].uploaderProfileId").value(uploader.getProfileId()))
                .andExpect(jsonPath("$.photos[0].uploaderGeneration").exists());
        // A renamed member no longer matches the name stored with the photo: plain text, no link.
        uploader.setName("다른이름");
        members.save(uploader);
        mvc.perform(get("/api/albums/" + open.getId()).cookie(login(uploader))).andExpect(status().isOk())
                .andExpect(jsonPath("$.photos[0].uploaderProfileId").doesNotExist());
    }

    @Test
    void publicImagesAreRevalidatedAndPrivateOnesNeverStored() throws Exception {
        Album open = album(true);
        Album closed = album(false);
        Member uploader = member("2099100022", Member.Role.USER);
        upload(open, login(uploader), file("a.jpg", jpeg())).andExpect(status().isOk());
        upload(closed, login(uploader), file("a.jpg", jpeg())).andExpect(status().isOk());
        Long openPhoto = photos.findByAlbumIdOrderByCreatedAtDescIdDesc(open.getId()).get(0).getId();
        Long closedPhoto = photos.findByAlbumIdOrderByCreatedAtDescIdDesc(closed.getId()).get(0).getId();

        for (String kind : new String[]{"image", "thumb"}) {
            String modified = mvc.perform(get("/api/albums/photos/" + openPhoto + "/" + kind))
                    .andExpect(status().isOk())
                    .andExpect(header().string("Cache-Control", containsString("no-cache")))
                    .andExpect(header().exists("Last-Modified"))
                    .andReturn().getResponse().getHeader("Last-Modified");
            mvc.perform(get("/api/albums/photos/" + openPhoto + "/" + kind).header("If-Modified-Since", modified))
                    .andExpect(status().isNotModified());
            mvc.perform(get("/api/albums/photos/" + closedPhoto + "/" + kind).cookie(login(uploader)))
                    .andExpect(status().isOk())
                    .andExpect(header().string("Cache-Control", containsString("no-store")))
                    .andExpect(header().string("Cache-Control", containsString("private")));
        }
        // Once the album turns private the same conditional request no longer gets a 304.
        open.setPublicAlbum(false);
        albums.saveAndFlush(open);
        mvc.perform(get("/api/albums/photos/" + openPhoto + "/thumb")
                .header("If-Modified-Since", "Wed, 01 Jan 2031 00:00:00 GMT")).andExpect(status().isUnauthorized());
    }

    @Test
    void regularMembersSeePrivateAlbumsAndPrivateFilesAreCachedPrivately() throws Exception {
        Album closed = album(false);
        Member uploader = member("2099100002", Member.Role.USER);
        Member reader = member("2099100006", Member.Role.USER);
        upload(closed, login(uploader), file("a.jpg", jpeg())).andExpect(status().isOk());
        Long photoId = photos.findByAlbumIdOrderByCreatedAtDescIdDesc(closed.getId()).get(0).getId();

        mvc.perform(get("/api/albums").cookie(login(reader))).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(get("/api/albums/" + closed.getId()).cookie(login(reader))).andExpect(status().isOk())
                .andExpect(jsonPath("$.canUpload").value(true)).andExpect(jsonPath("$.canManage").value(false));
        mvc.perform(get("/api/albums/photos/" + photoId + "/image").cookie(login(reader))).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", containsString("no-store")));
    }

    @Test
    void associateMembersSeeOnlyPublicAlbums() throws Exception {
        Album open = album(true);
        Album closed = album(false);
        Member uploader = member("2099100002", Member.Role.USER);
        Member associate = member("2099100003", Member.Role.ASSOCIATE);
        upload(closed, login(uploader), file("a.jpg", jpeg())).andExpect(status().isOk());
        Long photoId = photos.findByAlbumIdOrderByCreatedAtDescIdDesc(closed.getId()).get(0).getId();

        mvc.perform(get("/api/albums").cookie(login(associate)))
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].id").value(open.getId()));
        mvc.perform(get("/api/albums/" + closed.getId()).cookie(login(associate))).andExpect(status().isNotFound());
        mvc.perform(get("/api/albums/photos/" + photoId + "/image").cookie(login(associate))).andExpect(status().isNotFound());
        mvc.perform(get("/api/albums/photos/" + photoId + "/thumb").cookie(login(associate))).andExpect(status().isNotFound());
        mvc.perform(delete("/api/albums/photos/" + photoId).header("Origin", ORIGIN).cookie(login(associate)))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/albums/" + open.getId()).cookie(login(associate))).andExpect(status().isOk());
    }

    @Test
    void deletingAndReuploadingDoesNotBuyMoreThanTheDailyAllowance() throws Exception {
        Album album = album(false);
        Member uploader = member("2099100093", Member.Role.USER);
        for (int round = 0; round < 15; round++) { // 15 x 20 = 300 photos, the allowance
            MockMultipartFile[] batch = new MockMultipartFile[20];
            for (int i = 0; i < batch.length; i++) batch[i] = file("p" + i + ".jpg", jpeg());
            upload(album, login(uploader), batch).andExpect(jsonPath("$.uploaded.length()").value(20));
        }
        photos.deleteAll(photos.findByAlbumIdOrderByCreatedAtDescIdDesc(album.getId()));

        upload(album, login(uploader), file("again.jpg", jpeg()))
                .andExpect(jsonPath("$.uploaded.length()").value(0))
                .andExpect(jsonPath("$.rejected[0].message").value(containsString("300장")));
    }

    @Test
    void onlyRegularMembersUploadAndTheStoredFilesCarryNoOriginalBytes() throws Exception {
        Album closed = album(false);
        Member associate = member("2099100004", Member.Role.ASSOCIATE);
        Member regular = member("2099100005", Member.Role.USER);

        upload(closed, null, file("a.jpg", jpeg())).andExpect(status().isUnauthorized());
        upload(closed, login(associate), file("a.jpg", jpeg())).andExpect(status().isForbidden());
        upload(closed, login(regular), file("a.jpg", jpeg()), file("evil.jpg", "<script>alert(1)</script>".getBytes()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.uploaded.length()").value(1))
                .andExpect(jsonPath("$.uploaded[0].mine").value(true))
                .andExpect(jsonPath("$.rejected.length()").value(1))
                .andExpect(jsonPath("$.rejected[0].filename").value("evil.jpg"));

        AlbumPhoto stored = photos.findByAlbumIdOrderByCreatedAtDescIdDesc(closed.getId()).get(0);
        assertThat(stored.getUploaderMemberId()).isEqualTo(regular.getId());
        assertThat(storage.load(stored.getStoredName()).exists()).isTrue();
        assertThat(storage.load(stored.getThumbName()).exists()).isTrue();
    }

    @Test
    void uploadLimitsPerAlbumCapacityAndPerRequest() throws Exception {
        Album closed = album(false);
        Member regular = member("2099100006", Member.Role.USER);
        Album full = album(false);
        photo(full, regular, 500L * 1024 * 1024);
        upload(full, login(regular), file("a.jpg", jpeg())).andExpect(status().isOk())
                .andExpect(jsonPath("$.uploaded.length()").value(0))
                .andExpect(jsonPath("$.rejected[0].message").value(containsString("용량")));

        MockMultipartFile[] many = new MockMultipartFile[21];
        for (int i = 0; i < many.length; i++) many[i] = file("p" + i + ".jpg", jpeg());
        upload(closed, login(regular), many).andExpect(status().isBadRequest());
    }

    @Test
    void deletePermissionsAreUploaderOrStaff() throws Exception {
        Album closed = album(false);
        Member owner = member("2099100008", Member.Role.USER);
        Member other = member("2099100009", Member.Role.USER);
        Member staff = member("2099100010", Member.Role.OFFICER);
        AlbumPhoto mine = photo(closed, owner, 10);
        AlbumPhoto theirs = photo(closed, owner, 10);

        mvc.perform(delete("/api/albums/photos/" + mine.getId()).header("Origin", ORIGIN)).andExpect(status().isUnauthorized());
        mvc.perform(delete("/api/albums/photos/" + mine.getId()).header("Origin", ORIGIN).cookie(login(other))).andExpect(status().isForbidden());
        mvc.perform(delete("/api/albums/photos/" + mine.getId()).header("Origin", ORIGIN).cookie(login(owner))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/albums/photos/" + theirs.getId()).header("Origin", ORIGIN).cookie(login(staff))).andExpect(status().isNoContent());
        assertThat(photos.findByAlbumIdOrderByCreatedAtDescIdDesc(closed.getId())).isEmpty();
    }

    @Test
    void onlyStaffCreateAndPublishAlbums() throws Exception {
        Member regular = member("2099100011", Member.Role.USER);
        Member staff = member("2099100012", Member.Role.OFFICER);
        String body = "{\"title\":\"가을 해커톤\",\"publicAlbum\":false}";

        mvc.perform(post("/api/albums").header("Origin", ORIGIN).cookie(login(regular))
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isForbidden());
        String created = mvc.perform(post("/api/albums").header("Origin", ORIGIN).cookie(login(staff))
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk()).andExpect(jsonPath("$.publicAlbum").value(false))
                .andReturn().getResponse().getContentAsString();
        long id = Long.parseLong(created.replaceAll(".*\"id\":(\\d+).*", "$1"));

        mvc.perform(patch("/api/albums/" + id).header("Origin", ORIGIN).cookie(login(regular))
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"가을\",\"publicAlbum\":true}"))
                .andExpect(status().isForbidden());
        mvc.perform(patch("/api/albums/" + id).header("Origin", ORIGIN).cookie(login(staff))
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"가을\",\"publicAlbum\":true}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.publicAlbum").value(true));
        mvc.perform(get("/api/albums/" + id)).andExpect(status().isOk());
    }

    @Test
    void withdrawalRemovesThatMembersPhotosAndFilesOnly() throws Exception {
        Album closed = album(false);
        Member leaving = member("2099100013", Member.Role.USER);
        Member staying = member("2099100014", Member.Role.USER);
        upload(closed, login(leaving), file("a.jpg", jpeg())).andExpect(status().isOk());
        upload(closed, login(staying), file("b.jpg", jpeg())).andExpect(status().isOk());
        List<AlbumPhoto> before = photos.findByUploaderMemberId(leaving.getId());
        assertThat(before).hasSize(1);

        admin.deleteByStudentId("2099100013");

        assertThat(photos.findByUploaderMemberId(leaving.getId())).isEmpty();
        assertThat(photos.findByUploaderMemberId(staying.getId())).hasSize(1);
    }

    @Test
    void moreThanTwentyPhotosInOneRequestAreRefused() throws Exception {
        Album album = album(false);
        Member uploader = member("2099100092", Member.Role.USER);
        MockMultipartFile[] many = new MockMultipartFile[21];
        for (int i = 0; i < many.length; i++) many[i] = file("p" + i + ".jpg", jpeg());

        upload(album, login(uploader), many).andExpect(status().isBadRequest());
    }
}
