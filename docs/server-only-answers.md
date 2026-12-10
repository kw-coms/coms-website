# 서버 전용 정답 자료

저장소가 공개되어 있어서, 정답과 직결되는 자료는 **서버의 `secrets/answers/` 디렉터리에만** 둡니다. git에는 올리지 않습니다(`.gitignore`가 `secrets/`와 아래 파일들을 막고, 배포의 `git clean`도 `secrets/`를 지우지 않습니다). 예전 커밋에 남은 복사본은 그대로입니다. 지금 main에 없고, 앞으로 들어오지 않게 하는 것이 목표입니다.

## 무엇이 어디에 있나

| 파일 (`secrets/answers/` 아래) | 쓰는 곳 | 내용 |
| --- | --- | --- |
| `ctf-digests.json` | backend | `{ "<문제 id>": "<SHA-256 hex>" }` 한 겹짜리 객체. 값은 `SHA-256(id + "\n" + 플래그)` |
| `answers.json` | study-runner | 내장 연습 문제의 공식 풀이(`scripts/gen-judge-answers.mjs`가 만듭니다) |
| `case-gens-ref/<번호>.ref.py` | 관리자 작업 PC | 숨은 케이스의 기대 출력 지문을 만드는 참조 풀이. 서버 컨테이너는 읽지 않습니다 |

`docker-compose.yml`은 컨테이너마다 **필요한 파일 하나만** 읽기 전용으로 마운트합니다. `backend`에는 `ctf-digests.json`, `coms-study-runner`에는 `answers.json`입니다. 러너는 신뢰할 수 없는 코드를 실행하므로 CTF 해시 파일과 `case-gens-ref/`는 러너 안에서 아예 보이지 않습니다. 호스트 경로는 `COMS_ANSWERS_DIR`로 바꿉니다(기본 `./secrets/answers`). **마운트 전에 두 파일을 먼저 만들어 두세요.** 호스트에 파일이 없으면 Docker가 그 자리에 디렉터리를 만드는데, 앱은 디렉터리나 읽을 수 없는 경로를 "파일 없음"과 똑같이 처리합니다(경고, 줄어든 동작, 종료 없음). 파일을 교체할 때는 제자리에서 내용을 덮어쓰세요(`mv`로 바꾸면 컨테이너가 옛 파일을 계속 봅니다). 바꾼 뒤 해당 컨테이너를 다시 시작합니다.

## 권한 (채점 코드가 정답을 못 읽게)

학습자가 낸 코드는 러너 컨테이너 안에서 uid/gid 10100, 보조 그룹 없이 돕니다. 마운트한 파일은 그 uid가 읽을 수 없어야 합니다.

```sh
cd <배포 디렉터리>/secrets/answers
sudo chown root:root answers.json        && sudo chmod 0600 answers.json
sudo chown root:101  ctf-digests.json    && sudo chmod 0640 ctf-digests.json   # 101 = backend의 spring 그룹
```

- `answers.json`: 러너 서버(컨테이너 root, 소유자)만 읽습니다. 작업 UID는 못 읽습니다. 그룹·다른 사용자가 읽을 수 있으면 러너가 시작할 때 `answers-file-exposed` 경고를 남깁니다.
- `ctf-digests.json`: backend(gid 101)만 읽습니다(러너에는 마운트되지 않습니다).
- `runner/test/toolchain.mjs`의 "mounted server-only answers cannot be read by a job"이 이것을 확인합니다(`runner/README.md`의 `docker run`에 `answers.json`을 마운트해서 실행).

## 파일이 없으면

앱은 멈추지 않고 줄어든 상태로 뜹니다. 반대 순서(파일이 있는데 옛 코드)는 옛 코드가 파일을 무시합니다.

- **`ctf-digests.json` 없음/읽기 실패/형식 오류**: 서버가 뜨고 문제 목록은 그대로 보입니다. 시작할 때 경고를 한 번 남기고(해시 값은 남기지 않음), 답이 없는 문제의 제출은 "채점을 준비하고 있어요" (HTTP 503)로 답합니다. 오답으로 세지 않고 정답 여부도 알려 주지 않습니다. 파일에 있는 id가 문제에 없으면 무시하고 개수만 경고합니다.
- **`answers.json` 없음/형식 오류**: 러너는 경고를 한 번 남기고 시작합니다. "답 보기"는 공개된 답이 하나도 없는 것처럼 동작하고 채점에는 영향이 없습니다.

