# 테마 스크롤 홈 공용 키트

폴리오 스크롤 홈(`themes/folio/FolioScroll.tsx`)에서 뽑은 공용 부품. 새 테마의 스크롤 홈(`scenes` 레이아웃)은 이 키트 위에 얹고, 모양만 자기 것으로 만든다.

## 새 테마 추가 절차

1. `src/pages/home/themes/<theme>/<Theme>Scroll.tsx` 를 만들고 `export default` 한다. props 는 FolioScroll 과 같다: `{ member, settings, activity, recentActivity }`.
2. `src/pages/home/themes/registry.ts` 의 `SCROLL_HOMES` 에 한 줄 추가: `<theme>: lazy(() => import('./<theme>/<Theme>Scroll'))`. HomeView 는 건드리지 않는다. 등록 안 된 테마는 지금처럼 공용 scenes 홈을 그린다.
3. 스타일은 `src/styles/theme-<theme>-scroll.css` (파일과 `index.css` import 는 미리 만들어 두었다). 모든 선택자는 `:root[data-appearance-theme='<theme>']` 아래에 둔다. 다른 테마와 공용 스타일을 건드리지 않는다.
4. 폴리오처럼 "정렬 레이아웃"(`layout-aligned*.css`) 토큰을 쓰고 싶으면 `utils/themeColors.ts` 의 `APPEARANCE_LAYOUT_THEMES` 에 넣는다. 대부분은 필요 없다.

## 내보내는 것

| 파일 | 내용 |
|---|---|
| `useHomeData.ts` | `useHomeData()`: 공개 데이터 전부. `useRecruit(settings)`: 모집 상태. `shortDate()`. |
| `summaries.ts` | `summarizeTimeline`, `projectMix`, `STATUS_LABEL`, `FOUNDED_YEAR`(1969), `studyMap()`(로드맵 묶음과 간선), `FOLIO_SCROLL_SECTIONS`(폴리오 섹션 목록, 참고용). |
| `Count.tsx` | `Count`(숫자 한 번 올라감), `Settle`(문장 속 숫자를 올림). 최종 숫자는 항상 DOM 에 있다. |
| `useScroll.ts` | `useWide`(>=700px), `useNear`(곧 보일 때 true), `useReveal`(모션 허용 여부와 이미 보인 섹션), `useScrollLoop`(rAF 한 개로 진행률 기록). |
| `canvasLoop.ts` | `createCanvasLoop`: 캔버스 수명 주기만(DPR 상한, 화면 밖/탭 숨김 정지, 프레임 시간 단계 조절, 정지 화면). 그림은 테마가 `draw` 로 준다. |
| `JudgePanel.tsx` | 진짜 채점기(샌드박스 + 러너 + 판정). `auto` 면 방문당 한 번 스스로 돈다. `prefix` 로 클래스 접두어를 바꾼다. `JUDGE_EVENT`(`fs:judge`)를 window 로 쏜다. |
| `JudgeStill.tsx` | 같은 클래스 훅의 정적 판. 채점기가 올라오는 동안, 모션 끔, 폰에서 쓴다. |

### 데이터 모양 (`useHomeData()` 반환)

- `problemCount`: 숫자. 빌드 때 고정된 알고리즘 문제 수(지금 712). `scripts/gen-problem-index.mjs` 가 만들고 `tests/studyProblemIndex.test.mjs` 가 어긋남을 잡는다. 첫 화면부터 있으니 올리는 숫자도 처음부터 준비돼 있다.
- `ctfList`: `listCtfChallenges` 결과 배열. 개수는 `ctfList.length`, 분야 수는 `new Set(ctfList.map(c => c.category)).size`. `ctf.isPending` 동안은 자리만 잡고 숨긴다.
- `allProjects`: `HomeProject[]` = `{ id, title, eyebrow, category, categoryName, description, madeBy, linkUrl, displayUrl, viewCount, images: [{id,url}] }`. 부원 앱. 지금 사진이 있는 앱은 없다(전부 로그인 필요라 캡처도 못 했다). 이미지 없는 앱은 글자 카드로 보인다.
- `mix`: `[{ name, count }]` 앱 분야별 개수.
- `summary`: `summarizeTimeline` 결과 `{ total, live, planned, done, term, rows: [{ id, title, kind, status: 'live'|'planned'|'done', when }] }`. 예: `term: '2026 2학기'`. 게스트 타임라인에는 날짜가 없는 항목이 많다. `when` 이 비면 아무것도 쓰지 않는다.
- `latestNotice`: `{ id, title, createdAt } | undefined`. `covers`, `publicAlbums`, `photoTotal`: 공개 앨범.
- `tracks`: `[{ id, title, chapters }]` 스터디 트랙(STUDIES + studyOutline). `studyMap()` 은 `ROADMAP_TRACKS` 5개 묶음과 `ROADMAP_EDGES` 13개 간선(`{from,to,cross,why}`).
- `rollGo`: 숫자들이 함께 올라가도 되는 신호. API 를 기다리되 700ms 가 지나면 true.
- `useRecruit(settings)`: `{ recruit: { label, ... }, cohortState: '26-2기 모집 중', periodIsDefault }`. `periodIsDefault` 면 기간 문장을 사실처럼 찍지 않는다.

