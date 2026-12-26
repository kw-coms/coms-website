package com.coms.backend.controller;

import com.coms.backend.domain.ArchiveFile;
import com.coms.backend.domain.ArchiveAttachment;
import com.coms.backend.dto.ArchiveAuthorUpdateRequest;
import com.coms.backend.dto.ArchiveFileResponse;
import com.coms.backend.dto.ArchiveRoundUpdateRequest;
import com.coms.backend.dto.ArchiveVisibilityUpdateRequest;
import com.coms.backend.dto.EngagementVoteRequest;
import com.coms.backend.service.ArchiveService;
import com.coms.backend.service.StorageService;
import com.coms.backend.web.SafeMediaTypes;
import jakarta.validation.Valid;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.InvalidMediaTypeException;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import com.coms.backend.web.ListPagination;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;

@RestController
@RequestMapping("/api/files")
public class ArchiveController {
    // Archive blobs can now be replaced while keeping the same entry id, so the bare URLs must not
    // be cached as immutable. Clients that want stable cache busting append ?v=contentVersion.
    private static final CacheControl REVALIDATE_BLOB = CacheControl.noStore().cachePrivate();

    private final ArchiveService archiveService;
    private final StorageService storageService;

    public ArchiveController(ArchiveService archiveService, StorageService storageService) {
        this.archiveService = archiveService;
        this.storageService = storageService;
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ArchiveFileResponse> upload(
            @RequestParam("title") String title,
            @RequestParam(value = "description", required = false) String description,
            @RequestParam(value = "category", defaultValue = "GENERAL") String category,
            @RequestParam(value = "file", required = false) MultipartFile file,
            @RequestParam(value = "files", required = false) List<MultipartFile> files,
            @RequestParam(value = "visibility", required = false) String visibility,
            @RequestParam(value = "selectedStudentIds", required = false) List<String> selectedStudentIds,
            @RequestParam(value = "studyGroupId", required = false) Long studyGroupId,
            @RequestParam(value = "studySessionId", required = false) Long studySessionId,
            Authentication authentication) throws IOException {
        if (file != null && files != null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "file과 files를 함께 보낼 수 없습니다.");
        }
        if (files != null) {
            return ResponseEntity.ok(archiveService.uploadGroup(title, description, category, files, authentication.getName(), visibility, selectedStudentIds, studyGroupId, studySessionId));
        }
        if (file == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "파일을 선택해주세요.");
        }
        return ResponseEntity.ok(archiveService.uploadGroup(title, description, category, List.of(file), authentication.getName(), visibility, selectedStudentIds, studyGroupId, studySessionId));
    }

    @GetMapping
    public ResponseEntity<List<ArchiveFileResponse>> list(Authentication authentication,
                                                          @RequestParam(required = false) Integer page,
                                                          @RequestParam(required = false) Integer size,
                                                          @RequestParam(required = false) Long studyGroupId,
                                                          @RequestParam(required = false) Long studySessionId) {
        return ListPagination.paginate(
                archiveService.list(authentication == null ? null : authentication.getName(), studyGroupId, studySessionId), page, size);
    }

    @GetMapping("/{id}")
    public ResponseEntity<ArchiveFileResponse> detail(@PathVariable Long id, Authentication authentication) {
        return ResponseEntity.ok(archiveService.getAndIncrementView(id, studentId(authentication)));
    }

    @GetMapping("/visibility-members")
    public ResponseEntity<List<ArchiveService.VisibilityMember>> visibilityMembers(@RequestParam String query,
                                                                                   Authentication authentication) {
        return ResponseEntity.ok(archiveService.visibilityMembers(query, authentication.getName()));
    }

    @PreAuthorize("@perm.has(authentication,'ARCHIVE_AUTHOR_CHANGE')")
    @PatchMapping("/{id}/author")
    public ResponseEntity<ArchiveFileResponse> updateAuthor(@PathVariable Long id,
                                                            @Valid @RequestBody ArchiveAuthorUpdateRequest request,
                                                            Authentication authentication) {
        return ResponseEntity.ok(archiveService.updateAuthor(id, request.uploaderName(), request.studentId(), authentication.getName()));
    }

    @PutMapping(path = "/{id}", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ArchiveFileResponse> update(Authentication authentication,
                                                      @PathVariable Long id,
                                                      @RequestParam("title") String title,
                                                      @RequestParam(value = "description", required = false) String description,
                                                      @RequestParam(value = "category", defaultValue = "GENERAL") String category,
                                                      @RequestParam(value = "file", required = false) MultipartFile file,
                                                      @RequestParam(value = "files", required = false) List<MultipartFile> files,
                                                      @RequestParam(value = "visibility", required = false) String visibility,
                                                      @RequestParam(value = "selectedStudentIds", required = false) List<String> selectedStudentIds) throws IOException {
        if (file != null && files != null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "file과 files를 함께 보낼 수 없습니다.");
        }
        return ResponseEntity.ok(archiveService.updateGroup(authentication.getName(), id, title, description, category, file, files, visibility, selectedStudentIds));
    }

    @PatchMapping("/{id}/visibility")
    public ResponseEntity<ArchiveFileResponse> updateVisibility(@PathVariable Long id,
                                                                 @RequestBody ArchiveVisibilityUpdateRequest request,
                                                                 Authentication authentication) {
        return ResponseEntity.ok(archiveService.updateVisibility(id, request.visibility(), request.selectedStudentIds(), authentication.getName()));
    }

    @PatchMapping("/{id}/round")
    public ResponseEntity<ArchiveFileResponse> moveToRound(@PathVariable Long id, @Valid @RequestBody ArchiveRoundUpdateRequest request,
                                                           Authentication authentication) {
        return ResponseEntity.ok(archiveService.moveToRound(id, request.studySessionId(), authentication.getName()));
    }

    @PostMapping("/{id}/vote")
    public ResponseEntity<ArchiveFileResponse> vote(Authentication authentication,
                                                    @PathVariable Long id,
                                                    @Valid @RequestBody EngagementVoteRequest request) {
        return ResponseEntity.ok(archiveService.vote(authentication.getName(), id, request.value()));
    }

    @GetMapping("/{id}/download")
    public ResponseEntity<Resource> download(@PathVariable Long id, Authentication authentication) {
        ArchiveFile file = archiveService.get(id, studentId(authentication));
        archiveService.incrementView(id, studentId(authentication));
        Resource resource = storageService.load(file.getStoredName());
        ContentDisposition disposition = ContentDisposition.attachment()
                .filename(file.getOriginalName(), StandardCharsets.UTF_8)
                .build();

        return ResponseEntity.ok()
                .cacheControl(REVALIDATE_BLOB)
                .contentType(SafeMediaTypes.forDownload(file.getMimeType()))
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .body(resource);
    }

    @GetMapping("/{id}/attachments/{attachmentId}/download")
    public ResponseEntity<Resource> downloadAttachment(@PathVariable Long id, @PathVariable Long attachmentId,
                                                       Authentication authentication) {
        ArchiveAttachment attachment = archiveService.getAttachment(id, attachmentId, studentId(authentication));
        archiveService.incrementView(id, studentId(authentication));
        Resource resource = storageService.load(attachment.getStoredName());
        ContentDisposition disposition = ContentDisposition.attachment()
                .filename(attachment.getOriginalName(), StandardCharsets.UTF_8)
                .build();
        return ResponseEntity.ok()
                .cacheControl(REVALIDATE_BLOB)
                .contentType(SafeMediaTypes.forDownload(attachment.getMimeType()))
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .body(resource);
    }

    @GetMapping("/{id}/inline")
    public ResponseEntity<Resource> inline(@PathVariable Long id, Authentication authentication) {
        ArchiveFile file = archiveService.get(id, studentId(authentication));
        Resource resource = storageService.load(file.getStoredName());
        MediaType declared = mediaType(file.getMimeType());
        // Only render images and PDFs inline. Anything else (HTML, SVG, scripts, ...) is forced to
        // download as an attachment so the browser never renders it, neutralizing stored XSS even if
        // a dangerous content-type slipped past upload validation. SVG (image/svg+xml) is excluded
        // from the inline allowlist because it can carry script.
        boolean inlineSafe = isInlineSafe(declared);
        // What is not rendered inline is not announced as its declared type either: an attachment
        // header does not stop a page from loading the URL as a script or stylesheet, and a
        // script type here would satisfy both nosniff and script-src 'self'.
        MediaType mediaType = inlineSafe ? declared : SafeMediaTypes.forDownload(file.getMimeType());
        ContentDisposition disposition = (inlineSafe
                ? ContentDisposition.inline()
                : ContentDisposition.attachment())
                .filename(file.getOriginalName(), StandardCharsets.UTF_8)
                .build();

        return ResponseEntity.ok()
                .cacheControl(REVALIDATE_BLOB)
                .contentType(mediaType)
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .body(resource);
    }

    private boolean isInlineSafe(MediaType mediaType) {
        if (MediaType.APPLICATION_PDF.equalsTypeAndSubtype(mediaType)) {
            return true;
        }
        return "image".equalsIgnoreCase(mediaType.getType())
                && !"svg+xml".equalsIgnoreCase(mediaType.getSubtype());
    }

    private MediaType mediaType(String mimeType) {
        try {
            return MediaType.parseMediaType(mimeType);
        } catch (InvalidMediaTypeException e) {
            return MediaType.APPLICATION_OCTET_STREAM;
        }
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id, Authentication authentication) {
        archiveService.delete(id, authentication.getName());
        return ResponseEntity.noContent().build();
    }

    private String studentId(Authentication authentication) {
        return authentication == null ? null : authentication.getName();
    }
}
