# coms-labd 설치와 되돌리기

`coms-labd`는 CTF 라이브 랩 컨테이너를 만들고 지우는 호스트 데몬입니다(설계: [`docs/ctf-live-labs.md`](../../docs/ctf-live-labs.md) §1·§2·§6). docker 권한을 가진 곳은 이 데몬 하나뿐이고, backend는 unix 소켓으로 서명된 네 가지 요청만 보낼 수 있습니다.

**이 디렉터리의 파일은 저장소에만 있습니다. 서버에 설치하는 일은 서버 시스템 설정 변경이라서, 배포 단계에서 아래 목록과 되돌리는 방법을 보여 드리고 확인을 받은 뒤에 합니다(§12, sudo 필요).**

## 권한: docker 그룹은 호스트 root와 같습니다

`coms-labd` 계정은 `docker` 그룹에 들어 있습니다. docker 소켓에 붙을 수 있으면 호스트 전체를 마운트한 특권 컨테이너를 띄울 수 있으므로, **이 계정을 손에 넣으면 호스트 root를 얻은 것과 같습니다.** 비특권 계정이라는 점은 보호가 되지 않습니다. 그래서 아래에 기댑니다.

- 받는 요청은 서명된 네 가지(`start`, `stop`, `list`, `pressure`)뿐입니다. 필드도 op마다 정해져 있고, 하나라도 더 있으면 거절합니다.
- `docker run`의 인자는 코드에 고정되어 있습니다. 요청에서 오는 것은 형식을 검사한 id, 플래그, 허용 목록의 이미지뿐이고 docker 옵션이 되지 않습니다. 셸 없이 `execFile('docker', [...])`로만 실행합니다.
- 표준 라이브러리만 씁니다. npm 의존성이 없습니다.
- 코드(`/opt/coms-labd`)는 root 소유 `0644`입니다. labd 계정은 자기 코드를 고칠 수 없습니다.
- `labd.sock`은 `coms-labd` 그룹(gid 64990)만 붙을 수 있습니다(`0660`, 디렉터리 `0750`). 컨테이너 쪽에서 그 그룹에 든 것은 backend 이미지의 앱 계정 `spring`뿐입니다(`backend/Dockerfile`).
- 유닛이 unix 소켓 말고는 소켓을 못 열게 하고(`RestrictAddressFamilies=AF_UNIX`), 능력·장치·커널 설정·네임스페이스를 모두 막습니다(`coms-labd.service`).

## 무엇이 어디에 생기나

| 경로 | 소유·권한 | 내용 |
|---|---|---|
| `/opt/coms-labd/labd.mjs`, `seccomp.json` | root, 0644 | 데몬과 랩용 seccomp 프로필 |
| `/etc/coms-labd/` | `root:root` 0755 | 설정 디렉터리. backend 컨테이너에 디렉터리째 읽기 전용으로 마운트됩니다(아래 "`/etc/coms-labd`는 디렉터리째") |
| `/etc/coms-labd/images.json` | root, 0644 | 이미지 허용 목록 |
| `/etc/coms-labd/labd-secret` | `root:coms-labd` 0640 | backend와 같이 쓰는 HMAC 비밀의 원본. backend는 같은 경로에서 `coms-labd` 그룹으로 읽습니다 |
| `/etc/systemd/system/coms-labd.service`, `coms-labs.slice` | root, 0644 | 이 디렉터리의 두 파일 |
| `/etc/tmpfiles.d/coms-labd.conf` | root, 0644 | `coms-labd.tmpfiles.conf`. 아래 세 `/run` 디렉터리를 부팅 때마다 만듭니다 |
| `/etc/systemd/system/run-coms\x2dctflab.mount` | root, 0644 | `/run/coms-ctflab`를 따로 붙이는 8 MB·inode 1024개 tmpfs(`noexec,nosuid,nodev`) |
| `/run/coms-labd/labd.sock` | `coms-labd:coms-labd` 0660, 디렉터리 0750 | backend가 붙는 소켓. backend에 디렉터리가 같은 경로로 읽기 전용 마운트됩니다 |
| `/run/coms-ctflab/<id>/lab.sock` | 디렉터리 `coms-labd:coms-ctflab` 0750 | 랩이 여는 소켓. frontend의 nginx가 붙습니다(`/run/coms-ctflab`를 `rprivate`로 읽기 전용 마운트). 위의 작은 tmpfs 안에 있습니다 |
| `/run/coms-labd-flags/<id>` | `coms-labd:coms-ctflab` 0440, 디렉터리 0700 | 인스턴스 플래그. 컨테이너의 `/run/flag`로 읽기 전용 바인드합니다 |

