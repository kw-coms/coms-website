package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

/** A team member of a record: linked to a club member when there is one, otherwise just a name. */
@Entity
@Table(name = "club_record_members", indexes = {
        @Index(name = "idx_club_record_members_record", columnList = "record_id"),
        @Index(name = "idx_club_record_members_member", columnList = "member_id")
})
public class ClubRecordMember {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "record_id", nullable = false)
    private Long recordId;

    @Column(name = "member_id")
    private Long memberId;

    @Column(name = "display_name", nullable = false, length = 60)
    private String displayName;

    @Column(nullable = false)
    private int position;

    public Long getId() { return id; }
    public Long getRecordId() { return recordId; }
    public void setRecordId(Long recordId) { this.recordId = recordId; }
    public Long getMemberId() { return memberId; }
    public void setMemberId(Long memberId) { this.memberId = memberId; }
    public String getDisplayName() { return displayName; }
    public void setDisplayName(String displayName) { this.displayName = displayName; }
    public int getPosition() { return position; }
    public void setPosition(int position) { this.position = position; }
}
