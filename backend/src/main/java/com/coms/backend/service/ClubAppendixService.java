package com.coms.backend.service;

import com.coms.backend.dto.ClubOfficerDto.OfficerView;
import com.coms.backend.dto.ClubOfficerDto.TermView;
import com.coms.backend.dto.EligibleMemberResponse;
import org.apache.poi.xwpf.usermodel.BreakType;
import org.apache.poi.xwpf.usermodel.ParagraphAlignment;
import org.apache.poi.xwpf.usermodel.TableRowAlign;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFParagraph;
import org.apache.poi.xwpf.usermodel.XWPFRun;
import org.apache.poi.xwpf.usermodel.XWPFTable;
import org.apache.poi.xwpf.usermodel.XWPFTableCell;
import org.apache.poi.xwpf.usermodel.XWPFTableRow;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTPageMar;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTPageSz;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTSectPr;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTTblGrid;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/** 회지 부록 문서: 회칙, 역대 회장단, 주소록을 지난 회지의 부록과 같은 순서·모양의 docx 로 만든다. */
@Service
public class ClubAppendixService {
    public record Document(byte[] bytes, int members, int terms) {}

    private static final String FONT = "맑은 고딕";
    private static final String CLUB = "광운대학교 컴퓨터 연구회";
    private static final Pattern CHAPTER = Pattern.compile("^제\\s*\\d+\\s*장.*");
    private static final Pattern ARTICLE = Pattern.compile("^제\\s*\\d+\\s*조.*");
    private static final Pattern NUMBER = Pattern.compile("\\d{1,4}");
    private static final Pattern TERM = Pattern.compile("\\d+대");
    private static final Pattern PLAIN_PHONE = Pattern.compile("[\\d\\s-]+");
    private static final Pattern MOBILE = Pattern.compile("01\\d{9}");
    private static final int[] OFFICER_WIDTHS = {1803, 1803, 1803, 1803, 1804};
    private static final int[] MEMBER_WIDTHS = {1422, 642, 4533, 2423};

    private final EligibleMemberService roster;
    private final ClubOfficerService officers;
    private final SiteSettingsService settings;

    public ClubAppendixService(EligibleMemberService roster, ClubOfficerService officers, SiteSettingsService settings) {
        this.roster = roster;
        this.officers = officers;
        this.settings = settings;
    }

    public Document build() {
        List<EligibleMemberResponse> members = directory(roster.listRoster());
        List<TermView> terms = new ArrayList<>(officers.list());
        Collections.reverse(terms); // 화면은 최신순, 부록은 초대부터
        return new Document(render(settings.clubBylaws(), terms, members), members.size(), terms.size());
    }

    /**
     * 기수 오름차순, 같은 기수는 이름순. 회장단 기록에서 이름만 옮겨 와 기수가 추정인 행은 연락처가 하나도 없으면
     * 주소록에 싣지 않는다(회장단 표에는 나온다).
     */
    static List<EligibleMemberResponse> directory(List<EligibleMemberResponse> rows) {
        return rows.stream()
                .filter(row -> !(text(row.officerHistory()).contains("(기수 추정)")
                        && text(row.phone()).isEmpty() && text(row.email()).isEmpty()))
                .sorted(Comparator.comparingInt((EligibleMemberResponse row) -> generation(row.generation()))
                        .thenComparing(row -> text(row.name())))
                .toList();
    }

    /** 숫자·공백·하이픈만으로 된 11자리 휴대전화는 010-XXXX-XXXX 로, 그 밖에는 적힌 그대로. */
    static String phone(String value) {
        String raw = text(value);
        String digits = raw.replaceAll("\\D", "");
        return PLAIN_PHONE.matcher(raw).matches() && MOBILE.matcher(digits).matches()
                ? digits.substring(0, 3) + "-" + digits.substring(3, 7) + "-" + digits.substring(7) : raw;
    }

    static int generation(String value) {
        Matcher number = NUMBER.matcher(text(value));
        return number.find() ? Integer.parseInt(number.group()) : Integer.MAX_VALUE; // 기수가 없으면 맨 뒤
    }