`/run` 디렉터리를 유닛의 `RuntimeDirectory=`로 만들지 않는 이유: 그 방식은 셋을 모두 `coms-labd:coms-labd`로 만들고 재시작할 때마다 되돌립니다. 그러면 nginx가 `/run/coms-ctflab`에 들어가지 못합니다.

`/run/coms-ctflab`를 따로 작은 tmpfs로 붙이는 이유: labd가 소켓 디렉터리를 닫기 전까지 랩은 그 안에 쓸 수 있습니다. 랩이 그 안에 labd가 들어갈 수 없는 하위 디렉터리(`mkdir -m 0700`)를 만들고 파일을 채우면, 컨테이너를 지워도 labd는 그것을 지우지 못합니다. 따로 붙인 tmpfs에서는 그런 찌꺼기가 8 MB를 넘지 못하고 호스트 `/run`을 채우지 못합니다.
- labd는 이 마운트가 절반(바이트나 inode)을 넘으면 새 시작을 `busy`로 거절하고, `pressure`의 `socketRootUse`로 알립니다.
- 지우지 못한 인스턴스는 journal에 `cleanup-failed`로 한 번 남습니다. 그 id의 컨테이너가 없는지 확인한 뒤 root로 지웁니다: `sudo docker ps -a --filter name=^/coms-ctflab-<id>$`가 비어 있으면 `sudo rm -rf /run/coms-ctflab/<id>`.

계정과 그룹은 세 개입니다.

- `coms-labd`(시스템 계정, 기본 그룹 `coms-labd`, gid **64990** 고정): 데몬을 돌립니다. 유닛이 `docker`와 `coms-ctflab`을 보조 그룹으로 줍니다.
- `coms-ctflab`(gid **65532** 고정): 모든 랩 프로세스가 uid·gid 65532로 돕니다. uid 65532인 호스트 계정은 만들지 않습니다. labd는 이 그룹으로 랩 디렉터리와 플래그 파일을 넘깁니다.
- 두 gid는 컨테이너 이미지에 박혀 있습니다. compose의 `group_add`로는 안 됩니다(둘 다 실측했습니다).
  - frontend: nginx worker는 `initgroups()`로 `/etc/group`에 적힌 nginx의 그룹만 남깁니다. 그래서 `Dockerfile.frontend`가 nginx를 gid 65532 그룹에 넣고, worker가 랩 소켓에 붙습니다.
  - backend: 앱은 `su-exec spring`으로 돌고, su-exec도 `group_add`를 버립니다. 그래서 `backend/Dockerfile`이 spring을 gid 64990 그룹에 넣고, 앱이 `labd.sock`에 붙고 비밀 파일을 읽습니다. `docker exec coms-backend id`가 root로 나오는 것은 exec한 셸이고 앱이 아닙니다(`docker exec coms-backend su-exec spring id`로 봅니다).
  - gid를 바꾸면 이 문서, 두 Dockerfile, `labd/deploy/run-coms\x2dctflab.mount`를 함께 바꾸고 이미지를 다시 빌드합니다.

## 요청 형식

연결마다 한 줄을 보내고 한 줄을 받습니다.

```
<hex HMAC-SHA256(비밀, 본문)> <본문>\n
```

