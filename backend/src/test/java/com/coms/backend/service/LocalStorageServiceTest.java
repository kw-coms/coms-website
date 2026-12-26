package com.coms.backend.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Image uploads are re-encoded to drop their metadata. These tests pin what must survive that:
 * the picture the right way up.
 */
class LocalStorageServiceTest {

    @TempDir
    Path uploads;

    @Test
    void storedNameUsesOnlyUuidAndValidatedExtensionEvenForLongClientName() throws Exception {
        String longName = "한".repeat(200) + ".html";
        var file = new MockMultipartFile("image", longName, "image/gif", gif());
        var storage = new LocalStorageService(uploads.toString());

        String stored = storage.storeImage(file, "image/gif", "gif");

        assertThat(stored).matches("[0-9a-f-]{36}\\.gif");
        assertThat(Files.readAllBytes(uploads.resolve(stored))).isEqualTo(file.getBytes());
    }

    @Test
    void declaredJpegOrPngThatDoesNotDecodeIsRejectedInsteadOfStoredRaw() throws Exception {
        var storage = new LocalStorageService(uploads.toString());
        for (String type : new String[]{"image/png", "image/jpeg"}) {
            var html = new MockMultipartFile("image", "x.png", type, "<html><script>alert(1)</script>".getBytes());
            assertThatThrownBy(() -> storage.storeImage(html, type))
                    .isInstanceOfSatisfying(org.springframework.web.server.ResponseStatusException.class,
                            ex -> assertThat(ex.getStatusCode().value()).isEqualTo(400));
        }
        try (var listing = Files.list(uploads)) {
            assertThat(listing.count()).isZero();
        }
    }

    @Test
    void aPictureWiderThanAnyRealOneIsRefusedFromItsHeader() {
        // Few pixels, but the PNG reader holds whole rows: this one would take hundreds of megabytes.
        var storage = new LocalStorageService(uploads.toString());
        var wide = new MockMultipartFile("image", "wide.png", "image/png", AlbumImageProcessorTest.pngHeaderOnly(50_000_000, 1));
        assertThatThrownBy(() -> storage.storeImage(wide, "image/png")).hasMessageContaining("dimensions are too large");
    }

    @Test
    void declaredWebpThatIsNotAWellFormedContainerIsRejectedInsteadOfStoredRaw() throws Exception {
        var storage = new LocalStorageService(uploads.toString());
        // Passes the RIFF/WEBP signature check, then claims a size the file does not have.
        byte[] fake = "RIFF\u00ff\u00ff\u00ff\u007fWEBP<html><script>alert(1)</script>".getBytes(StandardCharsets.ISO_8859_1);
        var file = new MockMultipartFile("image", "x.webp", "image/webp", fake);
        assertThatThrownBy(() -> storage.storeImage(file, "image/webp"))
                .isInstanceOfSatisfying(org.springframework.web.server.ResponseStatusException.class,
                        ex -> assertThat(ex.getStatusCode().value()).isEqualTo(400));
        try (var listing = Files.list(uploads)) {
            assertThat(listing.count()).isZero();
        }
    }

    @Test
    void declaredGifMustDecodeWithinThePixelLimitBeforeItIsStoredAsIs() throws Exception {
        var storage = new LocalStorageService(uploads.toString());
        byte[] garbage = "GIF89a<html><script>alert(1)</script>".getBytes(StandardCharsets.US_ASCII);
        // A frame that says 65535 x 65535: about 4.3 billion pixels from a few dozen bytes.
        byte[] huge = {'G', 'I', 'F', '8', '9', 'a', (byte) 0xFF, (byte) 0xFF, (byte) 0xFF, (byte) 0xFF, 0, 0, 0,
                0x2C, 0, 0, 0, 0, (byte) 0xFF, (byte) 0xFF, (byte) 0xFF, (byte) 0xFF, 0, 2, 2, 0x4C, 0x01, 0, 0x3B};
        for (byte[] bytes : new byte[][]{garbage, huge}) {
            var file = new MockMultipartFile("image", "x.gif", "image/gif", bytes);
            assertThatThrownBy(() -> storage.storeImage(file, "image/gif"))
                    .isInstanceOfSatisfying(org.springframework.web.server.ResponseStatusException.class,
                            ex -> assertThat(ex.getStatusCode().value()).isEqualTo(400));
        }
        try (var listing = Files.list(uploads)) {
            assertThat(listing.count()).isZero();
        }

        byte[] real = gif();
        String stored = storage.storeImage(new MockMultipartFile("image", "ok.gif", "image/gif", real), "image/gif");
        assertThat(Files.readAllBytes(uploads.resolve(stored))).isEqualTo(real);
    }