    private static byte[] render(String bylaws, List<TermView> terms, List<EligibleMemberResponse> members) {
        try (XWPFDocument doc = new XWPFDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            page(doc);
            boolean first = true;
            if (!bylaws.isBlank()) {
                title(doc, "COM’s 회칙", false);
                bylaws.lines().forEach(line -> bylaw(doc, line.strip()));
                first = false;
            }
            title(doc, "COM’s 역대 회장단", !first);
            List<String[]> officerRows = new ArrayList<>();
            officerRows.add(new String[]{"", "", "년도", "회 장", "부 회 장"});
            terms.forEach(term -> officerRows.add(officerRow(term)));
            table(doc, OFFICER_WIDTHS, officerRows);
            title(doc, "COM’s 주소록", true);
            table(doc, MEMBER_WIDTHS, members.stream().map(row -> {
                int generation = generation(row.generation());
                return new String[]{text(row.name()), generation == Integer.MAX_VALUE ? "" : String.valueOf(generation),
                        text(row.email()), phone(row.phone())};
            }).toList());
            doc.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static String[] officerRow(TermView term) {
        String label = text(term.label());
        boolean numbered = TERM.matcher(label).matches();
        // "초대" 와 "3대" 는 첫 칸에 대수를 쓰고, "장학회" 처럼 대수가 없는 조직은 둘째 칸에 조직 이름을 쓴다.
        return new String[]{
                numbered || label.equals("초대") ? label : "",
                numbered ? "회장단 취임" : label.equals("초대") ? "회장단 발족" : label + " 발족",
                String.valueOf(term.year()), names(term, "PRESIDENT"), names(term, "VICE_PRESIDENT")};
    }

    private static String names(TermView term, String role) {
        return term.officers().stream().filter(officer -> officer.role().equals(role)).map(OfficerView::name)
                .collect(Collectors.joining(", "));
    }

    private static void page(XWPFDocument doc) {
        CTSectPr section = doc.getDocument().getBody().addNewSectPr();
        CTPageSz size = section.addNewPgSz(); // A4
        size.setW(BigInteger.valueOf(11906));
        size.setH(BigInteger.valueOf(16838));
        CTPageMar margin = section.addNewPgMar();
        margin.setTop(BigInteger.valueOf(1701));
        margin.setRight(BigInteger.valueOf(1440));
        margin.setBottom(BigInteger.valueOf(1440));
        margin.setLeft(BigInteger.valueOf(1440));
        margin.setHeader(BigInteger.valueOf(851));
        margin.setFooter(BigInteger.valueOf(992));
        margin.setGutter(BigInteger.ZERO);
    }

    private static void title(XWPFDocument doc, String name, boolean newPage) {
        for (String line : new String[]{CLUB, name}) {
            XWPFParagraph paragraph = doc.createParagraph();
            paragraph.setAlignment(ParagraphAlignment.CENTER);
            if (newPage && line.equals(CLUB)) paragraph.createRun().addBreak(BreakType.PAGE);
            run(paragraph, line, 36, true);
        }
    }

    private static void bylaw(XWPFDocument doc, String line) {
        XWPFParagraph paragraph = doc.createParagraph();
        paragraph.setSpacingAfter(line.isEmpty() ? 0 : 80);
        if (line.isEmpty()) return;
        boolean chapter = CHAPTER.matcher(line).matches();
        boolean article = ARTICLE.matcher(line).matches();
        if (chapter) paragraph.setSpacingBefore(240);
        else paragraph.setIndentationLeft(article ? 400 : 600);
        run(paragraph, line, chapter ? 20 : article ? 18 : 14, chapter);
    }

    private static void table(XWPFDocument doc, int[] widths, List<String[]> rows) {
        if (rows.isEmpty()) return;
        XWPFTable table = doc.createTable(rows.size(), widths.length);
        table.setTableAlignment(TableRowAlign.CENTER);
        table.setWidth("100%");
        CTTblGrid grid = table.getCTTbl().addNewTblGrid();
        for (int width : widths) grid.addNewGridCol().setW(BigInteger.valueOf(width));
        // getRow(i)/getCell(i) scan from the start on every call; the row list is walked once instead.
        List<XWPFTableRow> tableRows = table.getRows();
        for (int r = 0; r < rows.size(); r++) {
            XWPFTableRow row = tableRows.get(r);
            row.setCantSplitRow(true);
            List<XWPFTableCell> cells = row.getTableCells();
            for (int c = 0; c < widths.length; c++) {
                XWPFTableCell cell = cells.get(c);
                cell.setWidth(String.valueOf(widths[c]));
                cell.setVerticalAlignment(XWPFTableCell.XWPFVertAlign.CENTER);
                XWPFParagraph paragraph = cell.getParagraphs().get(0);
                paragraph.setAlignment(ParagraphAlignment.CENTER);
                paragraph.setSpacingAfter(0);
                if (!rows.get(r)[c].isEmpty()) run(paragraph, rows.get(r)[c], 8, false);
            }
        }
    }

    private static void run(XWPFParagraph paragraph, String value, int points, boolean bold) {
        XWPFRun run = paragraph.createRun();
        run.setText(value);
        run.setFontFamily(FONT);
        run.setFontFamily(FONT, XWPFRun.FontCharRange.eastAsia);
        run.setFontSize(points);
        run.setBold(bold);
    }

    private static String text(String value) {
        return value == null ? "" : value.strip();
    }
}
