package com.coms.backend.service.opportunity;

import com.coms.backend.dto.OpportunityDto.Mode;
import com.coms.backend.dto.OpportunityDto.Region;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.parser.Parser;
import org.springframework.stereotype.Component;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoField;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Flow;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static com.coms.backend.service.opportunity.OpportunityScheduleText.*;

/** Built-in official sources. Public document data never controls the request host or path. */
@Component
public class OpportunitySources {
    /** Per-source defaults: region/mode labels, and whether structured API items are published without review. */
    public record Traits(Region region, Mode mode, boolean autoPublish) {}

    public record Source(String key, String name, Region region, Mode mode, boolean autoPublish,
                         Supplier<List<OpportunityNotice>> fetch) {
        public Source(String key, String name, Supplier<List<OpportunityNotice>> fetch) {
            this(key, name, null, null, false, fetch);
        }
    }

    private static final Map<String, Traits> TRAITS = Map.ofEntries(
            Map.entry("codeforces", new Traits(Region.OVERSEAS, Mode.ONLINE, true)),
            Map.entry("atcoder", new Traits(Region.OVERSEAS, Mode.ONLINE, true)),
            Map.entry("devpost", new Traits(Region.OVERSEAS, Mode.ONLINE, true)),
            Map.entry("icpc-korea", new Traits(Region.DOMESTIC, null, false)),
            Map.entry("kw-hackathon", new Traits(Region.DOMESTIC, null, false)),
            Map.entry("ssafy", new Traits(Region.DOMESTIC, Mode.OFFLINE, false)),
            Map.entry("sw-maestro", new Traits(Region.DOMESTIC, Mode.OFFLINE, false)),
            Map.entry("sesac", new Traits(Region.DOMESTIC, Mode.OFFLINE, false)),
            Map.entry("naver-boostcamp", new Traits(Region.DOMESTIC, Mode.ONLINE, false)),
            Map.entry("wevity", new Traits(Region.DOMESTIC, null, false)),
            Map.entry("ctftime", new Traits(Region.OVERSEAS, Mode.ONLINE, true)),
            Map.entry("dreamhack", new Traits(Region.DOMESTIC, Mode.ONLINE, true)),
            Map.entry("k-ctf", new Traits(Region.DOMESTIC, null, true)),
            // Community-edited list with links to arbitrary sites: published only through the review queue rules
            // (dated, upcoming, not a copy of a public event) when operators turn automatic approval on.
            Map.entry("dev-event", new Traits(Region.DOMESTIC, null, false)));
    private static final Traits NO_TRAITS = new Traits(null, null, false);

    /** Defaults for a stored source key; unknown keys have no labels and always go through review. */
    public static Traits traits(String key) {
        return TRAITS.getOrDefault(key, NO_TRAITS);
    }

    private static Source source(String key, String name, Supplier<List<OpportunityNotice>> fetch) {
        Traits t = traits(key);
        return new Source(key, name, t.region(), t.mode(), t.autoPublish(), fetch);
    }

    private static final String CONTEST = "CONTEST";
    private static final String HACKATHON = "HACKATHON";
    private static final String TRAINING = "TRAINING";
    private static final String CF_NAME = "Codeforces";
    private static final String ATCODER_NAME = "AtCoder";
    private static final String ICPC_NAME = "ICPC Korea";
    private static final String KW_NAME = "광운대학교";
    private static final String SSAFY_NAME = "삼성청년SW·AI아카데미";
    private static final String SOMA_NAME = "AI·SW마에스트로";
    private static final String SESAC_NAME = "청년취업사관학교 새싹";
    private static final String BOOSTCAMP_KEY = "naver-boostcamp";
    private static final String BOOSTCAMP_NAME = "네이버 부스트캠프";
    private static final String DEVPOST_NAME = "Devpost";
    private static final String CTFTIME_NAME = "CTFtime";
    private static final String DREAMHACK_NAME = "Dreamhack";
    private static final String DEV_EVENT_NAME = "Dev-Event";
    private static final String SECURITY = "SECURITY";
    private static final String CONFERENCE = "CONFERENCE";
    private static final String WEVITY_NAME = "위비티";

    private static final String CODEFORCES_API = "https://codeforces.com/api/contest.list?gym=false";
    private static final String ATCODER_PAGE = "https://atcoder.jp/contests/?lang=en";
    private static final String ICPC_RSS = "https://icpckorea.org/feed/";
    private static final String KW_DETAIL = "https://www.kw.ac.kr/ko/life/notice.jsp?BoardMode=view&DUID=";
    private static final String KW_LIST = "https://www.kw.ac.kr/ko/life/notice.jsp?BoardMode=list&searchKey=1&searchVal=%ED%95%B4%EC%BB%A4%ED%86%A4";
    private static final String SSAFY_BOARD = "https://www.ssafy.com/ksp/servlet/swp.board.controller.SwpBoardServlet";
    private static final String SSAFY_LIST = SSAFY_BOARD + "?p_menu_cd=M0501&p_process=select-board-list&p_tabseq=226504";
    private static final String SSAFY_DETAIL = SSAFY_BOARD + "?p_menu_cd=M0501&p_pageno=1&p_process=select-board-view&p_tabseq=226504&p_seq=";
    private static final String SOMA_PAGE = "https://www.swmaestro.ai/sw/main/notifyMentee.do?menuNo=200091";
    private static final String SESAC_LIST = "https://sesac.seoul.kr/sesac/course/offline/courseList.do?searchRcrtStts=RECRUITING&cPage=";
    private static final String SESAC_DETAIL = "https://sesac.seoul.kr/sesac/course/offline/courseDetail.do?crsSn=";
    private static final String BOOSTCAMP_BLOG = "https://blog.naver.com/boostcamp_official/";
    private static final String BOOSTCAMP_RSS = "https://rss.blog.naver.com/boostcamp_official.xml";
    private static final String RSS_ACCEPT = "application/rss+xml, application/xml, text/xml";
    private static final String DEVPOST_API = "https://devpost.com/api/hackathons?status%5B%5D=open&page=";
    private static final String CTFTIME_API = "https://ctftime.org/api/v1/events/?limit=100";
    private static final String DREAMHACK_API = "https://dreamhack.io/api/v1/ctf/ctfs/?limit=30";
    private static final String K_CTF_HOME = "https://k-ctf.org/";
    private static final String DEV_EVENT_README = "https://raw.githubusercontent.com/brave-people/Dev-Event/master/README.md";
    private static final String WEVITY_LIST = "https://www.wevity.com/?c=find&s=1&gub=1&cidx=";
    private static final String WEVITY_DETAIL = "https://www.wevity.com/?c=find&s=1&gbn=view&ix=";
    private static final String WEVITY_DETAIL_VIEW = "https://www.wevity.com/?c=find&s=1&gbn=viewok&gp=1&ix=";
    // 20 = 웹/모바일/IT, 21 = 게임/소프트웨어
    private static final List<String> WEVITY_CATEGORIES = List.of("20", "21");
    private static final int MAX_DEVPOST_PAGES = 12;

