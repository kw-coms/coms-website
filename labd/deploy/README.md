# coms-labd 설치와 되돌리기

`coms-labd`는 CTF 라이브 랩 컨테이너를 만들고 지우는 호스트 데몬입니다(설계: [`docs/ctf-live-labs.md`](../../docs/ctf-live-labs.md) §1·§2·§6). docker 권한을 가진 곳은 이 데몬 하나뿐이고, backend는 unix 소켓으로 서명된 네 가지 요청만 보낼 수 있습니다.

**이 디렉터리의 파일은 저장소에만 있습니다. 서버에 설치하는 일은 서버 시스템 설정 변경이라서, 배포 단계에서 아래 목록과 되돌리는 방법을 보여 드리고 확인을 받은 뒤에 합니다(§12, sudo 필요).**

## 무엇이 어디에 생기나

| 경로 | 소유·권한 | 내용 |
|---|---|---|
| `/opt/coms-labd/labd.mjs`, `seccomp.json` | root, 0644 | 데몬과 랩용 seccomp 프로필. labd 계정은 자기 코드를 고칠 수 없습니다 |
| `/etc/coms-labd/images.json` | root, 0644 | 이미지 허용 목록 |
| `/etc/coms-labd/labd-secret` | 링크 | backend와 같이 쓰는 HMAC 비밀(`secrets/answers/labd-secret`)을 가리킵니다 |
| `/etc/systemd/system/coms-labd.service`, `coms-labs.slice` | root, 0644 | 이 디렉터리의 두 파일 |
| `/run/coms-labd/labd.sock` | `coms-labd:coms-labd` 0660 | backend가 붙는 소켓 |
| `/run/coms-ctflab/<id>/lab.sock` | 디렉터리 `coms-labd:coms-ctflab` 0750 | 랩이 여는 소켓. nginx가 붙습니다(PR 6) |
| `/run/coms-labd-flags/<id>` | `coms-labd:coms-ctflab` 0440, 디렉터리 0700 | 인스턴스 플래그. 컨테이너의 `/run/flag`로 읽기 전용 바인드합니다 |

계정과 그룹은 세 개입니다.

- `coms-labd`(시스템 계정, 기본 그룹 `coms-labd`): 데몬을 돌립니다. 유닛이 `docker`와 `coms-ctflab`을 보조 그룹으로 줍니다.
- `coms-ctflab`(gid **65532** 고정): 모든 랩 프로세스가 uid·gid 65532로 돕니다. labd는 이 그룹으로 랩 디렉터리와 플래그 파일을 넘깁니다. nginx 컨테이너가 이 gid를 `group_add`로 받아 랩 소켓에 붙습니다(PR 6).
- backend 컨테이너는 `coms-labd`의 gid를 `group_add`로 받아 `labd.sock`에 붙습니다(PR 6).

## 요청 형식

연결마다 한 줄을 보내고 한 줄을 받습니다.

```
<hex HMAC-SHA256(비밀, 본문)> <본문>\n
```

- 본문은 JSON 객체이고 `op`과 `ts`(밀리초)가 있습니다. 본문이 4096바이트를 넘거나, MAC이 없거나 틀리거나, `ts`가 지금과 30초 넘게 차이 나거나, 같은 MAC이 다시 오면 거절합니다.
- `op`마다 받는 필드가 정해져 있고, 그 밖의 필드가 하나라도 있으면 거절합니다.
  - `start`: `labId`(`[a-z][a-z0-9-]{1,31}`, 허용 목록에 있어야 함), `instanceId`(소문자 16hex), `flag`(`COMS{[a-z0-9_]{3,80}}`)
  - `stop`: `instanceId`
  - `list`, `pressure`: 없음
- 답은 `{"ok":true,...}` 또는 `{"ok":false,"error":"<코드>"}`입니다. 코드는 `bad-mac`, `stale`, `replayed`, `too-large`, `bad-request`, `unknown-lab`, `busy`, `low-memory`, `exists`, `docker-failed`, `not-ready` 등입니다.
- `start`는 랩 소켓이 HTTP 요청에 응답할 때까지(최대 15초) 기다렸다가 답합니다. 응답이 없으면 컨테이너를 지우고 `not-ready`로 답합니다.

## 랩 이미지가 지킬 것

