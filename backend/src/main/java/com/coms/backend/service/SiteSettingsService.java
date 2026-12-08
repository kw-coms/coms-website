package com.coms.backend.service;

import com.coms.backend.domain.SiteSettings;
import com.coms.backend.dto.AdminSiteSettingsResponse;
import com.coms.backend.dto.SiteSettingsRequest;
import com.coms.backend.dto.SiteSettingsResponse;
import com.coms.backend.repository.SiteSettingsRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.List;
import java.util.Locale;

@Service
@Transactional
public class SiteSettingsService {
    private static final Long SINGLETON_ID = 1L;
    private static final TypeReference<List<SiteSettingsResponse.ContactLink>> CONTACT_LINKS_TYPE = new TypeReference<>() {};
    private static final List<SiteSettingsResponse.ContactLink> DEFAULT_CONTACT_LINKS = List.of(
            new SiteSettingsResponse.ContactLink("Mail", "mailto:kwcoms69@gmail.com")
    );

    private final SiteSettingsRepository siteSettingsRepository;
    private final boolean mailEnabled;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public SiteSettingsService(SiteSettingsRepository siteSettingsRepository,
                               @Value("${mail.enabled:false}") boolean mailEnabled) {
        this.siteSettingsRepository = siteSettingsRepository;
        this.mailEnabled = mailEnabled;
    }

    public SiteSettingsResponse current() {
        return toResponse(siteSettingsRepository.findById(SINGLETON_ID).orElseGet(this::createDefaults));
    }

    public AdminSiteSettingsResponse adminCurrent() {
        return toAdminResponse(siteSettingsRepository.findById(SINGLETON_ID).orElseGet(this::createDefaults));
    }

    public String askInboxEmail() {
        return siteSettingsRepository.findById(SINGLETON_ID).orElseGet(this::createDefaults).getAskInboxEmail();
    }

    public String clubRoomCode() {
        return siteSettingsRepository.findById(SINGLETON_ID).orElseGet(this::createDefaults).getClubRoomCode();
    }

    public String clubBylaws() {
        return siteSettingsRepository.findById(SINGLETON_ID).orElseGet(this::createDefaults).getClubBylaws();
    }

    public String updateClubBylaws(String text) {
        SiteSettings settings = siteSettingsRepository.findById(SINGLETON_ID).orElseGet(this::createDefaults);
        settings.setClubBylaws(text == null ? "" : text.replace("\r\n", "\n").strip());
        return siteSettingsRepository.save(settings).getClubBylaws();
    }

    public String updateClubRoomCode(String doorCode) {
        SiteSettings settings = siteSettingsRepository.findById(SINGLETON_ID).orElseGet(this::createDefaults);
        settings.setClubRoomCode(doorCode == null ? "" : doorCode.trim());
        return siteSettingsRepository.save(settings).getClubRoomCode();
    }

