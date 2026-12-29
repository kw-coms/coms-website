package com.coms.backend.service;

import com.coms.backend.domain.EligibleMember;
import com.coms.backend.domain.Member;
import com.coms.backend.dto.EligibleMemberResponse;
import com.coms.backend.dto.EligibleMemberImportResponse;
import com.coms.backend.dto.SignupRequest;
import com.coms.backend.repository.EligibleMemberRepository;
import com.coms.backend.repository.MemberRepository;
import org.apache.commons.csv.CSVFormat;
import org.apache.commons.csv.CSVParser;
import org.apache.commons.csv.CSVRecord;
import org.apache.poi.ss.usermodel.*;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.io.InputStream;
import java.io.StringReader;
import java.io.UncheckedIOException;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Year;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
@Transactional
public class EligibleMemberService {

    private final EligibleMemberRepository eligibleMemberRepository;
    private final MemberRepository memberRepository;
    private final com.coms.backend.repository.BannedStudentRepository bannedStudentRepository;
    private final Clock clock;

    private static final int MAX_OFFICER_HISTORY = 500;
    private static final Pattern GRADUATE_ACCOUNT_ID_PATTERN = Pattern.compile("G\\d{4}-\\d+");
    private static final Pattern STUDENT_ID_PATTERN = Pattern.compile("\\d{10}");
    private static final Pattern NAME_PATTERN = Pattern.compile("[가-힣]{2,10}");
    private static final Pattern TWO_DIGIT_YEAR_PATTERN = Pattern.compile("\\d{2}");
    private static final Pattern GENERATION_PATTERN = Pattern.compile("\\d{1,3}");
    private static final Pattern EMAIL_PATTERN = Pattern.compile("^[^@\\s\\p{Cntrl}]+@[^@\\s\\p{Cntrl}]+\\.[^@\\s\\p{Cntrl}]+$");
    private static final int GRADUATE_AFTER_YEARS = 7;
    private static final int FIRST_GENERATION_YEAR = 1966;
    private static final long MAX_IMPORT_FILE_BYTES = 5L * 1024 * 1024;
    private static final int MAX_IMPORT_ROWS = 5_000;
    private static final int MAX_TEXT_LENGTH = 200;
    static final String ROSTER_EMAIL_MISMATCH_MESSAGE =
            "명부에 등록된 이메일로 가입해 주세요. 이메일이 바뀌었다면 운영진에게 알려 주세요.";
    static final String NON_ASCII_EMAIL_MESSAGE = "이메일은 영문, 숫자, 기호로만 입력해 주세요.";

    public EligibleMemberService(EligibleMemberRepository eligibleMemberRepository,
                                  com.coms.backend.repository.BannedStudentRepository bannedStudentRepository,
                                  MemberRepository memberRepository,
                                  Clock clock) {
        this.eligibleMemberRepository = eligibleMemberRepository;
        this.bannedStudentRepository = bannedStudentRepository;
        this.memberRepository = memberRepository;
        this.clock = clock;
    }

    /** 관리자 수기 등록/보정 경로. 이 행으로 가입하면 일반 회원(USER)이 된다. */
    public void addSingle(String studentId, String name, String generation, String phone) {
        addSingle(studentId, name, generation, phone, null, Member.Role.USER);
    }

    /**
     * @param initialRole 이 행으로 가입할 때 부여할 등급. 리크루팅 합격 이관만 ASSOCIATE(준회원)을 넘긴다.
     */
    public void addSingle(String studentId, String name, String generation, String phone, Member.Role initialRole) {
        addSingle(studentId, name, generation, phone, null, initialRole);
    }

    /** 관리자가 직접 넣은 학부/학과는 그 값이 맞는 값이다: 비어 있지 않으면 기존 값을 바꾼다. */
    public void addSingle(String studentId, String name, String generation, String phone,
                          String department, Member.Role initialRole) {
        addSingle(studentId, name, generation, phone, department, initialRole, false);
    }

    public void addSingle(String studentId, String name, String generation, String phone,
                          String department, String email, Member.Role initialRole) {
        addSingle(studentId, name, generation, phone, department, email, initialRole, false, null);
    }

    public void addSingle(String studentId, String name, String generation, String phone,
                          String department, String email, Member.Role initialRole, String officerHistory) {
        addSingle(studentId, name, generation, phone, department, email, initialRole, false, officerHistory);
    }

    /**
     * @param keepExistingDepartment 리크루팅 합격 이관처럼 자동으로 채우는 경로는 true:
     *                               명부에 이미 적힌 학부/학과를 덮어쓰지 않고 빈 칸만 채운다.
     */
    public void addSingle(String studentId, String name, String generation, String phone,
                          String department, Member.Role initialRole, boolean keepExistingDepartment) {
        addSingle(studentId, name, generation, phone, department, null, initialRole, keepExistingDepartment, null);
    }

    /**
     * 리크루팅 합격자를 명부로 옮긴다. 이 학번의 명부 행을 새로 만들 때만 지원서 이메일도 명부
     * 이메일로 넣어, 합격자가 그 이메일로 가입하면 회장 승인 없이 바로 계정이 생긴다.
     * 이미 있던 명부 행의 이메일은 그대로 둔다(비어 있으면 비운 채로 회장 승인을 거친다). 지원서는
     * 남의 학번으로도 낼 수 있어서, 그러지 않으면 지원자의 주소가 기존 회원의 명부 행에 묶인다.
     * 다른 명부 행이나 회원이 같은 주소를 쓰거나, 가입에 쓸 수 없는 주소(형식 오류, ASCII 밖
     * 글자)여도 넣지 않는다. 그런 주소가 명부에 들어가면 그 사람은 그 주소로만 가입할 수 있는데
     * 그 주소로는 가입할 수 없다.
     */
    public void addAcceptedRecruit(String studentId, String name, String generation, String phone,
                                   String department, String email, Member.Role initialRole) {
        addSingle(studentId, name, generation, phone, department, unclaimedRosterEmail(studentId, email),
                initialRole, true, null);
    }

    private String unclaimedRosterEmail(String studentId, String email) {
        String candidate;
        try {
            candidate = normalizeEmail(email);
        } catch (ResponseStatusException invalid) {
            return null;
        }
        if (candidate == null || !candidate.chars().allMatch(ch -> ch < 0x80)) {
            return null;
        }
        String normalizedStudentId = normalize(studentId);
        if (eligibleMemberRepository.findByStudentId(normalizedStudentId).isPresent()
                || memberRepository.findByEmailIgnoreCase(candidate).isPresent()
                || eligibleMemberRepository.emailUsedByAnotherRow(candidate, normalizedStudentId)) {
            return null;
        }
        return candidate;
    }

