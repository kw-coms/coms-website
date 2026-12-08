package com.coms.backend.service;

import com.coms.backend.domain.RecruitFaqItem;
import com.coms.backend.repository.RecruitFaqItemRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;

@Service
public class RecruitFaqService {
    @io.swagger.v3.oas.annotations.media.Schema(name = "RecruitFaqItem")
    public record Item(String question, String answer) {}

    private final RecruitFaqItemRepository repository;

    public RecruitFaqService(RecruitFaqItemRepository repository) {
        this.repository = repository;
    }

    @Transactional(readOnly = true)
    public List<Item> list() {
        return repository.findAllByOrderBySortOrderAscIdAsc().stream().map(i -> new Item(i.getQuestion(), i.getAnswer())).toList();
    }

    /** 목록 전체를 새 순서로 바꾼다. 검증은 컨트롤러의 요청 제약이 맡는다. */
    @Transactional
    public List<Item> replace(List<Item> items) {
        repository.deleteAllInBatch();
        List<RecruitFaqItem> rows = new ArrayList<>();
        for (int i = 0; i < items.size(); i++) rows.add(new RecruitFaqItem(items.get(i).question().strip(), items.get(i).answer().strip(), i));
        repository.saveAll(rows);
        return list();
    }
}
