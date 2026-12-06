-- Source: https://moducon.modulabs.co.kr/ (the stored service URL redirects there).
-- The organizer confirms 2026-12-12 from 10:00 to 18:00 Korea time.
UPDATE external_opportunities
SET published_json = REPLACE(REPLACE(published_json,
        '"eventStart":null', '"eventStart":"2026-12-12T10:00"'),
        '"eventEnd":null', '"eventEnd":"2026-12-12T18:00"'),
    draft_json = REPLACE(REPLACE(draft_json,
        '"eventStart":null', '"eventStart":"2026-12-12T10:00"'),
        '"eventEnd":null', '"eventEnd":"2026-12-12T18:00"'),
    version = version + 1
WHERE id = 96 AND source_key = 'dev-event' AND status = 'PUBLISHED'
  AND published_json LIKE '%"title":"모두콘 2026: Deeper in AI"%'
  AND published_json LIKE '%"sourceUrl":"https://service.modulabs.co.kr/r/moducon-github"%'
  AND published_json LIKE '%"eventStart":null%' AND published_json LIKE '%"eventEnd":null%';

-- Sources: https://aifactory.space/ko/competitions/9320 and
-- https://scpm.seoul.go.kr/seoul-policy/evt0327 (both confirm the final on 2026-12-18/19).
UPDATE external_opportunities
SET published_json = REPLACE(REPLACE(published_json,
        '"eventStart":null', '"eventStart":"2026-12-18"'),
        '"eventEnd":null', '"eventEnd":"2026-12-19"'),
    draft_json = REPLACE(REPLACE(draft_json,
        '"eventStart":null', '"eventStart":"2026-12-18"'),
        '"eventEnd":null', '"eventEnd":"2026-12-19"'),
    version = version + 1
WHERE id = 99 AND source_key = 'dev-event' AND status = 'PUBLISHED'
  AND published_json LIKE '%"title":"2026 서울 야간경제 활성화 해커톤 (Dopamine Seoul 24)"%'
  AND published_json LIKE '%"sourceUrl":"https://aifactory.space/ko/competitions/9320"%'
  AND published_json LIKE '%"eventStart":null%' AND published_json LIKE '%"eventEnd":null%';
