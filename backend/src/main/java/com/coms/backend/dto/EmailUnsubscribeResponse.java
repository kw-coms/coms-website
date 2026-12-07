package com.coms.backend.dto;

import java.util.List;

/** What an unsubscribe link turns off: category labels, and whether it covers every email category. */
public record EmailUnsubscribeResponse(List<String> categories, boolean all) {
}