    private static final Pattern ICPC_LINK = Pattern.compile("https://icpckorea\\.org/archives/([1-9]\\d{0,10})/?");
    private static final Pattern BOOSTCAMP_POST = Pattern.compile(
            "https://(?:m\\.)?blog\\.naver\\.com/boostcamp_official/([1-9]\\d{5,19})(?:\\?[^#]*)?");
    private static final Pattern BOOSTCAMP_RECRUITMENT = Pattern.compile(
            "모집|(?:지원서|서류)\\s*접수|지원\\s*(?:안내|일정|기간|마감)|설명회|알림\\s*신청");
    private static final Pattern BOOSTCAMP_OTHER = Pattern.compile(
            "다시\\s*보기|수료생|인터뷰|현장\\s*스케치|프리\\s*코스|스터디|가산점"
                    + "|시상식|기업\\s*파트너|파트너\\s*기업|채용\\s*공고|(?:모집|운영)\\s*(?:취소|중단)");
    private static final Pattern DEVPOST_LINK = Pattern.compile("https://([a-z0-9][a-z0-9-]{0,62})\\.devpost\\.com/?");
    private static final Pattern DEVPOST_PERIOD = Pattern.compile(
            "([A-Z][a-z]{2}) (\\d{1,2})(?:, (20\\d{2}))? - (?:([A-Z][a-z]{2}) )?(\\d{1,2}), (20\\d{2})");
    private static final DateTimeFormatter MONTH = DateTimeFormatter.ofPattern("MMM", Locale.ENGLISH);
    private static final Pattern DEV_EVENT_MONTH = Pattern.compile("^## `(\\d{2})년 (\\d{1,2})월`");
    private static final Pattern DEV_EVENT_ENTRY = Pattern.compile("^__\\[(.+?)]\\((https://[^)\\s]+)\\)__[^\\n]*");
    private static final Pattern DEV_EVENT_TAGS = Pattern.compile("(?m)^[ \\t]*- 분류:(.*)$");
    private static final Pattern DEV_EVENT_DATE = Pattern.compile(
            "(?m)^[ \\t]*- (접수(?:\\s*기간)?|신청(?:\\s*기간)?|일시|(?:행사\\s*)?기간)\\s*[:：](.*)$");
    private static final Pattern DEV_EVENT_DAY = Pattern.compile(
            "(?:(20\\d{2})[.\\-/]\\s*)?(\\d{1,2})\\.\\s*(\\d{1,2})(?:\\([^)]*\\))?(?:\\s+(\\d{1,2}):(\\d{2}))?");
    private static final Pattern K_CTF_CARD = Pattern.compile("location\\.href='/contests/([0-9a-f]{24})'");
    private static final Pattern WEVITY_ID = Pattern.compile("\\?c=find&s=1&gub=1&cidx=\\d{1,3}&gbn=view(?:&gp=\\d{1,3})?&ix=([1-9]\\d{0,10})");
    private static final Pattern D_DAY = Pattern.compile("D-(\\d{1,3})(?!\\d)|D-?DAY", Pattern.CASE_INSENSITIVE);
    private static final Pattern HACKATHON_TITLE = Pattern.compile(
            "해커톤|해카톤|아이디어톤|프롬프톤|메이커톤|게임\\s*잼|hackathon|game\\s*jam", Pattern.CASE_INSENSITIVE);
    private static final Pattern SECURITY_TITLE = Pattern.compile(
            "\\bCTF\\b|LISAthon|캡처\\s*더\\s*플래그|모의\\s*해킹|해킹\\s*방어|(?:정보|사이버|AI)\\s*보안\\s*(?:경진|대회)",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern DEVELOPER_TITLE = Pattern.compile(
            "개발|프로그래밍|코딩|소프트웨어|(?<![A-Za-z])SW(?![A-Za-z])|알고리즘|보안|데이터|경진대회|웹|앱|인공지능\\s*올림피아드",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern NON_DEVELOPER_TITLE = Pattern.compile(
            "영상|광고|UCC|사진|미술|디자인|그래픽|시나리오|웹툰|문학|글쓰기|논문|교정|서포터즈|기자단|체험단|e-?스포츠|이스포츠|창업",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern ATCODER_PATH =Pattern.compile("/contests/([a-z0-9_-]{1,100})");
    private static final Pattern DUID = Pattern.compile("[?&]DUID=([1-9]\\d{0,10})(?:&|$)");
    private static final Pattern SSAFY_ID = Pattern.compile("javascript:goViewPage\\(([1-9]\\d{0,10})\\);?");
    private static final Pattern SESAC_ID = Pattern.compile("[?&]crsSn=([1-9]\\d{0,10})(?:&|$)");
    private static final Pattern DATE = Pattern.compile("(20[0-9]{2})[-.](\\d{1,2})[-.](\\d{1,2})");
    private static final Pattern YEAR = Pattern.compile("(?<![0-9])(20[0-9]{2})(?![0-9])");
    private static final Pattern COHORT = Pattern.compile("(\\d{1,3})\\s*기");
    private static final Pattern SESSION_LENGTH = Pattern.compile("(\\d{1,3}):([0-5]\\d)");
    private static final Pattern RESULTS = Pattern.compile(
            "수상|선정 결과|결과 발표|합격자|진출팀|명단|후기|심사위원|운영진 모집|스태프|멘토 모집"
            + "|scoreboard|solutions|dataset|photos|problemset|\\bresults?\\b|list of teams", Pattern.CASE_INSENSITIVE);
    private static final Pattern EVENT_NOTICE = Pattern.compile("모집|접수|등록|신청|참가|개최|일정|registration|schedule|mirror", Pattern.CASE_INSENSITIVE);
    private static final Pattern TECHNICAL_COURSE = Pattern.compile(
            "개발|백엔드|프론트엔드|풀스택|코딩|프로그래밍|엔지니어|클라우드|보안|데이터|인공지능|게임|웹|앱|AI|SW|AWS|DevOps",
            Pattern.CASE_INSENSITIVE);
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final DateTimeFormatter SEOUL_MINUTE = DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm").withZone(SEOUL);
    private static final DateTimeFormatter ATCODER_TIME = DateTimeFormatter.ofPattern("uuuu-MM-dd HH:mm:ssxx");
    private static final int MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
    static final int MAX_ITEMS = 60;
    private static final int MAX_DEV_EVENT_BLOCK = 5_000;
    private static final int MAX_DETAIL_REQUESTS = 4;
    private static final int MAX_SESAC_PAGES = 4;
    private static final ObjectMapper JSON = new ObjectMapper();

    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(4))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();
    private long lastRequestNanos = System.nanoTime() - TimeUnit.SECONDS.toNanos(1);

    public List<Source> sources() {
        return List.of(
                source("codeforces", CF_NAME, () -> parseCodeforces(download(CODEFORCES_API, "application/json"), Instant.now())),
                source("atcoder", ATCODER_NAME, () -> parseAtCoder(html(ATCODER_PAGE), Instant.now())),
                source("icpc-korea", ICPC_NAME, () -> parseIcpc(download(ICPC_RSS, RSS_ACCEPT), dateToday())),
                source("kw-hackathon", KW_NAME, this::kwHackathons),
                source("ssafy", SSAFY_NAME, this::ssafyRecruiting),
                source("sw-maestro", SOMA_NAME, () -> parseSoma(html(SOMA_PAGE))),
                source("sesac", SESAC_NAME, this::sesacCourses),
                source(BOOSTCAMP_KEY, BOOSTCAMP_NAME, () -> parseBoostcamp(download(BOOSTCAMP_RSS, RSS_ACCEPT), dateToday())),
                source("devpost", DEVPOST_NAME, this::devpostHackathons),
                source("wevity", WEVITY_NAME, this::wevityContests),
                source("ctftime", CTFTIME_NAME, this::ctftimeEvents),
                source("dreamhack", DREAMHACK_NAME, () -> parseDreamhack(download(DREAMHACK_API, "application/json"))),
                source("k-ctf", "K-CTF", this::kCtfEvents),
                source("dev-event", DEV_EVENT_NAME, () -> devEventNotices(
                        download(DEV_EVENT_README, "text/plain, text/markdown, */*"), Instant.now(), this::html)));
    }

    private List<OpportunityNotice> ctftimeEvents() {
        Instant now = Instant.now();
        return parseCtftime(download(CTFTIME_API + "&start=" + now.minus(Duration.ofDays(7)).getEpochSecond()
                + "&finish=" + now.plus(Duration.ofDays(45)).getEpochSecond(), "application/json"), now);
    }

    private List<OpportunityNotice> devpostHackathons() {
        List<OpportunityNotice> items = new ArrayList<>();
        Instant now = Instant.now();
        LocalDate today = now.atZone(SEOUL).toLocalDate();
        for (int page = 1; page <= MAX_DEVPOST_PAGES; page++) {
            String response = download(DEVPOST_API + page, "application/json");
            // The API's dates are displayed in event-local time and may be a day behind Seoul.
            items.addAll(parseDevpost(response, today.minusDays(1)));
            if (!hasMoreDevpostPages(response, page) || items.size() >= MAX_ITEMS) break;
        }
        return devpostCurrent(unique(items), this::html, now, today);
    }

    // Devpost answers server-side detail requests with 403/429; after the first refusal keep the list dates.
    static List<OpportunityNotice> devpostCurrent(List<OpportunityNotice> items,
                                                  java.util.function.Function<String, Document> fetch,
                                                  Instant now, LocalDate today) {
        List<OpportunityNotice> current = new ArrayList<>();
        boolean refused = false;
        for (OpportunityNotice item : items) {
            OpportunityNotice details = item;
            if (!refused) {
                try {
                    details = devpostDetails(item, fetch.apply(item.sourceUrl()), now);
                } catch (IllegalStateException unavailable) {
                    String reason = String.valueOf(unavailable.getMessage());
                    refused = reason.startsWith("HTTP 403") || reason.startsWith("HTTP 429");
                }
            }
            if (details != null && endsOnOrAfter(new Dates(details.applicationStart(), details.applicationEnd()), today)) {
                current.add(details);
            }
        }
        return current;
    }

    static OpportunityNotice devpostDetails(OpportunityNotice notice, Document page, Instant now) {
        var details = OpportunityEventPage.parse(page, notice.sourceUrl(), now);
        Dates event = details.event();
        if (event == null || event.end() == null) return notice;
        if (event.end().compareTo(SEOUL_MINUTE.format(now)) < 0) return null;
        return notice(notice.sourceKey(), notice.externalId(), notice.sourceName(), notice.sourceUrl(), notice.category(),
                notice.title(), new Dates(null, event.end()), event, null);
    }

    private List<OpportunityNotice> wevityContests() {
        List<OpportunityNotice> items = new ArrayList<>();
        for (String category : WEVITY_CATEGORIES) {
            items.addAll(parseWevity(html(WEVITY_LIST + category), dateToday()));
        }
        return unique(items).stream().map(notice -> {
            try {
                return wevityDetails(notice, html(WEVITY_DETAIL_VIEW + notice.externalId()));
            } catch (IllegalStateException unavailable) {
                return notice;
            }
        }).toList();
    }

    static OpportunityNotice wevityDetails(OpportunityNotice notice, Document page) {
        Element range = page.selectFirst(".dday-area");
        if (range == null) return notice;
        Dates application = parseRange(range.ownText(), null);
        if (application.end() == null) return notice;
        return notice(notice.sourceKey(), notice.externalId(), notice.sourceName(), notice.sourceUrl(),
                notice.category(), notice.title(), application, null, null);
    }

    private static List<OpportunityNotice> unique(List<OpportunityNotice> items) {
        Set<String> seen = new HashSet<>();
        return items.stream().filter(item -> seen.add(item.externalId())).limit(MAX_ITEMS).toList();
    }

    /** Open CTFtime events: online ones, plus onsite ones held in Korea. Links are built from the numeric id. */
    static List<OpportunityNotice> parseCtftime(String response) {
        return parseCtftime(response, null);
    }

    static List<OpportunityNotice> parseCtftime(String response, Instant now) {
        try {
            JsonNode rows = JSON.readTree(response);
            if (rows == null || !rows.isArray()) {
                throw unavailable();
            }
            List<OpportunityNotice> items = new ArrayList<>();
            for (JsonNode row : rows) {
                long id = row.path("id").asLong();
                boolean onsite = row.path("onsite").asBoolean();
                boolean korea = row.path("location").asText().toLowerCase(Locale.ROOT).contains("korea");
                if (id < 1 || !"Open".equals(row.path("restrictions").asText()) || onsite && !korea) {
                    continue;
                }
                try {
                    OffsetDateTime start = OffsetDateTime.parse(row.path("start").asText());
                    OffsetDateTime end = OffsetDateTime.parse(row.path("finish").asText());
                    if (!end.isAfter(start) || now != null && !end.toInstant().isAfter(now)) continue;
                    // https://ctftime.org/faq/ describes CTFtime teams and scoring. Each organizer handles registration.
                    Dates event = new Dates(SEOUL_MINUTE.format(start), SEOUL_MINUTE.format(end));
                    add(items, notice("ctftime", Long.toString(id), CTFTIME_NAME, "https://ctftime.org/event/" + id + "/",
                            SECURITY, row.path("title").asText(), null, event, null,
                            onsite ? Region.DOMESTIC : null, onsite ? Mode.OFFLINE : null));
                } catch (DateTimeException malformedTime) {
                    // One malformed event should not hide the others.
                }
                if (items.size() == MAX_ITEMS) {
                    break;
                }
            }
            return items;
        } catch (IOException invalidResponse) {
            throw unavailable();
        }
    }

    /** Dreamhack CTFs that are open to everyone and not over yet. */
    static List<OpportunityNotice> parseDreamhack(String response) {
        try {
            JsonNode rows = JSON.readTree(response).path("results");
            if (!rows.isArray()) {
                throw unavailable();
            }
            List<OpportunityNotice> items = new ArrayList<>();
            for (JsonNode row : rows) {
                long id = row.path("id").asLong();
                if (id < 1 || row.path("is_restricted").asBoolean(true) || row.path("is_ended").asBoolean(true)) {
                    continue;
                }
                try {
                    Dates event = new Dates(seoulMinute(row.path("starts_at").asText()), seoulMinute(row.path("ends_at").asText()));
                    add(items, notice("dreamhack", Long.toString(id), DREAMHACK_NAME, "https://dreamhack.io/ctf/" + id,
                            SECURITY, row.path("title").asText(), null, event, null));
                } catch (DateTimeException malformedTime) {
                    // One malformed event should not hide the others.
                }
                if (items.size() == MAX_ITEMS) {
                    break;
                }
            }
            return items;
        } catch (IOException invalidResponse) {
            throw unavailable();
        }
    }

    private static String seoulMinute(String offsetDateTime) {
        return SEOUL_MINUTE.format(OffsetDateTime.parse(offsetDateTime));
    }

    private List<OpportunityNotice> kCtfEvents() {
        LocalDate today = dateToday();
        List<OpportunityNotice> items = new ArrayList<>();
        for (String id : kCtfIds(html(K_CTF_HOME))) {
            add(items, parseKCtf(html(K_CTF_HOME + "contests/" + id), id, today));
        }
        return items;
    }

    static List<String> kCtfIds(Document home) {
        if (home.getElementById("view-toggle") == null) throw unavailable();
        return home.select("#contestWrapper-registering [onclick], #contestWrapper-ongoing [onclick], #contestWrapper-upcoming [onclick]")
                .stream().map(card -> K_CTF_CARD.matcher(card.attr("onclick"))).filter(Matcher::matches)
                .map(match -> match.group(1)).distinct().limit(12).toList();
    }

    static OpportunityNotice parseKCtf(Document page, String id, LocalDate today) {
        Dates application = null;
        Dates event = null;
        Element heading = page.selectFirst("h2:matchesOwn(^일정$)");
        if (heading == null) return null;
        for (Element label : heading.parent().select("h3 + p")) {
            String type = label.previousElementSibling().text();
            Dates dates = parseRange(label.text(), null);
            if (dates.start() == null || dates.end() == null) continue;
            if (type.equals("신청 기간")) application = dates;
            else if (type.matches("(?:예선 |본선 )?대회(?: 기간| 일정)?")
                    && !LocalDate.parse(dates.end().substring(0, 10)).isBefore(today)
                    && (event == null || dates.start().compareTo(event.start()) < 0)) event = dates;
        }
        if (event == null) return null;
        String format = text(page.selectFirst("span:matchesOwn(^대회 유형:$) + p"));
        Mode mode = switch (format) {
            case "온/오프라인" -> Mode.HYBRID;
            case "온라인" -> Mode.ONLINE;
            case "오프라인" -> Mode.OFFLINE;
            default -> null;
        };
        return notice("k-ctf", id, "K-CTF", K_CTF_HOME + "contests/" + id, SECURITY,
                text(page.selectFirst("h1")), application, event, null, Region.DOMESTIC, mode);
    }

    private static String contestCategory(String title) {
        if (SECURITY_TITLE.matcher(title).find()) return SECURITY;
        return HACKATHON_TITLE.matcher(title).find() ? HACKATHON : CONTEST;
    }

    static List<OpportunityNotice> devEventNotices(String markdown, Instant now, Function<String, Document> detail) {
        LocalDate today = now.atZone(SEOUL).toLocalDate();
        return parseDevEvent(markdown, today.minusDays(7)).stream().map(notice -> {
            if (!OpportunityEventPage.supports(notice.sourceUrl())) return notice;
            try {
                var details = OpportunityEventPage.parse(detail.apply(notice.sourceUrl()), notice.sourceUrl(), now);
                Dates event = details.event() == null ? new Dates(notice.eventStart(), notice.eventEnd()) : details.event();
                Dates application = details.application() == null
                        ? new Dates(notice.applicationStart(), notice.applicationEnd()) : details.application();
                // A curated deadline that overlaps a verified event does not establish continued registration.
                if (details.event() != null && details.application() == null && event.start() != null
                        && application.end() != null && application.end().compareTo(event.start()) > 0) {
                    application = new Dates(null, null);
                }
                return notice(notice.sourceKey(), notice.externalId(), notice.sourceName(), notice.sourceUrl(),
                        notice.category(), notice.title(), application, event, null, notice.region(), notice.mode());
            } catch (IllegalStateException unavailable) {
                return notice;
            }
        }).filter(notice -> endsOnOrAfter(new Dates(notice.applicationStart(), notice.applicationEnd()), today)
                || endsOnOrAfter(new Dates(notice.eventStart(), notice.eventEnd()), today)).toList();
    }

    /** Developer events in the dated README sections, before the archive. */
    static List<OpportunityNotice> parseDevEvent(String markdown, LocalDate today) {
        List<OpportunityNotice> items = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        boolean sawMonth = false;
        for (String section : markdown.split("(?m)^(?=## )")) {
            if (section.startsWith("## 지난 행사 기록")) {
                break;
            }
            Matcher month = DEV_EVENT_MONTH.matcher(section);
            if (!month.find()) {
                continue;
            }
            sawMonth = true;
            int year = 2000 + Integer.parseInt(month.group(1));
            int headingMonth = Integer.parseInt(month.group(2));
            for (String block : section.split("(?m)^- (?=__\\[)")) {
                if (block.length() > MAX_DEV_EVENT_BLOCK) {
                    continue;
                }
                Matcher entry = DEV_EVENT_ENTRY.matcher(block);
                Matcher tags = DEV_EVENT_TAGS.matcher(block);
                Matcher when = DEV_EVENT_DATE.matcher(block);
                if (!entry.find() || !tags.find()) {
                    continue;
                }
                String title = entry.group(1);
                String link = entry.group(2);
                String tagText = tags.group(1);
                String category = tagText.contains("`대회`") ? contestCategory(title)
                        : tagText.contains("`세미나`") ? CONFERENCE
                        : tagText.contains("`교육`") ? TRAINING
                        : tagText.contains("`모임`") && (DEVELOPER_TITLE.matcher(title).find()
                                || tagText.matches(".*`(?:AI|클라우드|기술일반|웹|앱|보안|데이터)`.*")) ? CONFERENCE : null;
                Dates application = null;
                Dates event = null;
                while (when.find()) {
                    String field = when.group(1);
                    Dates period = devEventPeriod(when.group(2), year, headingMonth);
                    if (period == null) continue;
                    if (field.startsWith("접수") || field.startsWith("신청")) application = period;
                    else event = period;
                }
                String id = sha256Prefix(link);
                if (category == null || !(endsOnOrAfter(application, today) || endsOnOrAfter(event, today))
                        || isSesac(link) || !seen.add(id)) {
                    continue;
                }
                boolean online = tagText.contains("온라인");
                boolean offline = tagText.contains("오프라인");
                Mode mode = online && offline ? Mode.HYBRID : online ? Mode.ONLINE : offline ? Mode.OFFLINE : null;
                add(items, notice("dev-event", id, DEV_EVENT_NAME, link, category, title, application, event, null, null, mode));
                if (items.size() == MAX_ITEMS) {
                    return items;
                }
            }
        }
        if (!sawMonth) {
            throw unavailable();
        }
        return items;
    }

    private static boolean endsOnOrAfter(Dates period, LocalDate today) {
        if (period == null) return false;
        String last = period.end() == null ? period.start() : period.end();
        return last != null && !LocalDate.parse(last.substring(0, 10)).isBefore(today);
    }

    /** "10. 30(금) ~ 11. 27(금) 18:00"; the heading year belongs to the end, an earlier-year start has a larger month. */
    private static Dates devEventPeriod(String text, int year, int headingMonth) {
        String[] sides = text.split("[~∼～–—]|\\s+-\\s+", -1);
        Matcher from = DEV_EVENT_DAY.matcher(sides[0]);
        Matcher to = DEV_EVENT_DAY.matcher(sides.length > 1 ? sides[1] : sides[0]);
        if (sides.length > 2 || !from.find() || !to.find()) {
            return null;
        }
        try {
            int endMonth = Integer.parseInt(to.group(2));
            int startMonth = Integer.parseInt(from.group(2));
            int endYear = to.group(1) != null ? Integer.parseInt(to.group(1))
                    : endMonth - headingMonth > 6 ? year - 1 : headingMonth - endMonth > 6 ? year + 1 : year;
            String start = devEventDay(from, startMonth > endMonth ? endYear - 1 : endYear);
            String end = devEventDay(to, endYear);
            return start.compareTo(end) > 0 ? null : new Dates(start, end);
        } catch (DateTimeException invalidDate) {
            return null;
        }
    }

    private static String devEventDay(Matcher day, int year) {
        int statedYear = day.group(1) == null ? year : Integer.parseInt(day.group(1));
        LocalDate date = LocalDate.of(statedYear, Integer.parseInt(day.group(2)), Integer.parseInt(day.group(3)));
        return day.group(4) == null ? date.toString()
                : date.atTime(LocalTime.of(Integer.parseInt(day.group(4)), Integer.parseInt(day.group(5)))).toString();
    }

    /** True for sesac.seoul.kr and its subdomains, and for links that cannot be parsed at all. */
    private static boolean isSesac(String link) {
        try {
            String host = URI.create(link).getHost();
            return host == null || host.equals("sesac.seoul.kr") || host.endsWith(".sesac.seoul.kr");
        } catch (IllegalArgumentException invalidLink) {
            return true;
        }
    }

    private static String sha256Prefix(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)))
                    .substring(0, 32);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Open online Devpost hackathons. The link must stay on a devpost.com subdomain. */
    static List<OpportunityNotice> parseDevpost(String response, LocalDate today) {
        try {
            JsonNode rows = JSON.readTree(response).path("hackathons");
            if (!rows.isArray()) {
                throw unavailable();
            }
            List<OpportunityNotice> items = new ArrayList<>();
            for (JsonNode row : rows) {
                long id = row.path("id").asLong();
                Matcher link = DEVPOST_LINK.matcher(row.path("url").asText());
                if (id < 1 || !"open".equals(row.path("open_state").asText()) || row.path("invite_only").asBoolean(true)
                        || !"online".equalsIgnoreCase(row.path("displayed_location").path("location").asText())
                        || !link.matches()) {
                    continue;
                }
                Dates period = devpostPeriod(row.path("submission_period_dates").asText());
                if (period == null || LocalDate.parse(period.end()).isBefore(today)) {
                    continue;
                }
                // https://help.devpost.com/article/162-dates: registration is allowed during submissions
                // and can open before them. The submission deadline blocks new registrations.
                add(items, notice("devpost", Long.toString(id), DEVPOST_NAME, "https://" + link.group(1) + ".devpost.com/",
                        HACKATHON, row.path("title").asText(), new Dates(null, period.end()), period, null));
            }
            return items;
        } catch (IOException invalidResponse) {
            throw unavailable();
        }
    }

