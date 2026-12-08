package com.coms.backend.dto;

import java.util.List;

public record WeeklyDigestSection(String key, String title, List<WeeklyDigestItem> items) {}
