# 함께 하는 스터디: 스터디장 중심으로 정리

## 왜

사이트의 스터디는 혼자 읽는 자료가 전부처럼 보인다. 스터디장이 사람을 모아 이끌고 자료를 올리는 스터디 모임은 `/study/groups`에 이미 있지만 메뉴에 없고, 방 안의 탭이 9개이고, 회차·자료·과제가 흩어져 있다. 새로 만들지 않고 있는 것을 고친다.

## 원칙

- 스터디장은 회차 하나를 폼 하나로 올린다. 날짜, 시각, 장소, 준비할 것, 링크, 파일, 과제.
- 부원은 방에 들어오면 다음 모임과 내가 할 일을 먼저 본다.
- 있는 기능은 없애지 않는다. 자리만 옮긴다.
- 소모임(`kind = CLUB`) 화면은 이번에 바꾸지 않는다.

## 화면

**메뉴.** 배움에 "스터디 모임"(`/study/groups`)을 넣는다. 스터디 자료 화면의 링크는 그대로 둔다.

**목록.** 내 스터디 → 모집 중 → 진행 중 → 제안 순서. 끝난 것은 접어 둔다. 내 스터디 카드에는 다음 회차와 안 한 과제를, 모집 중 카드에는 스터디장·요일과 시각·남은 자리와 신청 버튼 하나를 보인다. 신청한 사람에게는 "승인 대기"를 보인다.

**방 (참여 중).** 탭은 홈 · 회차 · 대화 · 멤버 네 개.

- 홈: 다음 모임(회차, 시각, 장소나 접속 링크, 출석이 열리면 출석 입력), 내 할 일(안 한 과제와 마감), 고정 공지, 스터디장에게는 "가입 요청 N건". 아래쪽에 공지 전체, 날짜 투표, 사진첩, 모임 정보로 가는 링크.
- 회차: 최신이 위. 카드 하나에 주제, 준비할 것, 스터디장 자료(파일과 링크), 멤버 공유 자료(작성자 이름), 과제, 출석.
- 대화, 멤버: 지금 것을 그대로 쓴다. 과목 진도도 멤버에 둔다.
- 관리: 스터디장에게만 보이는 버튼. 지금 관리 탭의 내용.

**방 (참여 전).** 탭 없이 소개, 신청 버튼, 수요조사.

옛 주소(`?notice=`, `#invite=`)는 계속 된다. 회차 알림은 `?round=<회차 id>`로 연다.

## 과제

회차마다 하나, 선택 사항이다. 부원은 "완료"를 누르고, 원하면 링크나 짧은 메모(1,000자)를 남긴다. 되돌릴 수 있고, 마감 뒤에 내면 "늦음"으로 표시한다. 파일 제출은 넣지 않는다. 필요하면 멤버 공유 자료로 올린다.

**제출 내용은 본인과 그 스터디의 스터디장만 본다.** `activity.write`를 가진 운영진도 스터디장이 아니면 못 본다. 다른 멤버에게는 완료한 사람 수만 보인다.

## 서버

마이그레이션 `V176__study_round_homework.sql`:

- `study_sessions`: `start_time VARCHAR(5)`, `place VARCHAR(200)`, `homework TEXT`, `homework_due_at TIMESTAMP`, `homework_reminded_at TIMESTAMP` (모두 NULL 허용)
- `study_session_links(session_id → study_sessions ON DELETE CASCADE, position, label VARCHAR(120), url VARCHAR(500))`, 회차당 최대 10개, `https://`만
- `study_homework_submissions(id, session_id → study_sessions ON DELETE CASCADE, student_id VARCHAR(50), note VARCHAR(1000), done_at, UNIQUE(session_id, student_id))`

회차 응답에 추가: `startTime`, `place`, `links: [{label, url}]`, `homework`, `homeworkDueAt`, `homeworkDoneCount`, `homeworkTotal`, `myHomework: {note, doneAt, late} | null`.

