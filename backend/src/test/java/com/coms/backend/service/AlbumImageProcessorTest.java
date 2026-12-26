package com.coms.backend.service;

import org.junit.jupiter.api.Test;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.zip.CRC32;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AlbumImageProcessorTest {

    private final AlbumImageProcessor processor = new AlbumImageProcessor();

    static byte[] image(String format, int width, int height, int type) throws Exception {
        BufferedImage image = new BufferedImage(width, height, type);
        Graphics2D g = image.createGraphics();
        g.setColor(Color.ORANGE);
        g.fillRect(0, 0, width / 2, height);
        g.dispose();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, format, out);
        return out.toByteArray();
    }

    /** A JPEG with an EXIF APP1 block: orientation tag plus a GPS-looking marker string. */
    static byte[] jpegWithExif(int width, int height, int orientation) throws Exception {
        byte[] jpeg = image("jpg", width, height, BufferedImage.TYPE_INT_RGB);
        byte[] tiff = {0x49, 0x49, 0x2A, 0x00, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, (byte) orientation, 0, 0, 0, 0, 0, 0, 0};
        byte[] secret = "GPSLatitude=37.6193;GPSLongitude=127.0597".getBytes(StandardCharsets.US_ASCII);
        byte[] exif = ByteBuffer.allocate(6 + tiff.length + secret.length)
                .put("Exif\0\0".getBytes(StandardCharsets.US_ASCII)).put(tiff).put(secret).array();
        ByteBuffer out = ByteBuffer.allocate(jpeg.length + 4 + exif.length);
        out.put(jpeg, 0, 2).put((byte) 0xFF).put((byte) 0xE1).putShort((short) (exif.length + 2)).put(exif)
                .put(jpeg, 2, jpeg.length - 2);
        return out.array();
    }

    private static boolean contains(byte[] haystack, String needle) {
        return new String(haystack, StandardCharsets.ISO_8859_1).contains(needle);
    }

    @Test
    void exifIsGoneAndTheRotationIsBakedIn() throws Exception {
        byte[] upload = jpegWithExif(60, 40, 6);
        assertThat(contains(upload, "GPSLatitude")).isTrue();

        AlbumImageProcessor.Processed result = processor.process(upload);

        for (byte[] file : new byte[][]{result.display(), result.thumb()}) {
            assertThat(contains(file, "Exif")).isFalse();
            assertThat(contains(file, "GPSLatitude")).isFalse();
        }
        // Orientation 6 means "rotate 90 degrees": a 60x40 landscape becomes a 40x60 portrait.
        assertThat(result.width()).isEqualTo(40);
        assertThat(result.height()).isEqualTo(60);
        BufferedImage shown = ImageIO.read(new ByteArrayInputStream(result.display()));
        assertThat(shown.getWidth()).isEqualTo(40);
    }

    @Test
    void displayAndThumbnailAreScaledToTheirLongSide() throws Exception {
        AlbumImageProcessor.Processed result = processor.process(image("jpg", 4000, 3000, BufferedImage.TYPE_INT_RGB));

        BufferedImage display = ImageIO.read(new ByteArrayInputStream(result.display()));
        BufferedImage thumb = ImageIO.read(new ByteArrayInputStream(result.thumb()));
        assertThat(display.getWidth()).isEqualTo(2048);
        assertThat(display.getHeight()).isEqualTo(1536);
        assertThat(thumb.getWidth()).isEqualTo(480);
        assertThat(thumb.getHeight()).isEqualTo(360);
        assertThat(result.display()[0] & 0xFF).isEqualTo(0xFF);
    }

    @Test
    void smallPhotosAreNotUpscaledAndTransparentPngsGetAWhiteBackground() throws Exception {
        AlbumImageProcessor.Processed result = processor.process(image("png", 100, 50, BufferedImage.TYPE_INT_ARGB));

        assertThat(result.width()).isEqualTo(100);
        BufferedImage shown = ImageIO.read(new ByteArrayInputStream(result.display()));
        int corner = shown.getRGB(shown.getWidth() - 1, shown.getHeight() - 1) & 0xFFFFFF;
        assertThat(corner).isGreaterThan(0xF0F0F0);
    }

    @Test
    void contentDecidesNotTheFileNameOrClaimedType() throws Exception {
        assertThatThrownBy(() -> processor.process("<?php echo 1;".getBytes(StandardCharsets.US_ASCII)))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> processor.process(image("gif", 10, 10, BufferedImage.TYPE_INT_RGB)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("JPEG와 PNG");
        assertThatThrownBy(() -> processor.process(new byte[0])).isInstanceOf(ResponseStatusException.class);
        // A truncated JPEG starts like one but does not decode.
        byte[] truncated = java.util.Arrays.copyOf(image("jpg", 200, 200, BufferedImage.TYPE_INT_RGB), 300);
        assertThatThrownBy(() -> processor.process(truncated)).isInstanceOf(ResponseStatusException.class);
        // A real JPEG is accepted whatever it was called.
        assertThat(processor.process(image("jpg", 10, 10, BufferedImage.TYPE_INT_RGB)).display()).isNotEmpty();
    }

    @Test
    void aPixelBombIsRefusedFromTheHeaderBeforeAnythingIsDecoded() {
        // 50000 x 50000 declared, no pixel data at all: only the header is ever read.
        byte[] bomb = pngHeaderOnly(50_000, 50_000);

        assertThatThrownBy(() -> processor.process(bomb))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("해상도가 너무 큽니다");
        // Few pixels, but the reader would hold rows this wide in full.
        assertThatThrownBy(() -> processor.process(pngHeaderOnly(67_000_000, 1)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("해상도가 너무 큽니다");
    }

    @Test
    void anUploadOverFifteenMegabytesIsRefused() {
        byte[] big = new byte[(int) AlbumImageProcessor.MAX_BYTES + 1];
        big[0] = (byte) 0xFF;
        big[1] = (byte) 0xD8;
        big[2] = (byte) 0xFF;

        assertThatThrownBy(() -> processor.process(big)).isInstanceOf(ResponseStatusException.class).hasMessageContaining("15MB");
    }

    @Test
    void aDeclaredSizeOverTheLimitIsRefusedBeforeAnythingIsRead() throws Exception {
        MultipartFile file = mock(MultipartFile.class);
        when(file.getSize()).thenReturn(AlbumImageProcessor.MAX_BYTES + 1);

        assertThatThrownBy(() -> processor.processUpload(file)).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("15MB");

        verify(file, never()).getInputStream();
        verify(file, never()).getBytes();
    }

    @Test
    void aClientThatUnderstatesItsSizeIsStillCutAtTheLimit() throws Exception {
        AtomicLong served = new AtomicLong();
        InputStream endless = new InputStream() {
            @Override
            public int read() {
                served.incrementAndGet();
                return 0;
            }

            @Override
            public int read(byte[] buffer, int offset, int length) {
                served.addAndGet(length);
                return length;
            }
        };
        MultipartFile file = mock(MultipartFile.class);
        when(file.getSize()).thenReturn(100L);
        when(file.getInputStream()).thenReturn(endless);

        assertThatThrownBy(() -> processor.processUpload(file)).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("15MB");

        assertThat(served.get()).isLessThanOrEqualTo(AlbumImageProcessor.MAX_BYTES + 1);
        verify(file, never()).getBytes();
    }

    @Test
    void aValidUploadIsReadThroughTheBoundedStream() throws Exception {
        byte[] jpeg = image("jpg", 40, 30, BufferedImage.TYPE_INT_RGB);
        MultipartFile file = mock(MultipartFile.class);
        when(file.getSize()).thenReturn((long) jpeg.length);
        when(file.getInputStream()).thenAnswer(invocation -> new ByteArrayInputStream(jpeg));

        assertThat(processor.processUpload(file).display()).isNotEmpty();
        verify(file, never()).getBytes();
    }

    @Test
    void onlyAFewPhotosAreProcessedAtOnceAndTheRestAreTurnedAway() throws Exception {
        AlbumImageProcessor limited = new AlbumImageProcessor(2, 80);
        CountDownLatch holding = new CountDownLatch(2);
        CountDownLatch release = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            for (int i = 0; i < 2; i++) {
                pool.submit(() -> limited.withSlot(() -> {
                    holding.countDown();
                    try {
                        release.await(10, TimeUnit.SECONDS);
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    }
                    return null;
                }));
            }
            assertThat(holding.await(5, TimeUnit.SECONDS)).isTrue();
            byte[] jpeg = image("jpg", 10, 10, BufferedImage.TYPE_INT_RGB);

            assertThatThrownBy(() -> limited.process(jpeg)).isInstanceOf(AlbumImageProcessor.BusyException.class)
                    .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode().value()).isEqualTo(503));

            release.countDown();
            pool.shutdown();
            assertThat(pool.awaitTermination(5, TimeUnit.SECONDS)).isTrue();
            assertThat(limited.process(jpeg).display()).as("the slot is given back").isNotEmpty();
        } finally {
            release.countDown();
            pool.shutdownNow();
        }
    }

    @Test
    void profilePhotosAndRewardArtAreFinishedInsideTheSlot() throws Exception {
        // What leaves the slot is the encoded result itself: no crop, resize or encode runs after it is given back.
        java.util.List<Object> leftSlot = new java.util.ArrayList<>();
        AlbumImageProcessor watched = new AlbumImageProcessor(1, 80) {
            @Override
            <T> T withSlot(java.util.function.Supplier<T> work) {
                T out = super.withSlot(work);
                leftSlot.add(out);
                return out;
            }
        };
        byte[] png = image("png", 300, 200, BufferedImage.TYPE_INT_ARGB);
        MultipartFile file = mock(MultipartFile.class);
        when(file.getSize()).thenReturn((long) png.length);
        when(file.getInputStream()).thenAnswer(invocation -> new ByteArrayInputStream(png));

        java.util.List<byte[]> squares = watched.squares(file, 5_000_000, "too big", 96, 400);
        byte[] cover = watched.fitted(file, 5_000_000, "too big", 100);

        assertThat(leftSlot).hasSize(2);
        assertThat(leftSlot.get(0)).isSameAs(squares);
        assertThat(leftSlot.get(1)).isSameAs(cover);
        BufferedImage small = ImageIO.read(new ByteArrayInputStream(squares.get(0)));
        assertThat(small.getWidth()).isEqualTo(96);
        assertThat(small.getHeight()).isEqualTo(96);
        // Not upscaled: the 200px square stays 200 even though 400 was asked.
        assertThat(ImageIO.read(new ByteArrayInputStream(squares.get(1))).getWidth()).isEqualTo(200);
        assertThat(ImageIO.read(new ByteArrayInputStream(cover)).getWidth()).isEqualTo(100);
    }

    @Test
    void aProfilePhotoIsTurnedAwayWhileEverySlotIsBusy() throws Exception {
        AlbumImageProcessor limited = new AlbumImageProcessor(1, 80);
        CountDownLatch holding = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            pool.submit(() -> limited.withSlot(() -> {
                holding.countDown();
                try {
                    release.await(10, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
                return null;
            }));
            assertThat(holding.await(5, TimeUnit.SECONDS)).isTrue();
            MultipartFile file = mock(MultipartFile.class);
            when(file.getSize()).thenReturn(10L);

            assertThatThrownBy(() -> limited.squares(file, 5_000_000, "too big", 96)).isInstanceOf(AlbumImageProcessor.BusyException.class);
            assertThatThrownBy(() -> limited.fitted(file, 5_000_000, "too big", 96)).isInstanceOf(AlbumImageProcessor.BusyException.class);
            verify(file, never()).getInputStream();
        } finally {
            release.countDown();
            pool.shutdownNow();
        }
    }

    @Test
    void bigPhotosAreDecodedAlreadyShrunkButNeverBelowTheDisplaySize() throws Exception {
        assertThat(AlbumImageProcessor.subsampleFor(4000, 3000)).isEqualTo(1);
        assertThat(AlbumImageProcessor.subsampleFor(6000, 4000)).isEqualTo(2);
        assertThat(AlbumImageProcessor.subsampleFor(8000, 6000)).isEqualTo(3);
        assertThat(AlbumImageProcessor.subsampleFor(100, 100)).isEqualTo(1);

        AlbumImageProcessor.Processed processed = processor.process(image("jpg", 6000, 4000, BufferedImage.TYPE_INT_RGB));
        assertThat(processed.width()).isEqualTo(2048);
        assertThat(processed.height()).isBetween(1360, 1366);
    }

    static byte[] pngHeaderOnly(int width, int height) {
        ByteBuffer ihdr = ByteBuffer.allocate(13).putInt(width).putInt(height).put((byte) 8).put((byte) 2).put((byte) 0).put((byte) 0).put((byte) 0);
        byte[] type = "IHDR".getBytes(StandardCharsets.US_ASCII);
        CRC32 crc = new CRC32();
        crc.update(type);
        crc.update(ihdr.array());
        ByteBuffer out = ByteBuffer.allocate(8 + 4 + 4 + 13 + 4);
        out.put(new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}).putInt(13).put(type).put(ihdr.array()).putInt((int) crc.getValue());
        return out.array();
    }
}