    private void addSingle(String studentId, String name, String generation, String phone,
                           String department, String email, Member.Role initialRole, boolean keepExistingDepartment,
                           String officerHistory) {
        String normalizedOfficerHistory = normalizeOfficerHistory(officerHistory);
        String normalized = normalize(studentId);
        if (!STUDENT_ID_PATTERN.matcher(normalized).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "학번은 숫자 10자리여야 합니다.");
        }
        EligibleMember member = eligibleMemberRepository.findByStudentId(normalized)
                .orElseGet(EligibleMember::new);
        applyExactStudentIdentity(member, normalized, name, generation);
        member.setInitialRole(allowedInitialRole(initialRole));
        String normalizedPhone = normalizePhone(phone);
        if (!normalizedPhone.isBlank()) {
            member.setPhone(normalizedPhone);
        }
        String normalizedEmail = normalizeEmail(email);
        if (normalizedEmail != null) {
            member.setEmail(normalizedEmail);
        }
        String normalizedDepartment = normalizeDepartment(department);
        if (normalizedDepartment != null
                && (!keepExistingDepartment || normalizeDepartment(member.getDepartment()) == null)) {
            member.setDepartment(normalizedDepartment);
        }
        if (normalizedOfficerHistory != null) {
            member.setOfficerHistory(normalizedOfficerHistory);
        }
        eligibleMemberRepository.save(member);
    }

    /**
     * 가입 시 명부가 지정한 등급. 명부 행이 없으면(있을 수 없는 경로) 기본값 USER.
     * 명부는 사람이 채우는 데이터이므로 준회원/회원 외의 등급으로는 절대 승격시키지 않는다.
     */
    @Transactional(readOnly = true)
    public Member.Role resolveSignupRole(String studentId) {
        return eligibleMemberRepository.findByStudentId(normalize(studentId))
                .map(EligibleMember::getInitialRole)
                .map(EligibleMemberService::allowedInitialRole)
                .orElse(Member.Role.USER);
    }

    @Transactional(readOnly = true)
    public PreparedSignup prepareSignup(SignupRequest request) {
        String normalizedName = normalize(request.name());
        if (!NAME_PATTERN.matcher(normalizedName).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이름은 한글 2~10자여야 합니다.");
        }

        String normalizedStudentId = normalize(request.studentId());
        if (!normalizedStudentId.isBlank()) {
            return prepareStudentSignup(request, normalizedStudentId, normalizedName);
        }
        return prepareGraduateSignup(request, normalizedName);
    }

    /**
     * 가입 확인 시점에 명부 행을 잠그고 그 행으로 이메일을 다시 본다. 신청한 뒤 운영진이 명부
     * 이메일을 고쳤으면 그 이메일이 맞는 값이다. 대조는 행에 무엇을 쓰기 전에 한다.
     */
    // confirm() keeps its own writes on a 4xx (noRollbackFor). Without the same rule here a
    // mismatch crossing this proxy would mark that transaction rollback-only and turn into a 500.
    @Transactional(noRollbackFor = ResponseStatusException.class)
    public EligibleMember claimPreparedSignup(long eligibleMemberId, String studentId, String email) {
        String normalizedStudentId = normalize(studentId);
        EligibleMember member = eligibleMemberRepository.findByIdForUpdate(eligibleMemberId)
                .orElseThrow(() -> invalidRoster());
        requireRosterEmail(member, email);
        String currentStudentId = normalize(member.getStudentId());
        if (currentStudentId.isBlank()) {
            member.setStudentId(normalizedStudentId);
            return eligibleMemberRepository.save(member);
        }
        if (!currentStudentId.equals(normalizedStudentId)) {
            throw invalidRoster();
        }
        return member;
    }

    /**
     * 가입 확인 시점에 부른다. 명부 이메일이 비어 있으면 true: 학번과 이름은 남도 알 수 있으니,
     * 이메일 인증만으로는 본인인지 알 수 없어 회장 확인을 거친다. 이메일이 있으면 가입 이메일과
     * 같아야 한다(신청 뒤 운영진이 바꿨을 수 있다).
     */
    /** Locks the roster row for the rest of the caller's transaction. */
    @Transactional
    public void lockRosterRow(long eligibleMemberId) {
        eligibleMemberRepository.findByIdForUpdate(eligibleMemberId).orElseThrow(() -> invalidRoster());
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    public boolean rosterEmailMissing(long eligibleMemberId, String email) {
        EligibleMember member = eligibleMemberRepository.findByIdForUpdate(eligibleMemberId)
                .orElseThrow(() -> invalidRoster());
        requireRosterEmail(member, email);
        return member.getEmail() == null || member.getEmail().isBlank();
    }

    private PreparedSignup prepareStudentSignup(SignupRequest request, String normalizedStudentId, String normalizedName) {
        if (!STUDENT_ID_PATTERN.matcher(normalizedStudentId).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "학번은 숫자 10자리여야 합니다.");
        }
        // No ban check here. It used to run before the roster match, so anyone could ask whether
        // an arbitrary 학번 is banned without knowing anything else about that student, and it
        // ignored the ban's expiry. PendingSignupService checks the ban (expiry included) right
        // after this method returns — i.e. only for a caller who matched student id and name.
        EligibleMember member = eligibleMemberRepository.findByStudentId(normalizedStudentId)
                .orElseThrow(() -> invalidRoster());
        if (!member.getName().equals(normalizedName)) {
            throw invalidRoster();
        }
        return preparedSignup(member, normalizedStudentId);
    }

    private PreparedSignup prepareGraduateSignup(SignupRequest request, String normalizedName) {
        List<EligibleMember> matches = findGraduateMatches(
                normalizedName,
                request.graduateVerificationType(),
                request.graduateVerificationValue()
        );
        if (matches.size() != 1) {
            throw invalidRoster();
        }

        EligibleMember member = matches.getFirst();
        String accountId = normalize(member.getStudentId());
        if (accountId.isBlank()) {
            accountId = generateGraduateAccountId(member);
        }
        return preparedSignup(member, accountId);
    }

    /**
     * 가입 시작에서 쓴다. PendingSignupService가 이미 가입한 학번인지 먼저 본 다음에 부른다.
     *
     * @return 명부에 이메일이 있고 가입 이메일이 그것과 같으면 true (인증코드가 명부 이메일로 간다)
     */
    public boolean requireRosterEmailForSignup(long eligibleMemberId, String email) {
        EligibleMember member = eligibleMemberRepository.findById(eligibleMemberId)
                .orElseThrow(() -> invalidRoster());
        requireRosterEmail(member, email);
        return member.getEmail() != null && !member.getEmail().isBlank();
    }

    /**
     * 명부에 이메일이 있으면 가입 이메일은 그 이메일이어야 한다(대소문자, 앞뒤 공백 무시).
     * 학번과 이름은 남도 알 수 있어서, 예전에는 아무 이메일로 인증만 받으면 남의 명부 자리를
     * 차지할 수 있었다. 명부 이메일은 응답에 싣지 않는다.
     *
     * 가입 이메일은 ASCII만 받는다. equalsIgnoreCase와 toLowerCase는 유니코드 대소문자 규칙을 따라
     * "gmaıl"(U+0131)이나 켈빈 기호 K(U+212A)를 ASCII 글자와 같게 본다. 그러면 다른 도메인의
     * 메일함으로 인증받고 남의 명부 자리를 가져갈 수 있었다.
     */
    private void requireRosterEmail(EligibleMember member, String email) {
        String requested = email == null ? "" : email.trim();
        if (!requested.chars().allMatch(ch -> ch < 0x80)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, NON_ASCII_EMAIL_MESSAGE);
        }
        String rosterEmail = member.getEmail() == null ? "" : member.getEmail().trim();
        if (rosterEmail.isEmpty()) {
            return;
        }
        if (!rosterEmail.toLowerCase(Locale.ROOT).equals(requested.toLowerCase(Locale.ROOT))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, ROSTER_EMAIL_MISMATCH_MESSAGE);
        }
    }

    private PreparedSignup preparedSignup(EligibleMember member, String studentId) {
        return new PreparedSignup(
                member.getId(),
                studentId,
                signupGeneration(member),
                allowedInitialRole(member.getInitialRole())
        );
    }

    /**
     * 올해 들어오는 사람의 기수. 2026년이면 60기, 2027년이면 61기.
     * 가입 화면은 더 이상 기수를 묻지 않으므로, 명부에 기수가 없는 행은 여기서 받는다.
     */
    public String currentGeneration() {
        return String.valueOf(Year.now(clock).getValue() - FIRST_GENERATION_YEAR);
    }

    /**
     * 가입할 때 계정에 박히는 기수. 명부에 적힌 기수가 정답이고, 그게 없거나
     * members.generation(VARCHAR(10))에 안 들어갈 모양이면 입학연도로 되짚는다.
     * 둘 다 없을 때만 가입 연도를 쓴다 — 졸업생이나 복학생에게 올해 기수를 붙이면 안 된다.
     */
    private String signupGeneration(EligibleMember member) {
        String stored = normalizeGeneration(member.getGeneration());
        if (GENERATION_PATTERN.matcher(stored).matches()) {
            return stored;
        }
        Integer admissionYear = member.getAdmissionYear();
        if (admissionYear != null && admissionYear >= FIRST_GENERATION_YEAR) {
            return String.valueOf(admissionYear - FIRST_GENERATION_YEAR);
        }
        return currentGeneration();
    }

    static Member.Role allowedInitialRole(Member.Role role) {
        return role == Member.Role.ASSOCIATE ? Member.Role.ASSOCIATE : Member.Role.USER;
    }

    /**
     * 자동 이관(합격 처리) 전용 가드. {@link #addSingle} 은 학번 기준 upsert라, 같은 학번이
     * 이미 다른 사람 이름으로 명부에 있으면 그 행의 이름/기수/전화번호를 조용히 덮어쓴다.
     * 관리자가 직접 등록/정정하는 경로는 덮어쓰기가 의도된 동작이므로 이 검사를 쓰지 않고,
     * 사람이 확인하지 않는 자동 이관 경로에서만 호출한다.
     */
    public void ensureStudentIdNotTakenByOtherName(String studentId, String name) {
        String normalizedStudentId = normalize(studentId);
        String normalizedName = normalize(name);
        eligibleMemberRepository.findByStudentId(normalizedStudentId).ifPresent(existing -> {
            if (existing.getName() != null && !existing.getName().equals(normalizedName)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 다른 이름으로 명부에 등록된 학번입니다.");
            }
        });
    }

    public void requireCurrentStudentIdForDirectMemberCreation(String studentId) {
        String normalizedStudentId = normalize(studentId);
        if (!STUDENT_ID_PATTERN.matcher(normalizedStudentId).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "학번은 숫자 10자리여야 합니다.");
        }
        int admissionYear = Integer.parseInt(normalizedStudentId.substring(0, 4));
        if (isGraduate(admissionYear)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "관리자 직접 추가는 재학생 학번만 가능합니다.");
        }
    }

    public void ensureDirectMemberRosterRow(String studentId, String name, String generation, String phone, Member.Role createdRole) {
        String normalizedStudentId = normalize(studentId);
        String normalizedName = normalize(name);
        eligibleMemberRepository.findByStudentId(normalizedStudentId).ifPresentOrElse(existing -> {
            if (existing.getName() != null && !existing.getName().equals(normalizedName)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 다른 이름으로 명부에 등록된 학번입니다.");
            }
        }, () -> {
            EligibleMember member = new EligibleMember();
            applyExactStudentIdentity(member, normalizedStudentId, normalizedName, generation);
            String normalizedPhone = normalizePhone(phone);
            member.setPhone(normalizedPhone.isBlank() ? null : normalizedPhone);
            member.setInitialRole(createdRole == Member.Role.ASSOCIATE ? Member.Role.ASSOCIATE : Member.Role.USER);
            eligibleMemberRepository.save(member);
        });
    }

    public void addGraduateSingle(String name, String twoDigitYearStr, String generationStr) {
        addGraduateSingle(name, twoDigitYearStr, generationStr, null);
    }

    public void addGraduateSingle(String name, String twoDigitYearStr, String generationStr, String phone) {
        addGraduateSingle(name, twoDigitYearStr, generationStr, phone, null);
    }

    public void addGraduateSingle(String name, String twoDigitYearStr, String generationStr, String phone,
                                  String department) {
        addGraduateSingle(name, twoDigitYearStr, generationStr, phone, department, null);
    }

    public void addGraduateSingle(String name, String twoDigitYearStr, String generationStr, String phone,
                                  String department, String email) {
        addGraduateSingle(name, twoDigitYearStr, generationStr, phone, department, email, null, null);
    }

    /**
     * @param studentId 졸업생이 실제 10자리 학번을 가진 경우(선택). 주어지면 입학연도는 학번에서 정하고
     *                  기수는 명시값을 우선한다. 이미 명부에 있는 학번이면 409.
     */
    public void addGraduateSingle(String name, String twoDigitYearStr, String generationStr, String phone,
                                  String department, String email, String studentId, String officerHistory) {
        String normalizedName = normalize(name);
        String normalizedOfficerHistory = normalizeOfficerHistory(officerHistory);
        String normalizedStudentId = normalize(studentId);
        boolean hasStudentId = !normalizedStudentId.isBlank();
        if (hasStudentId && !STUDENT_ID_PATTERN.matcher(normalizedStudentId).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "학번은 숫자 10자리여야 합니다.");
        }

        boolean hasYear = twoDigitYearStr != null && !twoDigitYearStr.isBlank();
        Integer admissionYear = null;
        String explicitGeneration = null;
        if (generationStr != null && !generationStr.isBlank()) {
            String digits = normalizeGeneration(generationStr);
            if (!digits.matches("\\d{1,3}")) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "기수는 숫자여야 합니다.");
            }
            explicitGeneration = String.valueOf(Integer.parseInt(digits));
        }
        if (hasStudentId) {
            admissionYear = Integer.parseInt(normalizedStudentId.substring(0, 4));
            if (hasYear) {
                String yearDigits = normalizeGeneration(twoDigitYearStr);
                if (!yearDigits.matches("\\d{2}")) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "입학연도는 2자리 숫자여야 합니다. (예: 19)");
                }
                if (Integer.parseInt(yearDigits) != admissionYear % 100) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "학번과 입학연도가 다릅니다.");
                }
            }
        } else if (twoDigitYearStr != null && !twoDigitYearStr.isBlank()) {
            String digits = normalizeGeneration(twoDigitYearStr);
            if (!digits.matches("\\d{2}")) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "입학연도는 2자리 숫자여야 합니다. (예: 19)");
            }
            admissionYear = resolveAdmissionYear(Integer.parseInt(digits));
        } else if (explicitGeneration != null) {
            admissionYear = Integer.parseInt(explicitGeneration) + FIRST_GENERATION_YEAR;
        } else {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "입학연도 또는 기수를 입력해주세요.");
        }

        if (!isGraduate(admissionYear)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "졸업생 입학연도를 입력해주세요. (현재 연도 기준 7년 이전)");
        }

        // 기수는 입학연도와 따로 정할 수 있다(2학년 가입 등). 명시값이 있으면 그것이 정답.
        String generation = explicitGeneration != null
                ? explicitGeneration
                : String.valueOf(admissionYear - FIRST_GENERATION_YEAR);
        // 학번이 있는 행은 학번이 식별자라 인증 키(이름|입학연도)를 발급하지 않는다(가져오기와 같은 규칙).
        String verificationKey = hasStudentId ? null : verificationKey(normalizedName, admissionYear);
        String normalizedPhone = normalizePhone(phone);
        String normalizedDepartment = normalizeDepartment(department);
        String normalizedEmail = normalizeEmail(email);

        if (hasStudentId && eligibleMemberRepository.findByStudentId(normalizedStudentId).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 명부에 있는 학번입니다.");
        }
        // 학번이 있어도 같은 사람이 연도/기수로 먼저 등록돼 있을 수 있다. 학번을 주는 경우엔 학번 없는 행(또는 가입으로
        // G 계정 학번이 붙은 행)만 후보다. 학번 없이 다시 등록하는 경우엔 이미 학번을 받은 같은 사람 행도 중복으로 본다.
        java.util.function.Predicate<EligibleMember> candidate = row -> !hasStudentId || isUnnumberedGraduateRow(row);
        Optional<EligibleMember> existing = eligibleMemberRepository.findByVerificationKey(verificationKey(normalizedName, admissionYear))
                .filter(candidate);
        if (existing.isEmpty()) {
            existing = uniqueOf(eligibleMemberRepository.findAllByNameAndAdmissionYear(normalizedName, admissionYear).stream()
                    .filter(candidate).toList());
        }
        if (existing.isEmpty() && explicitGeneration != null && (hasStudentId || !hasYear)) {
            // 기수를 준 경우: 늦게 가입한 사람(입학연도 != 기수+1966)의 기존 행을 기수로 찾는다.
            existing = findGraduateByNameAndStoredGeneration(normalizedName, explicitGeneration)
                    .filter(candidate);
        }
        if (existing.isPresent() && hasStudentId) {
            EligibleMember row = existing.get();
            if (!blank(row.getStudentId())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 가입한 졸업생입니다. 계정 학번 변경은 관리자에게 문의하세요.");
            }
            row.setStudentId(normalizedStudentId);
            row.setAdmissionYear(admissionYear);
            row.setGeneration(explicitGeneration != null ? explicitGeneration
                    : GENERATION_PATTERN.matcher(normalizeGeneration(row.getGeneration())).matches() ? row.getGeneration() : generation);
            row.setVerificationKey(null);
            if (!normalizedPhone.isBlank()) row.setPhone(normalizedPhone);
            if (normalizedDepartment != null) row.setDepartment(normalizedDepartment);
            if (normalizedEmail != null) row.setEmail(normalizedEmail);
            if (normalizedOfficerHistory != null) row.setOfficerHistory(normalizedOfficerHistory);
            saveGraduateWithStudentId(row);
            return;
        }
        if (existing.isPresent()) {
            // 중복 등록은 무시하되 전달된 연락처와 학부/학과는 보강한다.
            if (!normalizedPhone.isBlank()) {
                existing.get().setPhone(normalizedPhone);
            }
            if (normalizedDepartment != null) {
                existing.get().setDepartment(normalizedDepartment);
            }
            if (normalizedEmail != null) {
                existing.get().setEmail(normalizedEmail);
            }
            if (explicitGeneration != null) {
                existing.get().setGeneration(explicitGeneration);
            }
            if (normalizedOfficerHistory != null) {
                existing.get().setOfficerHistory(normalizedOfficerHistory);
            }
            if (!normalizedPhone.isBlank() || normalizedDepartment != null || normalizedEmail != null
                    || explicitGeneration != null || normalizedOfficerHistory != null) {
                eligibleMemberRepository.save(existing.get());
            }
            return;
        }

        EligibleMember member = new EligibleMember();
        member.setName(normalizedName);
        member.setEmail(normalizedEmail);
        member.setStudentId(hasStudentId ? normalizedStudentId : null);
        member.setAdmissionYear(admissionYear);
        member.setGeneration(generation);
        member.setVerificationKey(verificationKey);
        member.setPhone(normalizedPhone.isBlank() ? null : normalizedPhone);
        member.setDepartment(normalizedDepartment);
        member.setOfficerHistory(normalizedOfficerHistory);
        if (hasStudentId) {
            saveGraduateWithStudentId(member);
        } else {
            eligibleMemberRepository.save(member);
        }
    }

    /** 학번 없는 행이거나 가입으로 G 계정 학번만 붙은 행. 진짜 학번을 가진 행은 아니다. */
    private boolean isUnnumberedGraduateRow(EligibleMember row) {
        return blank(row.getStudentId()) || GRADUATE_ACCOUNT_ID_PATTERN.matcher(row.getStudentId()).matches();
    }

    private Optional<EligibleMember> uniqueOf(List<EligibleMember> rows) {
        return rows.size() == 1 ? Optional.of(rows.getFirst()) : Optional.empty();
    }

    /** 동시에 같은 학번이 두 번 들어오면 student_id 유니크 제약이 막는다: 500 대신 409 로 돌려준다. */
    private void saveGraduateWithStudentId(EligibleMember member) {
        try {
            eligibleMemberRepository.saveAndFlush(member);
        } catch (DataIntegrityViolationException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 명부에 있는 학번입니다.");
        }
    }

    /**
     * 학번 미상 등록: 이름+기수(+전화)만으로 명부 행을 만든다. 졸업 연령대 기수는 기존
     * 졸업생 등록(인증 키 발급)으로 위임하고, 현역 기수는 학번 없는 임시 행이 된다 —
     * 가입 매칭에는 걸리지 않으며(학번 없음 + 재학생 연도라 졸업생 경로도 불가) 관리자가
     * 편집으로 학번을 채우는 순간부터 가입 가능해진다.
     */
    public void addPendingByGeneration(String name, String generationStr, String phone) {
        addPendingByGeneration(name, generationStr, phone, null);
    }

    public void addPendingByGeneration(String name, String generationStr, String phone, String department) {
        addPendingByGeneration(name, generationStr, phone, department, null);
    }

    public void addPendingByGeneration(String name, String generationStr, String phone, String department, String email) {
        addPendingByGeneration(name, generationStr, phone, department, email, null);
    }

    public void addPendingByGeneration(String name, String generationStr, String phone, String department, String email,
                                       String officerHistory) {
        String normalizedOfficerHistory = normalizeOfficerHistory(officerHistory);
        String normalizedName = normalize(name);
        if (normalizedName.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이름을 입력해주세요.");
        }
        String digits = normalizeGeneration(generationStr);
        if (!digits.matches("\\d{1,3}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "학번이 없으면 기수를 입력해주세요.");
        }
        int admissionYear = Integer.parseInt(digits) + FIRST_GENERATION_YEAR;
        if (isGraduate(admissionYear)) {
            addGraduateSingle(normalizedName, null, digits, phone, department, email, null, officerHistory);
            return;
        }
        // 같은 이름+기수 임시 행이 이미 있으면 전화번호만 보강.
        List<EligibleMember> existing = eligibleMemberRepository.findAllByNameAndAdmissionYear(normalizedName, admissionYear);
        EligibleMember member = existing.stream()
                .filter(m -> m.getStudentId() == null || m.getStudentId().isBlank())
                .findFirst()
                .orElseGet(EligibleMember::new);
        member.setName(normalizedName);
        member.setGeneration(digits);
        member.setAdmissionYear(admissionYear);
        String normalizedPhone = normalizePhone(phone);
        if (!normalizedPhone.isBlank()) {
            member.setPhone(normalizedPhone);
        }
        String normalizedEmail = normalizeEmail(email);
        if (normalizedEmail != null) {
            member.setEmail(normalizedEmail);
        }
        String normalizedDepartment = normalizeDepartment(department);
        if (normalizedDepartment != null) {
            member.setDepartment(normalizedDepartment);
        }
        if (normalizedOfficerHistory != null) {
            member.setOfficerHistory(normalizedOfficerHistory);
        }
        eligibleMemberRepository.save(member);
    }

    /** Two-digit year to full year: twoDigit <= currentYear%100 → 2000s, else → 1900s. */
    private int resolveAdmissionYear(int twoDigit) {
        int currentTwoDigit = Year.now(clock).getValue() % 100;
        return twoDigit <= currentTwoDigit ? 2000 + twoDigit : 1900 + twoDigit;
    }

    @Transactional(readOnly = true)
    public List<EligibleMemberResponse> listRoster() {
        List<EligibleMember> roster = eligibleMemberRepository.findAllByOrderByStudentIdAscNameAsc();
        Map<String, Member> accounts = new HashMap<>();
        List<String> studentIds = roster.stream()
                .map(EligibleMember::getStudentId)
                .filter(id -> id != null && !id.isBlank())
                .toList();
        if (!studentIds.isEmpty()) {
            memberRepository.findByStudentIdIn(studentIds)
                    .forEach(account -> accounts.put(account.getStudentId(), account));
        }
        Map<NamePhone, Long> pairCounts = new HashMap<>();
        for (EligibleMember member : roster) {
            if (!blank(member.getName()) && !phoneDigits(member.getPhone()).isEmpty()) {
                pairCounts.merge(namePhone(member.getName(), member.getPhone()), 1L, Long::sum);
            }
        }
        Map<NamePhone, List<Member>> accountsByPair = new HashMap<>();
        if (!pairCounts.isEmpty()) {
            Set<String> names = new HashSet<>();
            pairCounts.keySet().forEach(pair -> names.add(pair.name()));
            for (Member account : memberRepository.findByNormalizedNameIn(names)) {
                if (!phoneDigits(account.getPhone()).isEmpty()) {
                    accountsByPair.computeIfAbsent(namePhone(account.getName(), account.getPhone()), ignored -> new ArrayList<>())
                            .add(account);
                }
            }
        }
        return roster
                .stream()
                .map(member -> {
                    Member account = accounts.get(member.getStudentId());
                    Member suggestedAccount = null;
                    if (account == null && blank(member.getStudentId()) && blank(member.getEmail()) && !blank(member.getName())
                            && !phoneDigits(member.getPhone()).isEmpty()) {
                        NamePhone pair = namePhone(member.getName(), member.getPhone());
                        List<Member> matches = accountsByPair.getOrDefault(pair, List.of());
                        if (pairCounts.getOrDefault(pair, 0L) == 1 && matches.size() == 1
                                && !blank(matches.getFirst().getStudentId()) && !blank(matches.getFirst().getEmail())) {
                            suggestedAccount = matches.getFirst();
                        }
                    }
                    boolean phoneFromAccount = blank(member.getPhone()) && account != null && !blank(account.getPhone());
                    boolean emailFromAccount = blank(member.getEmail()) && account != null && !blank(account.getEmail());
                    return new EligibleMemberResponse(
                            member.getId(), member.getStudentId(),
                            member.getName(), member.getDepartment(),
                            member.getGeneration(), member.getAdmissionYear(),
                            phoneFromAccount ? account.getPhone() : member.getPhone(),
                            emailFromAccount ? account.getEmail() : member.getEmail(),
                            phoneFromAccount, emailFromAccount, false,
                            suggestedAccount == null ? null : suggestedAccount.getId(),
                            suggestedAccount == null ? null : suggestedAccount.getStudentId(),
                            suggestedAccount == null ? null : suggestedAccount.getEmail(),
                            member.getInitialRole().name(),
                            member.getOfficerHistory(), member.getAcademicStatus());
                })
                .toList();
    }

    @Transactional(readOnly = true)
    public List<String> distinctPairs() {
        return eligibleMemberRepository.distinctRosterPairs().stream()
                .map(row -> row[0] + ":" + row[1]).sorted().toList();
    }

    public boolean markDistinct(long first, long second, boolean excluded) {
        if (first <= 0 || second <= 0 || first == second) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "서로 다른 명부 두 행을 선택해 주세요.");
        }
        EligibleMember low = lockPairRow(Math.min(first, second));
        EligibleMember high = lockPairRow(Math.max(first, second));
        if (!excluded) return low.getDistinctPeers().remove(high.getId());
        boolean sameName = !blank(low.getName()) && normalize(low.getName()).equals(normalize(high.getName()));
        String digits = phoneDigits(low.getPhone());
        if (!sameName && (digits.isEmpty() || !digits.equals(phoneDigits(high.getPhone())))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "중복 후보가 변경되었습니다. 명부를 다시 조회해 주세요.");
        }
        return low.getDistinctPeers().add(high.getId());
    }

    private EligibleMember lockPairRow(long id) {
        return eligibleMemberRepository.findByIdForUpdate(id).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.CONFLICT, "명부가 변경되었습니다. 다시 조회해 주세요."));
    }

    public record MergeRequest(EligibleMemberResponse keep, EligibleMemberResponse remove,
                               Set<String> take, boolean confirmed) {}

    public void mergeRoster(MergeRequest req) {
        if (req == null || !req.confirmed() || req.keep() == null || req.remove() == null
                || req.keep().id() == null || req.remove().id() == null || req.take() == null
                || req.keep().id().equals(req.remove().id())
                || !Set.of("phone", "email", "department", "officerHistory").containsAll(req.take())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "두 명부 행과 병합 항목을 확인해 주세요.");
        }
        long target = req.keep().id();
        long source = req.remove().id();
        List<Long> ids = List.of(Math.min(target, source), Math.max(target, source));
        Map<Long, EligibleMember> locked = new HashMap<>();
        for (Long id : ids) {
            locked.put(id, eligibleMemberRepository.findByIdForUpdate(id).orElseThrow(() ->
                    new ResponseStatusException(HttpStatus.CONFLICT, "명부가 변경되었습니다. 다시 조회해 주세요.")));
        }
        if (locked.get(ids.get(0)).getDistinctPeers().contains(ids.get(1))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "동명이인으로 제외한 쌍입니다. 먼저 후보로 복구해 주세요.");
        }
        EligibleMember keep = locked.get(target);
        EligibleMember remove = locked.get(source);
        List<EligibleMemberResponse> current = listRoster();
        if (!current.contains(req.keep()) || !current.contains(req.remove())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "비교 후 명부가 변경되었습니다. 새로고침해 주세요.");
        }
        if (!blank(remove.getStudentId()) || req.remove().suggestedMemberId() != null
                || memberRepository.findAll().stream().map(Member::getStudentId)
                .anyMatch(s -> s != null && GRADUATE_ACCOUNT_ID_PATTERN.matcher(s).matches()
                        && s.endsWith("-" + source))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "학번이나 연결 계정이 있는 행은 남겨야 합니다.");
        }
        if (eligibleMemberRepository.pendingRosterCount(ids) > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "두 행에 연결된 가입 신청을 먼저 처리해 주세요.");
        }
        if (!blank(remove.getNote()) && !java.util.Objects.equals(keep.getNote(), remove.getNote())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "별도 메모가 있는 행은 병합할 수 없습니다.");
        }
        boolean samePhone = !phoneDigits(keep.getPhone()).isEmpty()
                && phoneDigits(keep.getPhone()).equals(phoneDigits(remove.getPhone()));
        boolean sameName = !blank(keep.getName()) && normalize(keep.getName()).equals(normalize(remove.getName()));
        if (!samePhone && !sameName) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이름 또는 전화번호가 일치하는 행만 병합할 수 있습니다.");
        }
        Set<String> take = req.take();
        if (take.contains("email") && !blank(remove.getEmail())) keep.setEmail(remove.getEmail());
        if (take.contains("phone") && !blank(remove.getPhone())) keep.setPhone(remove.getPhone());
        if (take.contains("department") && !blank(remove.getDepartment())) keep.setDepartment(remove.getDepartment());
        if (take.contains("officerHistory") && !blank(remove.getOfficerHistory())) {
            keep.setOfficerHistory(remove.getOfficerHistory());
        }
        eligibleMemberRepository.delete(remove);
        eligibleMemberRepository.flush();
    }

    public boolean applyRosterSuggestion(Long rosterId, Long accountId) {
        EligibleMember row = eligibleMemberRepository.findByIdForUpdate(rosterId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "명부에서 해당 항목을 찾을 수 없습니다."));
        Member account = memberRepository.findWithLockById(accountId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "추정 계정을 찾을 수 없습니다."));
        if (blank(account.getStudentId()) || blank(account.getEmail())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "계정 학번과 이메일이 비어 있어 적용할 수 없습니다.");
        }
        if (normalize(row.getStudentId()).equals(normalize(account.getStudentId()))
                && normalize(row.getEmail()).equals(normalize(account.getEmail()))
                && !blank(row.getStudentId()) && !blank(row.getEmail())) {
            return false;
        }
        if (!blank(row.getStudentId()) || !blank(row.getEmail())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "명부 학번과 이메일이 빈 칸일 때만 적용할 수 있습니다.");
        }
        if (blank(row.getName()) || phoneDigits(row.getPhone()).isEmpty()
                || !namePhone(row.getName(), row.getPhone()).equals(namePhone(account.getName(), account.getPhone()))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이름과 전화번호가 더 이상 일치하지 않습니다.");
        }
        NamePhone pair = namePhone(row.getName(), row.getPhone());
        long rows = eligibleMemberRepository.findAll().stream()
                .filter(other -> pair.equals(namePhone(other.getName(), other.getPhone())))
                .count();
        long accounts = memberRepository.findByNormalizedNameIn(List.of(pair.name())).stream()
                .filter(other -> pair.equals(namePhone(other.getName(), other.getPhone())))
                .count();
        if (rows != 1 || accounts != 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이름과 전화번호가 중복되어 적용할 수 없습니다.");
        }
        if (eligibleMemberRepository.findByStudentId(account.getStudentId()).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "해당 학번은 이미 다른 명부에 있습니다.");
        }
        row.setStudentId(account.getStudentId());
        row.setEmail(account.getEmail());
        eligibleMemberRepository.save(row);
        return true;
    }

    private record NamePhone(String name, String phone) {}

    private NamePhone namePhone(String name, String phone) {
        return new NamePhone(normalize(name), phoneDigits(phone));
    }

    private String phoneDigits(String phone) {
        return normalize(phone).replaceAll("[^0-9]", "");
    }

    public void updateEligibleMember(Long id, String studentId, String name, String generation, String phone,
                                     String department) {
        updateEligibleMember(id, studentId, name, generation, phone, department, null);
    }

    public void updateEligibleMember(Long id, String studentId, String name, String generation, String phone,
                                     String department, String email) {
        updateEligibleMember(id, studentId, name, generation, phone, department, email, null);
    }

    /** @param officerHistory null 이면 기존 값 유지, 공백이면 지운다. */
    public void updateEligibleMember(Long id, String studentId, String name, String generation, String phone,
                                     String department, String email, String officerHistory) {
        updateEligibleMember(id, studentId, name, generation, phone, department, email, officerHistory, null);
    }

    public void updateEligibleMember(Long id, String studentId, String name, String generation, String phone,
                                     String department, String email, String officerHistory,
                                     EligibleMember.AcademicStatus academicStatus) {
        String normalizedOfficerHistory = normalizeOfficerHistory(officerHistory);
        EligibleMember member = eligibleMemberRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "명부에서 해당 항목을 찾을 수 없습니다."));
        String normalizedStudentId = normalize(studentId);
        boolean studentIdChanged = !normalizedStudentId.equals(normalize(member.getStudentId()));
        // 그대로 다시 보낸 옛 식별자(10자리가 아님)는 학번을 다시 적용하지 않는다. 적용하면 그
        // 식별자에서 입학년도를 뽑지 못해 저장된 입학년도와 졸업생 인증 키가 지워졌다.
        boolean unchangedLegacyId = !studentIdChanged && !STUDENT_ID_PATTERN.matcher(normalizedStudentId).matches();
        if (!normalizedStudentId.isBlank() && !unchangedLegacyId) {
            // 추가 경로와 같은 10자리 검사. 학번을 바꿀 때만 본다: 그대로 다시 보내는 옛 식별자는
            // 고칠 길이 없으니 받아 둔다. 9자리가 들어가면 그 행으로는 가입할 수 없었다.
            if (studentIdChanged && !STUDENT_ID_PATTERN.matcher(normalizedStudentId).matches()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "학번은 숫자 10자리여야 합니다.");
            }
            if (studentIdChanged && eligibleMemberRepository.findByStudentId(normalizedStudentId)
                    .filter(other -> !id.equals(other.getId())).isPresent()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "다른 명부 행에 등록된 학번입니다. 기존 행을 확인해 주세요.");
            }
            checkRosterKeyChange(member, name, admissionYear(normalizedStudentId, null));
            applyExactStudentIdentity(member, normalizedStudentId, name, generation);
        } else {
            checkRosterKeyChange(member, name, member.getAdmissionYear());
            member.setName(normalize(name));
            String explicitGeneration = normalizeGeneration(generation);
            if (!explicitGeneration.isBlank()) {
                member.setGeneration(explicitGeneration);
            }
            if (member.getVerificationKey() != null) {
                member.setVerificationKey(verificationKey(member.getName(), member.getAdmissionYear()));
            }
        }
        String normalizedPhone = normalizePhone(phone);
        member.setPhone(normalizedPhone.isBlank() ? null : normalizedPhone);
        if (department != null) {
            member.setDepartment(normalizeDepartment(department));
        }
        if (email != null) {
            member.setEmail(normalizeEmail(email));
        }
        if (academicStatus != null) member.setAcademicStatus(academicStatus);
        if (officerHistory != null) {
            member.setOfficerHistory(normalizedOfficerHistory);
        }
        eligibleMemberRepository.save(member);
    }

    public DeletedEligibleMemberSnapshot deleteEligibleMember(Long id) {
        EligibleMember member = eligibleMemberRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "명부에서 해당 항목을 찾을 수 없습니다."));
        DeletedEligibleMemberSnapshot snapshot = DeletedEligibleMemberSnapshot.from(member);
        eligibleMemberRepository.deletePendingSignupsFor(member.getId());
        eligibleMemberRepository.delete(member);
        return snapshot;
    }

    public void validateAndClaimSignup(String studentId, String name, String verificationType, String verificationValue,
                                       String phone) {
        String normalizedStudentId = normalize(studentId);
        String normalizedName = normalize(name);

        if (!STUDENT_ID_PATTERN.matcher(normalizedStudentId).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "학번은 숫자 10자리여야 합니다.");
        }
        if (!NAME_PATTERN.matcher(normalizedName).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이름은 한글 2~10자여야 합니다.");
        }

        if (bannedStudentRepository.existsByStudentId(normalizedStudentId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "가입이 제한된 학번입니다.");
        }

        Optional<EligibleMember> exact = eligibleMemberRepository.findByStudentId(normalizedStudentId);
        if (exact.isPresent()) {
            if (!exact.get().getName().equals(normalizedName)) {
                throw invalidRoster();
            }
            return;
        }

        int admissionYear = Integer.parseInt(normalizedStudentId.substring(0, 4));
        if (!isGraduate(admissionYear)) {
            throw invalidRoster();
        }

        boolean byGeneration = "GENERATION".equals(normalize(verificationType).toUpperCase(Locale.ROOT));
        if (!byGeneration) {
            validateGraduateVerification(verificationType, verificationValue, admissionYear);
        }

        List<EligibleMember> matches = eligibleMemberRepository.findAllByNameAndAdmissionYear(normalizedName, admissionYear);
        if (matches.size() != 1) {
            throw invalidRoster();
        }

        EligibleMember match = matches.getFirst();
        if (byGeneration && !storedOrDerivedGeneration(match, admissionYear).equals(generationValue(verificationValue))) {
            throw invalidRoster();
        }
        if (match.getStudentId() != null && !match.getStudentId().isBlank()
                && !normalizedStudentId.equals(match.getStudentId())) {
            throw invalidRoster();
        }
        match.setStudentId(normalizedStudentId);
        eligibleMemberRepository.save(match);
    }

    public String validateAndClaimGraduateSignup(String name, String verificationType, String verificationValue,
                                                 String phone) {
        String normalizedName = normalize(name);
        if (!NAME_PATTERN.matcher(normalizedName).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이름은 한글 2~10자여야 합니다.");
        }

        List<EligibleMember> matches = findGraduateMatches(normalizedName, verificationType, verificationValue);
        if (matches.size() != 1) {
            throw invalidRoster();
        }

        EligibleMember match = matches.getFirst();
        String accountId = normalize(match.getStudentId());
        if (accountId.isBlank()) {
            accountId = generateGraduateAccountId(match);
            match.setStudentId(accountId);
            eligibleMemberRepository.save(match);
        }
        return accountId;
    }

    public synchronized EligibleMemberImportResponse importRoster(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "명부 파일을 선택해주세요.");
        }
        if (file.getSize() > MAX_IMPORT_FILE_BYTES) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "명부 파일은 5MB 이하여야 합니다.");
        }

        String filename = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().toLowerCase(Locale.ROOT);
        String contentType = file.getContentType() == null ? "" : file.getContentType().toLowerCase(Locale.ROOT);

        if (filename.endsWith(".csv") || contentType.contains("csv") || contentType.contains("text/plain")) {
            return importFromCsv(file);
        }
        return importFromXlsx(file);
    }

    // ── CSV (Google Forms export) ─────────────────────────────────────────────

    private EligibleMemberImportResponse importFromCsv(MultipartFile file) {
        int imported = 0;
        int skipped = 0;
        int phoneFilled = 0;
        int departmentFilled = 0;
        int officerHistoryTooLong = 0;

        try (StringReader reader = new StringReader(decodeCsv(file.getBytes()));
             CSVParser parser = CSVFormat.DEFAULT.builder()
                     .setHeader()
                     .setSkipHeaderRecord(true)
                     .setTrim(true)
                     .setIgnoreEmptyLines(true)
                     .build()
                     .parse(reader)) {

            Map<String, String> colMap = buildCsvColumnMap(parser.getHeaderNames());

            if (!colMap.containsKey("name") || (!colMap.containsKey("studentId") && !colMap.containsKey("generation"))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "CSV에는 이름과 학번 또는 기수 컬럼이 필요합니다.");
            }

            for (CSVRecord record : parser) {
                if (imported + skipped >= MAX_IMPORT_ROWS) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "명부는 한 번에 최대 " + MAX_IMPORT_ROWS + "행까지 가져올 수 있습니다.");
                }
                String name = normalize(safeGet(record, colMap.get("name")));
                if (name.isBlank()) {
                    skipped++;
                    continue;
                }

                String studentId = extractStudentId(normalize(safeGet(record, colMap.get("studentId"))));
                String generation = importGeneration(studentId, safeGet(record, colMap.get("generation")));
                Integer admissionYear = admissionYear(studentId, generation);
                if (admissionYear == null) {
                    skipped++;
                    continue;
                }
                String verificationKey = studentId.isBlank() ? verificationKey(name, admissionYear) : null;

                String phone = colMap.containsKey("phone")
                        ? normalizePhone(safeGet(record, colMap.get("phone")))
                        : null;
                String department = colMap.containsKey("department")
                        ? normalizeDepartment(safeGet(record, colMap.get("department")))
                        : null;
                String email = colMap.containsKey("email")
                        ? normalizeEmail(safeGet(record, colMap.get("email")))
                        : null;
                String officerHistory = safeGet(record, colMap.get("officerHistory")).trim();
                if (officerHistory.length() > MAX_OFFICER_HISTORY) {
                    officerHistoryTooLong++;
                    officerHistory = "";
                }
                officerHistory = normalizeOfficerHistory(officerHistory);

                Optional<EligibleMember> existing = findExisting(studentId, verificationKey);
                if (existing.isEmpty() && studentId.isBlank() && isGraduate(admissionYear)) {
                    existing = findGraduateByNameAndStoredGeneration(name, generation);
                }
                if (existing.isPresent()) {
                    if (fillMissingPhone(existing.get(), name, phone)) {
                        phoneFilled++;
                    }
                    if (fillMissingDepartment(existing.get(), name, department)) {
                        departmentFilled++;
                    }
                    fillMissingEmail(existing.get(), name, email);
                    if (officerHistory != null) {
                        existing.get().setOfficerHistory(officerHistory);
                    }
                    skipped++;
                    continue;
                }

                EligibleMember member = new EligibleMember();
                member.setStudentId(studentId.isBlank() ? null : studentId);
                member.setName(name);
                member.setDepartment(department);
                member.setPhone(phone == null || phone.isBlank() ? null : phone);
                member.setEmail(email);
                member.setGeneration(generation);
                member.setAdmissionYear(admissionYear);
                member.setVerificationKey(verificationKey);
                member.setOfficerHistory(officerHistory);
                eligibleMemberRepository.save(member);
                imported++;
            }

        } catch (IOException | IllegalArgumentException | UncheckedIOException e) {
            // commons-csv reports a malformed header row or an unterminated quote this way.
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "CSV 파일을 읽지 못했습니다.");
        }

        return new EligibleMemberImportResponse(imported, skipped, phoneFilled, departmentFilled, officerHistoryTooLong, "명부를 가져왔습니다.");
    }

    /**
     * Roster CSVs arrive in three encodings: plain UTF-8 (Google Sheets / Forms), UTF-8 with a BOM
     * (Excel "CSV UTF-8") and CP949 (Excel's default "CSV (쉼표로 분리)" on Korean Windows). Reading
     * all of them as UTF-8 left the BOM glued to the first header — so a file whose first column is
     * "이름" was rejected as having no name column — and turned every CP949 file into mojibake.
     */
    static String decodeCsv(byte[] bytes) {
        String text;
        try {
            text = StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(bytes))
                    .toString();
        } catch (CharacterCodingException notUtf8) {
            Charset korean = Charset.isSupported("MS949") ? Charset.forName("MS949") : StandardCharsets.UTF_8;
            text = new String(bytes, korean);
        }
        return text.startsWith("﻿") ? text.substring(1) : text;
    }

    private Map<String, String> buildCsvColumnMap(List<String> headerNames) {
        Map<String, String> map = new HashMap<>();
        for (String header : headerNames) {
            String flat = normalize(header).toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
            if (flat.equals("이름") || flat.startsWith("이름")) map.putIfAbsent("name", header);
            if (flat.contains("학번")) map.putIfAbsent("studentId", header);
            if (flat.equals("studentid") || flat.equals("student_id")) map.putIfAbsent("studentId", header);
            if (flat.contains("기수")) map.putIfAbsent("generation", header);
            if (flat.contains("전화")) map.putIfAbsent("phone", header);
            if (flat.equalsIgnoreCase("phone")) map.putIfAbsent("phone", header);
            if (flat.equals("이메일") || flat.equals("이메일 주소") || flat.equals("email") || flat.equals("e-mail")) map.putIfAbsent("email", header);
            if (isDepartmentHeader(flat)) map.putIfAbsent("department", header);
            if (isOfficerHistoryHeader(flat)) map.putIfAbsent("officerHistory", header);
        }
        return map;
    }

    private String safeGet(CSVRecord record, String header) {
        if (header == null) return "";
        try {
            return record.isMapped(header) ? record.get(header) : "";
        } catch (IllegalArgumentException e) {
            return "";
        }
    }

    // ── XLSX ─────────────────────────────────────────────────────────────────

    private EligibleMemberImportResponse importFromXlsx(MultipartFile file) {
        int imported = 0;
        int skipped = 0;
        int phoneFilled = 0;
        int departmentFilled = 0;
        int officerHistoryTooLong = 0;

        try (InputStream inputStream = file.getInputStream();
             Workbook workbook = openWorkbook(inputStream)) {

            FormulaEvaluator evaluator = workbook.getCreationHelper().createFormulaEvaluator();
            Sheet sheet = workbook.getSheetAt(0);
            int headerRowIndex = findXlsxHeaderRowIndex(sheet, evaluator);
            Map<String, Integer> header = buildXlsxHeaderMap(sheet.getRow(headerRowIndex), evaluator);

            if (!header.containsKey("name") || (!header.containsKey("studentId") && !header.containsKey("generation"))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "명부에는 이름과 학번 또는 기수 컬럼이 필요합니다.");
            }

            if (sheet.getLastRowNum() - headerRowIndex > MAX_IMPORT_ROWS) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "명부는 한 번에 최대 " + MAX_IMPORT_ROWS + "행까지 가져올 수 있습니다.");
            }
            for (int i = headerRowIndex + 1; i <= sheet.getLastRowNum(); i++) {
                Row row = sheet.getRow(i);
                if (row == null) continue;

                String name = normalize(readCell(row, header.get("name"), evaluator));
                if (name.isBlank()) {
                    skipped++;
                    continue;
                }

                String studentId = extractStudentId(normalize(readCell(row, header.get("studentId"), evaluator)));
                String generation = importGeneration(studentId, readCell(row, header.get("generation"), evaluator));
                Integer admissionYear = admissionYear(studentId, generation);
                if (admissionYear == null) {
                    skipped++;
                    continue;
                }
                String verificationKey = studentId.isBlank() ? verificationKey(name, admissionYear) : null;

                String phone = header.containsKey("phone")
                        ? normalizePhone(readCell(row, header.get("phone"), evaluator))
                        : null;
                String department = header.containsKey("department")
                        ? normalizeDepartment(readCell(row, header.get("department"), evaluator))
                        : null;
                String email = header.containsKey("email")
                        ? normalizeEmail(readCell(row, header.get("email"), evaluator))
                        : null;
                String officerHistory = readCell(row, header.get("officerHistory"), evaluator).trim();
                if (officerHistory.length() > MAX_OFFICER_HISTORY) {
                    officerHistoryTooLong++;
                    officerHistory = "";
                }
                officerHistory = normalizeOfficerHistory(officerHistory);

                Optional<EligibleMember> existing = findExisting(studentId, verificationKey);
                if (existing.isEmpty() && studentId.isBlank() && isGraduate(admissionYear)) {
                    existing = findGraduateByNameAndStoredGeneration(name, generation);
                }
                if (existing.isPresent()) {
                    if (fillMissingPhone(existing.get(), name, phone)) {
                        phoneFilled++;
                    }
                    if (fillMissingDepartment(existing.get(), name, department)) {
                        departmentFilled++;
                    }
                    fillMissingEmail(existing.get(), name, email);
                    if (officerHistory != null) {
                        existing.get().setOfficerHistory(officerHistory);
                    }
                    skipped++;
                    continue;
                }

                String note = normalize(readCell(row, header.get("note"), evaluator));

                EligibleMember member = new EligibleMember();
                member.setStudentId(studentId.isBlank() ? null : studentId);
                member.setName(name);
                member.setDepartment(department);
                member.setPhone(phone == null || phone.isBlank() ? null : phone);
                member.setEmail(email);
                member.setGeneration(generation);
                member.setAdmissionYear(admissionYear);
                member.setVerificationKey(verificationKey);
                member.setOfficerHistory(officerHistory);
                member.setNote(note.isBlank() ? null : note);
                eligibleMemberRepository.save(member);
                imported++;
            }

        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "명부 파일을 읽지 못했습니다.");
        }

        return new EligibleMemberImportResponse(imported, skipped, phoneFilled, departmentFilled, officerHistoryTooLong, "명부를 가져왔습니다.");
    }

    /**
     * POI signals "this is not a spreadsheet" (a renamed text file, a password-protected or empty
     * workbook) with unchecked exceptions, which surfaced as HTTP 500 instead of a usable message.
     */
    private static Workbook openWorkbook(InputStream inputStream) throws IOException {
        try {
            return WorkbookFactory.create(inputStream);
        } catch (RuntimeException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "명부 파일을 읽지 못했습니다. 암호가 없는 .xlsx 또는 .csv 파일인지 확인해주세요.");
        }
    }

    private Map<String, Integer> buildXlsxHeaderMap(Row row, FormulaEvaluator evaluator) {
        Map<String, Integer> header = new HashMap<>();
        for (Cell cell : row) {
            String label = normalize(readCell(row, cell.getColumnIndex(), evaluator)).toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
            if (label.equals("학번") || label.equals("학번1") || label.equals("studentid") || label.equals("student_id")) header.put("studentId", cell.getColumnIndex());
            else if (label.contains("학번")) header.putIfAbsent("studentId", cell.getColumnIndex());
            if (label.equals("이름") || label.equalsIgnoreCase("name")) header.putIfAbsent("name", cell.getColumnIndex());
            if (label.equals("전화번호") || label.contains("전화") || label.equalsIgnoreCase("phone")) header.putIfAbsent("phone", cell.getColumnIndex());
            if (label.equals("이메일") || label.equals("이메일 주소") || label.equals("email") || label.equals("e-mail")) header.putIfAbsent("email", cell.getColumnIndex());
            if (label.contains("기수")) header.putIfAbsent("generation", cell.getColumnIndex());
            if (isDepartmentHeader(label)) header.putIfAbsent("department", cell.getColumnIndex());
            if (isOfficerHistoryHeader(label)) header.putIfAbsent("officerHistory", cell.getColumnIndex());
            if (label.equals("특이사항") || label.equals("비고")) header.putIfAbsent("note", cell.getColumnIndex());
        }
        return header;
    }

    private int findXlsxHeaderRowIndex(Sheet sheet, FormulaEvaluator evaluator) {
        for (int i = 0; i <= Math.min(sheet.getLastRowNum(), 10); i++) {
            Row row = sheet.getRow(i);
            if (row == null) continue;
            for (Cell cell : row) {
                String value = normalize(readCell(row, cell.getColumnIndex(), evaluator)).toLowerCase(Locale.ROOT);
                if (value.equals("이름") || value.equalsIgnoreCase("name")) return i;
            }
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "명부 헤더를 찾지 못했습니다.");
    }

    private String readCell(Row row, Integer index, FormulaEvaluator evaluator) {
        if (index == null) return "";
        Cell cell = row.getCell(index);
        if (cell == null) return "";
        DataFormatter formatter = new DataFormatter(Locale.KOREA);
        return formatter.formatCellValue(cell, evaluator);
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    /** 명부에 적어도 될 만한 전화번호인가. 01012345678 / 0212345678 같은 국내 번호만 받는다. */
    private static final Pattern FILLABLE_PHONE = Pattern.compile("0\\d{9,10}");

    /**
     * 이미 있는 명부 행의 빈 전화번호만 파일 값으로 채운다. 아래 넷 중 하나라도 걸리면 건드리지 않는다.
     *
     * <ol>
     *   <li>파일의 이름이 명부 행의 이름과 다르면 — 학번으로 찾은 행은 이름을 대조하지 않으므로,
     *       구글 폼에 오타난 학번 하나가 남의 행에 엉뚱한 연락처를 박을 수 있다.
     *       ensureDirectMemberRosterRow 도 같은 이유로 이름을 본다.</li>
     *   <li>번호 모양이 이상하면 — 학번이 전화번호 칸에 들어왔거나 두 번호가 한 칸에 붙은 경우.
     *       한번 박히면 명부 연락처로 그대로 남는다.</li>
     *   <li>이미 번호가 있으면 — 가져오기는 기존 값을 덮어쓰지 않는다. 빈 칸 판정은 normalizePhone
     *       기준이어야 "-" 같은 값이 양쪽에서 다르게 보이지 않는다.</li>
     *   <li>같은 이름+번호 행이 이미 있으면 — V6 의 uk_eligible_members_name_phone 때문에
     *       저장이 23505 로 터지고, 가져오기 전체가 롤백되며 어느 행 때문인지도 안 나온다.</li>
     * </ol>
     *
     * @return 실제로 채웠으면 true
     */
    private boolean fillMissingPhone(EligibleMember member, String name, String phone) {
        if (phone == null || !FILLABLE_PHONE.matcher(phone).matches()) {
            return false;
        }
        if (!normalize(name).equals(normalize(member.getName()))) {
            return false;
        }
        if (!normalizePhone(member.getPhone()).isBlank()) {
            return false;
        }
        if (eligibleMemberRepository.existsByNameAndPhone(member.getName(), phone)) {
            return false;
        }
        member.setPhone(phone);
        eligibleMemberRepository.save(member);
        return true;
    }

    private boolean fillMissingDepartment(EligibleMember member, String name, String department) {
        if (department == null || !normalize(name).equals(normalize(member.getName()))) {
            return false;
        }
        if (normalizeDepartment(member.getDepartment()) != null) {
            return false;
        }
        member.setDepartment(department);
        eligibleMemberRepository.save(member);
        return true;
    }

    private void fillMissingEmail(EligibleMember member, String name, String email) {
        if (email == null || !normalize(name).equals(normalize(member.getName())) || !blank(member.getEmail())) {
            return;
        }
        member.setEmail(email);
        eligibleMemberRepository.save(member);
    }

    private Optional<EligibleMember> findExisting(String studentId, String verificationKey) {
        if (studentId != null && !studentId.isBlank()) {
            return eligibleMemberRepository.findByStudentId(studentId);
        }
        if (verificationKey != null && !verificationKey.isBlank()) {
            return eligibleMemberRepository.findByVerificationKey(verificationKey);
        }
        return Optional.empty();
    }

    /** Extract the first 10 digit sequence from a raw student ID string. */
    private String extractStudentId(String raw) {
        if (raw == null || raw.isBlank()) return "";
        Matcher m = STUDENT_ID_PATTERN.matcher(raw.replaceAll("\\s+", ""));
        return m.find() ? m.group() : raw.trim();
    }

    /** Calculate generation from student ID: first 4 digits (year) - 1966. e.g. 2026 → 60 */
    private String calculateGeneration(String studentId) {
        if (studentId == null || studentId.length() < 4) return null;
        try {
            int year = Integer.parseInt(studentId.substring(0, 4));
            return String.valueOf(year - FIRST_GENERATION_YEAR);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private String normalize(String value) {
        String trimmed = value == null ? "" : value.trim();
        return trimmed.length() > MAX_TEXT_LENGTH ? trimmed.substring(0, MAX_TEXT_LENGTH) : trimmed;
    }

    private String normalizeDepartment(String value) {
        String normalized = normalize(value);
        if (normalized.isBlank()) return null;
        return normalized.length() > 100 ? normalized.substring(0, 100) : normalized;
    }

    private String normalizeEmail(String value) {
        String normalized = value == null ? "" : value.trim();
        if (normalized.isEmpty()) return null;
        if (normalized.length() > 255 || !EMAIL_PATTERN.matcher(normalized).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이메일 형식을 확인해주세요.");
        }
        return normalized;
    }

    /** 회장단 이력: 앞뒤 공백 제거, 공백뿐이면 null, 500자 초과는 400. */
    private String normalizeOfficerHistory(String value) {
        String trimmed = value == null ? "" : value.trim();
        if (trimmed.length() > MAX_OFFICER_HISTORY) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "회장단 이력은 500자 이하로 입력해주세요.");
        }
        return trimmed.isEmpty() ? null : trimmed;
    }

    private boolean blank(String value) {
        return value == null || value.isBlank();
    }

    private static final Set<String> OFFICER_HISTORY_HEADERS = Set.of(
            "회장단이력", "회장단", "임원이력", "임원", "회장이력", "회장/부회장", "officerhistory", "officer");

    /** 공백을 지우고 소문자로 만든 머리글이 정해진 이름과 같을 때만 회장단 이력 칸이다(부분 일치로 "회장 승인일" 등이 걸리지 않게). */
    private boolean isOfficerHistoryHeader(String label) {
        String key = label.replaceAll("\\s+", "").toLowerCase(Locale.ROOT);
        return OFFICER_HISTORY_HEADERS.contains(key) || key.startsWith("만약회장또는부회장을하셨다면");
    }

    /**
     * 가져오기 칸에 명시된 기수는 학번 연도에서 계산한 기수와 3 이내로 다를 때만(늦게 가입한 경우) 정답으로 본다.
     * 그보다 크게 어긋나면 잘못 적힌 칸으로 보고 학번에서 계산한다. 학번이 없으면 명시값 그대로.
     */
    private String importGeneration(String studentId, String rawGeneration) {
        String explicit = normalizeGeneration(rawGeneration);
        if (studentId.isBlank()) {
            return explicit;
        }
        String derived = calculateGeneration(studentId);
        if (derived != null && GENERATION_PATTERN.matcher(explicit).matches()
                && Math.abs(Integer.parseInt(explicit) - Integer.parseInt(derived)) <= 3) {
            return explicit;
        }
        return derived;
    }

    private boolean isDepartmentHeader(String label) {
        if (label.contains("학번")) return false;
        return label.equals("과")
                || label.contains("학과")
                || label.contains("학부")
                || label.contains("전공")
                || label.equalsIgnoreCase("department")
                || label.equalsIgnoreCase("major");
    }

    /**
     * Digits-only, normalized to domestic 010-style form: {@code +82 10-...}/{@code 8210...}
     * become {@code 010...}, and a 10-digit {@code 10...} (leading zero stripped by a
     * spreadsheet) gets its zero back.
     */
    private String normalizePhone(String value) {
        String digits = normalize(value).replaceAll("[^0-9]", "");
        if (digits.startsWith("82") && digits.length() >= 11) {
            digits = "0" + digits.substring(2);
        }
        if (digits.matches("1[0-9]{9}")) {
            digits = "0" + digits;
        }
        return digits;
    }

    private boolean isGraduate(int admissionYear) {
        return admissionYear <= Year.now(clock).getValue() - GRADUATE_AFTER_YEARS;
    }

    private void validateGraduateVerification(String type, String value, int admissionYear) {
        String normalizedType = normalize(type).toUpperCase(Locale.ROOT);
        String normalizedValue = normalizeGeneration(value);
        if ("YEAR".equals(normalizedType)) {
            String expectedYear = String.format(Locale.ROOT, "%02d", admissionYear % 100);
            if (!TWO_DIGIT_YEAR_PATTERN.matcher(normalizedValue).matches() || !expectedYear.equals(normalizedValue)) {
                throw invalidRoster();
            }
            return;
        }
        if ("GENERATION".equals(normalizedType)) {
            String expectedGeneration = String.valueOf(admissionYear - FIRST_GENERATION_YEAR);
            if (!GENERATION_PATTERN.matcher(normalizedValue).matches() || !expectedGeneration.equals(normalizedValue)) {
                throw invalidRoster();
            }
            return;
        }
        throw invalidRoster();
    }

    /**
     * 이름과 저장된 기수가 같은 졸업생 행. 입학연도가 공식과 달라도(2학년 가입 등) 같은 사람으로 본다.
     * 같은 이름·기수의 졸업생이 둘 이상이면 누구인지 알 수 없으니 기존 행을 고르지 않는다.
     */
    private Optional<EligibleMember> findGraduateByNameAndStoredGeneration(String name, String generation) {
        String wanted = generationValue(generation);
        List<EligibleMember> rows = eligibleMemberRepository.findAllByName(normalize(name)).stream()
                .filter(row -> row.getAdmissionYear() != null && isGraduate(row.getAdmissionYear())
                        && GENERATION_PATTERN.matcher(normalizeGeneration(row.getGeneration())).matches()
                        && generationValue(row.getGeneration()).equals(wanted))
                .toList();
        return rows.size() == 1 ? Optional.of(rows.getFirst()) : Optional.empty();
    }

    /** 졸업생 가입 매칭. 기수는 명부에 저장된 기수가 정답이라 공식(입학연도-1966)이 아니라 저장값으로 비교한다. */
    private List<EligibleMember> findGraduateMatches(String normalizedName, String type, String value) {
        int admissionYear = admissionYearFromGraduateVerification(type, value);
        if (!"GENERATION".equals(normalize(type).toUpperCase(Locale.ROOT))) {
            if (!isGraduate(admissionYear)) {
                throw invalidRoster();
            }
            return eligibleMemberRepository.findAllByNameAndAdmissionYear(normalizedName, admissionYear);
        }
        String generation = generationValue(value);
        return eligibleMemberRepository.findAllByName(normalizedName).stream()
                .filter(row -> row.getAdmissionYear() != null
                        || GENERATION_PATTERN.matcher(normalizeGeneration(row.getGeneration())).matches())
                .filter(row -> {
                    int rowYear = row.getAdmissionYear() != null ? row.getAdmissionYear() : admissionYear;
                    return isGraduate(rowYear) && storedOrDerivedGeneration(row, rowYear).equals(generation);
                })
                .toList();
    }

    private String storedOrDerivedGeneration(EligibleMember member, int fallbackAdmissionYear) {
        String stored = normalizeGeneration(member.getGeneration());
        return generationValue(GENERATION_PATTERN.matcher(stored).matches()
                ? stored
                : String.valueOf(fallbackAdmissionYear - FIRST_GENERATION_YEAR));
    }

    /** "040" 과 "40" 을 같은 기수로 비교하기 위한 정규화. */
    private String generationValue(String value) {
        String digits = normalizeGeneration(value);
        return GENERATION_PATTERN.matcher(digits).matches() ? String.valueOf(Integer.parseInt(digits)) : digits;
    }

    private int admissionYearFromGraduateVerification(String type, String value) {
        String normalizedType = normalize(type).toUpperCase(Locale.ROOT);
        String normalizedValue = normalizeGeneration(value);
        if ("YEAR".equals(normalizedType)) {
            if (!TWO_DIGIT_YEAR_PATTERN.matcher(normalizedValue).matches()) {
                throw invalidRoster();
            }
            return resolveAdmissionYear(Integer.parseInt(normalizedValue));
        }
        if ("GENERATION".equals(normalizedType)) {
            if (!GENERATION_PATTERN.matcher(normalizedValue).matches()) {
                throw invalidRoster();
            }
            return Integer.parseInt(normalizedValue) + FIRST_GENERATION_YEAR;
        }
        throw invalidRoster();
    }

    private String generateGraduateAccountId(EligibleMember member) {
        return "G" + member.getAdmissionYear() + "-" + member.getId();
    }

    private String normalizeGeneration(String value) {
        return normalize(value).replaceAll("[^0-9]", "");
    }

    private Integer admissionYear(String studentId, String generation) {
        try {
            if (studentId != null && STUDENT_ID_PATTERN.matcher(studentId).matches()) {
                return Integer.parseInt(studentId.substring(0, 4));
            }
            if (generation != null && GENERATION_PATTERN.matcher(generation).matches()) {
                return Integer.parseInt(generation) + FIRST_GENERATION_YEAR;
            }
            return null;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    // Query before mutating the managed row, since a query can trigger an automatic flush.
    private void checkRosterKeyChange(EligibleMember member, String name, Integer year) {
        if (member.getVerificationKey() == null) return;
        String key = verificationKey(name, year);
        if (key == null || key.equals(member.getVerificationKey())) return;
        if (eligibleMemberRepository.findByVerificationKey(key)
                .filter(other -> !java.util.Objects.equals(member.getId(), other.getId())).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "같은 이름과 입학연도로 등록된 명부가 있습니다. 기존 행의 연락처와 가입 여부를 확인해 주세요. 동명이인이면 학번을 확인해 주세요.");
        }
    }

    private String verificationKey(String name, Integer admissionYear) {
        if (admissionYear == null) return null;
        return normalize(name).toLowerCase(Locale.ROOT) + "|" + admissionYear;
    }

    private void applyExactStudentIdentity(EligibleMember member, String studentId, String name, String generation) {
        String normalizedStudentId = normalize(studentId);
        member.setStudentId(normalizedStudentId);
        member.setName(normalize(name));
        // 기수: explicit admin input wins over the studentId-derived value (편입생 등
        // 학번 연도와 기수가 다를 수 있다). Derivation stays as the no-input default.
        String explicitGeneration = normalizeGeneration(generation);
        member.setGeneration(explicitGeneration.isBlank()
                ? calculateGeneration(normalizedStudentId)
                : explicitGeneration);
        member.setAdmissionYear(admissionYear(normalizedStudentId, null));
        if (member.getVerificationKey() != null) {
            member.setVerificationKey(verificationKey(member.getName(), member.getAdmissionYear()));
        }
    }


    private ResponseStatusException invalidRoster() {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, "명부에 등록된 학번 또는 졸업생 인증 정보와 이름을 확인해주세요.");
    }

    public record DeletedEligibleMemberSnapshot(
            Long id,
            String studentId,
            String name,
            String generation,
            String phone
    ) {
        private static DeletedEligibleMemberSnapshot from(EligibleMember member) {
            return new DeletedEligibleMemberSnapshot(
                    member.getId(),
                    member.getStudentId(),
                    member.getName(),
                    member.getGeneration(),
                    member.getPhone()
            );
        }
    }

    public record PreparedSignup(
            long eligibleMemberId,
            String studentId,
            String generation,
            Member.Role initialRole
    ) {}
}