    static boolean hasMoreDevpostPages(String response, int page) {
        try {
            JsonNode body = JSON.readTree(response);
            JsonNode meta = body.path("meta");
            int perPage = meta.path("per_page").asInt();
            int total = meta.path("total_count").asInt(-1);
            return perPage > 0 && total >= 0 ? (long) page * perPage < total : !body.path("hackathons").isEmpty();
        } catch (IOException malformed) {
            throw unavailable();
        }
    }

    /** "Oct 30 - Dec 04, 2026", "Nov 11 - 30, 2026", "Nov 11, 2026 - Jan 11, 2027". */
    static Dates devpostPeriod(String text) {
        Matcher m = DEVPOST_PERIOD.matcher(text);
        if (!m.matches()) {
            return null;
        }
        try {
            int startMonth = MONTH.parse(m.group(1)).get(ChronoField.MONTH_OF_YEAR);
            int endMonth = m.group(4) == null ? startMonth : MONTH.parse(m.group(4)).get(ChronoField.MONTH_OF_YEAR);
            int endYear = Integer.parseInt(m.group(6));
            int startYear = m.group(3) != null ? Integer.parseInt(m.group(3)) : startMonth > endMonth ? endYear - 1 : endYear;
            LocalDate start = LocalDate.of(startYear, startMonth, Integer.parseInt(m.group(2)));
            LocalDate end = LocalDate.of(endYear, endMonth, Integer.parseInt(m.group(5)));
            return start.isAfter(end) ? null : new Dates(start.toString(), end.toString());
        } catch (DateTimeException invalidDate) {
            return null;
        }
    }