- 본문은 JSON 객체이고 `op`, `ts`(밀리초), `nonce`(무작위 소문자 32hex)가 있습니다. `nonce`가 있어서 같은 밀리초에 같은 요청을 두 번 보내도 MAC이 다릅니다.
- 거절하는 경우: 본문이 4096바이트를 넘거나, MAC이 없거나 틀리거나, `ts`가 지금과 30초 넘게 차이 나거나, 같은 MAC이 다시 오는 경우.
- `op`마다 받는 필드가 정해져 있고, 빠지거나 더 있으면 거절합니다.
  - `start`: `labId`(`[a-z][a-z0-9-]{1,31}`, 허용 목록에 있어야 함), `instanceId`(소문자 16hex), `flag`(`COMS{[a-z0-9_]{3,80}}`)
  - `stop`: `instanceId`. 진행 중인 `start`도 취소합니다. 그 `start`는 `cancelled`로 답하고, 늦게 생긴 컨테이너도 지웁니다.
  - `list`, `pressure`: 없음
- 답은 `{"ok":true,...}` 또는 `{"ok":false,"error":"<코드>"}`입니다. 코드: `bad-mac`, `stale`, `replayed`, `too-large`, `bad-request`, `unknown-lab`, `bad-image`, `busy`, `low-memory`, `exists`, `docker-failed`, `not-ready`, `cancelled`.
- 한 줄은 연결 후 5초 안에 다 와야 합니다. 동시 연결은 32개, 동시에 도는 docker 프로세스는 4개까지입니다.
- docker 프로세스 자리를 기다리는 것도 시간 상한에 들어갑니다. 상한을 넘기면 `busy`, 그 사이 `stop`이 오면 `cancelled`로 답하고, 기다리던 docker 명령은 실행하지 않습니다.
- `start`는 40초 안에 답합니다. 순서 대기, 이미지 확인, `docker ps`, `docker run`, 랩 준비를 합쳐 35초이고, 실패하면 컨테이너를 지우는 데 5초를 더 씁니다. backend는 45초까지 기다립니다.

## 랩 이미지가 지킬 것

- 이름은 `coms-ctflab-<labId>:<tag>`이고 서버에서 직접 빌드합니다. `docker run --pull never`라서 레지스트리에서 받지 않습니다.
- **`VOLUME`을 선언하지 않습니다.** docker가 선언된 볼륨마다 쓰기 가능한 호스트 디렉터리를 붙여 읽기 전용 루트와 tmpfs 상한을 우회하기 때문에, labd는 `docker image inspect`에서 `Volumes`가 `null`이 아니면 `bad-image`로 거절합니다.
- uid·gid 65532, 읽기 전용 루트, 쓰기 가능한 곳은 `/tmp`(16 MB, `noexec`)뿐입니다. 네트워크 인터페이스는 없습니다. `/dev/shm`은 1 MB이고, 열린 파일 1024개, 코어 덤프 없음, 잠금 메모리 64 KB입니다.
- `/run/lab/lab.sock`에서 HTTP를 받습니다. 소켓은 그룹이 쓸 수 있게(`0660`, umask `0007`) 만들고, 시작 후 10초 안에 응답해야 합니다.
- `/run/lab`에는 `lab.sock` 하나만 만듭니다. 소켓이 생기면 labd가 디렉터리를 닫고(`0750`), 그 안에 `lab.sock` 하나만 있고 그것이 링크가 아닌 소켓이며 소유자가 65532인지 확인한 뒤에야 접속합니다. 하나라도 어긋나면 컨테이너를 지우고 `not-ready`로 답합니다.
- 플래그는 `/run/flag`에서 읽습니다. 환경변수, 명령행, 이미지에는 플래그가 없습니다.

## 설치

