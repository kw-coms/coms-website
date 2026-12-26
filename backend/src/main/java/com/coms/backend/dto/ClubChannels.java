package com.coms.backend.dto;

import java.util.List;

/** The club channels as stored and as sent to signed-in members. {@code revision} guards against overwriting another editor. */
public record ClubChannels(int revision, List<Channel> channels) {
    /** {@code group} is MUST, ACTIVITY or OTHER. {@code id} stays while the address does, so a browser can remember what was opened. */
    public record Channel(String id, String name, String url, String description, String group) {
    }

    public record ClubChannelsUpdate(int expectedRevision, List<Channel> channels) {
    }
}
