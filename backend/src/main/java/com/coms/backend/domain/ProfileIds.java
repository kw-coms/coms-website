package com.coms.backend.domain;

import java.security.SecureRandom;
import java.util.function.Predicate;

/**
 * The public address of a member's profile ("/members/k7m2xq9p4d"): random, so it says nothing about the student id,
 * the join order or how many members there are. Ten characters from an alphabet without look-alikes (no 0 1 i l o u);
 * the first is always a letter, so an id can never be mistaken for a student id, which starts with a digit.
 */
public final class ProfileIds {
    private static final String LETTERS = "abcdefghjkmnpqrstvwxyz";
    private static final String ALPHABET = LETTERS + "23456789";
    public static final int LENGTH = 10;
    public static final String PATTERN = "[abcdefghjkmnpqrstvwxyz][abcdefghjkmnpqrstvwxyz23456789]{9}";
    private static final SecureRandom RANDOM = new SecureRandom();

    private ProfileIds() {}

    public static String random() {
        StringBuilder id = new StringBuilder(LENGTH).append(LETTERS.charAt(RANDOM.nextInt(LETTERS.length())));
        while (id.length() < LENGTH) id.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        return id.toString();
    }

    /** A fresh id that {@code taken} does not know, trying again on a collision. */
    public static String next(Predicate<String> taken) {
        for (int attempt = 0; attempt < 20; attempt++) {
            String id = random();
            if (!taken.test(id)) return id;
        }
        throw new IllegalStateException("no free profile id");
    }

    public static boolean isValid(String value) {
        return value != null && value.matches(PATTERN);
    }
}
