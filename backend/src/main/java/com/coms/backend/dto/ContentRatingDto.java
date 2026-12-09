package com.coms.backend.dto;

public final class ContentRatingDto {
    private ContentRatingDto() {}

    /** average is rounded to one decimal and null while nobody rated; mine is null for guests and members who have not rated. */
    public record Summary(Double average, int count, Integer mine) {}
    public record Entry(String id, Double average, int count) {}
    public record Score(Integer score) {}
}
