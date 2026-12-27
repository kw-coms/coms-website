package com.coms.backend.service;

import com.coms.backend.domain.SiteSettings;
import com.coms.backend.dto.AdminSiteSettingsResponse;
import com.coms.backend.dto.ClubChannels;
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
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

@Service
@Transactional
public class SiteSettingsService {
    private static final Long SINGLETON_ID = 1L;
    private static final TypeReference<List<SiteSettingsResponse.ContactLink>> CONTACT_LINKS_TYPE = new TypeReference<>() {};
    private static final List<SiteSettingsResponse.ContactLink> DEFAULT_CONTACT_LINKS = List.of(
            new SiteSettingsResponse.ContactLink("Mail", "mailto:kwcoms69@gmail.com")
    );

    private static final Set<String> PRIVATE_DISCORD_HOSTS = Set.of("discord.gg", "discord.com", "discordapp.com");
    private static final int MAX_CHANNELS = 20;
    private static final Set<String> CHANNEL_GROUPS = Set.of("MUST", "ACTIVITY", "OTHER");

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

    public ClubChannels clubChannels() {
        return readChannels(siteSettingsRepository.findById(SINGLETON_ID).orElseGet(this::createDefaults));
    }

    public ClubChannels updateClubChannels(ClubChannels.ClubChannelsUpdate request) {
        SiteSettings settings = siteSettingsRepository.findForUpdate().orElseGet(this::createDefaults);
        ClubChannels current = readChannels(settings);
        if (request.expectedRevision() != current.revision()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "다른 사람이 먼저 저장했어요. 새로 고침한 뒤 다시 고쳐 주세요.");
        }
        ClubChannels next = new ClubChannels(current.revision() + 1, normalizeChannels(request.channels(), current.channels()));
        try {
            settings.setClubChannelsJson(objectMapper.writeValueAsString(next));
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Could not serialize club channels.");
        }
        siteSettingsRepository.save(settings);
        return next;
    }

    private ClubChannels readChannels(SiteSettings settings) {
        String json = settings.getClubChannelsJson();
        if (json == null) return new ClubChannels(0, List.of());
        try {
            return objectMapper.readValue(json, ClubChannels.class);
        } catch (Exception e) {
            // Not an empty list: saving over that would lose what is stored.
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Could not read club channels.");
        }
    }

    private List<ClubChannels.Channel> normalizeChannels(List<ClubChannels.Channel> requested, List<ClubChannels.Channel> current) {
        if (requested == null || requested.size() > MAX_CHANNELS) {
            throw badChannel("채널은 " + MAX_CHANNELS + "개까지 등록할 수 있어요.");
        }
        List<ClubChannels.Channel> result = new ArrayList<>();
        Set<String> used = new java.util.HashSet<>();
        for (ClubChannels.Channel channel : requested) {
            if (channel == null) throw badChannel("채널 정보가 비어 있어요.");
            String name = channelText(channel.name(), 30, "이름은 1자에서 30자까지 넣어 주세요.");
            if (name.isEmpty()) throw badChannel("이름은 1자에서 30자까지 넣어 주세요.");
            String url = channelText(channel.url(), 500, "주소는 500자까지 넣을 수 있어요.");
            if (!isHttpsAddress(url)) throw badChannel("주소는 https:// 로 시작하는 올바른 주소여야 해요.");
            String description = channelText(channel.description(), 80, "설명은 80자까지 넣을 수 있어요.");
            if (channel.group() == null || !CHANNEL_GROUPS.contains(channel.group())) throw badChannel("묶음을 골라 주세요.");
            boolean unchanged = current.stream().anyMatch(old -> old.id().equals(channel.id()) && old.url().equals(url));
            String id = unchanged && !used.contains(channel.id()) ? channel.id() : UUID.randomUUID().toString().substring(0, 8);
            used.add(id);
            result.add(new ClubChannels.Channel(id, name, url, description, channel.group()));
        }
        return result;
    }

    private String channelText(String value, int max, String message) {
        String raw = value == null ? "" : value;
        String text = raw.strip();
        if (raw.chars().anyMatch(Character::isISOControl) || text.length() > max) throw badChannel(message);
        return text;
    }

    private boolean isHttpsAddress(String url) {
        try {
            URI uri = new URI(url);
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null && uri.getUserInfo() == null;
        } catch (URISyntaxException e) {
            return false;
        }
    }

    private ResponseStatusException badChannel(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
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
        settings.setContactLinksJson(writeContactLinks(normalizeContactLinks(request.contactLinks(), readContactLinks(settings.getContactLinksJson()))));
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
                readContactLinks(settings.getContactLinksJson()).stream()
                        .filter(link -> !isDiscordHost(link.href()))
                        .toList(),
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
                readContactLinks(settings.getContactLinksJson()), publicFields.createdAt(), publicFields.updatedAt(),
                publicFields.askEnabled(), settings.getAskInboxEmail(),
                publicFields.recruitMode(), publicFields.recruitStartAt(), publicFields.recruitEndAt(),
                publicFields.recruitApplyUrl()
        );
    }

    private List<SiteSettingsResponse.ContactLink> normalizeContactLinks(List<SiteSettingsRequest.ContactLinkRequest> links,
                                                                             List<SiteSettingsResponse.ContactLink> existing) {
        List<SiteSettingsResponse.ContactLink> normalized = (links == null ? List.<SiteSettingsRequest.ContactLinkRequest>of() : links)
                .stream()
                .map(link -> new SiteSettingsResponse.ContactLink(
                        required(link.label(), "Contact label is required."),
                        validatedPublicContactHref(link.href(), existing)
                ))
                .toList();
        if (normalized.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "At least one contact link is required.");
        }
        return normalized;
    }

    private String validatedPublicContactHref(String value, List<SiteSettingsResponse.ContactLink> existing) {
        String href = validatedContactHref(value);
        if (isDiscordHost(href) && existing.stream().noneMatch(link -> link.href().equals(href))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Discord 초대 링크는 공개 연락처에 넣을 수 없어요. 회원 전용 동아리 채널에 등록해 주세요.");
        }
        return href;
    }

    private boolean isDiscordHost(String href) {
        try {
            String host = new URI(href).getHost();
            if (host == null) return false;
            host = host.toLowerCase(Locale.ROOT);
            while (host.endsWith(".")) host = host.substring(0, host.length() - 1);
            for (String domain : PRIVATE_DISCORD_HOSTS) {
                if (host.equals(domain) || host.endsWith("." + domain)) return true;
            }
        } catch (URISyntaxException ignored) {
            // Existing malformed links cannot match a Discord host.
        }
        return false;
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
