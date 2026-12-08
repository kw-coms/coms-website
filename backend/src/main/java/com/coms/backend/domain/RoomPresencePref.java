package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** A member's choice to show as just "회원" in the room list. */
@Entity
@Table(name = "room_presence_pref")
public class RoomPresencePref {
    @Id
    @Column(name = "member_id")
    private Long memberId;

    @Column(name = "hide_name", nullable = false)
    private boolean hideName;

    protected RoomPresencePref() {}

    public RoomPresencePref(Long memberId, boolean hideName) {
        this.memberId = memberId;
        this.hideName = hideName;
    }

    public Long getMemberId() { return memberId; }
    public boolean isHideName() { return hideName; }
    public void setHideName(boolean hideName) { this.hideName = hideName; }
}
