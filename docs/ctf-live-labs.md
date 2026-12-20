# CTF 라이브 랩 인프라·격리 설계 (초안)

대상 브랜치는 `feat/ctf-live-labs`이고, 이 문서는 설계만 다룹니다. 공격 절차, 페이로드, 풀이 경로는 쓰지 않았고 랩별로 나중에 따로 씁니다.

## 0. 먼저 확인한 사실

- `/ctf-lab/`은 서비스 워커 제외 목록에만 들어 있습니다(`vite.config.js:105-107`). `nginx.frontend.conf`, `docker-compose.yml`, `docs`에는 아직 `ctf-lab` 항목이 없어서, 프록시와 컨테이너는 전부 새로 만듭니다.
- 메인 사이트 세션 쿠키 이름은 `accessToken`이 아니라 `token`입니다. `Path=/`이고 HttpOnly입니다(`backend/src/main/java/com/coms/backend/controller/AuthController.java:268-271`). 같은 파일의 `refreshToken`은 `Path=/api/auth/refresh`라서 랩 경로로는 가지 않습니다. 쿠키 이름을 하나만 지우지 말고 `Cookie` 헤더 전체를 비웁니다.
- 재사용할 패턴은 다음과 같습니다.
  - `nginx.frontend.conf:338-355`: `/lab/_auth`가 backend `/api/auth/me`로 가는 `auth_request`입니다. 응답의 `X-Member-Id` 등을 `auth_request_set`으로 받습니다(`:288-291`, `:397-398`).
  - `nginx.frontend.conf:316`: unix 소켓으로 `proxy_pass`합니다.
  - `docker-compose.yml:190-250`: `coms-study-runner` 하드닝 세트입니다. `network_mode: none`, `read_only`, `cap_drop ALL`, seccomp, `mem_limit`, `pids_limit`, `ipc: private`, 소켓 볼륨을 씁니다.
  - `nginx.frontend.conf:199-221`: `sandbox` CSP를 쓰는 location 패턴입니다.
  - `nginx.frontend.conf:11-30`: `limit_req`가 `auth_request`보다 먼저 돕니다. 이 구조를 따릅니다.
- 현재 채점은 `SHA-256(id + "\n" + flag)`와 `item.answerDigest()`를 비교합니다(`backend/src/main/java/com/coms/backend/service/CtfService.java:249`, `:327`). 플래그 형식은 `COMS\{[a-z0-9_]{3,80}}`입니다(`:42`). 이 방식은 문제당 플래그가 하나뿐이라, 인스턴스별 플래그에는 그대로 못 씁니다(§5).
- 스파이크(`/private/tmp/claude-501/s/046009990130/scratchpad/spike/spike.mjs`)는 `CSP: sandbox allow-scripts allow-forms` 문서가 쿠키 읽기, 쓰기, 저장소, `fetch(credentials)`에서 어떻게 동작하는지 보는 스크립트입니다. 파일에는 결과가 기록돼 있지 않습니다. 이 설계의 쿠키·저장소 방어 가정은 PR 1의 Playwright 테스트로 다시 고정합니다.

## 1. 전체 구조

```
브라우저 ── 호스트 nginx ── coms-frontend(nginx) ──auth_request──> backend /api/ctf/labs/authz
                                     │
                                     └─ unix 소켓(공유 볼륨, ro) ──> 랩 컨테이너 (network_mode: none)
backend ──unix 소켓+공유 비밀──> coms-labd (인스턴스 시작/중지/청소, 유일한 docker 권한자)
```

- **새 구성요소는 `coms-labd` 하나입니다.** 컨테이너를 만들고 지우는 일만 하는 작은 데몬(Node 22 이상, 서버는 Ubuntu apt `nodejs`)입니다.
  - 호스트 상시 서비스(systemd)로 두는 것을 권장합니다. 전용 비특권 계정이 docker를 쓰고, `labd.sock`을 `0660`으로 열어 backend 컨테이너의 그룹에만 허용합니다.
  - docker 소켓을 backend나 frontend 컨테이너에 마운트하는 일은 없습니다.
  - labd는 인터넷에서 닿는 포트가 없습니다.
  - 허용 동작은 `start(labId, instanceId, flag)`, `stop(instanceId)`, `list`, `pressure`, 네 가지입니다.
  - labd는 이미지 화이트리스트(`coms-ctflab-<labId>:<tag>`, 로컬 빌드만)만 실행합니다. 임의 이미지나 옵션은 받지 않습니다. 그래서 backend가 뚫려도 호스트 권한까지 가려면 labd의 화이트리스트 API를 한 번 더 넘어야 합니다.
  - 구현(PR 5): `labd/labd.mjs`, 설치와 되돌리기는 `labd/deploy/README.md`입니다. 요청마다 본문의 HMAC-SHA256을 붙이고, labd는 MAC이 없거나 틀린 요청, 30초 넘은 요청, 4KB 넘는 본문을 거절합니다.
  - backend 쪽은 `LabdClient`입니다. 소켓은 `coms.ctf.labd-socket`(기본 `/run/coms-labd/labd.sock`), 비밀은 `coms.ctf.labd-secret-file`(환경변수 `COMS_CTF_LABD_SECRET_FILE`, 기본 `/etc/coms-labd/labd-secret`)입니다. 원본은 호스트의 `/etc/coms-labd/labd-secret`(`root:coms-labd` `0640`) 하나이고, backend에는 그 디렉터리 `/etc/coms-labd`를 같은 경로로 읽기 전용 마운트합니다(파일 하나가 아니라 디렉터리인 이유는 §10). 비밀이 없거나 32바이트보다 짧으면 시작은 503입니다.
  - 요청 본문에는 `nonce`(무작위 16바이트 hex)도 넣습니다. 같은 밀리초에 같은 `stop`이나 `list`를 두 번 보내도 labd가 재전송으로 거절하지 않습니다.
  - `start`는 45초까지 기다립니다(labd는 40초 안에 답합니다). `stop`과 `list`는 20초입니다.
  - compose(PR 6, `docker-compose.yml`)
    - backend: `/run/coms-labd`와 `/etc/coms-labd`를 같은 경로로 읽기 전용 마운트합니다. 환경변수는 `CTF_LABS_ENABLED`(기본 `false`), `CTF_LAB_MAX_GLOBAL`(기본 8), `COMS_CTF_LABD_SOCKET`, `COMS_CTF_LABD_SECRET_FILE`입니다. 뒤의 둘은 두 마운트의 경로로 고정합니다.
    - frontend: `/run/coms-ctflab`를 읽기 전용, `rprivate`로 마운트합니다. 이 경로는 호스트에서 따로 붙는 tmpfs이고, 컨테이너는 만들어질 때 붙어 있던 마운트만 읽기 전용으로 봅니다. 나중에 붙은 tmpfs는 보이지 않습니다(실측). `rslave`라면 보이기는 하지만 컨테이너 안에서 쓰기가 됩니다(실측). 부팅 때는 마운트 유닛이 docker보다 먼저이고, 설치는 tmpfs를 붙인 뒤 frontend를 다시 만듭니다. 그래서 규칙은 하나입니다: 돌고 있는 호스트에서 `/run/coms-ctflab`를 다시 붙였으면 coms-frontend를 다시 만듭니다(`labd/deploy/README.md`).
    - 세 경로 모두 `create_host_path`입니다. labd가 없는 서버에서도 compose up이 실패하지 않고 빈 디렉터리가 생깁니다(§10).
  - 그룹은 compose `group_add`로 주지 않고 이미지에 넣습니다. 둘 다 실측했습니다.
    - nginx worker는 `initgroups()`로 nginx 계정의 그룹만 남겨 `group_add`를 잃습니다(master에만 남습니다). `Dockerfile.frontend`가 nginx를 gid 65532(`coms-ctflab`) 그룹에 넣습니다.
    - backend 앱은 `su-exec spring`으로 돌고 su-exec도 `group_add`를 버립니다. `backend/Dockerfile`이 spring을 gid 64990(`coms-labd`) 그룹에 넣습니다. `docker exec coms-backend id`가 root로 나오는 것은 exec한 셸입니다.