```sh
# 0. 저장소 체크아웃 위치(예: /srv/coms)를 DEPLOY로 둡니다.
DEPLOY=/srv/coms

# 1. 확인. 셋 다 기대한 값이 아니면 멈추고 확인합니다.
getent passwd 65532                                 # 아무것도 나오지 않아야 합니다
getent group 65532                                  # 아무것도 나오지 않아야 합니다
getent group 64990                                  # 아무것도 나오지 않아야 합니다
docker info --format '{{.CgroupDriver}}'            # systemd (그래야 --cgroup-parent가 coms-labs.slice를 씁니다)

# 2. 계정과 그룹
sudo groupadd --gid 65532 coms-ctflab
sudo groupadd --system --gid 64990 coms-labd
sudo useradd --system --gid coms-labd --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin coms-labd

# 3. 공유 비밀: 원본은 /etc/coms-labd/labd-secret 하나입니다. 저장소 체크아웃 안에 두거나 링크하지 않습니다.
#    사이트가 먼저 배포됐으면 Docker가 빈 /etc/coms-labd(root:root 0755)를 이미 만들어 두었고, 아래 줄은 그것을 그대로 씁니다.
sudo install -d -o root -g root -m 0755 /etc/coms-labd
sudo sh -c 'umask 077; head -c 48 /dev/urandom > /etc/coms-labd/labd-secret'
sudo chown root:coms-labd /etc/coms-labd/labd-secret && sudo chmod 0640 /etc/coms-labd/labd-secret

# 4. 이미지 허용 목록 (kind: web 96m, oracle 128m, network 192m)
echo '{
  "sample": { "tag": "1", "kind": "web" },
  "web-search-output": { "tag": "1", "kind": "web" },
  "web-login-query": { "tag": "1", "kind": "web" },
  "web-object-ref": { "tag": "1", "kind": "web" },
  "web-session": { "tag": "1", "kind": "web" },
  "web-file-download": { "tag": "1", "kind": "web" },
  "web-csrf": { "tag": "1", "kind": "web" },
  "web-ssrf": { "tag": "1", "kind": "web" },
  "web-error-debug": { "tag": "1", "kind": "web" },
  "crypto-padding-oracle": { "tag": "1", "kind": "oracle" },
  "crypto-prefix-hash": { "tag": "1", "kind": "oracle" },
  "crypto-predictable-token": { "tag": "1", "kind": "oracle" },
  "web-jwt-claim": { "tag": "1", "kind": "web" },
  "web-idor-api": { "tag": "1", "kind": "web" },
  "web-sqli-double-decode": { "tag": "1", "kind": "web" },
  "web-jwt-none": { "tag": "1", "kind": "web" },
  "web-sourcemap": { "tag": "1", "kind": "web" },
  "web-cors": { "tag": "1", "kind": "web" },
  "web-open-redirect": { "tag": "1", "kind": "web" }
}' | sudo tee /etc/coms-labd/images.json >/dev/null
#    웹 랩 이미지는 서버에서 직접 빌드합니다(ctf-labs/README.md): 랩마다
#    docker build --build-arg LAB=<labId> -f ctf-labs/Dockerfile.web -t coms-ctflab-<labId>:1 ctf-labs

# 5. 랩 소켓용 tmpfs, /run 디렉터리, 데몬, 유닛 (마운트 다음에 tmpfiles: 마운트한 루트의 소유자를 tmpfiles가 정합니다)
sudo install -m 0644 "$DEPLOY/labd/deploy/run-coms\x2dctflab.mount" /etc/systemd/system/
sudo install -m 0644 "$DEPLOY/labd/deploy/coms-labd.tmpfiles.conf" /etc/tmpfiles.d/coms-labd.conf
sudo install -d -m 0755 /opt/coms-labd
sudo install -m 0644 "$DEPLOY/labd/labd.mjs" "$DEPLOY/labd/seccomp.json" /opt/coms-labd/
sudo install -m 0644 "$DEPLOY/labd/deploy/coms-labs.slice" "$DEPLOY/labd/deploy/coms-labd.service" /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now 'run-coms\x2dctflab.mount'
sudo systemd-tmpfiles --create /etc/tmpfiles.d/coms-labd.conf
sudo systemctl enable --now coms-labd

# 6. 확인
systemctl status coms-labd --no-pager
journalctl -u coms-labd -n 20 --no-pager          # {"event":"listening",...}. "reconcile-failed"가 있으면 유닛 제한이 docker CLI를 막은 것입니다
ls -ld /run/coms-labd /run/coms-ctflab /run/coms-labd-flags   # 0750 coms-labd:coms-labd, 0750 coms-labd:coms-ctflab, 0700 coms-labd:coms-labd
findmnt /run/coms-ctflab                          # tmpfs ... size=8192k,nr_inodes=1024,mode=750,gid=65532, noexec·nosuid·nodev
ls -l /run/coms-labd/labd.sock                    # srw-rw---- coms-labd coms-labd
systemctl show coms-labs.slice -p MemoryMax -p CPUQuotaPerSecUSec
systemctl show coms-labd -p ControlGroup          # /system.slice/coms-labd.service (랩 슬라이스 밖)
# 첫 랩을 시작한 뒤: 랩 컨테이너가 슬라이스 아래에 있어야 합니다.
systemd-cgls -u coms-labs.slice                   # docker-<id>.scope 들이 보여야 합니다

# 7. 사이트 쪽(마지막): .env에 CTF_LABS_ENABLED=true를 넣고 backend와 frontend를 다시 만듭니다.
#    backend는 시작할 때 비밀을 읽고, 새 frontend는 5단계의 tmpfs를 처음부터 읽기 전용으로 붙입니다.
#    그 전에 플래그 키를 만듭니다(docs/server-only-answers.md). backend(gid 101)만 읽습니다. compose가 키 없이 먼저 돌았다면
#    그 자리에 Docker가 만든 빈 디렉터리가 있으니 지웁니다.
sudo rmdir "$DEPLOY/secrets/answers/ctf-lab-key" 2>/dev/null || true
sudo sh -c 'umask 077 && head -c 48 /dev/urandom > "$1"' sh "$DEPLOY/secrets/answers/ctf-lab-key"
sudo chown root:101 "$DEPLOY/secrets/answers/ctf-lab-key" && sudo chmod 0640 "$DEPLOY/secrets/answers/ctf-lab-key"
cd "$DEPLOY" && docker compose --env-file .env -f docker-compose.yml up -d --force-recreate --no-deps coms-backend coms-frontend
docker exec coms-backend su-exec spring sh -c 'test -r /etc/coms-labd/labd-secret && test -w /run/coms-labd/labd.sock && echo backend-ok'
docker exec coms-frontend sh -c 'grep ^Groups /proc/$(pgrep -f "nginx: worker" | head -n 1)/status'   # 65532가 있어야 합니다
docker exec coms-frontend awk '$2 == "/run/coms-ctflab" {print $3, $4}' /proc/mounts                   # tmpfs ro,...
```