    private static byte[] gif() throws IOException {
        var out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), "gif", out);
        return out.toByteArray();
    }

    @Test
    void sharedStoreKeepsOriginalFilename() throws Exception {
        var file = new MockMultipartFile("file", "archive.pdf", "application/pdf", new byte[]{1});
        String stored = new LocalStorageService(uploads.toString()).store(file);
        assertThat(stored).matches("[0-9a-f-]{36}_archive\\.pdf");
    }

    @Test
    void sharedImageStoreAcceptsMissingOrUnlistedContentType() throws Exception {
        var storage = new LocalStorageService(uploads.toString());
        for (String type : new String[]{null, "application/octet-stream"}) {
            var file = new MockMultipartFile("image", "legacy.gif", type, "GIF89a".getBytes(StandardCharsets.US_ASCII));
            String stored = storage.storeImage(file, type);
            assertThat(stored).matches("[0-9a-f-]{36}_legacy\\.gif");
            assertThat(Files.readAllBytes(uploads.resolve(stored))).isEqualTo(file.getBytes());
        }
    }

    @Test
    void failedRawCopyRemovesItsPartialFileAndKeepsOtherUploads() throws Exception {
        Files.writeString(uploads.resolve("preserved.txt"), "existing contents");
        IOException failure = new IOException("upload stream interrupted");
        MockMultipartFile file = new MockMultipartFile("files", "partial.pdf", "application/pdf", new byte[]{1, 2}) {
            @Override
            public InputStream getInputStream() {
                return new InputStream() {
                    private boolean copied;

                    @Override
                    public int read(byte[] bytes, int offset, int length) throws IOException {
                        if (copied) {
                            try (var paths = Files.list(uploads)) {
                                assertThat(paths.count()).isEqualTo(2);
                            }
                            throw failure;
                        }
                        copied = true;
                        bytes[offset] = 1;
                        return 1;
                    }

                    @Override
                    public int read() throws IOException {
                        byte[] bytes = new byte[1];
                        return read(bytes, 0, 1) == -1 ? -1 : bytes[0];
                    }
                };
            }
        };
        LocalStorageService storage = new LocalStorageService(uploads.toString());
        assertThatThrownBy(() -> storage.store(file)).isSameAs(failure);
        try (var paths = Files.list(uploads)) {
            assertThat(paths.map(path -> path.getFileName().toString()).toList()).containsExactly("preserved.txt");
        }
        assertThat(Files.readString(uploads.resolve("preserved.txt"))).isEqualTo("existing contents");
    }

    @Test
    void imageDecodesTakeAnAlbumSlotAndAreTurnedAwayWhileEverySlotIsBusy() throws Exception {
        AlbumImageProcessor slots = new AlbumImageProcessor(1, 80);
        var storage = new LocalStorageService(uploads.toString(), 0, slots);
        var pngBytes = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(4, 4, BufferedImage.TYPE_INT_ARGB), "png", pngBytes);
        var png = new MockMultipartFile("image", "x.png", "image/png", pngBytes.toByteArray());
        var gif = new MockMultipartFile("image", "x.gif", "image/gif", gif());
        CountDownLatch holding = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            pool.submit(() -> slots.withSlot(() -> {
                holding.countDown();
                try {
                    release.await(10, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
                return null;
            }));
            assertThat(holding.await(5, TimeUnit.SECONDS)).isTrue();

            for (var file : new MockMultipartFile[]{png, gif}) {
                assertThatThrownBy(() -> storage.storeImage(file, file.getContentType()))
                        .isInstanceOfSatisfying(AlbumImageProcessor.BusyException.class,
                                ex -> assertThat(ex.getStatusCode().value()).isEqualTo(503));
            }
            try (var listing = Files.list(uploads)) {
                assertThat(listing.count()).isZero();
            }

            release.countDown();
            pool.shutdown();
            assertThat(pool.awaitTermination(5, TimeUnit.SECONDS)).isTrue();
            assertThat(storage.storeImage(png, "image/png")).as("the slot is given back").isNotBlank();
        } finally {
            release.countDown();
            pool.shutdownNow();
        }
    }

    @Test
    void aReadFailureInsideTheSlotStillSurfacesAsTheSameIOException() {
        IOException failure = new IOException("upload stream interrupted");
        var file = new MockMultipartFile("image", "x.png", "image/png", new byte[]{1}) {
            @Override
            public InputStream getInputStream() throws IOException {
                throw failure;
            }
        };
        assertThatThrownBy(() -> new LocalStorageService(uploads.toString()).storeImage(file, "image/png")).isSameAs(failure);
    }

    /** 40x20, left half red and right half blue — so every orientation is distinguishable. */
    private static byte[] jpeg(Integer exifOrientation, boolean littleEndian) throws Exception {
        BufferedImage image = new BufferedImage(40, 20, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = image.createGraphics();
        g.setColor(Color.RED);
        g.fillRect(0, 0, 20, 20);
        g.setColor(Color.BLUE);
        g.fillRect(20, 0, 20, 20);
        g.dispose();
        ByteArrayOutputStream encoded = new ByteArrayOutputStream();
        ImageIO.write(image, "jpg", encoded);
        byte[] plain = encoded.toByteArray();
        if (exifOrientation == null) {
            return plain;
        }
        byte[] exif = exifSegment(exifOrientation, littleEndian);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(plain, 0, 2);                    // SOI
        out.write(exif);                           // APP1 goes right after it
        out.write(plain, 2, plain.length - 2);
        return out.toByteArray();
    }

    private static byte[] exifSegment(int orientation, boolean littleEndian) {
        byte o = (byte) orientation;
        byte[] tiff = littleEndian
                ? new byte[]{'I', 'I', 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, o, 0, 0, 0, 0, 0, 0, 0}
                : new byte[]{'M', 'M', 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0};
        ByteArrayOutputStream segment = new ByteArrayOutputStream();
        segment.write(0xFF);
        segment.write(0xE1);
        int length = 2 + 6 + tiff.length;
        segment.write(length >> 8);
        segment.write(length & 0xFF);
        segment.writeBytes("Exif\0\0".getBytes(StandardCharsets.US_ASCII));
        segment.writeBytes(tiff);
        return segment.toByteArray();
    }

    private BufferedImage storeAndReadBack(byte[] upload) throws Exception {
        LocalStorageService storage = new LocalStorageService(uploads.toString());
        String stored = storage.storeImage(new MockMultipartFile("image", "photo.jpg", "image/jpeg", upload), "image/jpeg");
        byte[] bytes = Files.readAllBytes(uploads.resolve(stored));
        // Whatever the upload carried, the stored file carries no EXIF.
        assertThat(new String(bytes, StandardCharsets.ISO_8859_1)).doesNotContain("Exif");
        return ImageIO.read(new ByteArrayInputStream(bytes));
    }

    private static boolean red(BufferedImage image, int x, int y) {
        Color c = new Color(image.getRGB(x, y));
        return c.getRed() > 150 && c.getBlue() < 100;
    }

    private static boolean blue(BufferedImage image, int x, int y) {
        Color c = new Color(image.getRGB(x, y));
        return c.getBlue() > 150 && c.getRed() < 100;
    }

    @Test
    void photoWithoutOrientationIsStoredAsItIs() throws Exception {
        for (byte[] upload : new byte[][]{jpeg(null, false), jpeg(1, false)}) {
            BufferedImage stored = storeAndReadBack(upload);
            assertThat(stored.getWidth()).isEqualTo(40);
            assertThat(stored.getHeight()).isEqualTo(20);
            assertThat(red(stored, 5, 10)).isTrue();
            assertThat(blue(stored, 35, 10)).isTrue();
        }
    }

    @Test
    void portraitPhotoIsStoredUprightOnceItsOrientationTagIsGone() throws Exception {
        // Orientation 6 is the usual phone-held-upright case: landscape pixels meant to be shown
        // turned a quarter clockwise. The left edge of the stored pixels is the top of the photo.
        BufferedImage quarterClockwise = storeAndReadBack(jpeg(6, false));
        assertThat(quarterClockwise.getWidth()).isEqualTo(20);
        assertThat(quarterClockwise.getHeight()).isEqualTo(40);
        assertThat(red(quarterClockwise, 10, 5)).isTrue();
        assertThat(blue(quarterClockwise, 10, 35)).isTrue();

        BufferedImage quarterCounterClockwise = storeAndReadBack(jpeg(8, true));
        assertThat(quarterCounterClockwise.getWidth()).isEqualTo(20);
        assertThat(quarterCounterClockwise.getHeight()).isEqualTo(40);
        assertThat(blue(quarterCounterClockwise, 10, 5)).isTrue();
        assertThat(red(quarterCounterClockwise, 10, 35)).isTrue();

        BufferedImage upsideDown = storeAndReadBack(jpeg(3, false));
        assertThat(upsideDown.getWidth()).isEqualTo(40);
        assertThat(upsideDown.getHeight()).isEqualTo(20);
        assertThat(blue(upsideDown, 5, 10)).isTrue();
        assertThat(red(upsideDown, 35, 10)).isTrue();

        BufferedImage mirrored = storeAndReadBack(jpeg(2, true));
        assertThat(mirrored.getWidth()).isEqualTo(40);
        assertThat(blue(mirrored, 5, 10)).isTrue();
        assertThat(red(mirrored, 35, 10)).isTrue();
    }

    @Test
    void everyOrientationFillsTheWholeFrame() {
        // A wrong transform shows up as an unpainted (black) strip along one edge.
        BufferedImage source = new BufferedImage(7, 3, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = source.createGraphics();
        g.setColor(Color.WHITE);
        g.fillRect(0, 0, 7, 3);
        g.dispose();

        for (int orientation = 1; orientation <= 8; orientation++) {
            BufferedImage turned = LocalStorageService.upright(source, orientation);
            boolean quarterTurn = orientation >= 5;
            assertThat(turned.getWidth()).as("orientation %d width", orientation).isEqualTo(quarterTurn ? 3 : 7);
            assertThat(turned.getHeight()).as("orientation %d height", orientation).isEqualTo(quarterTurn ? 7 : 3);
            for (int x = 0; x < turned.getWidth(); x++) {
                for (int y = 0; y < turned.getHeight(); y++) {
                    assertThat(turned.getRGB(x, y) & 0xFFFFFF)
                            .as("orientation %d pixel (%d,%d)", orientation, x, y)
                            .isEqualTo(0xFFFFFF);
                }
            }
        }
    }

    @Test
    void readsOrientationInEitherByteOrderAndIgnoresWhatItCannotRead() throws Exception {
        assertThat(LocalStorageService.jpegOrientation(jpeg(6, false))).isEqualTo(6);
        assertThat(LocalStorageService.jpegOrientation(jpeg(6, true))).isEqualTo(6);
        assertThat(LocalStorageService.jpegOrientation(jpeg(8, true))).isEqualTo(8);
        assertThat(LocalStorageService.jpegOrientation(jpeg(null, false))).isEqualTo(1);
        // Out-of-range values, other formats, and truncated data all mean "leave it alone".
        assertThat(LocalStorageService.jpegOrientation(jpeg(9, false))).isEqualTo(1);
        assertThat(LocalStorageService.jpegOrientation(new byte[]{(byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10})).isEqualTo(1);
        assertThat(LocalStorageService.jpegOrientation(new byte[0])).isEqualTo(1);
        // The orientation entry ends at byte 34 of this file; any shorter prefix must not be read past.
        byte[] whole = jpeg(6, false);
        for (int cut = 0; cut < 34; cut++) {
            assertThat(LocalStorageService.jpegOrientation(java.util.Arrays.copyOf(whole, cut)))
                    .as("first %d bytes", cut).isEqualTo(1);
        }
        assertThat(LocalStorageService.jpegOrientation(java.util.Arrays.copyOf(whole, 34))).isEqualTo(6);
    }

    @Test
    void webpMetadataChunksAreDroppedAndTheirFlagsCleared() {
        byte[] vp8x = new byte[10];
        vp8x[0] = 0x08 | 0x04 | 0x10; // EXIF + XMP + alpha
        byte[] webp = webp(
                chunk("VP8X", vp8x),
                chunk("VP8L", new byte[]{1, 2, 3, 4, 5}), // odd length: padded
                chunk("EXIF", "GPS 37.6 127.0".getBytes(StandardCharsets.US_ASCII)),
                chunk("XMP ", "<x:xmpmeta/>".getBytes(StandardCharsets.US_ASCII)));

        byte[] stripped = LocalStorageService.stripWebpMetadata(webp);

        String text = new String(stripped, StandardCharsets.ISO_8859_1);
        assertThat(text).startsWith("RIFF").contains("WEBP").contains("VP8X").contains("VP8L")
                .doesNotContain("EXIF").doesNotContain("XMP ").doesNotContain("GPS");
        assertThat(stripped[20] & 0xFF).as("VP8X flags").isEqualTo(0x10);
        long riffSize = (stripped[4] & 0xFFL) | (stripped[5] & 0xFFL) << 8
                | (stripped[6] & 0xFFL) << 16 | (stripped[7] & 0xFFL) << 24;
        assertThat(riffSize).isEqualTo(stripped.length - 8L);
    }

    @Test
    void webpWithoutMetadataIsReturnedUnchangedAndBrokenFilesAreRejected() {
        byte[] plain = webp(chunk("VP8L", new byte[]{1, 2, 3, 4}));
        assertThat(LocalStorageService.stripWebpMetadata(plain)).isSameAs(plain);

        assertThat(LocalStorageService.stripWebpMetadata("not a webp file".getBytes(StandardCharsets.US_ASCII))).isNull();
        byte[] truncated = java.util.Arrays.copyOf(plain, plain.length - 3);
        assertThat(LocalStorageService.stripWebpMetadata(truncated)).isNull();
    }

    private static byte[] webp(byte[]... chunks) {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.writeBytes("WEBP".getBytes(StandardCharsets.US_ASCII));
        for (byte[] chunk : chunks) {
            body.writeBytes(chunk);
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes("RIFF".getBytes(StandardCharsets.US_ASCII));
        out.writeBytes(le32(body.size()));
        out.writeBytes(body.toByteArray());
        return out.toByteArray();
    }

    private static byte[] chunk(String fourcc, byte[] data) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes(fourcc.getBytes(StandardCharsets.US_ASCII));
        out.writeBytes(le32(data.length));
        out.writeBytes(data);
        if ((data.length & 1) == 1) {
            out.write(0);
        }
        return out.toByteArray();
    }

    private static byte[] le32(int value) {
        return new byte[]{(byte) value, (byte) (value >>> 8), (byte) (value >>> 16), (byte) (value >>> 24)};
    }
}