- **인스턴스 레지스트리는 Postgres 테이블 `ctf_lab_instance`입니다.**
  - 컬럼은 `id`(16hex), `member_id`, `lab_id`, `created_at`, `expires_at`, `last_seen_at`, `state`, `running_member_id`입니다(V170). `state`는 `starting`/`running`/`stopped`입니다. `starting`은 PR 5가 더했고(V172), `running`과 같이 회원의 자리와 전역 개수를 차지합니다.
  - 회원당 실행 1개는 DB가 강제합니다. H2에는 부분 유니크 인덱스가 없어서, 실행 중일 때만 `member_id`를 담는 `running_member_id`에 `UNIQUE`와 `CHECK`를 겁니다.
  - 시작은 `ctf_lab_start_lock`의 한 행(V171)을 `FOR UPDATE`로 먼저 잡습니다. 그래서 시간당 횟수와 전역 개수를 세고 넣는 일이 한 번에 하나씩 일어나고, 동시에 시작해도 상한을 넘지 않습니다.
  - 멈춘 인스턴스는 `expires_at`을 멈춘 시각으로 당깁니다. 끝난 시각은 `min(expires_at, last_seen_at + 15분)`입니다.
  - 상태를 한곳(DB)에만 두고, labd는 컨테이너 라벨로 실제 상태를 맞춥니다. 재시작 때 DB에 없는 컨테이너는 정리합니다.
- **프록시 경로는 `/ctf-lab/i/<16hex>/...`입니다.** 소켓은 `/run/coms-ctflab/<id>/lab.sock`입니다. nginx는 `location ^~ /ctf-lab/` 안에서 요청줄 그대로의 경로(`$request_uri`)가 `/ctf-lab/i/<16자리 소문자 hex>/`로 시작하는지 보고, 캡처한 id만 소켓 경로에 넣습니다(§4). `..`나 `/`가 소켓 경로에 들어갈 수 없습니다. 이 규칙은 `scripts/test-ctf-lab-nginx.sh`가 실제 nginx로 고정합니다.
  - 인스턴스마다 디렉터리를 두는 이유(PR 5): 컨테이너는 마운트된 디렉터리 안에만 소켓을 만들 수 있습니다. `/run/coms-ctflab` 전체를 마운트하면 랩이 다른 랩의 소켓을 보고 붙을 수 있으므로, labd가 `<id>/` 하나만 컨테이너의 `/run/lab`으로 바인드합니다. labd도 같은 규칙을 씁니다: id가 16자리 소문자 hex가 아니면 거절하고, 만든 경로가 `/run/coms-ctflab` 바로 아래가 아니면 거절합니다(`labd/labd.mjs`의 `instanceDir`).
  - 소켓의 그룹: 랩 프로세스(uid·gid 65532)가 `lab.sock`을 `0660`으로 만듭니다. 호스트에서 gid 65532는 `coms-ctflab` 그룹이고, frontend 이미지가 nginx를 이 gid의 그룹에 넣어 붙습니다(PR 6, `group_add`는 worker에서 사라집니다). `/run/coms-ctflab`과 `<id>/`는 `coms-labd:coms-ctflab` `0750`입니다(`labd/deploy/coms-labd.tmpfiles.conf`).
  - 랩이 소켓을 만들면 labd는 **먼저** 디렉터리를 `0750`으로 닫습니다. 그다음 디렉터리에 `lab.sock` 하나만 있는지, 그것이 링크가 아닌 소켓인지, 소유자가 65532인지 확인하고, 그 뒤에야 접속해 봅니다. 하나라도 어긋나면 컨테이너를 지우고 실패로 답합니다.
    - 닫기 전에 확인하면, 랩이 확인과 접속 사이에 `lab.sock`을 `../<다른 id>/lab.sock`을 가리키는 링크로 바꿔 nginx를 다른 회원의 랩으로 보낼 수 있습니다. 닫은 뒤에는 랩이 그 디렉터리에서 아무것도 만들거나 바꾸거나 지울 수 없습니다. 호스트 `/run`에 파일을 더 만들 수도 없습니다.
    - labd가 다시 시작할 때와 1분마다 도는 청소도 살아 있는 컨테이너마다 같은 닫기와 확인을 하고, 어긋나면 중지합니다.
  - 닫기 전에는 랩이 디렉터리에 쓸 수 있어서, labd가 들어갈 수 없는 하위 디렉터리를 남길 수 있습니다. 그래서 `/run/coms-ctflab`는 따로 붙인 8 MB·inode 1024개 tmpfs입니다(`labd/deploy/run-coms\x2dctflab.mount`). 절반을 넘으면 labd가 새 시작을 거절하고, 지우지 못한 인스턴스는 로그에 한 번 남겨 root가 지웁니다.

## 2. 인스턴스 모델

**멤버별 인스턴스(비공유)로 갑니다.** 플래그를 인스턴스별로 만들고, 서로의 상태(세션, DB 변조)를 건드릴 수 없게 하려는 것입니다. 공유 인스턴스는 한 사람의 변조가 모두에게 보이고 플래그도 공유되므로 쓰지 않습니다.