    /**
     * Developer contests from the wevity IT and software listings. The list only shows a D-day, so an open
     * listing gets a deadline of today + D and an upcoming one gets no dates for the reviewer to fill in.
     */
    static List<OpportunityNotice> parseWevity(Document page, LocalDate today) {
        if (page.selectFirst("ul.list") == null) {
            throw unavailable();
        }
        List<OpportunityNotice> items = new ArrayList<>();
        for (Element row : page.select("ul.list > li")) {
            Element link = row.selectFirst(".tit > a[href]");
            if (link == null) {
                continue;
            }
            Matcher id = WEVITY_ID.matcher(link.attr("href"));
            String title = titleWithout(link, ".stat");
            String state = text(row.selectFirst(".day .dday"));
            String category = contestCategory(title);
            // A hackathon title wins over the exclusions ("영상처리 AI 해커톤", "창업 해커톤").
            if (!id.matches() || !(HACKATHON.equals(category) || SECURITY.equals(category)
                    || DEVELOPER_TITLE.matcher(title).find() && !NON_DEVELOPER_TITLE.matcher(title).find())) {
                continue;
            }
            Dates application = null;
            if (state.equals("접수중") || state.equals("마감임박")) {
                Matcher left = D_DAY.matcher(text(row.selectFirst(".day")));
                if (!left.find()) {
                    continue;
                }
                int days = left.group(1) == null ? 0 : Integer.parseInt(left.group(1));
                application = new Dates(null, today.plusDays(days).toString());
            } else if (!state.equals("접수예정")) {
                continue;
            }
            add(items, notice("wevity", id.group(1), WEVITY_NAME, WEVITY_DETAIL + id.group(1), category, title,
                    application, null, null));
            if (items.size() == MAX_ITEMS) {
                break;
            }
        }
        return items;
    }