순서는 tmpfs 마운트 → tmpfiles → labd → compose up입니다. tmpfiles가 마운트한 tmpfs의 루트에 소유자를 정하고, labd가 그 아래를 쓰고, 사이트는 다 준비된 뒤에 켭니다.

### `/etc/coms-labd`는 디렉터리째, 사이트는 labd 없이도 뜹니다

- backend는 `/etc/coms-labd`를 같은 경로에 읽기 전용으로 받습니다. 비밀 파일 하나만 마운트하지 않습니다. 파일이 없을 때 Docker는 그 자리에 디렉터리를 만들고(`docs/server-only-answers.md`), 그러면 3단계가 비밀을 쓰지 못합니다.
- labd를 설치하기 전에 사이트를 배포해도 됩니다. Docker가 `/etc/coms-labd`, `/run/coms-labd`, `/run/coms-ctflab`를 빈 디렉터리(`root:root` 0755)로 만들고, backend는 비밀이 없으니 랩 시작에 503으로 답합니다(`CTF_LABS_ENABLED=false`이면 404). 나머지 사이트는 그대로입니다.
  - 그 뒤 3단계는 그 `/etc/coms-labd`를 쓰고, 5단계의 tmpfiles는 `/run/coms-labd`의 소유자와 권한을 맞춥니다. 같은 디렉터리라서 돌던 backend도 그 안의 파일을 봅니다.
  - `/run/coms-ctflab`에는 5단계에서 tmpfs가 붙습니다. frontend는 이 경로를 `rprivate`로 마운트하므로, 먼저 떠 있던 frontend는 그 밑의 빈 디렉터리만 계속 봅니다. 7단계에서 frontend를 다시 만들면 tmpfs가 읽기 전용으로 보입니다. `rslave`를 쓰지 않는 이유는 나중에 들어온 마운트가 컨테이너 안에서 읽기 전용이 아니기 때문입니다(실측).
  - **규칙: 돌고 있는 호스트에서 `/run/coms-ctflab`를 다시 붙였으면(`systemctl restart 'run-coms\x2dctflab.mount'`, 손으로 한 umount·mount) coms-frontend를 다시 만듭니다.** `cd "$DEPLOY" && docker compose --env-file .env -f docker-compose.yml up -d --force-recreate --no-deps coms-frontend`. 그러지 않으면 frontend는 예전 tmpfs를 계속 보고, 새 랩의 소켓에 닿지 못해 502를 냅니다. 재부팅은 해당하지 않습니다. 마운트 유닛이 `local-fs.target` 전, 곧 docker보다 먼저 붙습니다.