| 항목 | 값 (환경변수로 조정) |
|---|---|
| 멤버당 동시 실행 | 1 (새로 시작하면 이전 것을 중지) |
| 전역 동시 실행 | 합계 8. 종류별 상한(웹 6, 오라클 4, 네트워크 4)은 아직 없습니다. 랩이 종류별로 여러 개 생기면 backend와 labd에 함께 더합니다 |
| 유휴 만료 | 15분 (마지막 프록시 요청 기준, nginx 로그가 아니라 `authz` 호출로 `last_seen_at` 갱신) |
| 절대 수명 | 60분, 연장 불가 (다시 시작은 가능) |
| 시작당 이미지 | 랩당 이미지 1개, 읽기 전용 |

- **수명주기:** `요청 → authz/쿼터 검사 → DB 행 INSERT(state=starting) → labd start → 헬스 확인(소켓 응답) → running → 만료 또는 중지 → labd stop → 행 state=stopped`.
  - PR 2~4에는 labd가 없어서 행을 바로 `running`으로 넣었습니다. `starting` 상태는 PR 5가 labd와 함께 더합니다(V172).
  - 헬스 확인은 labd의 `start` 안에서 합니다(PR 5). labd가 랩 소켓 디렉터리를 가진 쪽이라, backend에 랩 소켓 마운트를 주지 않아도 됩니다. `start`는 소켓 디렉터리를 닫고 확인한 뒤(§1), 랩 소켓이 HTTP 요청에 한 바이트라도 답할 때까지(최대 10초) 기다렸다가 성공을 돌려주고, 답이 없으면 컨테이너를 지우고 실패를 돌려줍니다.
  - `start` 전체는 40초 안에 답합니다(대기, 이미지 확인, `docker ps`, `docker run`, 준비를 합쳐 35초, 실패 정리 5초). backend는 45초까지 기다립니다. 한쪽을 바꾸면 다른 쪽도 맞춥니다.
  - 진행 중인 `start`에 `stop`이 오면 `start`를 취소합니다. `docker run`이 늦게 끝나 컨테이너가 생겨도 지웁니다.
- **청소:** backend 스케줄러가 1분마다 만료분을 중지합니다. labd 자체에도 같은 일을 하는 안전망을 둡니다(backend가 죽어도 컨테이너가 남지 않게).
  - backend는 `starting`을 시작 시각(`created_at`)부터 2분 동안만 자리로 셉니다. 그 뒤에도 `starting`이면 청소가 끝냅니다.
  - labd가 실습을 띄운 뒤 DB가 실패하면, 행을 끝내고(DB가 받아 주면) 컨테이너를 멈추고 503으로 답합니다.
  - 한 번의 청소에서 labd 호출이 한 번 실패하면(꺼졌거나 시간 초과) 그 회차는 labd를 더 부르지 않습니다. DB 쪽 끝내기는 그대로 하고, 남은 컨테이너는 다음 회차가 다시 시도합니다.
- **자원 한도(컨테이너당)**

  | 항목 | 값 |
  |---|---|
  | `mem_limit` / `memswap_limit` | 96m (오라클 128m, 네트워크 랩 192m) |
  | `cpus` | 0.25 |
  | `pids_limit` | 64 |
  | `read_only` | true |
  | `tmpfs` | `/tmp`, 16m, `noexec,nosuid,nodev` |
  | 권한 | `cap_drop: ALL`, `no-new-privileges`, 비root uid 고정 |
  | seccomp | 러너의 `runner/seccomp.json`을 기본으로 하되, 비root에 맞게 더 줄입니다. |
  | `ipc` | `private` |
  | `network_mode` | `none` |
  | 로그 | json-file, `max-size 1m`, `max-file 2` |

  - 쓰기가 필요한 랩의 SQLite 같은 상태는 tmpfs 안에 둡니다. 종료하면 사라집니다.
  - 합계 상한은 약 1.2GB입니다(8 × 약 150MB). 전체 합산 상한은 `coms-labs.slice`(systemd `MemoryMax=2G`, `CPUQuota=100%`)로 한 번 더 막습니다. 11GB 여유 중 메인 사이트가 쓰는 부분을 침범하지 않게 하는 안전선입니다.
  - labd는 이 슬라이스 밖(`system.slice`)에서 자기 상한(`MemoryMax=384M`)과 `OOMScoreAdjust=0`으로 돕니다. 랩이 슬라이스를 다 채워도 labd와 청소가 굶거나 OOM으로 죽지 않습니다.
  - 컨테이너마다 `--shm-size 1m`, `--ulimit nofile=1024:1024`, `core=0:0`, `memlock=65536:65536`을 더 겁니다. `VOLUME`을 선언한 이미지는 실행하지 않습니다.
- **네트워크:** 랩 컨테이너는 NIC가 없습니다. nginx와는 공유 볼륨의 unix 소켓으로만 통신합니다. docker 네트워크도 만들지 않고 호스트 포트도 열지 않습니다. 그래서 외부로 나가는 길과 다른 랩, backend, DB로 가는 길이 모두 없습니다. 소켓은 랩 그룹(gid 65532, 호스트의 `coms-ctflab`) `0660`이고, nginx가 이 gid를 받아 붙습니다(§1).

## 3. 메인 사이트와의 격리

1. **쿠키 제거 (nginx, 랩 location 전용).** 아래 네 가지를 함께 둡니다.
   - `proxy_set_header Cookie ""`
   - `proxy_set_header Authorization ""`
   - `proxy_set_header X-Real-IP`, `X-Forwarded-For`, `X-Member-*` 등 신뢰 헤더를 직접 지정
   - `proxy_set_header Host "lab"` (고정)

   `/lab/_auth` 서브요청은 쿠키를 backend에만 전달하고(`nginx.frontend.conf:341`) 랩 요청에는 전달하지 않습니다. 헤더는 허용 목록 방식으로 새로 씁니다.

   구현(PR 6): 랩 요청은 `proxy_pass_request_headers off`입니다. 클라이언트 헤더 중 `Content-Type`, `Accept`, `Origin`만 넘기고 `Host`는 `lab`으로 고정합니다. 그래서 위의 `Cookie`, `Authorization`과 함께 `X-Lab-Id`, `X-Member-*`, `X-Real-IP`, `X-Forwarded-*`도 랩에 가지 않고, nginx도 신원 헤더를 붙이지 않습니다. 랩이 다른 요청 헤더가 필요하면 이 목록에 더합니다(민감 경로). 경로는 id 뒤의 부분을 클라이언트가 보낸 그대로(쿼리 포함) 넘깁니다.