    static List<OpportunityNotice> parseCodeforces(String response, Instant now) {
        try {
            JsonNode envelope = JSON.readTree(response);
            if (envelope == null || !"OK".equals(envelope.path("status").asText()) || !envelope.path("result").isArray()) {
                throw unavailable();
            }
            List<OpportunityNotice> items = new ArrayList<>();
            for (JsonNode row : envelope.path("result")) {
                long id = row.path("id").asLong();
                long duration = row.path("durationSeconds").asLong();
                long epoch = row.path("startTimeSeconds").asLong();
                String phase = row.path("phase").asText();
                if (!(phase.equals("BEFORE") || phase.equals("CODING"))
                        || id < 1 || epoch < 1 || duration < 1 || duration > 2_592_000) {
                    continue;
                }
                Instant starts = Instant.ofEpochSecond(epoch);
                if (!starts.plusSeconds(duration).isAfter(now) || starts.isAfter(now.plus(Duration.ofDays(366)))) {
                    continue;
                }
                // https://codeforces.com/api/contest.list?gym=false reports phases, not a registration deadline.
                add(items, notice("codeforces", Long.toString(id), CF_NAME, "https://codeforces.com/contest/" + id, CONTEST,
                        row.path("name").asText(), null,
                        new Dates(SEOUL_MINUTE.format(starts), SEOUL_MINUTE.format(starts.plusSeconds(duration))), null));
                if (items.size() == MAX_ITEMS) {
                    break;
                }
            }
            return items;
        } catch (IOException | DateTimeException invalidResponse) {
            throw unavailable();
        }
    }

