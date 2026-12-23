package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Login tickets for the rolling paper, a separate app served under /snowdrop/ (docs/rolling-paper.md). It has no
 * access to this database: the visitor's browser carries a signed ticket over, valid once and for one minute, that
 * says who they are and who else is on the tree. Names and public profile ids only, never a student id. The app signs
 * out whoever is missing from that list, so it is always the complete one.
 */
@Service
public class SnowdropTicketService {
    static final long LIFETIME_SECONDS = 60;
    private static final int MIN_SECRET_BYTES = 32;
    private static final int MAX_SECRET_BYTES = 4096;
    /** The app drops longer names (SsoVerifier.validName), and a member without a name tag could get no letter. */
    private static final int MAX_NAME = 40;
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Logger log = LoggerFactory.getLogger(SnowdropTicketService.class);

    private final MemberRepository members;
    private final BannedStudentService bans;
    private final Clock clock;
    private final Path secretFile;

    public SnowdropTicketService(MemberRepository members, BannedStudentService bans, Clock clock,
                                 @Value("${coms.snowdrop.sso-secret-file}") String secretFile) {
        this.members = members;
        this.bans = bans;
        this.clock = clock;
        this.secretFile = Path.of(secretFile);
    }

    @Transactional(readOnly = true)
    public String ticketFor(String studentId) {
        byte[] secret = secret();
        Member me = members.findByStudentId(studentId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "다시 로그인해 주세요."));
        List<MemberRepository.NameTag> roster = members.findAllNameTags();
        Set<String> banned = bans.activeBansAmong(roster.stream().map(MemberRepository.NameTag::getStudentId).toList());

        long now = clock.instant().getEpochSecond();
        byte[] id = new byte[16];
        RANDOM.nextBytes(id);
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("v", 1);
        payload.put("aud", "snowdrop");
        payload.put("sub", me.getProfileId());
        payload.put("name", nameTag(me.getGeneration(), me.getStudentId(), me.getName()));
        payload.put("admin", me.getRole() == Member.Role.ADMIN);
        payload.put("iat", now);
        payload.put("exp", now + LIFETIME_SECONDS);
        payload.put("jti", encode(id));
        payload.put("members", roster.stream().filter(m -> !banned.contains(m.getStudentId()))
                .map(m -> Map.of("sub", m.getProfileId(), "name", nameTag(m.getGeneration(), m.getStudentId(), m.getName()),
                        "admin", m.getRole() == Member.Role.ADMIN))
                .toList());
        try {
            String body = encode(JSON.writeValueAsBytes(payload));
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            return body + "." + encode(mac.doFinal(body.getBytes(StandardCharsets.US_ASCII)));
        } catch (JsonProcessingException | GeneralSecurityException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    /**
     * Read on every call: the app creates the file on its own first start, which can be after ours. No file means the
     * app is not running here, so there is nothing to sign in to.
     */
    private byte[] secret() {
        try {
            if (Files.isRegularFile(secretFile) && Files.size(secretFile) <= MAX_SECRET_BYTES) {
                byte[] secret = Files.readString(secretFile, StandardCharsets.US_ASCII).trim().getBytes(StandardCharsets.US_ASCII);
                if (secret.length >= MIN_SECRET_BYTES) return secret;
            }
            log.warn("Rolling paper: no usable secret at {}", secretFile);
        } catch (IOException unreadable) {
            log.warn("Rolling paper: the secret could not be read ({})", unreadable.getClass().getSimpleName());
        }
        throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "롤링 페이퍼를 잠시 열 수 없어요. 잠시 뒤에 다시 시도해 주세요.");
    }

    private static String nameTag(String generation, String studentId, String name) {
        String tag = CommunityDisplayNames.displayName(generation, studentId, name);
        return tag.length() <= MAX_NAME ? tag : tag.substring(0, MAX_NAME);
    }

    private static String encode(byte[] bytes) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }
}
