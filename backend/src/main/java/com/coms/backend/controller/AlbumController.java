package com.coms.backend.controller;

import com.coms.backend.dto.AlbumDtos;
import com.coms.backend.service.AlbumService;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.core.io.Resource;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

/** GET routes are open to visitors in SecurityConfig; AlbumService decides per album. */
@RestController
@RequestMapping("/api/albums")
public class AlbumController {

    private final AlbumService albumService;

    public AlbumController(AlbumService albumService) {
        this.albumService = albumService;
    }

    @GetMapping
    public List<AlbumDtos.Summary> list(Authentication authentication, @RequestParam(required = false) Long activityId,
                                           @RequestParam(required = false) Long groupId) {
        return albumService.list(authentication, activityId, groupId);
    }

    @GetMapping("/{id}")
    public AlbumDtos.Detail detail(@PathVariable Long id, @RequestParam(required = false) Long before,
                                   Authentication authentication) {
        return albumService.detail(authentication, id, before);
    }

    @PostMapping
    public AlbumDtos.Summary create(@Valid @RequestBody AlbumDtos.CreateRequest request, Authentication authentication) {
        return albumService.create(authentication, request);
    }

    @PatchMapping("/{id}")
    public AlbumDtos.Summary update(@PathVariable Long id, @Valid @RequestBody AlbumDtos.UpdateRequest request,
                                    Authentication authentication) {
        return albumService.update(authentication, id, request);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id, Authentication authentication) {
        albumService.deleteAlbum(authentication, id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping(path = "/{id}/photos", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public AlbumDtos.UploadResult upload(@PathVariable Long id, @RequestParam("files") List<MultipartFile> files,
                                         Authentication authentication) {
        return albumService.upload(authentication, id, files);
    }

    @DeleteMapping("/photos/{photoId}")
    public ResponseEntity<Void> deletePhoto(@PathVariable Long photoId, Authentication authentication) {
        albumService.deletePhoto(authentication, photoId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/photos/{photoId}/image")
    public ResponseEntity<Resource> image(@PathVariable Long photoId, Authentication authentication, WebRequest request) {
        return file(albumService.photoFile(authentication, photoId, false), request);
    }

    @GetMapping("/photos/{photoId}/thumb")
    public ResponseEntity<Resource> thumb(@PathVariable Long photoId, Authentication authentication, WebRequest request) {
        return file(albumService.photoFile(authentication, photoId, true), request);
    }

    // The bytes are always a JPEG this server produced, so the type is fixed rather than sniffed or stored.
    // Access was checked before this point. A private album's image is never stored by a cache; a
    // public one is revalidated each time (no-cache) and answered 304 when unchanged, so removing the
    // photo or making the album private takes effect immediately.
    private static ResponseEntity<Resource> file(AlbumService.PhotoFile file, WebRequest request) {
        if (!file.publicAlbum()) {
            return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate())
                    .contentType(MediaType.IMAGE_JPEG).body(file.resource());
        }
        if (request.checkNotModified(file.lastModifiedMillis())) {
            return ResponseEntity.status(304).cacheControl(CacheControl.noCache()).build();
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noCache()).lastModified(file.lastModifiedMillis())
                .contentType(MediaType.IMAGE_JPEG).body(file.resource());
    }
}
