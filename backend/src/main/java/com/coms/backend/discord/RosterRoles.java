package com.coms.backend.discord;

import com.coms.backend.domain.EligibleMember;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

record RosterRoles(String generation, String status, String department) {
    RosterRoles(String generation, String status) { this(generation, status, null); }

    private static String departmentName(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String name = raw.trim().replaceFirst("^(정과원|정보과학교육원|광운대 정보과학교육원)\\s*[·:/-]?\\s*", "정과원 · ");
        return switch (name) {
            case "컴퓨터정보공학", "컴퓨터정보공학과" -> "컴퓨터정보공학부";
            default -> name;
        };
    }

    static RosterRoles from(EligibleMember row, int year) {
        String id = Objects.toString(row.getStudentId(), "");
        String digits = Objects.toString(row.getGeneration(), "").trim().replaceFirst("기$", "").trim();
        int n = digits.matches("[0-9]{1,3}") ? Integer.parseInt(digits) : 0;
        Integer admission = row.getAdmissionYear();
        if (admission == null && id.matches("[0-9]{10}|G[0-9]{4}-[0-9]+")) {
            admission = Integer.parseInt(id.startsWith("G") ? id.substring(1,5) : id.substring(0,4));
        }
        if (admission == null && n > 0) admission = 1966 + n;
        if (admission == null || admission < 1966 || admission > year || (!digits.isEmpty() && n == 0))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "명부 확인이 필요합니다.");
        if (n == 0) n = admission - 1966;
        if (n < 1 || n > year - 1966) throw new ResponseStatusException(HttpStatus.CONFLICT);
        String status = switch (row.getAcademicStatus()) {
            case STUDENT -> "재학생";
            case GRADUATE -> "졸업생";
            case AUTO -> admission <= year - 7 ? "졸업생" : "재학생";
        };
        return new RosterRoles(n + "기", status, departmentName(row.getDepartment()));
    }
}
