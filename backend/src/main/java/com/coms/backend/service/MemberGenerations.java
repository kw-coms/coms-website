package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * The 기수 that goes in front of a member's name ("60기 홍길동"), looked up for a whole list in one query. Same rule as
 * the community names ({@link CommunityDisplayNames}): the stored generation, else the one the student id implies,
 * else none. A student id with no member row (withdrawn) has no entry.
 */
@Component
public class MemberGenerations {
    private final MemberRepository members;

    public MemberGenerations(MemberRepository members) {
        this.members = members;
    }

    public Map<String, String> of(Collection<String> studentIds) {
        Set<String> ids = studentIds.stream().filter(Objects::nonNull).collect(Collectors.toSet());
        Map<String, String> result = new HashMap<>();
        if (ids.isEmpty()) {
            return result;
        }
        for (Member member : members.findByStudentIdIn(ids)) {
            String generation = CommunityDisplayNames.generationNumber(member.getGeneration(), member.getStudentId());
            if (generation != null) {
                result.put(member.getStudentId(), generation);
            }
        }
        return result;
    }

    public String of(String studentId) {
        return studentId == null ? null : of(Set.of(studentId)).get(studentId);
    }
}