2. **응답 쪽 차단.** 랩이 만든 `Set-Cookie`, `Access-Control-*`, `Clear-Site-Data`, `Link`, `Refresh`를 `proxy_hide_header`로 지웁니다. PR 6에서 더한 것:
   - nginx가 붙이는 `Cache-Control`, `Referrer-Policy`, `X-Content-Type-Options`의 랩 쪽 값을 지웁니다. 두 값이 나란히 가면 브라우저에 따라 랩 쪽이 이길 수 있습니다.
   - 사이트 origin 전체에 남는 `Strict-Transport-Security`(`max-age=0`이면 사이트의 HSTS가 지워집니다), `Alt-Svc`, `NEL`, `Report-To`, `Accept-CH`, `Critical-CH`, `Set-Login`을 지웁니다.
   - 서비스 워커 범위를 넓히는 `Service-Worker-Allowed`, 따로 보고를 보내는 `Content-Security-Policy-Report-Only`와 `Reporting-Endpoints`를 지웁니다.
   - **1xx는 502로 바꿉니다.** nginx는 upstream의 1xx를 중간 응답으로 다루지 않고 최종 응답처럼 보낸 뒤 나머지 바이트를 그대로 흘립니다. 브라우저는 1xx를 중간 응답으로 보고 그 뒤 바이트를 진짜 응답으로 읽으므로, 랩이 `103` 뒤에 자기 상태 줄과 헤더를 보내면 위의 지우기와 CSP를 모두 건너뜁니다(리뷰 실측: 사이트 origin에 쿠키, HSTS `max-age=0`). 그래서 공식 이미지에 든 njs를 불러와(`Dockerfile.frontend`의 `load_module`) 랩 location에 `js_header_filter ctflab.noInterim`(`ctflab.js`)을 둡니다. 1xx는 502가 되고, 뒤의 바이트는 그 502의 본문일 뿐이며 헤더는 nginx 것만 남습니다. 랩은 Early Hints(`103`)를 쓸 수 없습니다.
   - `X-Accel-*`는 `proxy_ignore_headers`로 무시합니다. 그러지 않으면 랩이 `X-Accel-Redirect`로 nginx의 내부 location을 열 수 있습니다.
   - 랩 응답은 frontend 컨테이너 디스크에 쌓지 않습니다(`proxy_max_temp_file_size 0`).
 랩이 쿠키 상태가 필요하면(세션 개념을 가르치는 랩) 랩 전용 상태 토큰을 본문이나 URL 조각으로 다룹니다. 쿠키를 설정하게 하지 않습니다.
3. **CSP `sandbox`로 불투명 origin 강제.** 랩 location은 `security-headers.conf`를 쓰지 않고 자체 헤더를 둡니다(`:199-221` 패턴).
   - `Content-Security-Policy: sandbox allow-scripts allow-forms; default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'self'`
   - `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`
   - 랩 응답이 자기 CSP를 덮어쓰지 못하게 `proxy_hide_header Content-Security-Policy` 후 nginx가 `always`로 붙입니다. nginx가 직접 만드는 400·401·403·404·413·429·502에도 같은 헤더가 붙습니다. 밖에서 부른 `/ctf-lab/_authz`(`internal`이라 404)도 `ctf-lab-headers.conf`를 넣어 같은 헤더를 받습니다.
   - 랩 location은 자기 `add_header`(`ctf-lab-headers.conf`)를 가지므로 server나 SPA의 헤더를 물려받지 않습니다. 그래서 `X-Frame-Options: DENY`와 사이트 CSP의 `frame-ancestors 'none'`이 랩에는 없습니다. 앱은 랩을 iframe으로 임베드하지 않고(5번) 최상위 탐색으로 열며, 이 응답 헤더가 그때도 불투명 출처를 보장합니다.
   - `allow-same-origin`은 절대 넣지 않습니다. 넣으면 사이트 origin의 쿠키와 저장소가 열립니다. 이것이 테스트의 핵심 항목입니다.
4. **별도 origin은 보류합니다.** `labs.<도메인>` 같은 별도 사이트가 더 강하지만 DNS, TLS, 호스트 nginx 변경이 필요합니다. `sandbox`가 이미 opaque origin과 쿠키·저장소 차단을 제공합니다. 별도 origin은 §11 질문 1에 둡니다.
5. **앱 쪽은 고정 주소로 새 탭에서 엽니다.** 문제 화면은 랩을 임베드하지 않습니다. 실행 중이면 절대 주소 `/study/ctf/<번호>/lab`을 읽기 전용 입력, "주소 복사", "새 탭에서 열기"(`target="_blank" rel="noopener noreferrer"`)로 보여 줍니다. 이 경로(로그인 필요)는 실행 중인 인스턴스가 있으면 `/ctf-lab/i/<id>/`로 `location.replace`하고, 없으면 시작 화면에서 시작한 뒤 같은 곳으로 이동합니다. 랩이 최상위 탐색으로 열리므로 CSP `sandbox`가 반드시 응답에 있어야 합니다(불투명한 출처가 됩니다). 새 탭이 실행 중인 인스턴스를 찾도록 기록은 회원·랩별로 `localStorage`(`coms-ctf-lab:v1:<학번>:<랩>`)에 두고, 로그아웃하거나 다른 회원이 로그인하면 지웁니다. 기록은 쓰기 전에 항상 서버(`/authz`)로 확인합니다.
   - iframe을 쓰지 않으므로 사이트 CSP의 `frame-src 'self'`는 랩에 필요하지 않습니다. 랩을 위해 더한 출처는 없고, `child-src`는 두지 않습니다.
6. **backend, DB, docker 소켓 접근 없음.** 랩 컨테이너에는 NIC, 마운트(소켓 하나 제외), 환경 비밀이 없습니다. 랩 이미지에는 `curl`, 셸, 패키지 매니저를 넣지 않습니다(distroless 또는 scratch 지향).
7. **메인 SPA 쪽 확인.** 서비스 워커 제외는 이미 되어 있습니다(`vite.config.js:107`). 랩 경로에 SPA 폴백이 걸리지 않게 `location ^~ /ctf-lab/`을 정규식 location보다 먼저 둡니다(`nginx.frontend.conf:256`의 `^~ /lab/`과 같은 방식). 이 location에는 `try_files`가 없어서 형식이 틀린 경로도 `index.html`이 아니라 404입니다.
8. **경로 규칙(랩 작성자용).** 경로 부분에 `..`, `%2e`, `%2f`가 있으면 nginx가 404로 답합니다. 쿼리는 그대로 갑니다. 경로 이탈을 가르치는 랩은 파일 이름을 쿼리나 폼으로 받습니다. 랩 안의 링크와 리다이렉트는 상대 경로로 씁니다(`/login`은 사이트의 `/login`입니다).

