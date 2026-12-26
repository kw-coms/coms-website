package com.coms.backend.service;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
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
import java.io.InputStream;
import java.util.Arrays;
import java.util.Iterator;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

/**
 * Turns an uploaded photo into the only two files an album keeps: a 2048px display copy and a 480px
 * thumbnail, both freshly encoded JPEGs. The original bytes are never stored, so EXIF (GPS, device
 * and time tags) cannot survive.
 */
@Component
public class AlbumImageProcessor {

    public static final long MAX_BYTES = 15L * 1024 * 1024;
    /**
     * Checked from the header before any pixel is decoded: bounds decode time against decompression
     * bombs. Measured with subsampled decoding: a 200MP JPEG or PNG peaks at about 75MB of heap and
     * decodes in under a second, because only the shrunken output is ever held.
     */
    public static final long MAX_PIXELS = 250_000_000L;
    /**
     * The longest side a JPEG or GIF can have anyway. The PNG reader holds whole rows at full width whatever
     * the subsampling: a 254 KB file 67,000,000 pixels wide and one high took 770 MB of heap.
     */
    static final int MAX_SIDE = 65_535;
    /** Heap one decoded image may take (width x height x 4 bytes), after subsampling. */
    public static final long MAX_DECODED_BYTES = 64L * 1024 * 1024;
    static final int MAX_CONCURRENT = 2;
    static final long SLOT_WAIT_MILLIS = 5_000;
    private static final String TOO_BIG = "사진은 한 장에 15MB 이하만 올릴 수 있습니다.";
    static final int DISPLAY_SIDE = 2048;
    static final int THUMB_SIDE = 480;

    public record Processed(byte[] display, byte[] thumb, int width, int height) {
    }

    /** Every image in flight holds decoded pixels; only a few are processed at once, the rest wait briefly. */
    public static class BusyException extends ResponseStatusException {
        public BusyException() {
            super(HttpStatus.SERVICE_UNAVAILABLE, "지금 사진을 처리하는 요청이 많습니다. 잠시 뒤 다시 시도해 주세요.");
        }
    }

    private final Semaphore slots;
    private final long slotWaitMillis;

    public AlbumImageProcessor() {
        this(MAX_CONCURRENT, SLOT_WAIT_MILLIS);
    }

    AlbumImageProcessor(int concurrent, long slotWaitMillis) {
        this.slots = new Semaphore(concurrent, true);
        this.slotWaitMillis = slotWaitMillis;
    }

