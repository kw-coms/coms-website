package com.coms.backend.service;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Arrays;
import java.util.Iterator;

/**
 * Turns an uploaded photo into the only two files an album keeps: a 2048px display copy and a 480px
 * thumbnail, both freshly encoded JPEGs. The original bytes are never stored, so EXIF (GPS, device
 * and time tags) cannot survive.
 */
@Component
public class AlbumImageProcessor {

    public static final long MAX_BYTES = 15L * 1024 * 1024;
    /** Checked from the header before any pixel is decoded: bounds heap against decompression bombs. */
    public static final long MAX_PIXELS = 40_000_000L;
    static final int DISPLAY_SIDE = 2048;
    static final int THUMB_SIDE = 480;

    public record Processed(byte[] display, byte[] thumb, int width, int height) {
    }

    public Processed process(byte[] bytes) {
        if (bytes == null || bytes.length == 0) {
            throw bad("파일이 비어 있습니다.");
        }
        if (bytes.length > MAX_BYTES) {
            throw bad("사진은 한 장에 15MB 이하만 올릴 수 있습니다.");
        }
        // The real content decides, not the file name or the claimed type.
        UploadSniffer.ImageType type = UploadSniffer.imageType(Arrays.copyOf(bytes, Math.min(bytes.length, 16)));
        if (type != UploadSniffer.ImageType.JPEG && type != UploadSniffer.ImageType.PNG) {
            throw bad("JPEG와 PNG 사진만 올릴 수 있습니다.");
        }
        BufferedImage image = decode(bytes, type);
        if (type == UploadSniffer.ImageType.JPEG) {
            // Phones store portrait shots sideways plus an orientation tag; bake the rotation in
            // before the tag is dropped with the rest of the metadata.
            image = LocalStorageService.upright(image, LocalStorageService.jpegOrientation(
                    Arrays.copyOf(bytes, (int) Math.min(bytes.length, 256 * 1024))));
        }
        image = flatten(image);
        BufferedImage display = fit(image, DISPLAY_SIDE);
        BufferedImage thumb = fit(display, THUMB_SIDE);
        try {
            return new Processed(encode(display, 0.85f), encode(thumb, 0.8f), display.getWidth(), display.getHeight());
        } catch (IOException e) {
            throw bad("사진을 처리하지 못했습니다.");
        }
    }

    private BufferedImage decode(byte[] bytes, UploadSniffer.ImageType type) {
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            Iterator<ImageReader> readers = in == null ? java.util.Collections.emptyIterator() : ImageIO.getImageReaders(in);
            if (!readers.hasNext()) {
                throw bad("사진을 읽을 수 없습니다.");
            }
            ImageReader reader = readers.next();
            try {
                reader.setInput(in, true, true);
                long pixels = (long) reader.getWidth(0) * reader.getHeight(0);
                if (pixels <= 0 || pixels > MAX_PIXELS) {
                    throw bad("사진의 가로×세로 크기가 너무 큽니다.");
                }
                BufferedImage image = reader.read(0);
                if (image == null) {
                    throw bad("사진을 읽을 수 없습니다.");
                }
                return image;
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException e) {
            if (e instanceof ResponseStatusException status) {
                throw status;
            }
            throw bad("사진을 읽을 수 없습니다.");
        }
    }

    /** JPEG has no alpha: paint on white so transparent PNGs do not turn black. */
    private static BufferedImage flatten(BufferedImage image) {
        BufferedImage rgb = new BufferedImage(image.getWidth(), image.getHeight(), BufferedImage.TYPE_INT_RGB);
        Graphics2D g = rgb.createGraphics();
        try {
            g.drawImage(image, 0, 0, Color.WHITE, null);
        } finally {
            g.dispose();
        }
        return rgb;
    }

    /** Scales so the long side is at most {@code side}, halving first so large reductions stay sharp. */
    static BufferedImage fit(BufferedImage image, int side) {
        int longSide = Math.max(image.getWidth(), image.getHeight());
        if (longSide <= side) {
            return image;
        }
        double scale = (double) side / longSide;
        int targetWidth = Math.max(1, (int) Math.round(image.getWidth() * scale));
        int targetHeight = Math.max(1, (int) Math.round(image.getHeight() * scale));
        BufferedImage current = image;
        while (current.getWidth() / 2 >= targetWidth && current.getHeight() / 2 >= targetHeight) {
            current = resize(current, current.getWidth() / 2, current.getHeight() / 2);
        }
        return resize(current, targetWidth, targetHeight);
    }

    private static BufferedImage resize(BufferedImage source, int width, int height) {
        BufferedImage out = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = out.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
            g.drawImage(source, 0, 0, width, height, null);
        } finally {
            g.dispose();
        }
        return out;
    }

    private static byte[] encode(BufferedImage image, float quality) throws IOException {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ImageWriteParam param = writer.getDefaultWriteParam();
        param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
        param.setCompressionQuality(quality);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (MemoryCacheImageOutputStream stream = new MemoryCacheImageOutputStream(out)) {
            writer.setOutput(stream);
            // A fresh IIOImage without metadata: nothing from the upload is carried over.
            writer.write(null, new IIOImage(image, null, null), param);
        } finally {
            writer.dispose();
        }
        return out.toByteArray();
    }

    private static ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