## 4. 인증과 인스턴스 id

- **시작:** `POST /api/ctf/labs/{labId}/instances` (로그인 필수, 기존 CTF API와 같은 인증). backend가 쿼터를 검사하고 id를 만듭니다.
- **id 생성:** `SecureRandom` 8바이트 = 16hex(64비트). DB에 `member_id`와 함께 저장합니다. id만 알아서는 소유자가 될 수 없습니다.
- **접근 검사 (요청마다):** nginx의 `auth_request /ctf-lab/_authz`가 backend `GET /api/ctf/labs/authz`를 호출합니다.
  - 전달: 쿠키(이 서브요청에만), `X-Lab-Id: $1`(nginx가 URI에서 캡처한 값).
  - backend는 세션을 확인하고 `instance.member_id == 로그인 멤버`이고 `state=running`이며 만료 전인지 확인합니다. 통과하면 204이고, 이때 `last_seen_at`도 갱신합니다(같은 인스턴스는 30초에 한 번만 씁니다).
  - 답은 이렇게 나뉩니다(PR 4).
    - 비로그인: 401(다른 회원 API와 같음). 준회원 미만: 403.
    - 소유자가 아님, 모르는 id, 형식이 틀린 id(16자리 소문자 hex가 아님, 너무 김, 헤더 없음): 모두 404. 형식은 DB 조회 전에 거르고, 소유자 판정은 회원 조건을 건 조회 한 번으로 하므로 id의 존재 여부를 알리지 않습니다.
    - 소유자의 인스턴스가 멈췄거나 끝남(60분 수명 또는 15분 유휴): 401.
    - `CTF_LABS_ENABLED=false`: 로그인한 회원에게도 404.
  - **nginx(PR 6):** `auth_request`는 2xx만 통과시키고 401·403은 그대로 돌려주지만, 그 밖의 코드(404 포함)는 오류로 보고 500을 냅니다. 랩 location은 `auth_request_set $ctf_lab_authz $upstream_status;`로 authz 답을 받아 두고, `error_page 500 = @ctf_lab_authz_failed`에서 그 값이 404면 404로, 아니면(backend가 꺼짐 등) 500으로 답합니다.
  - **nginx(PR 6):** `X-Lab-Id`는 nginx가 경로에서 캡처한 값으로 반드시 덮어씁니다. 랩 location에서 `set $lab_instance $ctf_lab_id;`, `/ctf-lab/_authz`에서 `proxy_set_header X-Lab-Id $lab_instance;`입니다. 그러지 않으면 클라이언트가 보낸 헤더가 그대로 가서, 자기 인스턴스 id로 검사를 통과한 요청이 다른 회원의 경로로 갈 수 있습니다.
  - **id는 디코딩 전의 요청줄에서 읽습니다.** `$ctf_lab_id`와 랩에 넘길 경로 `$ctf_lab_path`는 `$request_uri`의 `map`입니다. 디코딩하고 정규화한 `$uri`를 쓰면 `%0d%0a`가 랩으로 가는 요청에 줄바꿈으로 들어갈 수 있고, `..`·`%2f`·`%2e`로 요청줄과 정규화 뒤의 id가 달라질 수 있습니다. 그래서 경로 부분에 셋 중 하나라도 있거나 id가 16자리 소문자 hex가 아니면, 레이트 리밋과 authz보다 먼저(rewrite 단계) 404로 답합니다.
  - `/ctf-lab/_authz`는 `internal`이고, 본문 없는 `GET`입니다(`proxy_method GET`, `proxy_pass_request_body off`). 쿠키는 이 서브요청에만 갑니다.
  - 랩 location의 `limit_req`는 `auth_request`보다 먼저 돕니다(`nginx.frontend.conf:11`). 영역은 셋입니다. IP당 30 r/s(버스트 200), 인스턴스당 20 r/s(버스트 40, 동시 10. 인스턴스는 회원 한 명의 것이라 §6의 멤버당 한도입니다), 전체 100 r/s(버스트 600). 넘으면 429입니다.
- **로그인한 멤버 전용:** 비로그인이나 비멤버는 시작도 접근도 안 됩니다. `/lab/_auth`(`:338`)와 같은 backend 판정을 재사용합니다.
- **WebSocket(네트워크 랩, PR 12):** 같은 location에서 `Upgrade`를 허용하고, 업그레이드 요청에도 `auth_request`가 걸립니다. 연결이 열려 있는 동안은 재검사하지 않으므로 절대 수명 만료 때 labd가 컨테이너를 끊습니다.
  - PR 6의 location은 `Upgrade` 헤더가 있는 요청을, 값이 비었거나 `0`이어도, id 확인 바로 뒤에서 400으로 끝냅니다(authz와 랩에 닿지 않습니다). nginx의 `if ($http_upgrade)`는 이 두 값을 거짓으로 보지만 프록시는 랩의 `101` 뒤에 터널을 열기 때문에(실측), 헤더가 있는지를 njs `ctflab.hasUpgrade`로 봅니다. 그러지 않으면 랩이 `101`로 답해 터널이 열리고, 그 터널은 요청마다 하는 authz를 건너뛰며 열려 있는 동안 `limit_conn` 자리를 잡습니다. PR 12는 이 줄을 바꿉니다.

## 5. 플래그

- **저장소에는 비밀이 없습니다.** 저장소에는 랩 카탈로그(제목, 설명, 난이도, 포인트, `labId`)만 둡니다. 비밀은 서버 전용입니다(`docs/server-only-answers.md`의 방식).
- **서버 비밀 `ctf-lab-key`:** `secrets/answers/` 아래 새 파일(예: `ctf-lab-key`, 32바이트 이상 무작위). backend 컨테이너에만 읽기 전용으로 마운트하고, labd와 랩에는 주지 않습니다. 기존 `ctf-digests.json` 마운트와 같은 방식입니다.
  - backend는 파일의 바이트를 그대로 키로 씁니다(`CtfLabFlags`). 경로는 `coms.ctf.lab-key-file`(환경변수 `COMS_CTF_LAB_KEY_FILE`, 기본 `/server-answers/ctf-lab-key`)입니다. 시작할 때 한 번 읽으므로 바꾼 뒤에는 backend를 다시 시작합니다.
  - 파일이 없거나, 디렉터리이거나, 32바이트보다 짧으면 키가 없는 것으로 봅니다. 그때 랩 문제 제출은 `answerDigest`가 없는 문제처럼 503("채점을 준비하고 있어요")으로 답합니다.
