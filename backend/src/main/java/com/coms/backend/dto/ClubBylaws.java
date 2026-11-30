package com.coms.backend.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** 회지 부록에 싣는 회칙 본문(한 줄에 한 문단). */
public record ClubBylaws(@NotNull @Size(max = 50_000) String text) {}