회차 쓰기에 추가: `startTime`, `place`, `links`, `homework`, `homeworkDueAt`. 고칠 때 값이 없으면(null) 그대로 두고 빈 문자열이나 빈 배열이면 지운다. 캐시에 남은 옛 화면이 새 값을 지우지 않게 하기 위해서다. 마감을 지우는 경우는 과제를 지우는 것과 같이 다룬다. 과제만 남기고 마감을 없앨 때는 `clearHomeworkDue: true`를 보낸다.

| 요청 | 누가 | 하는 일 |
|---|---|---|
| `DELETE /api/study-groups/{g}/sessions/{s}` | 회차를 고칠 수 있는 사람 | 출석을 시작했거나 확정된 모임이면 409. 자료는 회차 없음으로 남긴다 |
| `PUT /api/study-groups/{g}/sessions/{s}/homework/me` `{note}` | 승인된 멤버 | 완료 표시(다시 보내면 메모만 바뀌고 처음 완료 시각은 남는다. `note`가 없으면 메모도 그대로 둔다) |
| `DELETE …/homework/me` | 승인된 멤버 | 완료 취소 |
| `GET …/homework` | 그 스터디의 스터디장 | 승인된 멤버 전체의 `{profileId, name, generation, note, doneAt, late}`. 안 한 사람도 넣는다. 스터디장 본인은 뺀다 |

과제는 `STUDY`에만 있다. `CLUB`에 보내면 400. 끝난 스터디에서는 완료 표시를 받지 않는다. 확정된 모임에 묶인 회차의 열람 규칙(`StudyAttendanceService.require`)을 과제에도 똑같이 쓴다.

목록 카드에 추가: `capacity`, `memberCount`, `myStatus`(`LEADER` | `APPROVED` | `PENDING` | null), `nextRound`(내가 멤버인 스터디만), `openHomeworkCount`(나의 안 한 과제 수, 멤버만). 카드 수만큼 질의가 늘지 않게 묶어서 읽는다.

자료 응답에 올린 사람 이름과 스터디장이 올린 것인지(`byLeader`)를 넣는다. 스터디장이 바뀌면 지금 스터디장 기준이다.

알림(모두 `STUDY_ACTIVITY`, `/study/groups/{g}?round={s}`):

- 새 회차: 과제가 있으면 한 알림에 같이 적는다. 자료마다 따로 보내지 않는다. 지난 날짜의 회차를 과제 없이 기록할 때는 보내지 않는다
- 날짜·시각·장소가 바뀌었을 때, 과제가 새로 붙었을 때, 회차가 취소됐을 때
- 매일 18시: 내일까지가 마감인 과제를 아직 안 한 사람. 회차당 한 번. 마감을 바꾸면 다시 보낼 수 있다

스터디장이 자기 방을 스스로 꾸릴 수 있게 하는 것(모두 `STUDY`만):

- 스터디장도 자기 스터디를 끝낼 수 있다(`POST /api/study-groups/{g}/end`). 지금은 `activity.write`가 있어야 한다. 화면은 한 번 더 확인하고, 기록은 남는다.
- 스터디장은 자기 스터디의 자료를 누가 올렸든 지울 수 있다(`DELETE /api/files/{id}`). 고치기는 지금처럼 올린 사람과 권한 있는 임원만 한다.
- 끝난 스터디에는 자료를 올릴 수 없다(409).
- 스터디 제안이 들어오면 승인할 수 있는 사람에게 알린다. 받는 사람을 고르는 방법은 지원서 알림과 같게 한다.

홈의 "다음 모임"은 확정된 모임과 스터디장이 만든 회차를 함께 보고 가장 가까운 것 하나를 보인다. 둘이 묶여 있으면 하나로 센다.

탈퇴하면 그 사람의 제출을 지운다(`studyGroupService.deleteDataForMember`).

## 이번에 넣지 않는 것

과제 파일 제출, 과제 댓글, 회차·학기 복사, 멤버 자료 고정·숨김. 모집만 따로 닫는 단추(가입 방식을 초대 링크로 바꾸면 새 신청이 막힌다), 스터디 알림만 끄는 설정(지금은 공지 알림 설정을 같이 쓴다)도 뺀다. 쓰면서 필요해지면 더한다.