- **인스턴스 플래그 생성:** `flag = "COMS{" + hex(HMAC-SHA256(key, labId | memberId | instanceId))[0..32] + "}"`. 형식이 기존 정규식 `COMS\{[a-z0-9_]{3,80}}`(`CtfService.java:42`)에 맞으므로 클라이언트 입력 검증을 바꾸지 않습니다.
- **랩이 플래그를 받는 방법:** 랩은 `/run/flag`에서 읽습니다(PR 5).
  - labd가 호스트 tmpfs(`/run/coms-labd-flags/<id>`)에 파일을 쓰고, 그 파일 하나를 컨테이너의 `/run/flag`로 읽기 전용 바인드합니다. 디스크, 이미지 레이어, 명령행에 닿지 않습니다.
  - 권한은 `0440`, 그룹은 랩 gid(65532)입니다. labd는 root가 아니라서 파일 소유자를 랩 uid로 바꿀 수 없습니다. 그 대신 자기가 속한 랩 그룹으로 넘깁니다. 이 디렉터리(`0700`)는 다른 컨테이너에 마운트되지 않습니다.
  - `docker cp`로 컨테이너의 tmpfs에 직접 쓰는 방법은 쓰지 않습니다. Docker가 tmpfs 마운트로의 복사를 지원하지 않기 때문입니다.
  - 환경변수로는 넘기지 않습니다. `docker inspect`와 프로세스 환경에 남기 때문입니다.
  - labd가 중지할 때 파일을 지웁니다. 컨테이너가 혼자 끝나면 1분마다 도는 청소가 지웁니다.
  - 일부 랩은 플래그를 앱 내부 데이터(시드)에 한 번 넣습니다. 읽는 쪽은 서버 코드뿐입니다.
- **제출:** 기존 `POST /api/ctf/challenges/{id}/submissions`를 그대로 씁니다. 랩 카탈로그(`CtfLabCatalog`) 항목이 `challengeId`로 문제를 가리키고, 그 문제에는 `answerDigest`가 없습니다. 문제 JSON에 `labId`를 더하지 않은 이유는 문제 레코드와 그 테스트를 건드리지 않고, 랩 하나가 문제 하나만 채점하게 한곳에서 검사하려는 것입니다. `CtfService.submit`은 문제를 가리키는 랩이 있으면 digest 비교 대신 이렇게 처리합니다.
  1. 제출자의 현재 또는 최근 인스턴스(`ctf_lab_instance`)에서 id를 찾습니다.
  2. 같은 HMAC을 다시 계산해 `MessageDigest.isEqual`로 비교합니다.
  3. 종료된 인스턴스의 플래그도 수명 만료 후 10분까지는 인정합니다(제출 직전 만료 방지).
- **풀이 공유 방지:** 플래그에 `memberId`와 `instanceId`가 들어가므로 다른 멤버의 플래그는 검증에서 실패합니다. 같은 멤버의 이전 인스턴스 것은 인정합니다.
- **기존 흐름과 합류:** 오답 처리, 중복 풀이 잠금, 점수와 풀이 목록은 기존 `submit`의 후반부(`:251` 이후)를 그대로 씁니다.
- **번들에 들어가지 않는 것:** 프런트 번들이나 이미지에는 키, 플래그, 시드가 없습니다. CI에 `COMS{` 리터럴과 `ctf-lab-key` 문자열이 `src/`, `dist/`, `lab-images/`에 없음을 검사하는 grep 테스트를 둡니다.

## 6. 남용 제한

| 항목 | 기본값 | 구현 위치 |
|---|---|---|
| 멤버당 시작 횟수 | 6회/시간 (20회/일은 아직 없음) | backend (DB 카운트, 시작 잠금 행으로 직렬화) |
| 멤버당 동시 인스턴스 | 1 | backend |
| 전역 동시 인스턴스 | 8 (`CTF_LAB_MAX_GLOBAL`) | backend + labd 이중 검사 |
| 랩으로 가는 요청률 | 인스턴스(=멤버)당 20 r/s, 버스트 40. IP당 30 r/s(버스트 200), 전체 100 r/s(버스트 600) | nginx `limit_req` (`:11-30`와 같은 구조, §4) |
| 동시 연결 | 인스턴스(=멤버)당 10 (`limit_conn`) | nginx |
| 요청 본문 | 64KB | `client_max_body_size` |
| 응답 크기, 시간 | 읽기 타임아웃 10s | nginx |
| 로그 보존 | 랩 컨테이너 로그 2MB 롤링, 종료 시 삭제. 시작과 종료 감사 행(멤버, 랩, 시각)은 DB에 30일 | docker 로그 옵션, backend 스케줄러 |

- 랩 접속 로그에는 쿠키와 본문을 남기지 않습니다(어차피 쿠키는 지워서 전달).
- 위반이 반복되면 기존 deny-list 방식(러너의 `DENYLIST_FILE`)을 따라 해당 멤버의 시작을 일정 시간 막을 수 있지만, 1차에서는 만들지 않습니다.

**메모리 압박 시 메인 사이트가 이깁니다.**

1. 랩 컨테이너 `oom_score_adj=1000`(러너가 jobs에 쓰는 것과 같음). OOM 킬러가 랩부터 죽입니다.
2. `coms-labs.slice`의 `MemoryMax=2G`, `MemoryHigh=1.6G`로 랩 전체 상한을 둡니다.
3. labd가 `MemAvailable`을 봅니다(PR 5).
   - `MemAvailable < 3GB`이면 새 시작을 거부합니다(backend는 503, 안내 문구). `pressure`가 실행 수, `MemAvailable`, 랩 소켓 마운트 사용률(`socketRootUse`, 절반을 넘으면 새 시작 거부)을 알려 줍니다.
   - 10초마다 확인해서 `MemAvailable < 2GB`이면 모든 랩을 중지합니다.
   - 유휴 시간이 긴 순서로 고르는 중지와 PSI(`/proc/pressure/memory`)는 아직 없습니다. 유휴 시각은 backend DB에만 있어서, 필요해지면 backend가 `pressure`를 보고 고릅니다.
4. 전체 랩 중지 스위치(`CTF_LABS_ENABLED=false`)를 둡니다. backend 설정 한 줄로 시작을 막고, labd가 남은 인스턴스를 청소합니다.

## 7. 랩 카탈로그

각 줄은 `주제: 가르치는 개념 → 배워 갈 방어`입니다. 공격 절차는 쓰지 않습니다.

