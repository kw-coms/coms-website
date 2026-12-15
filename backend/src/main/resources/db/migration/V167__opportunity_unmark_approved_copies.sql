-- Until 2026-12 every approval marked the public copy as hand-edited ("manual"), so a later source change
-- always waited for review. Operators approved the collected notices as shown (none edited, none ignored),
-- so clear that mark, also on unpublished rows whose draft keeps it: the copies follow their source again. From now on only an approval that changes a
-- field is marked. V138's two verified event dates stay protected by OpportunityStore.verifiedEventDatesFromV138.
UPDATE external_opportunities
   SET published_json = REPLACE(published_json, ',"manual":true', ''),
       draft_json = REPLACE(draft_json, ',"manual":true', '')
 WHERE published_json LIKE '%,"manual":true%' OR draft_json LIKE '%,"manual":true%';