    static List<OpportunityNotice> parseAtCoder(Document page, Instant now) {
        String tables = "#contest-table-action, #contest-table-upcoming, #contest-table-daily";
        if (page.selectFirst(tables) == null) {
            throw unavailable();
        }
        List<OpportunityNotice> items = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (Element row : page.select(tables).select("tbody tr")) {
            var cells = row.select("> td");
            if (cells.size() < 3 || row.selectFirst("time") == null) {
                continue;
            }
            Element link = cells.get(1).selectFirst("a[href]");
            if (link == null) {
                continue;
            }
            Matcher path = ATCODER_PATH.matcher(link.attr("href"));
            Matcher length = SESSION_LENGTH.matcher(cells.get(2).text());
            if (!path.matches()) {
                continue;
            }
            try {
                Instant starts = OffsetDateTime.parse(row.selectFirst("time").text(), ATCODER_TIME).toInstant();
                if (starts.isAfter(now.plus(Duration.ofDays(366))) || seen.contains(path.group(1))) {
                    continue;
                }
                String end = null;
                if (length.matches()) {
                    Duration duration = Duration.ofHours(Long.parseLong(length.group(1))).plusMinutes(Long.parseLong(length.group(2)));
                    Instant ends = starts.plus(duration);
                    if (!ends.isAfter(now)) continue;
                    end = SEOUL_MINUTE.format(ends);
                } else if (starts.isBefore(now)) {
                    continue;
                }
                seen.add(path.group(1));
                // https://info.atcoder.jp/overview/contest/algorithm: late registration varies by contest.
                add(items, notice("atcoder", path.group(1), ATCODER_NAME, "https://atcoder.jp" + path.group(0), CONTEST, link.text(),
                        null, new Dates(SEOUL_MINUTE.format(starts), end), null));
            } catch (DateTimeException malformedTime) {
                // An individual malformed calendar row should not prevent other rows from updating.
            }
            if (items.size() == MAX_ITEMS) {
                break;
            }
        }
        return items;
    }

    static List<OpportunityNotice> parseIcpc(String response, LocalDate today) {
        Document feed = Jsoup.parse(response, ICPC_RSS, Parser.xmlParser());
        if (feed.selectFirst("rss > channel") == null) {
            throw unavailable();
        }
        List<OpportunityNotice> items = new ArrayList<>();
        for (Element row : feed.select("channel > item")) {
            String title = text(row.selectFirst("title"));
            Matcher url = ICPC_LINK.matcher(text(row.selectFirst("link")));
            if (!url.matches() || RESULTS.matcher(title).find() || !EVENT_NOTICE.matcher(title).find()) {
                continue;
            }
            LocalDate publication = rssPublicationDate(row);
            if (publication == null || publication.isBefore(today.minusDays(120))) {
                continue;
            }
            Element body = row.selectFirst("content|encoded");
            if (body == null) {
                body = row.selectFirst("description");
            }
            List<String> schedule = body == null ? List.of() : lines(Jsoup.parseBodyFragment(body.wholeText()).body());
            add(items, fromText("icpc-korea", url.group(1), ICPC_NAME,
                    "https://icpckorea.org/archives/" + url.group(1) + "/", CONTEST, title, schedule, publication.getYear()));
            if (items.size() == MAX_ITEMS) {
                break;
            }
        }
        return items;
    }

