package com.coms.backend.service;

import com.coms.backend.dto.ContentRatingDto.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Locale;

/**
 * Member ratings (1~10) of learning content. Kinds are an allowlist: add a constant to Kind and a case to
 * exists/requireEligible to open CTF or ALGORITHM later; the table and the API do not change.
 */
@Service
@Transactional(readOnly = true)
public class ContentRatingService {
    /** A member may rate a unit once this share of its chapters is done. */
    static final int MIN_PERCENT = 50;

    enum Kind { UNIT }

    private final JdbcClient jdbc;
    private final StudyCourseProgressService progress;

    public ContentRatingService(JdbcClient jdbc, StudyCourseProgressService progress) {
        this.jdbc = jdbc;
        this.progress = progress;
    }

    public Summary summary(String kind, String id, String studentId) {
        Kind k = kind(kind);
        requireTarget(k, id);
        return read(k, id, studentId);
    }

    /** Every rated target of one kind, so a list page needs one request, not one per row. */
    public List<Entry> list(String kind) {
        Kind k = kind(kind);
        return jdbc.sql("SELECT target_id, AVG(score), COUNT(*) FROM content_ratings WHERE target_kind = :kind GROUP BY target_id ORDER BY target_id")
                .param("kind", k.name())
                .query((rs, n) -> new Entry(rs.getString(1), round(rs.getDouble(2)), rs.getInt(3))).list();
    }

    @Transactional
    public Summary rate(String kind, String id, String studentId, Score request) {
        Kind k = kind(kind);
        requireTarget(k, id);
        if (request == null || request.score() == null || request.score() < 1 || request.score() > 10)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "평점은 1점부터 10점까지 남길 수 있어요.");
        requireEligible(k, id, studentId);
        int updated = jdbc.sql("UPDATE content_ratings SET score = :score, updated_at = CURRENT_TIMESTAMP WHERE student_id = :studentId AND target_kind = :kind AND target_id = :id")
                .param("score", request.score()).param("studentId", studentId).param("kind", k.name()).param("id", id).update();
        if (updated == 0) {
            jdbc.sql("INSERT INTO content_ratings (student_id, target_kind, target_id, score, created_at, updated_at) VALUES (:studentId, :kind, :id, :score, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)")
                    .param("studentId", studentId).param("kind", k.name()).param("id", id).param("score", request.score()).update();
        }
        return read(k, id, studentId);
    }

    @Transactional
    public Summary remove(String kind, String id, String studentId) {
        Kind k = kind(kind);
        requireTarget(k, id);
        jdbc.sql("DELETE FROM content_ratings WHERE student_id = :studentId AND target_kind = :kind AND target_id = :id")
                .param("studentId", studentId).param("kind", k.name()).param("id", id).update();
        return read(k, id, studentId);
    }

    private Summary read(Kind k, String id, String studentId) {
        record Agg(double average, int count) {}
        Agg agg = jdbc.sql("SELECT COALESCE(AVG(score), 0), COUNT(*) FROM content_ratings WHERE target_kind = :kind AND target_id = :id")
                .param("kind", k.name()).param("id", id)
                .query((rs, n) -> new Agg(rs.getDouble(1), rs.getInt(2))).single();
        Integer mine = studentId == null ? null : jdbc.sql("SELECT score FROM content_ratings WHERE student_id = :studentId AND target_kind = :kind AND target_id = :id")
                .param("studentId", studentId).param("kind", k.name()).param("id", id)
                .query(Integer.class).optional().orElse(null);
        return new Summary(agg.count() == 0 ? null : round(agg.average()), agg.count(), mine);
    }

    private static Double round(double value) {
        return BigDecimal.valueOf(value).setScale(1, RoundingMode.HALF_UP).doubleValue();
    }

    private static Kind kind(String raw) {
        try {
            return Kind.valueOf(raw.toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    private void requireTarget(Kind k, String id) {
        boolean known = switch (k) {
            case UNIT -> progress.chapterTotal(id) > 0;
        };
        if (!known) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    private void requireEligible(Kind k, String id, String studentId) {
        switch (k) {
            case UNIT -> {
                int total = progress.chapterTotal(id);
                if (progress.chaptersDone(studentId, id) * 100 < total * MIN_PERCENT)
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "강의를 절반 이상 학습하면 평점을 남길 수 있어요.");
            }
        }
    }
}