## CTF 문제 추가하기

1. 문제 JSON(`backend/src/main/resources/ctf/*.json`)을 **`answerDigest` 없이** 커밋합니다. (`tests/serverOnlyAnswers.test.mjs`가 이 키가 들어오면 실패합니다.)
2. 내 PC에서 해시를 만듭니다. 플래그는 화면에 나오지 않고(터미널에서는 입력이 가려집니다) 출력은 한 줄입니다.

   ```sh
   node scripts/ctf-digest.mjs <문제 id>
   ```
3. 출력된 줄(`"<id>": "<hex>"`)을 서버의 `secrets/answers/ctf-digests.json`에 더하고 backend를 다시 시작합니다. 그 전까지 이 문제는 목록에 보이지만 제출은 "채점 준비 중"으로 답합니다.

## 참조 풀이·공식 풀이 추가·변경

- **공식 풀이(`answers.json`)**: 풀이는 문제 소스(`src/pages/study/...`의 `solution`)에 있습니다. `node --import tsx scripts/gen-judge-answers.mjs <서버 정답 디렉터리>`로 다시 만들고 서버에 올린 뒤 runner를 다시 시작합니다. 검증은 `COMS_ANSWERS_DIR=<디렉터리> node scripts/run-unit-tests.mjs judgeAnswers`.
- **숨은 케이스 참조 풀이(`<번호>.ref.py`)**: 서버 디렉터리의 `case-gens-ref/`에 둡니다. 지문을 다시 만들 때는 `COMS_REFS_DIR=<디렉터리>/case-gens-ref node scripts/gen-hidden-cases.mjs <번호>`(또는 `--refs <디렉터리>`). 레시피(`runner/case-gens/<번호>.mjs`)와 `numbered-hidden.json`은 그대로 저장소에 둡니다.

## 처음 한 번 옮기기

예전 자료가 아직 git에 있는 체크아웃에서(`git show`로 읽으므로 이 변경 뒤에도 됩니다):

```sh
node scripts/export-server-answers.mjs <출력 디렉터리> [git-ref=origin/main]
```

**이 변경이 병합된 뒤에는 기본값 `origin/main`에 자료가 없으므로**, 병합 이전 커밋을 ref로 줘야 합니다(예: 병합 커밋의 첫 번째 부모 `git rev-parse <병합 커밋>^1`). 자료가 없는 ref는 아무것도 쓰지 않고 이유를 알려 주며 종료합니다. 자료가 있으면 `ctf-digests.json`, `answers.json`, `case-gens-ref/`를 모드 0600(디렉터리 0700)으로 만들고 개수만 출력합니다. 서버로 옮긴 뒤 위 권한 절의 모드대로 맞춥니다.

## 백업

이 파일들은 더 이상 git에 없으므로 **서버 디스크가 유일한 사본**입니다. `secrets/answers/` 전체를 운영 백업(DB 백업과 같은 곳, 접근 제한 있게)에 포함하세요. 잃어도 `answers.json`은 소스에서 다시 만들 수 있지만, `ctf-digests.json`의 해시는 플래그를 아는 사람이 `scripts/ctf-digest.mjs`로 문제마다 다시 계산해야 하고, 참조 풀이는 다시 쓸 수 없으면 숨은 케이스 지문을 갱신할 수 없습니다.

## CI가 확인하는 것, 못 하는 것

CI에는 `secrets/`가 없습니다. 테스트는 실제 자료 없이(테스트 안에서 만든 가짜 플래그와 작은 고정 파일로) 돕니다. 다만 서버 전용이 된 만큼 CI가 볼 수 있는 범위가 줄었습니다. `tests/judgeHidden.test.mjs`는 참조 풀이가 없으면 레시피가 입력 지문·케이스 수·모양을 그대로 재현하는지만 확인하고, 기대 출력 지문의 재계산은 `COMS_REFS_DIR`가 있을 때만 합니다(없으면 건너뛰고 이유를 출력). `tests/judgeAnswers.test.mjs`도 서버의 `answers.json`과 소스의 일치 비교는 `COMS_ANSWERS_DIR`가 있을 때만 합니다. 이 자료를 바꾼 뒤에는 위 환경 변수로 로컬에서 한 번 돌리세요.