**웹 랩 (1단계, 8개)**
1. 검색창 입력 처리: 입력이 화면에 되돌아올 때의 출력 처리 → 출력 컨텍스트별 이스케이프, CSP.
2. 로그인 폼 질의: 입력이 DB 질의가 되는 경계 → 파라미터 바인딩(준비된 질의).
3. 객체 참조: URL의 번호만으로 자료를 가져올 때의 권한 → 서버 쪽 소유자 검사.
4. 세션 처리: 로그인 전후의 세션 번호 → 로그인 뒤 번호 재발급, 클라이언트가 정한 번호 거부, 서버 측 세션 만료. (PR 8에서 바꿨습니다. 원래 주제는 쿠키 플래그(`HttpOnly`, `Secure`, `SameSite`)였지만 nginx가 랩의 `Set-Cookie`를 지우고 쿠키도 보내지 않아서(§3) 쿠키 속성을 가르칠 수 없습니다.)
5. 파일 내려받기: 사용자가 정한 파일 이름 → 경로 정규화와 허용 목록, 기준 디렉터리 안 확인.
6. 상태 변경 요청: 다른 사이트에서 유발되는 요청 → CSRF 토큰, `SameSite`, 원본 검사.
7. 서버가 대신 가져오는 URL: 서버 측 요청의 목적지 → 허용 목록, 내부 주소 차단, 리다이렉트 비추종.
8. 에러와 디버그 노출: 상세 오류가 알려 주는 것 → 운영 모드 오류 응답, 비밀 분리, 최소 정보.

**웹 랩 (추가 7개, 파일 문제 226~232의 라이브 짝)**
1. 토큰 안의 claim: 서명된 JWT의 payload를 누가 읽을 수 있는지 → 토큰에 비밀을 넣지 않기, 서버 쪽 세션이나 JWE.
2. 청구서 API: 무작위 번호와 접근 통제 → 모든 입구(화면, API, 내보내기)에서 소유자 검사.
3. 두 번 풀리는 검색어: 검사한 뒤 다시 디코딩한 값 → 정확히 한 번 디코딩한 뒤 검사, 파라미터 바인딩.
4. 서명을 건너뛴 토큰 검사: 토큰 header의 알고리즘을 믿는 검사 → 서버가 알고리즘 고정, `none` 거절.
5. 공개된 소스맵: 배포 빌드가 지운 원본과 숨긴 화면 → 소스맵 비공개, 숨긴 화면도 서버에서 권한 확인.
6. 자격 증명까지 반사하는 CORS: Origin을 느슨하게 비교한 반사 → 정확히 같은 문자열의 허용 목록, `SameSite` 쿠키.
7. 로그인 뒤 리다이렉트: 문자열로 본 주소와 실제 호스트 → 파싱한 origin 정확 비교, 등록한 콜백 전체 일치, 상대 경로만.

**암호 오라클 랩 (2단계, 3개)**
1. 패딩 응답 차이: 오류 메시지가 구분되는 것의 의미 → 인증된 암호화(AEAD), 일반화된 오류.
2. 비밀을 앞에 붙인 해시 서명: SHA-256(비밀 ‖ 메시지)로 무결성을 믿을 때의 한계(길이 확장) → HMAC-SHA256과 상수 시간 비교.
3. 예측 가능한 난수: 시드와 상태가 추측 가능할 때 → CSPRNG(`SecureRandom` 등) 사용, 토큰 길이.

**네트워크 랩 (3단계, 3개, 브라우저 터미널)**
1. 평문 프로토콜 관찰: 암호화되지 않은 통신에 실리는 정보 → TLS, 자격증명을 평문에 싣지 않기.
2. 열린 서비스 식별: 포트와 배너가 알려 주는 것 → 최소 노출, 방화벽 기본 거부, 배너 최소화.
3. 약한 원격 접속 설정: 기본 계정과 설정의 위험 → 키 기반 인증, 기본 계정 제거, 접속 제한.

바이너리 익스플로잇 랩은 운영 호스트에 두지 않습니다(승인 범위 4).

## 8. 단계별 랩 종류의 차이

- **웹:** HTTP 서버 하나, 상태는 tmpfs. 소켓 하나로 끝납니다.
- **오라클:** 질의에 답하는 서버입니다. 질의 횟수 상한(인스턴스당, 분당)을 랩 안에서도 둡니다. 서버 쪽에서 막는 제한이므로 우회 불가여야 합니다.
- **네트워크:** 브라우저 터미널(xterm류)이 `/ctf-lab/i/<id>/ws`로 WebSocket 연결합니다. 랩 안에서는 호스트 포트 없이, 컨테이너 안의 가짜 서비스들과 제한된 셸(또는 시나리오 재생기)만 있습니다. 가짜 네트워크는 컨테이너 내부 loopback으로 구성하고 외부 NIC는 계속 없습니다. 세션 길이와 출력량은 labd 또는 랩 래퍼가 제한합니다.

## 9. 배달 계획 (작은 PR 순서)

민감 경로(인증, nginx, compose)는 **[민감]** 표시이고 두 모델 리뷰가 필요합니다.

| # | PR | 내용 | 테스트 | 민감 |
|---|---|---|---|---|
| 1 | 격리 하네스 | 샘플 랩 1개(정적 페이지) + CSP `sandbox` 헤더 상수 + Playwright로 쿠키, 저장소, `fetch(credentials)` 확인(스파이크 이관) | Chromium과 WebKit에서 사이트 쿠키가 안 보이고 `Set-Cookie`가 저장되지 않음 | 아니오 |
| 2 | 카탈로그와 DB | `ctf_lab_instance` 마이그레이션, 랩 카탈로그 항목(`labId`), 쿼터 서비스(시작 횟수, 동시 수) | 쿼터 경계, 동시 시작 경쟁, 만료 계산 단위 테스트 | 아니오 |
| 3 | 플래그 HMAC | `CtfService.submit`의 랩 분기, 키 파일 로딩(없으면 503, 기존 `answerDigest` null 처리와 같은 방식) | 다른 멤버 플래그 거부, 만료 후 10분 유예, 형식 정규식 통과 | **[민감]** (채점 경로) |
| 4 | authz 엔드포인트 | `GET /api/ctf/labs/authz`와 시작/중지 API, 소유자 검사, `last_seen_at` | 비소유자 404, 만료 401, 비로그인 401, id 추측 불가 단위 검사 | **[민감]** (인증) |
| 5 | `coms-labd` | 데몬, 화이트리스트 이미지, 한도 옵션, 청소, `pressure()` | 옵션 조립 단위 테스트(`--network none`, `read-only`, 한도가 항상 붙음), 화이트리스트 밖 거부 | **[민감]** (docker 권한) |
| 6 | nginx 랩 location + compose 볼륨 | `^~ /ctf-lab/i/`, 쿠키 제거, 응답 헤더 숨김, CSP, `limit_req`, 소켓 볼륨 | `nginx -t`, 쿠키가 랩에 안 감, `Set-Cookie`가 안 나옴, 경로 이탈 id 거부 | **[민감]** (nginx, compose) |
| 7 | 프런트 | 랩 시작 버튼, 고정 주소(`/study/ctf/<번호>/lab`)와 새 탭 열기, 남은 시간 표시, 오류 안내 | 컴포넌트 테스트, 서비스 워커가 랩 경로를 가로채지 않음(`vite.config.js:107`) | 아니오 |
| 8 | 웹 랩 1~4 | 이미지와 카탈로그 항목, 랩별 문서(풀이는 비공개). `ctf-labs/`, `scripts/test-ctf-web-labs.sh`(CI), `scripts/check-ctf-lab-solvers.mjs`(비공개 풀이, CI 아님) | 랩별 시작, 플래그 제출, 종료 통합 테스트 | 아니오 |
| 9 | 웹 랩 5~8 | 위와 같음 | 위와 같음 | 아니오 |
| 10 | 누수 방지 CI | 저장소, 번들에 플래그와 키가 없는지 검사 | grep 테스트 | **[민감]** (CI 보안 검사) |
| 11 | 오라클 랩 3개 | 질의 상한, 이미지 | 상한 초과 거부 | 아니오 |
| 12 | 터미널 WebSocket | `Upgrade` 허용 location, 세션 수명 제한 | 만료 때 연결 종료, 인증 없는 업그레이드 거부 | **[민감]** (nginx) |
| 13 | 네트워크 랩 3개 | 시나리오와 이미지 | 위와 같음 | 아니오 |