    static List<OpportunityNotice> parseBoostcamp(String response, LocalDate today) {
        Document feed = Jsoup.parse(response, BOOSTCAMP_RSS, Parser.xmlParser());
        if (feed.selectFirst("rss > channel") == null) {
            throw unavailable();
        }
        List<OpportunityNotice> items = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (Element row : feed.select("channel > item")) {
            String title = cleanTitle(text(row.selectFirst("title")));
            Matcher post = BOOSTCAMP_POST.matcher(text(row.selectFirst("link")));
            LocalDate publication = rssPublicationDate(row);
            if (title == null || !post.matches() || publication == null
                    || publication.isBefore(today.minusDays(120)) || publication.isAfter(today)
                    || !(title.contains("부스트캠프") || COHORT.matcher(title).find())
                    || !BOOSTCAMP_RECRUITMENT.matcher(title).find() || BOOSTCAMP_OTHER.matcher(title).find()
                    || RESULTS.matcher(title).find() || !seen.add(post.group(1))) {
                continue;
            }
            Element description = row.selectFirst("description");
            List<String> schedule = description == null ? List.of()
                    : lines(Jsoup.parseBodyFragment(description.wholeText()).body());
            // A newly posted notice can be reviewed even when the application schedule is not announced yet.
            add(items, fromText(BOOSTCAMP_KEY, post.group(1), BOOSTCAMP_NAME, BOOSTCAMP_BLOG + post.group(1),
                    TRAINING, title, schedule, publication.getYear()));
            if (items.size() == MAX_ITEMS) {
                break;
            }
        }
        return items;
    }

    private static LocalDate rssPublicationDate(Element row) {
        try {
            return OffsetDateTime.parse(text(row.selectFirst("pubDate")), DateTimeFormatter.RFC_1123_DATE_TIME)
                    .atZoneSameInstant(SEOUL).toLocalDate();
        } catch (DateTimeException invalidDate) {
            return null;
        }
    }

    private List<OpportunityNotice> kwHackathons() {
        Document listing = html(KW_LIST);
        if (listing.selectFirst(".board-list-box") == null) {
            throw unavailable();
        }
        List<OpportunityNotice> items = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        int fetched = 0;
        for (Element link : listing.select(".board-list-box .board-text > a[href]")) {
            Matcher id = DUID.matcher(link.attr("href"));
            String title = cleanTitle(titleWithout(link, ".category"));
            if (!id.find() || title == null || !title.contains("해커톤")
                    || RESULTS.matcher(title).find() || !(EVENT_NOTICE.matcher(title).find() || title.contains("진행 안내"))
                    || !seen.add(id.group(1))) {
                continue;
            }
            LocalDate publication = firstDate(text(link.parent().selectFirst(".info")));
            if (publication == null || publication.isBefore(dateToday().minusDays(120))) {
                continue;
            }
            String url = KW_DETAIL + id.group(1);
            Element body = html(url).selectFirst(".board-view-box li.contents");
            if (body != null) {
                add(items, fromText("kw-hackathon", id.group(1), KW_NAME, url, HACKATHON, title, lines(body), publication.getYear()));
            }
            if (++fetched == MAX_DETAIL_REQUESTS) {
                break;
            }
        }
        return items;
    }

    private List<OpportunityNotice> ssafyRecruiting() {
        Document listing = html(SSAFY_LIST);
        if (listing.selectFirst("li .td.td1 a[href]") == null) {
            throw unavailable();
        }
        List<OpportunityNotice> items = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        int fetched = 0;
        for (Element link : listing.select("li .td.td1 a[href]")) {
            Matcher id = SSAFY_ID.matcher(link.attr("href"));
            String title = titleWithout(link, ".ico_noti");
            if (!id.matches() || !COHORT.matcher(title).find() || !title.contains("모집")
                    || title.contains("설명회") || RESULTS.matcher(title).find() || !seen.add(id.group(1))) {
                continue;
            }
            LocalDate publication = firstDate(text(link.parent().parent().selectFirst(".td2")));
            if (publication == null || publication.isBefore(dateToday().minusDays(180))) {
                continue;
            }
            String url = SSAFY_DETAIL + id.group(1);
            Element body = html(url).selectFirst(".board_view .content");
            if (body != null) {
                add(items, fromText("ssafy", id.group(1), SSAFY_NAME, url, TRAINING, title, lines(body), publication.getYear()));
            }
            if (++fetched == MAX_DETAIL_REQUESTS) {
                break;
            }
        }
        return items;
    }

    static List<OpportunityNotice> parseSoma(Document page) {
        String title = text(page.selectFirst("h3.tit-page"));
        Matcher cohort = COHORT.matcher(title);
        if (!cohort.find() || !title.contains("연수생") || !title.contains("모집")) {
            throw unavailable();
        }
        Matcher year = YEAR.matcher(title);
        Integer reference = year.find() ? Integer.valueOf(year.group(1)) : null;
        List<OpportunityNotice> items = new ArrayList<>();
        for (Element heading : page.select(".group_com_w .group .f-col > b")) {
            if (!heading.text().replace(" ", "").equals("접수기간")) {
                continue;
            }
            for (Element row : heading.parent().select("li")) {
                String range = row.text();
                String center = range.contains("서울센터") ? "서울센터" : range.contains("부산센터") ? "부산센터" : null;
                int separator = range.indexOf(':');
                if (center == null || separator == -1) {
                    continue;
                }
                String id = cohort.group(1) + (center.equals("서울센터") ? "-seoul" : "-busan");
                add(items, fromText("sw-maestro", id, SOMA_NAME, SOMA_PAGE, TRAINING,
                        title + " · " + center, List.of("접수기간: " + range.substring(separator + 1)), reference));
            }
        }
        if (items.isEmpty()) {
            // Keep a plain review item so a format change cannot invent, overwrite, or publish dates.
            add(items, fromText("sw-maestro", cohort.group(1) + "-general", SOMA_NAME, SOMA_PAGE, TRAINING,
                    title, lines(page.selectFirst(".group_com_w")), reference));
        }
        return items;
    }

