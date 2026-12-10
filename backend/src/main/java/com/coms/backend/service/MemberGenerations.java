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
    /** What a name needs to be shown and linked: the public profile id and the 기수 (null when there is none). */
    public record Person(String profileId, String generation) {}

    private final MemberRepository members;

    public MemberGenerations(MemberRepository members) {
        this.members = members;
    }

    public static String gen(Map<String, Person> people, String studentId) {
        Person person = people.get(studentId);
        return person == null ? null : person.generation();
    }

    public static String pid(Map<String, Person> people, String studentId) {
        Person person = people.get(studentId);
        return person == null ? null : person.profileId();
    }

    public Map<String, Person> of(Collection<String> studentIds) {
        Set<String> ids = studentIds.stream().filter(Objects::nonNull).collect(Collectors.toSet());
        Map<String, Person> result = new HashMap<>();
        if (ids.isEmpty()) {
            return result;
        }
        for (Member member : members.findByStudentIdIn(ids)) {
            result.put(member.getStudentId(), new Person(member.getProfileId(),
                    CommunityDisplayNames.generationNumber(member.getGeneration(), member.getStudentId())));
        }
        return result;
    }

    public String of(String studentId) {
        return studentId == null ? null : gen(of(Set.of(studentId)), studentId);
    }

    public String profileId(String studentId) {
        return studentId == null ? null : pid(of(Set.of(studentId)), studentId);
    }
}