PR 1~4는 랩 실행 없이도 병합 가능하고(기능 플래그 `CTF_LABS_ENABLED=false`), 5~6이 들어가야 실제 인스턴스가 뜹니다.

## 10. 운영 체크리스트

- 배포 전: `secrets/answers/ctf-lab-key` 생성(호스트에서 직접, git 제외). 파일이 없으면 마운트 전에 만들어야 합니다(Docker가 디렉터리를 만들어 버리는 문제, `docs/server-only-answers.md:13`).
- 이미지는 서버에서 직접 빌드하고 레지스트리에 올리지 않습니다.
- 설치 순서(`labd/deploy/README.md` 설치 5~7단계): tmpfs 마운트(`run-coms\x2dctflab.mount`) → tmpfiles → labd → `.env`에 `CTF_LABS_ENABLED=true`, compose up으로 backend와 frontend를 다시 만듭니다. 계정 `coms-labd`는 gid 64990, `coms-ctflab`은 gid 65532로 고정입니다(두 Dockerfile에 박혀 있습니다).
- **`/etc/coms-labd`는 디렉터리째 마운트합니다.** 비밀 파일 하나만 마운트하면, 파일이 없을 때 Docker가 그 자리에 디렉터리를 만들고(`docs/server-only-answers.md:13`) 설치가 비밀을 쓰지 못합니다. 디렉터리가 없으면 Docker가 빈 디렉터리(`root:root` 0755, 설치가 원하는 것)를 만들고 backend는 비밀 없음(랩 503)으로 뜹니다. 이 디렉터리에는 backend가 읽어도 되는 것만 둡니다(`labd-secret`, `images.json`). 비밀은 시작할 때 읽으므로 바꾸면 backend를 다시 만듭니다.
- labd가 없는 서버에 PR 6을 배포해도 됩니다. compose의 세 경로는 모두 빈 디렉터리로 생기고 메인 사이트는 그대로입니다(CI의 "Production images build & boot"가 같은 상황에서 확인합니다).
- 롤백: `.env`에서 `CTF_LABS_ENABLED=false` → compose up(backend 재생성) → labd 중지(`systemctl disable --now coms-labd`)와 남은 랩 컨테이너 삭제(`labd/deploy/README.md` 되돌리기). 메인 사이트에는 영향이 없습니다.
- backend는 `secrets/answers/ctf-lab-key`를 `/server-answers/ctf-lab-key`로 읽기 전용 마운트합니다(§5). 키 파일이 없으면 Docker가 그 자리에 빈 디렉터리를 만들고 랩 문제 제출은 503입니다. 설치 7단계에서 키를 만들기 전에 그런 디렉터리가 있으면 지웁니다.

## 11. 열린 질문 (진짜 선택이 필요한 것만)

1. **별도 origin(`labs.` 서브도메인)이 필요한가?**
   - 권장: **지금은 불필요.** CSP `sandbox`(불투명 origin)와 쿠키 제거로 충분합니다. 단 PR 1의 브라우저 테스트가 실패하면 별도 origin으로 전환합니다.
2. **labd를 호스트 서비스로 둘지, docker 컨테이너(소켓 마운트)로 둘지?**
   - 권장: **호스트 systemd 서비스, 전용 계정.** 컨테이너에 docker 소켓을 주면 그 컨테이너가 호스트 root와 같아집니다.
3. **멤버당 동시 1개로 시작할지?**
   - 권장: **1개.** 여러 랩(지금 18개)을 병행해서 풀려는 요구가 실제로 생기면 그때 2로 올립니다(메모리 상한 안에서).
4. **랩 소유 시간대:** 시험 기간이나 행사 때 전역 상한을 올릴지?
   - 권장: 환경변수로만 올리고, 올릴 때도 `coms-labs.slice` 상한(2GB)은 유지합니다.

### Critical Files for Implementation
- /Users/choi/Documents/project/coms-wt-ctflab/nginx.frontend.conf
- /Users/choi/Documents/project/coms-wt-ctflab/docker-compose.yml
- /Users/choi/Documents/project/coms-wt-ctflab/backend/src/main/java/com/coms/backend/service/CtfService.java
- /Users/choi/Documents/project/coms-wt-ctflab/backend/src/main/java/com/coms/backend/controller/CtfController.java
- /Users/choi/Documents/project/coms-wt-ctflab/docs/server-only-answers.md

## 12. 배포 전 사용자 확인이 필요한 항목

- `coms-labd`를 호스트 systemd 서비스와 전용 계정으로 두는 것, `coms-labs.slice`, 랩 이미지 빌드는 서버 시스템 설정 변경입니다. 배포 단계에서 변경 목록과 되돌리는 방법을 보여 드리고 확인을 받은 뒤에 적용합니다(sudo 필요).
- 확인 전까지는 PR 1~4(격리 하네스, 카탈로그와 DB, 플래그, authz)만 `CTF_LABS_ENABLED=false`로 병합합니다.
