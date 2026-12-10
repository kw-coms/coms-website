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
    public record Person(String profileId, String generation, String name) {}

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

    /**
     * The person to link for a name that was shown: only when the record points at a real member and the shown name
     * is that member's own name (a typed-in label, an old snapshot or a withdrawn member stays plain text).
     */
    public static Person named(Person person, String shownName) {
        return person != null && person.name() != null && person.name().equals(shownName) ? person : null;
    }

    /** The same lookup for records that hold the member's row id instead of the student id. */
    public Map<Long, Person> ofIds(Collection<Long> memberIds) {
        Set<Long> ids = memberIds.stream().filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Long, Person> result = new HashMap<>();
        if (ids.isEmpty()) {
            return result;
        }
        for (Member member : members.findAllById(ids)) {
            result.put(member.getId(), person(member));
        }
        return result;
    }

    private static Person person(Member member) {
        return new Person(member.getProfileId(),
                CommunityDisplayNames.generationNumber(member.getGeneration(), member.getStudentId()), member.getName());
    }

    public Map<String, Person> of(Collection<String> studentIds) {
        Set<String> ids = studentIds.stream().filter(Objects::nonNull).collect(Collectors.toSet());
        Map<String, Person> result = new HashMap<>();
        if (ids.isEmpty()) {
            return result;
        }
        for (Member member : members.findByStudentIdIn(ids)) {
            result.put(member.getStudentId(), person(member));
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