### 선택 블록 (`useHomeData().blocks`)

자료가 있을 때만 그리는 블록들. 값이 `null` 이면 그 블록은 DOM 에 없어야 한다. 테마 쓰는 사람에게: **홈은 요약이 null 이 아닐 때만 블록을 그리고, 빈 자리나 제목을 남기지 않는다.** 로딩 중, 실패, 빈 목록은 모두 `null` 이다(에러 박스 없음). 운영진이 내용을 올리면 코드 수정 없이 나타난다.

| `blocks.*` | 요약 함수 (`summaries.ts`) | 반환 | 없을 때(null) |
|---|---|---|---|
| `albums` | `summarizeAlbums(albums, max=6)` | `{ photos: {albumId, photoId, title, to}[], photoTotal } \| null` (`photoUrl(photoId,'thumb')` 로 그림) | 사진(표지)이 있는 공개 앨범이 없음 |
| `records` | `summarizeRecords(overview, max=3)` | `{ total, latest: {id,title,date,kind}[], to } \| null` | 기록 0건 |
| `cohorts` | `summarizeCohorts(cards)` | `{ oldest, newest, generations, members, to } \| null` (개인 이름 없음) | 부원이 있는 기수가 없음 |
| `hackathon` | `summarizeHackathon(events)` | `{ id, title, state, status, to } \| null` (가장 최근 대회) | 대회 없음 |
| `sponsors` | `summarizeSponsors(groups)` | `{ count, sponsors: {name, logoUrl, href}[], to } \| null` (`logoUrl` 은 `sponsorImageSrc` 로) | 보이는 후원사 없음 |
| `notices` | `summarizeNotices(list, max=2)` | `{ id, title, date, to }[] \| null` | 공개 공지 없음 |

데이터 출처는 모두 게스트가 읽는 공개 API(`/api/albums`, `/api/records`, `/api/cohorts`, `/api/hackathon/events`, `/api/sponsors`, `/api/notices`). 임원·행사·월간 일정은 로그인이 필요해 키트에 없다.

## 소유자 피드백에서 온 규칙 (어기면 되돌린다)

1. 진짜 데이터만. 없는 값은 만들지 말고 "없음"을 말하거나 뺀다. 가짜 수치, 가짜 활동, 가짜 앱 금지.
2. 소개 문장과 버튼은 첫 프레임부터 보인다. 애니메이션이 끝나야 보이는 구조 금지.
3. 제목은 잘린 채 멈추지 않는다. 스크롤을 멈춘 어느 지점에서도 글자가 온전해야 한다.
4. 숫자는 첫 페인트에 준비돼 있다(`Count` 의 sizer 가 폭을 잡는다). 늦게 와서 레이아웃이 밀리면 안 된다.
5. 다이어그램에 가짜 관계를 그리지 않는다. 선은 `ROADMAP_EDGES` 에 있는 것만.
6. 장면 길이는 빡빡하지도 비어 보이지도 않게. 한 화면에 한 가지 말, 장면 사이에 빈 화면 없음.
7. 모션은 진짜여야 한다: 스크롤에 묶인 변화, 채점기가 돌 때 반응하는 배경. 장식만 있는 반짝임은 안 된다.
8. 라이트 모드를 따로 설계한다. 다크 색을 뒤집은 것이 아니다. `data-theme-mode='dark'` 아니면 라이트다. 두 모드 모두 대비를 잰다.
9. 모션 줄이기, 라이트(lite), 데이터 절약은 완성된 정적 페이지를 그대로 보여 준다. `useCalm()` 이 true 면 `data-motion` 을 켜지 않고, 캔버스는 정지 화면 한 장.
10. 레이아웃 이동 없음, 키보드·스크린리더 순서는 DOM 순서 그대로, 눌리는 것은 44px 이상.
11. 폰(<700px)은 더 가벼운 판: 핀 고정 없음, 캔버스 입자 절반, 채점기는 `JudgeStill compact` + "문제 열기" 링크.

