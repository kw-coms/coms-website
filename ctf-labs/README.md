# CTF 웹 랩 (ctf-labs)

라이브 랩의 이미지 소스입니다(설계: [`docs/ctf-live-labs.md`](../docs/ctf-live-labs.md) §7·§9 PR 8). 랩마다 작은 HTTP 앱이고, 가르치려는 약점이 **하나**입니다. 이 디렉터리에는 개념과 방어만 있고 풀이는 없습니다(풀이는 `secrets/answers/ctf-lab-solvers/`, git 밖).

| labId | 문제(challengeId) | 개념 → 방어 |
|---|---|---|
| `web-search-output` | `web-search-output` | 출력 자리별 이스케이프, CSP |
| `web-login-query` | `web-login-query` | 파라미터 바인딩 |
| `web-object-ref` | `web-object-ref` | 서버 쪽 소유자 검사 |
| `web-session` | `web-session` | 로그인 뒤 세션 번호 재발급 |
| `web-file-download` | `web-file-download` | 경로 정규화 뒤 기준 폴더 확인, 허용 목록 |
| `web-csrf` | `web-csrf` | CSRF 토큰, Origin 검사, SameSite |
| `web-ssrf` | `web-ssrf` | 허용 목록, 주소로 푼 뒤 내부 대역 검사, 이동마다 재검사 |
| `web-error-debug` | `web-error-debug` | 일반화된 운영 오류, 비밀을 응답에 넣지 않기 |
| `web-jwt-claim` | `web-jwt-claim` | 서명은 숨김이 아님 → 토큰에 비밀을 넣지 않기, 서버 쪽 세션이나 JWE |
| `web-idor-api` | `web-idor-api` | 무작위 번호는 접근 통제가 아님 → 모든 입구(화면, API, 내보내기)에서 소유자 검사 |
| `web-sqli-double-decode` | `web-sqli-double-decode` | 검사 뒤 다시 디코딩 → 정확히 한 번 디코딩한 뒤 검사, 파라미터 바인딩 |
| `web-jwt-none` | `web-jwt-none` | 토큰 header의 alg를 믿음 → 서버가 알고리즘 고정(HS256), none 거절 |
| `web-sourcemap` | `web-sourcemap` | 공개된 소스맵과 숨긴 화면 → 소스맵 비공개, 숨긴 화면도 서버에서 권한 확인 |
| `web-cors` | `web-cors` | 끝부분 비교로 Origin 반사와 자격 증명 허용 → 정확히 같은 문자열의 허용 목록 |
| `web-open-redirect` | `web-open-redirect` | return_to를 앞부분 문자열로 검사 → 파싱한 origin 정확 비교, 등록한 콜백 전체 일치, 상대 경로만 |
| `crypto-padding-oracle` | `crypto-padding-oracle` | 구분되는 복호화 오류 → AEAD(AES-GCM), 일반화된 오류, encrypt-then-MAC |
| `crypto-prefix-hash` | `crypto-prefix-hash` | SHA-256(비밀 ‖ 메시지) 서명 → HMAC-SHA256, 상수 시간 비교 |
| `crypto-predictable-token` | `crypto-predictable-token` | 예측 가능한 생성기(java.util.Random) → CSPRNG, 긴 일회용 만료 토큰, 횟수 제한 |

## 이미지

`Dockerfile.web` 하나로 만듭니다. 서버에서 직접 빌드하고(`docker run --pull never`), 이름은 `coms-ctflab-<labId>:<tag>`입니다.

```sh
docker build --build-arg LAB=web-search-output -f ctf-labs/Dockerfile.web -t coms-ctflab-web-search-output:1 ctf-labs
```

- 빌드는 공식 `node:24-alpine`, 최종 단계는 `FROM scratch`입니다. node 실행 파일, 그것이 링크하는 musl·libstdc++·libgcc, 랩 파일만 들어 있습니다. 셸, 패키지 관리자, curl이 없고 `VOLUME`도 없으며 `USER 65532:65532`입니다.
- node는 `--permission`으로 시작합니다. 랩은 자기 파일과 `/run/flag`만 읽고 `/run/lab`에만 쓰며, 다른 프로세스나 worker를 만들 수 없습니다. `--disable-proto=delete`로 `Object.prototype.__proto__`를 없앱니다.
- 플래그는 `/run/flag`에서 시작할 때 한 번 읽습니다. 환경변수, 명령행, 이미지에는 없습니다. 상태는 메모리에만 두고 늘어나는 저장소마다 상한이 있습니다(`web-session`의 세션 256개 등).
- `node:sqlite`의 파일 DB는 `--permission`을 우회하므로 랩은 `:memory:` DB만 씁니다.
- 소켓은 `/run/lab/lab.sock`, 그룹이 쓸 수 있게 0660입니다. 링크와 리다이렉트는 상대 경로입니다(nginx가 id 뒤의 경로만 넘깁니다).
- 랩 페이지는 무엇을 배우는지를 항상 보여 주고, 플래그를 준 뒤에만 방어 설명을 보여 줍니다.

## 검사

- `scripts/test-ctf-web-labs.sh`(CI "Production images build & boot"): 이미지가 빌드되고, labd의 `runArgs` 그대로 뜨고, 소켓에 `GET /`가 200으로 답하고, 셸이 없고, 볼륨이 없고, uid 65532이고, 이미지에 `COMS{`가 없고, 정직한 요청(과 일부러 틀린 요청) 200여 개에 플래그가 안 나오고, 메모리가 96 MiB 아래인지 봅니다.
- `node scripts/check-ctf-lab-solvers.mjs`: 비공개 풀이가 있는 PC에서만 돕니다(CI 아님). 임의의 가짜 플래그로 랩을 띄우고 풀이가 `solved`를 내는지만 봅니다. 풀이는 플래그를 출력하지 않습니다.

## 오라클 랩

위 표의 `crypto-*` 랩은 `kind: oracle`(메모리 128 MiB)입니다. 질의 상한(분당, 전체)을 랩 메모리 안에서 세므로(`_common/caps.mjs`, nginx가 쿠키를 지우므로 우회할 수단이 없음) 넘으면 429와 남은 대기 시간을 줍니다. 순수 논리는 `logic.mjs`에 있고 `tests/ctfOracleLab*.test.mjs`가 시험합니다. 방어 설명은 풀린 뒤에만 보입니다.