- 이 디렉터리는 backend가 모두 읽을 수 있습니다. backend가 읽으면 안 되는 파일을 두지 않습니다(지금은 `labd-secret`과 `images.json`뿐입니다).
- 비밀은 backend가 시작할 때 한 번 읽습니다. 비밀을 바꾸거나, 디렉터리를 지웠다 다시 만들었으면(되돌리기 뒤 재설치) backend를 다시 만듭니다.

Node는 22 이상이어야 합니다(`/usr/bin/node --version`). Ubuntu 26.04의 apt `nodejs`(22.x)로 충분합니다(`sudo apt install nodejs`). 테스트 23개가 Node 22와 26에서 모두 통과했습니다. 데몬은 npm 의존성이 없습니다.

유닛의 보안 설정(`CapabilityBoundingSet=`, `PrivateDevices=`, `ProtectKernelTunables=`, `ProtectKernelModules=`, `ProtectControlGroups=`, `RestrictNamespaces=`, `LockPersonality=`, `RestrictSUIDSGID=`, `SystemCallArchitectures=native`)은 docker CLI가 `/run/docker.sock`에 붙는 클라이언트일 뿐이라 쓰지 않는 것들입니다. 서버에서 처음 켤 때 6단계의 journal로 확인합니다(시작 직후의 정리가 `docker ps`를 부릅니다).

## 갱신

`labd.mjs`나 `seccomp.json`이 바뀌면 5단계의 `/opt/coms-labd` `install` 줄을 다시 하고 `sudo systemctl restart coms-labd`를 합니다. 재시작해도 돌고 있는 랩은 그대로입니다. 새 프로세스가 시작할 때 라벨로 상태를 맞춥니다. 만료되거나 멈춘 컨테이너, 소켓 디렉터리 확인을 통과하지 못하는 컨테이너를 지우고, 컨테이너가 없는 파일을 지웁니다. 비밀을 바꾸면 backend도 다시 시작합니다.

## 되돌리기

메인 사이트는 labd에 의존하지 않으므로 아래 순서로 언제든 걷어낼 수 있습니다.

순서는 사이트 → labd입니다. 먼저 사이트가 랩을 부르지 않게 하고, 그다음 데몬을 멈춥니다.

```sh
# 1. .env에서 CTF_LABS_ENABLED=false로 바꾸고 compose up으로 backend를 다시 만듭니다. 시작과 랩 접속이 모두 404가 됩니다.
cd "$DEPLOY" && docker compose --env-file .env -f docker-compose.yml up -d coms-backend
# 2. 데몬을 멈추고 남은 랩 컨테이너를 지웁니다.
sudo systemctl disable --now coms-labd
sudo docker ps -aq --filter label=coms.ctflab.instance --filter name=^/coms-ctflab- | xargs -r sudo docker rm -f
# 3. 설치한 것을 지웁니다.
sudo systemctl disable --now 'run-coms\x2dctflab.mount'
sudo rm -f /etc/systemd/system/coms-labd.service /etc/systemd/system/coms-labs.slice /etc/tmpfiles.d/coms-labd.conf
sudo rm -f '/etc/systemd/system/run-coms\x2dctflab.mount'
sudo systemctl daemon-reload
sudo rm -rf /opt/coms-labd /etc/coms-labd /run/coms-labd /run/coms-ctflab /run/coms-labd-flags
sudo userdel coms-labd
sudo groupdel coms-labd; sudo groupdel coms-ctflab
```

compose의 마운트는 그대로 둬도 됩니다. 다음 배포 때 Docker가 빈 디렉터리를 다시 만들 뿐입니다.
