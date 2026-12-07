package com.coms.backend.service;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class CtfCommentTrimTest {
    @Test void trimsAsciiUnicodeSpacesAndBomFromBothEnds() {
        assertThat(CtfService.trimEdges("﻿　  좋은 문제\t\n　")).isEqualTo("좋은 문제");
        assertThat(CtfService.trimEdges("　　")).isEmpty();
        assertThat(CtfService.trimEdges("가 나")).isEqualTo("가 나");
    }

    @Test void longSpaceRunWithTrailingTextStaysLinear() {
        String hostile = " ".repeat(2_000_000) + "x";
        long start = System.nanoTime();
        assertThat(CtfService.trimEdges(hostile)).isEqualTo("x");
        assertThat(System.nanoTime() - start).isLessThan(2_000_000_000L);
    }
}
