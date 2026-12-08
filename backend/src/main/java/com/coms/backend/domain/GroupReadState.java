package com.coms.backend.domain;

import jakarta.persistence.*;

@Entity
@Table(name = "group_read_states", uniqueConstraints = @UniqueConstraint(name = "uk_group_read_state", columnNames = {"group_id", "member_id"}))
public class GroupReadState {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @Column(name = "group_id", nullable = false) private Long groupId;
    @Column(name = "member_id", nullable = false) private Long memberId;
    @Column(name = "last_read_message_id", nullable = false) private long lastReadMessageId;
    public Long getId() { return id; }
    public Long getGroupId() { return groupId; }
    public void setGroupId(Long value) { groupId = value; }
    public Long getMemberId() { return memberId; }
    public void setMemberId(Long value) { memberId = value; }
    public long getLastReadMessageId() { return lastReadMessageId; }
    public void setLastReadMessageId(long value) { lastReadMessageId = value; }
}
