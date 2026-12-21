package com.coms.backend.discord;

import com.coms.backend.domain.EligibleMember;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

record RosterRoles(String generation, String status) {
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
        return new RosterRoles(n + "기", admission <= year - 7 ? "졸업생" : "재학생");
    }
}
