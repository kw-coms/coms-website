package com.coms.backend.service;

import com.coms.backend.config.StudyConcurrencyDatabase;
import com.coms.backend.domain.Album;
import com.coms.backend.domain.AlbumPhoto;
import com.coms.backend.domain.ClubActivity;
import com.coms.backend.domain.Member;
import com.coms.backend.dto.AlbumDtos;
import com.coms.backend.repository.AlbumPhotoRepository;
import com.coms.backend.repository.AlbumRepository;
import com.coms.backend.repository.ClubActivityRepository;
import com.coms.backend.repository.MemberRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Not transactional on purpose: file removal runs after commit, and the races need real commits. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "storage.location=./build/test-uploads/album-lifecycle"
})
class AlbumLifecycleTest extends StudyConcurrencyDatabase {
    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        StudyConcurrencyDatabase.configure(registry, "album_lifecycle");
    }

    @Autowired AlbumService service;
    @Autowired AlbumRepository albums;
    @Autowired AlbumPhotoRepository photos;
    @Autowired MemberRepository members;
    @Autowired ClubActivityRepository activities;
    @Autowired StorageService storage;
    @Autowired PlatformTransactionManager transactions;

    private Member member(Member.Role role) {
        String id = "al" + UUID.randomUUID().toString().substring(0, 8);
        Member member = new Member();
        member.setStudentId(id);
        member.setName("회원" + id.substring(2, 5));
        member.setEmail(id + "@example.invalid");
        member.setPassword("unused");
        member.setRole(role);
        member.setEmailVerified(true);
        return members.saveAndFlush(member);
    }

    private static Authentication auth(Member member) {
        return new UsernamePasswordAuthenticationToken(member.getStudentId(), null,
                List.of(new SimpleGrantedAuthority("ROLE_" + member.getRole().name())));
    }

    private Album album(Member creator, boolean publicAlbum) {
        Album album = new Album();
        album.setTitle("봄 MT");
        album.setPublicAlbum(publicAlbum);
        album.setCreatedByMemberId(creator.getId());
        return albums.saveAndFlush(album);
    }

    private static byte[] jpeg() {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(new BufferedImage(64, 48, BufferedImage.TYPE_INT_RGB), "jpg", out);
            return out.toByteArray();
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    /** A JPEG with an Exif APP1 segment carrying GPS-looking bytes, inserted right after SOI. */
    private static byte[] jpegWithExif() {
        byte[] plain = jpeg();
        byte[] payload = ("Exif\0\0MM\0*GPS 37.5665N 126.9780E secret-location").getBytes(StandardCharsets.ISO_8859_1);
        int length = payload.length + 2;
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(plain, 0, 2);
        out.write(0xFF);
        out.write(0xE1);
        out.write(length >> 8);
        out.write(length & 0xFF);
        out.write(payload, 0, payload.length);
        out.write(plain, 2, plain.length - 2);
        return out.toByteArray();
    }

    private static MockMultipartFile file(byte[] content) {
        return new MockMultipartFile("files", "a.jpg", "image/jpeg", content);
    }

    private Set<String> albumFiles() {
        return new HashSet<>(storage.listOlderThan(AlbumService.FILE_PREFIX, Duration.ofDays(-1)));
    }

    private boolean exists(String name) {
        try {
            return storage.load(name).exists();
        } catch (ResponseStatusException e) {
            return false;
        }
    }

    private Album activityAlbum(Member creator) {
        ClubActivity activity = new ClubActivity();
        activity.setTitle("가을 MT");
        activity.setCategory("EVENT");
        activity.setCreatedBy(creator.getStudentId());
        activity.setCreatedByName(creator.getName());
        activity.setCreatedAt(LocalDateTime.now());
        activity.setUpdatedAt(LocalDateTime.now());
        Album album = album(creator, false);
        album.setActivityId(activities.saveAndFlush(activity).getId());
        return albums.saveAndFlush(album);
    }

    @Test
    void sendingTheSameFileAgainReturnsThePhotoAlreadyInTheActivity() {
        Member uploader = member(Member.Role.USER);
        Member other = member(Member.Role.USER);
        Album album = activityAlbum(uploader);
        Long first = service.upload(auth(uploader), album.getId(), List.of(file(jpeg()))).uploaded().get(0).id();
        Set<String> stored = albumFiles();

        AlbumDtos.UploadResult again = service.upload(auth(uploader), album.getId(), List.of(file(jpeg())));

        assertThat(again.rejected()).isEmpty();
        assertThat(again.uploaded()).extracting(AlbumDtos.Photo::id).containsExactly(first);
        assertThat(photos.findByAlbumIdOrderByCreatedAtDescIdDesc(album.getId())).hasSize(1);
        assertThat(albumFiles()).isEqualTo(stored);

        // The same picture from another member is theirs: it stays when the first member deletes their own.
        AlbumDtos.Photo byOther = service.upload(auth(other), album.getId(), List.of(file(jpeg()))).uploaded().get(0);
        assertThat(byOther.id()).isNotEqualTo(first);
        assertThat(byOther.mine()).isTrue();
        service.deletePhoto(auth(uploader), first);
        assertThat(photos.findByAlbumIdOrderByCreatedAtDescIdDesc(album.getId())).extracting(AlbumPhoto::getId).containsExactly(byOther.id());

        // A different picture still goes in, and an album with no activity keeps every photo sent.
        service.upload(auth(uploader), album.getId(), List.of(file(jpegWithOtherPixels())));
        assertThat(photos.findByAlbumIdOrderByCreatedAtDescIdDesc(album.getId())).hasSize(2);
        Album loose = album(uploader, false);
        service.upload(auth(uploader), loose.getId(), List.of(file(jpeg()), file(jpeg())));
        assertThat(photos.findByAlbumIdOrderByCreatedAtDescIdDesc(loose.getId())).hasSize(2);
    }

    @Test
    void twoIdenticalUploadsAtOnceInsertOnePhoto() throws Exception {
        Member uploader = member(Member.Role.USER);
        Album album = activityAlbum(uploader);
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            List<Future<AlbumDtos.UploadResult>> results = java.util.stream.Stream.of("sent", "sent again")
                    .map(attempt -> pool.submit(() -> {
                        start.await();
                        return service.upload(auth(uploader), album.getId(), List.of(file(jpeg())));
                    })).toList();
            start.countDown();
            Set<Long> ids = new HashSet<>();
            for (Future<AlbumDtos.UploadResult> result : results) {
                ids.add(result.get(30, TimeUnit.SECONDS).uploaded().get(0).id());
            }
            assertThat(ids).hasSize(1);
        } finally {
            pool.shutdownNow();
        }
        assertThat(photos.findByAlbumIdOrderByCreatedAtDescIdDesc(album.getId())).hasSize(1);
    }

    private static byte[] jpegWithOtherPixels() {
        try {
            BufferedImage image = new BufferedImage(64, 48, BufferedImage.TYPE_INT_RGB);
            image.createGraphics().fillRect(0, 0, 32, 48);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(image, "jpg", out);
            return out.toByteArray();
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void exifAndGpsNeverReachTheStoredFiles() throws Exception {
        Member uploader = member(Member.Role.USER);
        Album album = album(uploader, false);
        byte[] original = jpegWithExif();
        assertThat(new String(original, StandardCharsets.ISO_8859_1)).contains("Exif").contains("GPS");

        AlbumDtos.UploadResult result = service.upload(auth(uploader), album.getId(), List.of(file(original)));

        assertThat(result.uploaded()).hasSize(1);
        AlbumPhoto stored = photos.findByUploaderMemberId(uploader.getId()).get(0);
        for (String name : new String[]{stored.getStoredName(), stored.getThumbName()}) {
            byte[] bytes = storage.load(name).getInputStream().readAllBytes();
            String text = new String(bytes, StandardCharsets.ISO_8859_1);
            assertThat(text).doesNotContain("Exif").doesNotContain("GPS").doesNotContain("secret-location");
            assertThat(bytes).isNotEqualTo(original);
            assertThat(ImageIO.read(new ByteArrayInputStream(bytes))).isNotNull();
        }
    }

    @Test
    void filesGoAfterTheCommitOfDeletePhotoDeleteAlbumAndWithdrawal() {
        Member staff = member(Member.Role.OFFICER);
        Member uploader = member(Member.Role.USER);
        Album album = album(staff, false);
        service.upload(auth(uploader), album.getId(), List.of(file(jpeg()), file(jpeg())));
        List<AlbumPhoto> items = photos.findByAlbumIdOrderByCreatedAtDescIdDesc(album.getId());
        assertThat(items).hasSize(2);

        AlbumPhoto first = items.get(0);
        service.deletePhoto(auth(uploader), first.getId());
        assertThat(exists(first.getStoredName())).isFalse();
        assertThat(exists(first.getThumbName())).isFalse();

        AlbumPhoto second = items.get(1);
        service.deleteAlbum(auth(staff), album.getId());
        assertThat(albums.findById(album.getId())).isEmpty();
        assertThat(exists(second.getStoredName())).isFalse();
        assertThat(exists(second.getThumbName())).isFalse();

        Album another = album(staff, false);
        service.upload(auth(uploader), another.getId(), List.of(file(jpeg())));
        AlbumPhoto mine = photos.findByUploaderMemberId(uploader.getId()).get(0);
        new TransactionTemplate(transactions).executeWithoutResult(s -> service.deleteByUploader(uploader.getId()));
        assertThat(exists(mine.getStoredName())).isFalse();
    }

    @Test
    void aRolledBackUploadLeavesNoFilesAndARolledBackDeleteKeepsThem() {
        Member staff = member(Member.Role.OFFICER);
        Member uploader = member(Member.Role.USER);
        Album album = album(staff, false);
        Set<String> before = albumFiles();

        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            service.upload(auth(uploader), album.getId(), List.of(file(jpeg())));
            status.setRollbackOnly();
        });
        assertThat(albumFiles()).isEqualTo(before);
        assertThat(photos.findByUploaderMemberId(uploader.getId())).isEmpty();

        service.upload(auth(uploader), album.getId(), List.of(file(jpeg())));
        AlbumPhoto kept = photos.findByUploaderMemberId(uploader.getId()).get(0);
        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            service.deleteByUploader(uploader.getId());
            status.setRollbackOnly();
        });
        assertThat(exists(kept.getStoredName())).isTrue();
        assertThat(photos.findByUploaderMemberId(uploader.getId())).hasSize(1);
    }

    @Test
    void theDailySweepRemovesOnlyOldFilesNothingPointsAt() throws Exception {
        Member uploader = member(Member.Role.USER);
        Album album = album(uploader, false);
        service.upload(auth(uploader), album.getId(), List.of(file(jpeg())));
        AlbumPhoto referenced = photos.findByUploaderMemberId(uploader.getId()).get(0);
        String oldOrphan = storage.storeBytes(new byte[]{1}, "jpg", AlbumService.FILE_PREFIX);
        String youngOrphan = storage.storeBytes(new byte[]{1}, "jpg", AlbumService.FILE_PREFIX);
        long twoDaysAgo = System.currentTimeMillis() - Duration.ofDays(2).toMillis();
        assertThat(storage.load(oldOrphan).getFile().setLastModified(twoDaysAgo)).isTrue();
        assertThat(storage.load(referenced.getStoredName()).getFile().setLastModified(twoDaysAgo)).isTrue();

        service.sweepOrphanFiles();

        assertThat(exists(oldOrphan)).isFalse();
        assertThat(exists(youngOrphan)).isTrue();
        assertThat(exists(referenced.getStoredName())).isTrue();
    }

    @Test
    void anUploadWaitingBehindWithdrawalStoresNothing() throws Exception {
        Member staff = member(Member.Role.OFFICER);
        Member leaving = member(Member.Role.USER);
        Album album = album(staff, false);
        Set<String> before = albumFiles();
        CountDownLatch locked = new CountDownLatch(1);
        CountDownLatch uploadStarted = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<?> withdrawal = pool.submit(() -> new TransactionTemplate(transactions).executeWithoutResult(status -> {
                members.findWithLockById(leaving.getId()).orElseThrow();
                locked.countDown();
                try {
                    uploadStarted.await(10, TimeUnit.SECONDS);
                    Thread.sleep(700); // let the upload reach the member row lock
                } catch (InterruptedException e) {
                    throw new IllegalStateException(e);
                }
                service.deleteByUploader(leaving.getId());
                members.deleteById(leaving.getId());
            }));
            assertThat(locked.await(10, TimeUnit.SECONDS)).isTrue();
            Future<AlbumDtos.UploadResult> upload = pool.submit(() -> {
                uploadStarted.countDown();
                return service.upload(auth(leaving), album.getId(), List.of(file(jpeg())));
            });
            withdrawal.get(30, TimeUnit.SECONDS);
            AlbumDtos.UploadResult result = upload.get(30, TimeUnit.SECONDS);

            assertThat(result.uploaded()).isEmpty();
            assertThat(result.rejected()).hasSize(1);
            assertThat(photos.findByUploaderMemberId(leaving.getId())).isEmpty();
            assertThat(albumFiles()).isEqualTo(before);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void twoStaffCreatingTheSameActivityAlbumGetOneConflict() throws Exception {
        Member staff = member(Member.Role.OFFICER);
        ClubActivity activity = new ClubActivity();
        activity.setTitle("MT");
        activity.setCategory("EVENT");
        activity.setCreatedBy(staff.getStudentId());
        activity.setCreatedByName(staff.getName());
        activity.setCreatedAt(LocalDateTime.now());
        activity.setUpdatedAt(LocalDateTime.now());
        Long activityId = activities.saveAndFlush(activity).getId();
        AlbumDtos.CreateRequest request = new AlbumDtos.CreateRequest(null, null, activityId, false, null, null);
        CountDownLatch go = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            List<Future<Integer>> results = List.of(
                    pool.submit(() -> attempt(staff, request, go)),
                    pool.submit(() -> attempt(staff, request, go)));
            go.countDown();
            int ok = 0;
            int conflict = 0;
            for (Future<Integer> result : results) {
                int status = result.get(30, TimeUnit.SECONDS);
                if (status == 200) ok++;
                if (status == 409) conflict++;
            }
            assertThat(ok).isEqualTo(1);
            assertThat(conflict).isEqualTo(1);
        } finally {
            pool.shutdownNow();
        }
    }

    private int attempt(Member staff, AlbumDtos.CreateRequest request, CountDownLatch go) throws Exception {
        go.await();
        try {
            service.create(auth(staff), request);
            return 200;
        } catch (ResponseStatusException e) {
            return e.getStatusCode().value();
        }
    }

    @Test
    void detailPagesBy120AndTheListUsesGroupedCounts() {
        Member uploader = member(Member.Role.USER);
        Album album = album(uploader, true);
        for (int i = 0; i < 125; i++) {
            AlbumPhoto photo = new AlbumPhoto();
            photo.setAlbumId(album.getId());
            photo.setUploaderMemberId(uploader.getId());
            photo.setUploaderName(uploader.getName());
            photo.setStoredName("album-x" + i + ".jpg");
            photo.setThumbName("album-y" + i + ".jpg");
            photo.setSizeBytes(1);
            photo.setWidth(1);
            photo.setHeight(1);
            photos.save(photo);
        }

        AlbumDtos.Detail first = service.detail(null, album.getId(), null);
        assertThat(first.photos()).hasSize(120);
        assertThat(first.nextCursor()).isNotNull();
        assertThat(first.album().photoCount()).isEqualTo(125);
        AlbumDtos.Detail second = service.detail(null, album.getId(), first.nextCursor());
        assertThat(second.photos()).hasSize(5);
        assertThat(second.nextCursor()).isNull();
        assertThat(service.list(null, null, null).stream().filter(a -> a.id().equals(album.getId())).findFirst().orElseThrow()
                .coverPhotoId()).isEqualTo(first.photos().get(0).id());
        assertThatThrownBy(() -> service.detail(null, 999_999_999L, null)).isInstanceOf(ResponseStatusException.class);
    }
}
