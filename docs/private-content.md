# 회원 전용 자료 (스터디, CTF, 알고리즘)

이 저장소는 누구나 볼 수 있습니다. 회원에게만 보여 주는 스터디 자료와 CTF 문제는 비공개 저장소 [`kw-coms/coms-content`](https://github.com/kw-coms/coms-content)에 둡니다. 여기에는 어느 버전을 쓰는지만 `private-content.lock`에 적습니다.

| 사이트 작업 폴더 | 내용 |
| --- | --- |
| `backend/src/main/resources/study-lessons/` | 스터디 단원 HTML |
| `backend/src/main/resources/ctf/` | CTF 문제 JSON과 첨부 파일 |
| `runner/algorithms/` | 비공개 저장소의 `algorithms/catalog.json` (80000~89999번 지문, 예제, 채점 케이스) |

신규 알고리즘 문제는 이 카탈로그에만 추가합니다. 회원용 API는 예제만 공개하고 채점 케이스는 러너에서만 읽습니다. 실수로 올리려 하면 커밋, push, PR 검사가 `members-only`로 막습니다.

정답은 비공개 저장소에도 넣지 않습니다. 서버에만 둡니다([서버 전용 정답 자료](server-only-answers.md)).

## 처음 한 번

`kw-coms` 조직의 회원이어야 합니다.

```bash
gh auth login && gh auth setup-git   # GitHub에 로그인합니다
npm run content                      # 세 폴더를 채웁니다
```

`git pull` 뒤에 `private-content.lock`이 바뀌었으면 `npm run content`를 다시 실행합니다. 저장하지 않은 수정이 있으면 덮어쓰지 않고 멈춥니다. 다만 2026-12-24 전에 만든 브랜치로 옮기면 git이 두 폴더를 옛 내용으로 덮습니다. 고친 것이 있으면 먼저 저장하고 옮기세요.

자료 없이도 `npm run dev`로 화면을 고칠 수 있습니다. 백엔드 실행, `npm test`, Playwright에는 필요합니다.

## 자료를 고칠 때

1. 해당 폴더의 파일을 평소처럼 고치고 테스트합니다.
2. `scripts/private-content.sh save "바꾼 내용"`을 실행합니다. 비공개 저장소에 올리고 `private-content.lock`을 새 버전으로 바꿉니다.
3. `private-content.lock`을 커밋하고 PR을 올립니다. 병합되어 배포될 때 사이트가 바뀝니다.

파일을 지운 채로 저장하면 지워질 파일을 보여 주고 멈춥니다. 정말 지우려면 앞에 `COMS_CONTENT_DELETE=1`을 붙입니다. 그사이 다른 사람이 먼저 저장했으면 멈추고 알려 줍니다. 그 사람의 PR이 병합된 뒤에 이어서 합니다. 그래야 검토하지 않은 자료가 함께 배포되지 않습니다. `private-content.lock`에는 비공개 저장소의 `main`에 있는 커밋만 쓸 수 있습니다. 거기에 직접 push해도 `private-content.lock`이 바뀌기 전에는 사이트에 반영되지 않습니다.

## CI와 서버

- CI는 저장소 비밀값 `COMS_CONTENT_KEY`(Actions와 Dependabot 양쪽)로, 서버는 `~/.ssh/id_ed25519_coms_content`로 읽습니다. 둘 다 `coms-content` 하나만 **읽을 수 있는** 배포 키입니다.
- 배포는 이미지를 만들기 전에 자료를 받습니다. 받지 못하면 배포가 멈추고 돌고 있던 사이트는 그대로 남습니다. 한 번 받은 버전은 서버의 `~/.cache/coms-content.git`에 있어서 되돌릴 때 다시 받지 않습니다.
- 포크에서 온 PR은 이 키를 쓸 수 없어 테스트가 실패합니다. 운영진이 코드를 확인한 뒤 브랜치를 이 저장소로 옮겨 올립니다.

키를 바꿀 때는 새 키를 만들어 `coms-content`의 Settings → Deploy keys에 쓰기 권한 없이 더하고, 비밀값이나 서버 파일을 바꾼 다음 옛 키를 지웁니다.

## 알아 둘 것

- 2026-12-24 전의 자료는 이 저장소의 옛 커밋에 남아 있습니다. 여기서 지키는 것은 그 뒤에 새로 쓰거나 고친 자료입니다.
- 실패한 테스트의 로그는 공개 CI에 남습니다. 그래서 화면 기록(`test-results/`)은 올리지 않습니다. 새 테스트에서 자료의 긴 글을 그대로 비교하거나 출력하지 않습니다.
- `src/pages/study/exercises/`의 기존 연습 문제 글은 화면 코드에 들어가므로 공개입니다.
