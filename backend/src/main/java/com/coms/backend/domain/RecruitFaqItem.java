package com.coms.backend.domain;

import jakarta.persistence.*;

@Entity
@Table(name = "recruit_faq_items")
public class RecruitFaqItem {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, length = 200)
    private String question;
    @Column(nullable = false, length = 1000)
    private String answer;
    @Column(name = "sort_order", nullable = false)
    private int sortOrder;

    protected RecruitFaqItem() {}

    public RecruitFaqItem(String question, String answer, int sortOrder) {
        this.question = question;
        this.answer = answer;
        this.sortOrder = sortOrder;
    }

    public String getQuestion() { return question; }
    public String getAnswer() { return answer; }
}