## 성능 기준과 측정

- 스크롤 동안 쓰는 것은 CSS 변수(`--fs-p`, `--sp` 등)뿐. transform, opacity, clip-path 로만 반영해 레이아웃을 일으키지 않는다. rAF 는 하나, 읽기 먼저 쓰기 나중.
- 캔버스: DPR 상한 1.15, 화면 밖과 탭 숨김에서 정지, 프레임이 26ms 를 넘는 상태가 1.6초 가면 단계를 낮춘다. 그리기 평균은 `window.__fsField.ms`(폴리오 기준 약 0.36ms/프레임).
- 헤드리스 측정(폴리오): 1440px p50 16.7ms, p95 33.3ms, 390px p95 16.8ms. 실제 GPU 측정은 아직 없다. `rec6.mjs` 가 프레임 시간 표본을 함께 뽑는다.
- 예산(제안, 폴리오 실측 기준): 폴리오보다 나빠지지 않을 것. 1440px p95 33.3ms, 폰 p95 16.8ms 를 넘기지 않는다.

## 실제 게스트 데이터로 미리보기

로그인 없이 공개 API 만 읽는 읽기 전용 프록시가 있다.

```
PWA_DISABLE=1 npm run build
node <scratchpad>/preview/serve.mjs <worktree>/dist 4303   # 포트는 워크트리마다 다르게
```

GET/HEAD 만 실서버로 넘기고 나머지는 405 다. 브라우저에서 테마를 켜려면 localStorage 에 `kwcoms-appearance-theme:v1=<theme>`, `kwcoms-home-layout:v1=scenes`, `kwcoms-theme-mode:v2=dark|light`, `kwcoms-intro-seen:v1=1`, `kwcoms-intro-style:v1=off` 를 넣는다.

스크롤 영상: `rec6.mjs <w> <h> <dark|light> <tag> [step]`(Playwright, `OUT` 환경변수에 영상·스틸·프레임 표본 저장), 한 번에 세 벌은 `recall6.sh <outdir>`. 테마 값은 스크립트 안의 `folio` 를 바꿔 쓴다.

## 검증

`tests/e2e/folio-scroll.spec.js`(18개)가 폴리오 동작을 지킨다. 새 테마도 같은 항목(첫 프레임의 소개·버튼, 숫자, 모션 끔, 폰)을 `tests/e2e/<theme>-scroll.spec.js` 로 만든다. 단위: `node scripts/run-unit-tests.mjs folioScrollData`.

## 지금 네 테마의 홈은 이렇게 그려진다

- 공통: `HomeView` 가 `scenes` 면 공용 장면(Opening, Members, Manifesto, Activities, Projects, Recruit), `compact` 면 `CompactHome`.
- 터미널·레트로·청사진: 공용 Opening 에 `.home-mode-*` 크롬을 입힌 것(`home-theme-layouts.css`). 터미널은 명령창 + 디렉터리, 레트로는 창 틀 + 폴더 목록 + 툴바, 청사진은 왼쪽 도면 + 좌표 + 메모 패널.
- 403호: 청사진 구조 위에 제도 선·mono 주석·빨간 연필 하나(`theme-room403.css`). `drawingHero` 일 때 `Room403Slot`(방 도면)이 히어로.
- 스타일 파일: 색·배경 토큰 `appearance-themes.css`, 홈 구조 `home-theme-layouts.css`, 홈 밖 페이지 구조 `site-theme-layouts.css`, 403호 덮어쓰기 `theme-room403.css`(맨 마지막). 폴리오는 `theme-folio.css` + `folio-scroll.css`.
- 건드리면 안 되는 것: 위 네 파일의 기존 선택자(스크롤 홈이 아닌 compact 홈과 모든 내부 페이지가 쓴다), 토큰 이름(`--app-*`, `--al-*`), `data-appearance-theme` / `data-theme-mode` / `data-appearance-layout` 속성 약속, 푸터·내비 표면 규칙. 스크롤 홈 스타일은 새 `theme-<theme>-scroll.css` 안에서만 쓰고 `.fs-*` 클래스를 재사용하거나 덮어쓰지 않는다(폴리오 전용).
