package com.coms.backend.service;

import org.springframework.core.io.Resource;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;

public interface StorageService {
    String store(MultipartFile file) throws IOException;

    /** Store rich-body media with a validated extension, independent of the client filename. */
    String store(MultipartFile file, String extension) throws IOException;

    /**
     * Store an image, stripping embedded metadata (EXIF GPS, camera/device tags, etc.) for the
     * formats that can be safely re-encoded — currently JPEG and PNG, which are decoded and
     * re-written so no metadata survives. Formats with no safe re-encoder (GIF, WebP) fall back to
     * a raw {@link #store} copy and retain their original metadata; restrict uploads to JPEG/PNG at
     * the API layer if the stripping guarantee is required for every accepted format.
     */
    String storeImage(MultipartFile file, String contentType) throws IOException;

    /** Store a validated rich-body image with a canonical extension. */
    String storeImage(MultipartFile file, String contentType, String extension) throws IOException;

    /** Store bytes the server produced itself (already validated and re-encoded), under a random name. */
    String storeBytes(byte[] data, String extension) throws IOException;

    /** Like {@link #storeBytes(byte[], String)}, with a name prefix that lets a feature find its own files later. */
    String storeBytes(byte[] data, String extension, String namePrefix) throws IOException;

    /** Names starting with {@code namePrefix} that were last written more than {@code age} ago. */
    java.util.List<String> listOlderThan(String namePrefix, java.time.Duration age);

    Resource load(String storedName);
    void delete(String storedName);
}