- 이름은 `coms-ctflab-<labId>:<tag>`이고 서버에서 직접 빌드합니다. `docker run --pull never`라서 레지스트리에서 받지 않습니다.
- uid·gid 65532, 읽기 전용 루트, 쓰기 가능한 곳은 `/tmp`(16 MB, `noexec`)뿐입니다. 네트워크 인터페이스는 없습니다.
- `/run/lab/lab.sock`에서 HTTP를 받습니다. 소켓은 그룹이 쓸 수 있게(`0660`, umask `0007`) 만들고, 시작 후 15초 안에 응답해야 합니다. 응답한 뒤에는 `/run/lab`에 새 파일을 만들 수 없습니다.
- 플래그는 `/run/flag`에서 읽습니다. 환경변수, 명령행, 이미지에는 플래그가 없습니다.

## 설치

```sh
# 0. 저장소 체크아웃 위치(예: /srv/coms)를 DEPLOY로 둡니다.
DEPLOY=/srv/coms

# 1. 계정과 그룹. 먼저 gid 65532가 비어 있는지 봅니다(아무것도 나오지 않아야 합니다. 나오면 멈추고 확인).
getent group 65532
sudo groupadd --gid 65532 coms-ctflab
sudo groupadd --system coms-labd
sudo useradd --system --gid coms-labd --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin coms-labd

# 2. 공유 비밀: backend(gid 101)가 읽는 파일 하나를 만들고, systemd가 그 파일을 labd에 넘깁니다.
sudo sh -c "umask 077; head -c 48 /dev/urandom > $DEPLOY/secrets/answers/labd-secret"
sudo chown root:101 "$DEPLOY/secrets/answers/labd-secret" && sudo chmod 0640 "$DEPLOY/secrets/answers/labd-secret"
sudo install -d -m 0755 /etc/coms-labd
sudo ln -sfn "$DEPLOY/secrets/answers/labd-secret" /etc/coms-labd/labd-secret

# 3. 이미지 허용 목록 (kind: web 96m, oracle 128m, network 192m)
echo '{ "sample": { "tag": "1", "kind": "web" } }' | sudo tee /etc/coms-labd/images.json >/dev/null

# 4. 데몬과 유닛
sudo install -d -m 0755 /opt/coms-labd
sudo install -m 0644 "$DEPLOY/labd/labd.mjs" "$DEPLOY/labd/seccomp.json" /opt/coms-labd/
sudo install -m 0644 "$DEPLOY/labd/deploy/coms-labs.slice" "$DEPLOY/labd/deploy/coms-labd.service" /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now coms-labd

# 5. 확인
systemctl status coms-labd --no-pager
journalctl -u coms-labd -n 20 --no-pager          # {"event":"listening",...}
ls -l /run/coms-labd/labd.sock                    # srw-rw---- coms-labd coms-labd
systemctl show coms-labs.slice -p MemoryMax -p CPUQuotaPerSecUSec
```

Node는 24 이상이어야 합니다(`/usr/bin/node --version`). 데몬은 npm 의존성이 없습니다.

## 갱신

`labd.mjs`나 `seccomp.json`이 바뀌면 4단계의 `install` 두 줄을 다시 하고 `sudo systemctl restart coms-labd`를 합니다. 재시작해도 돌고 있는 랩은 그대로이고, 새 프로세스가 시작할 때 라벨로 상태를 맞춥니다(만료나 정지된 컨테이너 정리, 컨테이너가 없는 파일 삭제). 비밀을 바꾸면 backend도 다시 시작합니다.

## 되돌리기

메인 사이트는 labd에 의존하지 않으므로 아래 순서로 언제든 걷어낼 수 있습니다.

```sh
# 1. backend에서 CTF_LABS_ENABLED=false로 시작을 막습니다(설정 한 줄, backend 재시작).
# 2. 데몬을 멈추고 남은 랩 컨테이너를 지웁니다.
sudo systemctl disable --now coms-labd
docker ps -aq --filter label=coms.ctflab.instance | xargs -r docker rm -f
# 3. 설치한 것을 지웁니다.
sudo rm -f /etc/systemd/system/coms-labd.service /etc/systemd/system/coms-labs.slice
sudo systemctl daemon-reload
sudo rm -rf /opt/coms-labd /etc/coms-labd /run/coms-labd /run/coms-ctflab /run/coms-labd-flags
sudo userdel coms-labd
sudo groupdel coms-labd; sudo groupdel coms-ctflab
# 비밀 파일 secrets/answers/labd-secret은 backend가 더 이상 쓰지 않으면 지웁니다.
```