    public AdminSiteSettingsResponse publish(SiteSettingsRequest request) {
        SiteSettings settings = siteSettingsRepository.findById(SINGLETON_ID).orElseGet(this::createDefaults);
        settings.setSemesterLabel(required(request.semesterLabel(), "Semester label is required."));
        settings.setRecruitmentStatus(required(request.recruitmentStatus(), "Recruitment status is required."));
        settings.setRecruitmentPeriod(required(request.recruitmentPeriod(), "Recruitment period is required."));
        if (request.recruitCohort() != null) settings.setRecruitCohort(required(request.recruitCohort(), "Recruit cohort is required."));
        if (request.recruitFee() != null) settings.setRecruitFee(required(request.recruitFee(), "Recruit fee is required."));
        if (request.recruitRoom() != null) settings.setRecruitRoom(required(request.recruitRoom(), "Recruit room is required."));
        if (request.recruitHeadline() != null) settings.setRecruitHeadline(required(request.recruitHeadline(), "Recruit headline is required."));
        applyRecruitMode(settings, request);
        settings.setHomeHeroTitle(required(request.homeHeroTitle(), "Home hero title is required."));
        settings.setHomeHeroCopy(required(request.homeHeroCopy(), "Home hero copy is required."));
        settings.setContactLinksJson(writeContactLinks(normalizeContactLinks(request.contactLinks())));
        if (request.askInboxEmail() != null) {
            String rawInbox = request.askInboxEmail();
            String inbox = rawInbox.trim();
            if (rawInbox.chars().anyMatch(Character::isISOControl)
                    || (!inbox.isEmpty() && !AskEmailAddress.isValid(inbox))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "질문 수신 주소를 확인해주세요.");
            }
            settings.setAskInboxEmail(inbox);
        }
        return toAdminResponse(siteSettingsRepository.save(settings));
    }

    /** 모드를 보내지 않으면 지금 값을 그대로 둔다. PERIOD 는 시작·끝이 있고 끝이 시작보다 늦어야 한다. */
    private void applyRecruitMode(SiteSettings settings, SiteSettingsRequest request) {
        if (request.recruitApplyUrl() != null) {
            String url = request.recruitApplyUrl().trim();
            if (!url.isEmpty()) {
                validatedContactHref(url);
                if (url.regionMatches(true, 0, "mailto:", 0, 7)) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "지원 링크는 http 또는 https 주소여야 합니다.");
                }
            }
            settings.setRecruitApplyUrl(url);
        }
        if (request.recruitMode() == null) return;
        // 시작·끝은 분 단위만 받는다(관리자 입력창이 분 단위). 초가 있으면 경계가 화면과 어긋난다.
        for (var at : new java.time.LocalDateTime[] {request.recruitStartAt(), request.recruitEndAt()}) {
            if (at != null && (at.getSecond() != 0 || at.getNano() != 0)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "모집 기간은 분 단위로 입력해주세요.");
            }
        }
        if ("PERIOD".equals(request.recruitMode())) {
            if (request.recruitStartAt() == null || request.recruitEndAt() == null
                    || !request.recruitEndAt().isAfter(request.recruitStartAt())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "모집 기간의 시작과 끝을 확인해주세요.");
            }
            settings.setRecruitStartAt(request.recruitStartAt());
            settings.setRecruitEndAt(request.recruitEndAt());
        } else if (request.recruitStartAt() != null && request.recruitEndAt() != null) {
            // 상시·마감 모드에서도 입력해 둔 기간은 보존한다(다시 PERIOD 로 바꿀 때 쓴다).
            settings.setRecruitStartAt(request.recruitStartAt());
            settings.setRecruitEndAt(request.recruitEndAt());
        }
        settings.setRecruitMode(request.recruitMode());
    }

    /**
     * 지금 지원을 받는 중인가: 상시이거나, 기간 모드이고 시작 이상 끝 미만(서울 시각, [start, end)).
     * 설정 행이 아직 없으면 새 행의 기본값(ALWAYS_OPEN)과 같게 연 것으로 본다. 알림 발송과 지원서 접수가 모두 이 한 곳을 따른다.
     */
    @Transactional(readOnly = true)
    public boolean recruitingNow(java.time.LocalDateTime nowKst) {
        SiteSettings s = siteSettingsRepository.findById(SINGLETON_ID).orElse(null);
        if (s == null) return true;
        return switch (s.getRecruitMode()) {
            case "ALWAYS_OPEN" -> true;
            case "PERIOD" -> s.getRecruitStartAt() != null && s.getRecruitEndAt() != null
                    && !nowKst.isBefore(s.getRecruitStartAt()) && nowKst.isBefore(s.getRecruitEndAt());
            default -> false;
        };
    }

    /** 서버가 지원서 제출을 받아도 되는 때인가. {@link #recruitingNow}와 같은 기준이다. */
    @Transactional(readOnly = true)
    public boolean acceptingApplications(java.time.LocalDateTime nowKst) {
        return recruitingNow(nowKst);
    }

    private SiteSettings createDefaults() {
        SiteSettings settings = new SiteSettings();
        settings.setId(SINGLETON_ID);
        settings.setSemesterLabel("2026 Semester Ready");
        settings.setRecruitmentStatus("모집 안내");
        settings.setRecruitmentPeriod("상세 일정은 COM's 공식 채널과 학내 공지를 통해 안내됩니다.");
        settings.setHomeHeroTitle("COM's");
        settings.setHomeHeroCopy("배우고, 만들고, 성장하는 광운대학교 컴퓨터 학술동아리.");
        settings.setContactLinksJson(writeContactLinks(DEFAULT_CONTACT_LINKS));
        return siteSettingsRepository.save(settings);
    }

    private SiteSettingsResponse toResponse(SiteSettings settings) {
        return new SiteSettingsResponse(
                settings.getId(),
                settings.getSemesterLabel(),
                settings.getRecruitmentStatus(),
                settings.getRecruitmentPeriod(),
                settings.getRecruitCohort(),
                settings.getRecruitFee(),
                settings.getRecruitRoom(),
                settings.getRecruitHeadline(),
                settings.getHomeHeroTitle(),
                settings.getHomeHeroCopy(),
                readContactLinks(settings.getContactLinksJson()),
                settings.getCreatedAt(),
                settings.getUpdatedAt(),
                mailEnabled && !settings.getAskInboxEmail().isBlank(),
                settings.getRecruitMode(), settings.getRecruitStartAt(), settings.getRecruitEndAt(),
                settings.getRecruitApplyUrl()
        );
    }

    private AdminSiteSettingsResponse toAdminResponse(SiteSettings settings) {
        SiteSettingsResponse publicFields = toResponse(settings);
        return new AdminSiteSettingsResponse(
                publicFields.id(), publicFields.semesterLabel(), publicFields.recruitmentStatus(),
                publicFields.recruitmentPeriod(), publicFields.recruitCohort(), publicFields.recruitFee(),
                publicFields.recruitRoom(), publicFields.recruitHeadline(), publicFields.homeHeroTitle(), publicFields.homeHeroCopy(),
                publicFields.contactLinks(), publicFields.createdAt(), publicFields.updatedAt(),
                publicFields.askEnabled(), settings.getAskInboxEmail(),
                publicFields.recruitMode(), publicFields.recruitStartAt(), publicFields.recruitEndAt(),
                publicFields.recruitApplyUrl()
        );
    }

    private List<SiteSettingsResponse.ContactLink> normalizeContactLinks(List<SiteSettingsRequest.ContactLinkRequest> links) {
        List<SiteSettingsResponse.ContactLink> normalized = (links == null ? List.<SiteSettingsRequest.ContactLinkRequest>of() : links)
                .stream()
                .map(link -> new SiteSettingsResponse.ContactLink(
                        required(link.label(), "Contact label is required."),
                        validatedContactHref(link.href())
                ))
                .toList();
        if (normalized.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "At least one contact link is required.");
        }
        return normalized;
    }

    private String validatedContactHref(String value) {
        String href = required(value, "Contact link is required.");
        if (href.chars().anyMatch(Character::isISOControl)) {
            throw invalidContactLink();
        }
        try {
            URI uri = new URI(href);
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
            if ("mailto".equals(scheme)) {
                if (uri.getRawSchemeSpecificPart() == null || uri.getRawSchemeSpecificPart().isBlank()) {
                    throw invalidContactLink();
                }
                return href;
            }
            if (("http".equals(scheme) || "https".equals(scheme))
                    && uri.getHost() != null
                    && !uri.getHost().isBlank()
                    && uri.getUserInfo() == null) {
                return href;
            }
        } catch (URISyntaxException ignored) {
            // Converted to the same stable client-facing validation response below.
        }
        throw invalidContactLink();
    }

    private ResponseStatusException invalidContactLink() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Contact link must be a safe http, https, or mailto URI.");
    }

    private List<SiteSettingsResponse.ContactLink> readContactLinks(String json) {
        try {
            List<SiteSettingsResponse.ContactLink> links = objectMapper.readValue(json, CONTACT_LINKS_TYPE);
            return links == null || links.isEmpty() ? DEFAULT_CONTACT_LINKS : links;
        } catch (Exception e) {
            return DEFAULT_CONTACT_LINKS;
        }
    }

    private String writeContactLinks(List<SiteSettingsResponse.ContactLink> links) {
        try {
            return objectMapper.writeValueAsString(links);
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Could not serialize contact links.");
        }
    }

    private String required(String value, String message) {
        String trimmed = value == null ? "" : value.trim();
        if (trimmed.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
        }
        return trimmed;
    }
}
