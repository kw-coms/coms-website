# 롤링 페이퍼 (`/snowdrop/`)

서영민 부원이 만든 snowdrop을 허락을 받아 우리 서버에서 돌립니다. 화면과 디자인은 원본이고, 동아리 사이트 계정으로 로그인하게 하고 조금 다듬었습니다. 고친 소스(아래에서 "포크")는 공개하지 않고 회장이 보관합니다. 실행 파일만 이 저장소의 `snowdrop-coms-v*` 릴리스에 올립니다.

## 일정 (한국 시간)

| 언제 | 무엇 |
| --- | --- |
| 2026-12-25 09:00 | 편지 공개. 받은 사람이 자기 편지를 읽을 수 있습니다 |
| 2026-12-26 00:00 | 그 전에 편지를 쓰지 않은 사람의 늦은 편지 마감 |
| 2027-01-01 00:00 | 답장 공개 |

시각은 포크의 `ServerTimeService.kt`에 있습니다.

편지와 답장은 쓴 사람과 받은 사람만 봅니다(`coms-v8`부터, 2026-12-25 회장 결정). 공개 뒤에도 다른 부원에게는 편지도 편지 수도 보이지 않습니다. 예외는 아래 로그인 절의 관리자 화면뿐입니다. `coms-v7`까지는 공개된 뒤 모든 부원이 모든 편지를 읽을 수 있었습니다. `coms-v9`부터는 남의 편지에 수정, 삭제, 답장을 시도해도 없는 편지와 똑같은 404가 나와, 편지나 답장이 있는지 알 수 없습니다. 관리자 화면의 편지 수는 그 사람을 제거할 때 함께 지워지는 편지 수이며, 공개 전에도 보이고 숨긴 편지도 셉니다.

## 구조

- `coms-snowdrop` 컨테이너(`snowdrop/Dockerfile`, `docker-compose.yml`)가 앱 전체입니다. 편지는 사이트 DB가 아니라 자기 SQLite 파일(`snowdrop-data` 볼륨)에 있습니다.
- `nginx.frontend.conf`의 `/snowdrop/`이 연결합니다. 사이트의 로그인 쿠키는 앱 서버로 넘기지 않습니다. 다만 화면은 사이트와 같은 주소에서 돌기 때문에, 앱의 스크립트는 방문자의 권한으로 사이트 API를 부를 수 있습니다. 그래서 앱 파일을 체크섬으로 고정하고, 새 버전은 리뷰를 거친 PR로만 올립니다.
- 앱이 꺼져 있어도 사이트는 영향을 받지 않습니다. 배포에서는 회로 Lab 컴파일러와 같은 사이드카로 다룹니다(`scripts/deploy-sidecars.sh`).

## 로그인

1. 페이지가 열릴 때마다 브라우저가 `POST /api/snowdrop/ticket`을 부릅니다(`SnowdropTicketService`). 60초 동안 한 번만 쓸 수 있는 서명된 티켓이 나옵니다.
2. 브라우저가 그 티켓을 앱의 `/snowdrop/api/auth/sso`에 냅니다. 형식은 포크의 `SSO.md`에 있습니다.

티켓에는 공개 프로필 번호, 기수와 이름, 관리자 여부, 전체 부원 명단이 들어갑니다. 학번은 넣지 않습니다. 명단에 새로 생긴 부원은 자동으로 추가되고, 명단에서 빠진 사람(탈퇴·차단)은 로그아웃됩니다. 이미 쓴 편지는 지워지지 않습니다. 사이트에서 로그아웃하면 같은 브라우저의 롤링 페이퍼 로그인도 함께 끝납니다.

앱의 관리자는 사이트의 관리자(`ADMIN`) 역할입니다. 관리자는 공개 전에도 편지 앞부분을 보고 지울 수 있고, 익명 편지도 관리 화면의 "편지 관리"에서 누가 썼는지 볼 수 있습니다. 다른 부원에게는 계속 익명입니다. 편지 쓰는 화면이 이 사실을 알리기 전(`coms-v3` 이하)에 저장된 익명 편지는 관리자에게도 쓴 사람이 보이지 않습니다.

지운 편지와 답장은 관리 화면의 "삭제 기록"에 남습니다(`coms-v6`부터). 누가 누구에게 썼는지, 앞부분 60자, 지운 시각, 쓴 사람이 지웠는지 관리자가 지웠는지만 남고 전체 내용은 남지 않습니다. 지우기 전에 화면이 이 사실을 알립니다.

서명 열쇠는 앱이 처음 켜질 때 스스로 만들어 `snowdrop-sso` 볼륨에 둡니다. 백엔드만 읽기 전용으로 함께 봅니다. `.env`에 넣을 값은 없습니다. 열쇠를 바꾸려면 볼륨의 `secret`을 지우고 `coms-snowdrop`을 다시 시작합니다.

## 바깥으로 나가는 요청

배경음악(YouTube, 처음 누른 뒤에만)과 이모지 글꼴(Google Fonts)은 방문자의 브라우저가 받습니다. 관리 화면에서 Gemini 키를 넣으면 편지 내용이 욕설 검사를 위해 Google로 갑니다. 기본은 꺼져 있고, 켤 때는 부원에게 먼저 알려야 합니다.

## 백업과 복원

앱이 한 시간마다 온전한 사본을 만들고, `db-backup`이 하루에 한 번 `coms-backups/snowdrop-<시각>.db`로 옮깁니다([백업과 되돌리기](operations/backup-and-rollback.md)). 되돌리려면:

```bash
docker compose --env-file .env stop coms-snowdrop
docker run --rm -i --user 10020:101 -v coms-website_snowdrop-data:/data alpine \
  sh -c 'cat > /data/restore.db && [ -s /data/restore.db ] && rm -f /data/snowdrop.db-wal /data/snowdrop.db-shm && mv /data/restore.db /data/snowdrop.db && ls -l /data' \
  < ../coms-backups/snowdrop-<시각>.db
docker compose --env-file .env start coms-snowdrop
```

받은 파일이 비어 있으면 지금 DB를 건드리지 않고 멈춥니다. 마지막에 나오는 `snowdrop.db`의 크기가 백업 파일과 같은지 확인하세요. 볼륨 이름 앞부분은 배포 폴더 이름입니다(`docker volume ls`로 확인).

## 새 버전 올리기

1. 포크의 `coms` 브랜치에서 고치고 `gradle :server:test :server:shadowJar`(JDK 21)로 `server/build/libs/server-all.jar`를 만듭니다.
2. 이 저장소에 `snowdrop-coms-v<번호>` 태그로 릴리스를 만들어 그 파일을 올립니다. "Latest"로 표시하지 않습니다. 이미 올린 파일은 바꾸지 않습니다.
3. `snowdrop/Dockerfile`의 주소와 `sha256`을 고쳐 PR을 냅니다.