    private List<OpportunityNotice> sesacCourses() {
        List<OpportunityNotice> items = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (int page = 1; page <= MAX_SESAC_PAGES; page++) {
            Document listing = html(SESAC_LIST + page);
            if (listing.selectFirst(".list-wrap") == null) {
                throw unavailable();
            }
            for (OpportunityNotice notice : parseSesac(listing)) {
                if (seen.add(notice.externalId())) {
                    items.add(notice);
                }
            }
            if (listing.select("a.course-card-tracking").size() < 12 || items.size() >= MAX_ITEMS) {
                break;
            }
        }
        return items.stream().limit(MAX_ITEMS).toList();
    }

    static List<OpportunityNotice> parseSesac(Document page) {
        List<OpportunityNotice> items = new ArrayList<>();
        for (Element card : page.select("a.course-card-tracking[href]")) {
            Matcher id = SESAC_ID.matcher(card.attr("href"));
            String title = text(card.selectFirst(".tit"));
            if (!id.find() || !"모집중".equals(text(card.selectFirst(".clr01")))
                    || !TECHNICAL_COURSE.matcher(text(card.selectFirst(".clr03")) + " " + title).find()) {
                continue;
            }
            List<String> dates = card.select(".data-area dd").stream().map(Element::text)
                    .filter(value -> firstDate(value) != null).limit(1).map(line -> "모집기간: " + line).toList();
            add(items, fromText("sesac", id.group(1), SESAC_NAME, SESAC_DETAIL + id.group(1), TRAINING, title, dates, null));
        }
        return items;
    }

    private static OpportunityNotice fromText(String source, String id, String name, String url, String category,
                                              String title, List<String> text, Integer referenceYear) {
        Dates application = applicationDates(text, referenceYear);
        Dates event = eventDates(text, referenceYear);
        String snippet = application.end() == null ? applicationSnippet(text, referenceYear) : null;
        return notice(source, id, name, url, category, title, application, event, snippet);
    }

    private static OpportunityNotice notice(String source, String id, String name, String url, String category,
                                            String rawTitle, Dates application, Dates event, String snippet) {
        return notice(source, id, name, url, category, rawTitle, application, event, snippet, null, null);
    }

    private static OpportunityNotice notice(String source, String id, String name, String url, String category,
                                            String rawTitle, Dates application, Dates event, String snippet,
                                            Region region, Mode mode) {
        String title = cleanTitle(rawTitle);
        if (title == null) {
            return null;
        }
        return new OpportunityNotice(source, id, name, url, category, title,
                application == null ? null : application.start(), application == null ? null : application.end(),
                event == null ? null : event.start(), event == null ? null : event.end(), snippet, region, mode);
    }

    private static void add(List<OpportunityNotice> items, OpportunityNotice candidate) {
        if (candidate != null) {
            items.add(candidate);
        }
    }

    private static String cleanTitle(String text) {
        String title = text.replaceAll("[\\p{Cc}\\p{Cf}]", " ").replaceAll("\\s+", " ").strip();
        if (title.isEmpty() || title.length() > 250 || looksLikeContact(title) || title.contains("://")) {
            return null;
        }
        return title;
    }

    private static String titleWithout(Element element, String selector) {
        Element clone = element.clone();
        clone.select(selector).remove();
        return clone.text();
    }

    private static String text(Element element) {
        return element == null ? "" : element.text();
    }

    private static LocalDate firstDate(String text) {
        Matcher date = DATE.matcher(text);
        if (!date.find()) {
            return null;
        }
        try {
            return LocalDate.of(Integer.parseInt(date.group(1)), Integer.parseInt(date.group(2)), Integer.parseInt(date.group(3)));
        } catch (DateTimeException invalidDate) {
            return null;
        }
    }

    private static LocalDate dateToday() {
        return LocalDate.now(SEOUL);
    }

    private Document html(String url) {
        return Jsoup.parse(download(url, "text/html, application/xhtml+xml"));
    }

    private String download(String url, String accept) {
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(9))
                .header("User-Agent", "COMs-Website/1.0 (+https://coms.kw.ac.kr)")
                .header("Accept", accept)
                .GET().build();
        CompletableFuture<HttpResponse<byte[]>> exchange = null;
        try {
            exchange = sendPaced(request);
            HttpResponse<byte[]> response = exchange.get(10, TimeUnit.SECONDS);
            if (response.statusCode() != 200) {
                throw new IllegalStateException("HTTP " + response.statusCode() + " from " + request.uri().getHost());
            }
            return new String(response.body(), StandardCharsets.UTF_8);
        } catch (InterruptedException interrupted) {
            if (exchange != null) exchange.cancel(true);
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (ExecutionException | TimeoutException unavailable) {
            if (exchange != null) exchange.cancel(true);
            Throwable cause = unavailable.getCause();
            String reason = cause == null ? unavailable.getClass().getSimpleName() : cause.getClass().getSimpleName();
            throw new IllegalStateException(reason + " from " + request.uri().getHost());
        }
    }

    private synchronized CompletableFuture<HttpResponse<byte[]>> sendPaced(HttpRequest request)
            throws InterruptedException {
        long remaining = TimeUnit.SECONDS.toNanos(1) - (System.nanoTime() - lastRequestNanos);
        if (remaining > 0) TimeUnit.NANOSECONDS.sleep(remaining);
        lastRequestNanos = System.nanoTime();
        return http.sendAsync(request, info -> new LimitedBody());
    }

    private static IllegalStateException unavailable() {
        return new IllegalStateException("공식 출처를 읽지 못했습니다.");
    }

    private static final class LimitedBody implements HttpResponse.BodySubscriber<byte[]> {
        private final CompletableFuture<byte[]> result = new CompletableFuture<>();
        private final ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        private Flow.Subscription subscription;

        @Override
        public CompletionStage<byte[]> getBody() {
            return result;
        }

        @Override
        public void onSubscribe(Flow.Subscription subscription) {
            this.subscription = subscription;
            subscription.request(1);
        }

        @Override
        public void onNext(List<ByteBuffer> buffers) {
            for (ByteBuffer buffer : buffers) {
                if (buffer.remaining() > MAX_RESPONSE_BYTES - bytes.size()) {
                    subscription.cancel();
                    result.completeExceptionally(unavailable());
                    return;
                }
                byte[] chunk = new byte[buffer.remaining()];
                buffer.get(chunk);
                bytes.writeBytes(chunk);
            }
            subscription.request(1);
        }

        @Override
        public void onError(Throwable error) {
            result.completeExceptionally(unavailable());
        }

        @Override
        public void onComplete() {
            result.complete(bytes.toByteArray());
        }
    }
}