    <T> T withSlot(Supplier<T> work) {
        boolean acquired;
        try {
            acquired = slots.tryAcquire(slotWaitMillis, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new BusyException();
        }
        if (!acquired) {
            throw new BusyException();
        }
        try {
            return work.get();
        } finally {
            slots.release();
        }
    }

    /**
     * Processes one upload without ever holding more than the limit in memory: the declared size is
     * checked before anything is read, and the read itself stops one byte past the limit so a
     * client that lies about its size cannot make us buffer more.
     */
    public Processed processUpload(MultipartFile file) {
        if (file.getSize() > MAX_BYTES) {
            throw bad(TOO_BIG);
        }
        return withSlot(() -> {
            byte[] bytes;
            try (InputStream in = file.getInputStream()) {
                bytes = in.readNBytes((int) MAX_BYTES + 1);
            } catch (IOException e) {
                throw bad("사진을 읽을 수 없습니다.");
            }
            return processBytes(bytes);
        });
    }

    public Processed process(byte[] bytes) {
        return withSlot(() -> processBytes(bytes));
    }

    /**
     * Profile photos and badge art: the centre square of the upload, one fresh JPEG per side in the order asked.
     * Same checks and metadata stripping as album photos, with a smaller size limit. Like album photos, the whole
     * run (read, decode, crop, resize, encode) holds a slot; only the finished JPEGs leave it.
     */
    public java.util.List<byte[]> squares(MultipartFile file, long maxBytes, String tooBig, int... sides) {
        return centred(file, maxBytes, tooBig, 1, 1, sides);
    }

    /** {@link #squares} for any shape: the largest {@code across:down} middle of the upload, long side at most each {@code sides}. */
    public java.util.List<byte[]> centred(MultipartFile file, long maxBytes, String tooBig, int across, int down, int... sides) {
        return withSlot(() -> {
            BufferedImage image = prepare(read(file, maxBytes, tooBig));
            int width = (int) Math.max(1, Math.min(image.getWidth(), (long) image.getHeight() * across / down));
            int height = (int) Math.max(1, Math.min(image.getHeight(), (long) image.getWidth() * down / across));
            BufferedImage middle = image.getSubimage((image.getWidth() - width) / 2, (image.getHeight() - height) / 2, width, height);
            java.util.List<byte[]> out = new java.util.ArrayList<>();
            try {
                for (int side : sides) out.add(encode(fit(middle, side), 0.88f));
            } catch (IOException e) {
                throw bad("사진을 처리하지 못했습니다.");
            }
            return out;
        });
    }

    /** A cover image (profile background art): the whole upload, long side at most {@code side}, as a fresh JPEG. */
    public byte[] fitted(MultipartFile file, long maxBytes, String tooBig, int side) {
        return withSlot(() -> {
            try {
                return encode(fit(prepare(read(file, maxBytes, tooBig)), side), 0.85f);
            } catch (IOException e) {
                throw bad("사진을 처리하지 못했습니다.");
            }
        });
    }

    private static byte[] read(MultipartFile file, long maxBytes, String tooBig) {
        if (file == null || file.isEmpty()) {
            throw bad("파일이 비어 있습니다.");
        }
        if (file.getSize() > maxBytes) {
            throw bad(tooBig);
        }
        try (InputStream in = file.getInputStream()) {
            byte[] bytes = in.readNBytes((int) maxBytes + 1);
            if (bytes.length > maxBytes) {
                throw bad(tooBig);
            }
            return bytes;
        } catch (IOException e) {
            throw bad("사진을 읽을 수 없습니다.");
        }
    }

    private Processed processBytes(byte[] bytes) {
        BufferedImage image = prepare(bytes);
        BufferedImage display = fit(image, DISPLAY_SIDE);
        BufferedImage thumb = fit(display, THUMB_SIDE);
        try {
            return new Processed(encode(display, 0.85f), encode(thumb, 0.8f), display.getWidth(), display.getHeight());
        } catch (IOException e) {
            throw bad("사진을 처리하지 못했습니다.");
        }
    }

    /** Sniffs, decodes within the pixel limits, bakes in the JPEG orientation and drops alpha: what every output starts from. */
    private BufferedImage prepare(byte[] bytes) {
        if (bytes == null || bytes.length == 0) {
            throw bad("파일이 비어 있습니다.");
        }
        if (bytes.length > MAX_BYTES) {
            throw bad(TOO_BIG);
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
        return flatten(image);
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
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                long pixels = (long) width * height;
                if (pixels <= 0 || pixels > MAX_PIXELS || Math.max(width, height) > MAX_SIDE) {
                    throw bad("사진 해상도가 너무 큽니다(최대 2억 5천만 화소).");
                }
                // A photo that will be shrunk to 2048px is decoded already shrunk, so its full-size
                // pixels never exist in memory. Subsampling stops short of going below the display size.
                int step = subsampleFor(width, height);
                long decodedBytes = (long) ((width + step - 1) / step) * ((height + step - 1) / step) * 4;
                if (decodedBytes > MAX_DECODED_BYTES) {
                    throw bad("사진 해상도가 너무 큽니다(최대 2억 5천만 화소).");
                }
                ImageReadParam param = reader.getDefaultReadParam();
                if (step > 1) {
                    param.setSourceSubsampling(step, step, 0, 0);
                }
                BufferedImage image = reader.read(0, param);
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

    /** Largest whole-number reduction that still leaves the long side at or above the display size. */
    static int subsampleFor(int width, int height) {
        return Math.max(1, Math.max(width, height) / DISPLAY_SIDE);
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
