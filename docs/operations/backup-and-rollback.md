# 백업과 되돌리기

운영 서버의 데이터베이스 백업이 어디에 쌓이는지, 배포가 실패하면 무슨 일이 일어나는지, 손으로 복원하는 방법을 정리한 문서입니다.

## 백업은 언제, 어디에 생기나요

| 종류 | 언제 | 파일 이름 | 보관 |
| --- | --- | --- | --- |
| 매일 백업 | `db-backup` 서비스가 켜질 때 한 번, 그 뒤로 24시간마다 | `daily-YYYYMMDDTHHMMSS.dump` | 14일 (`BACKUP_KEEP_DAYS`) |
| 배포 직전 백업 | 배포할 때마다, 새 버전이 DB 마이그레이션을 돌리기 전 | `predeploy-YYYYMMDDTHHMMSS-<커밋>.dump` | 최근 10개 |
| 업로드 파일 | 매일 백업과 함께. 단, 디스크 여유가 업로드 용량의 3배 이상일 때만 | `uploads-YYYYMMDDTHHMMSS.tar.gz` | 최근 2개 |
| 채점기 기록 | 매일 백업과 함께 | `runner-state-YYYYMMDDTHHMMSS.tar.gz` | 14일 (`BACKUP_KEEP_DAYS`) |
| 롤링 페이퍼 편지 | 매일 백업과 함께 ([복원](../rolling-paper.md#백업과-복원)) | `snowdrop-YYYYMMDDTHHMMSS.db` | 14일 (`BACKUP_KEEP_DAYS`) |

- 위치는 기본적으로 저장소 폴더 **옆의** `coms-backups/`입니다. 예를 들어 배포 경로가 `~/apps/coms-website`라면 `~/apps/coms-backups/`입니다.
- 위치를 바꾸려면 서버의 `.env`에 `COMS_BACKUP_DIR`을 설정합니다.
- 배포 스크립트의 `git clean`은 저장소 폴더 안만 지우기 때문에, 저장소 밖에 있는 백업은 지워지지 않습니다.
- 파일은 `pg_dump`의 custom 형식이라 압축되어 있고, `pg_restore`로 복원합니다.
- 회원 개인정보가 들어 있어서 폴더와 파일 모두 소유자만 읽을 수 있습니다(700/600).
- 배포 직전 백업이 실패하면 **배포를 멈춥니다**. 백업 없이 마이그레이션을 돌리지 않기 위해서입니다.

> ⚠️ 같은 디스크에 있는 백업은 디스크가 망가지면 같이 사라집니다. `coms-backups/`를 주기적으로 서버 밖으로 복사하세요.
>
> ```bash
> # 예: 내 PC에서 서버 백업을 받아오기
> rsync -av --chmod=F600 <배포계정>@<서버>:~/apps/coms-backups/ ./coms-backups/
> ```

## 암호화한 백업을 메일로 서버 밖에 보관하기

매일 아침 7시 30분(서울)에 가장 최근 `daily-*.dump`를 암호화해 첨부한 메일이 지정한 주소로 갑니다. 기본은 꺼져 있습니다.

**켜기** (서버 `.env`에 둘 다 넣고 백엔드를 다시 만듭니다. 하나만 있으면 꺼진 채로 경고만 남깁니다)

```
COMS_BACKUP_MAIL_TO=받을주소@example.com
COMS_BACKUP_MAIL_PASSPHRASE=<openssl rand -hex 32 로 만든 값>
```

- 비밀문장은 `openssl rand -hex 32`로 만드세요(숫자와 영문 소문자만). `$`가 들어 있으면 compose가 `.env`의 값을 바꿔 읽어서, 적어 둔 문장으로는 풀 수 없는 백업이 됩니다.
- 켠 뒤 처음 온 메일을 바로 한 번 복호화해 SHA-256이 맞는지 확인하세요.

- `MAIL_ENABLED=true`와 `SMTP_*`가 이미 설정돼 있어야 합니다(인증 메일과 같은 계정을 씁니다).
- 비밀문장은 20자 이상이어야 하고 앞뒤 공백이 없어야 하며(있으면 꺼진 채 경고), 이 메일에는 들어 있지 않습니다. 메일함이 털려도 비밀문장은 서버 `.env`와 따로 적어 둔 곳에만 있어야 합니다. 잃어버리면 이 메일 백업은 풀 수 없습니다.
- 암호화하지 않은 백업은 어떤 설정에서도 보내지 않습니다.
- 메일은 STARTTLS가 되는 SMTP로만 나갑니다(`SMTP_STARTTLS_REQUIRED=true`가 기본이며 인증 메일 등 다른 메일에도 적용됩니다). 서버가 STARTTLS를 안 주면 보내지 않고 실패합니다.
- 파일마다 한 번만 보냅니다. 메일은 보냈는데 기록이 실패하면 같은 파일이 한 번 더 갈 수 있습니다. 이틀 연속 새 파일이 없으면 조용히 넘어가고, 3일 넘게 못 보내면 하루에 한 통씩 "백업 메일이 없다"는 알림이 옵니다.
- 암호화·인코딩한 메일 전체가 24 MB(`coms.backup-mail.max-bytes`, Gmail 한도 25 MB 아래)를 넘는 백업(원본 약 17 MB 이상)은 첨부하지 않고 "너무 커서 못 보냈다"는 알림만 갑니다. 이 알림은 백업을 보낸 것으로 치지 않아 3일 알림은 계속 옵니다.
- **메일에 들어가지 않는 것**: 업로드 파일(`uploads-*.tar.gz`, 40 MB 이상일 수 있음)과 채점기 기록. 이 둘은 위 rsync로 따로 받으세요.

**복호화와 복원**

복호화한 파일은 암호화되지 않은 회원 개인정보입니다. 이번에만 쓸 비공개 폴더를 새로 만들어 거기서 푸세요(`umask 077`이 없으면 풀린 파일을 다른 사용자도 읽을 수 있습니다). 첨부 파일은 먼저 그 폴더에 저장합니다.

```bash
umask 077; d=$(mktemp -d); cd "$d"
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -in daily-YYYYMMDDTHHMMSS.dump.enc -out daily-YYYYMMDDTHHMMSS.dump
shasum -a 256 daily-YYYYMMDDTHHMMSS.dump   # 메일 본문의 원본 SHA-256과 같은지 확인
# ... 복원 ...
cd ~; rm -rf "$d"   # 복원이 끝나면 풀어 둔 파일을 폴더째 지운다
```

SHA-256이 다르면 파일이 바뀐 것이니 쓰지 마세요. 같으면 아래 "데이터베이스 복원"의 절차대로 복원합니다.

**비밀문장 바꾸기**: `.env`의 `COMS_BACKUP_MAIL_PASSPHRASE`를 새 값으로 바꾸고 백엔드를 다시 만듭니다. 이미 받은 메일은 옛 비밀문장으로만 풀리니, 옛 값도 그 메일들이 필요한 동안 보관하세요. 새 문장은 다음 새 백업부터 적용됩니다.

**서버 설정**: 백엔드 컨테이너는 백업 폴더를 읽기 전용으로 `/coms-backups`에 마운트합니다. `db-backup`은 전용 그룹(`COMS_BACKUP_READ_GID`, 기본 23117, 다른 서비스와 겹치지 않는 번호)에 폴더 접근(750)과 새 `daily-*.dump` 읽기(640)를 주고, 백엔드 이미지의 `spring` 사용자만 이 그룹에 속합니다(이미지를 빌드할 때 박히므로 번호를 바꾸면 백엔드를 다시 빌드해야 합니다). 이미 있던 옛 파일은 600 그대로라 읽을 수 없으므로, 첫 메일은 `db-backup`이 다음 매일 백업을 만든 뒤에 갑니다. 그룹을 맞추지 못하면 `db-backup` 로그에 한 줄 남습니다.

## 배포가 실패하면

배포 스크립트(`.github/workflows/deploy.yml`)는 이렇게 동작합니다.

1. 지금 돌고 있는 백엔드와 프론트엔드 이미지에 `previous` 태그를 붙여 둡니다.
2. 새 이미지를 `coms-backend:<커밋>`, `coms-frontend:<커밋>`으로 빌드하고 컨테이너를 교체합니다.
3. 백엔드 헬스 체크를 최대 3분, 공개 주소를 최대 1분 기다립니다.
4. 결과에 따라 나뉩니다.
   - **성공하면** 새 이미지를 `latest`로 표시하고, 현재와 직전 이미지만 남기고 나머지는 지웁니다.
   - **실패하면** `previous` 이미지로 바로 되돌리고 다시 헬스 체크를 합니다. 되돌리기에 성공해도 배포 작업은 실패(빨간색)로 남으니, 원인을 고친 뒤 다시 배포하세요.

컨테이너 로그는 공개 저장소의 작업 기록에 남기지 않습니다. 대신 서버의 `~/deploy-logs/`에 저장하고 30일 뒤 지웁니다.

## 손으로 이전 버전으로 되돌리기

자동 되돌리기가 실패했거나, 배포는 성공했는데 나중에 문제가 발견된 경우입니다.

```bash
cd ~/apps/coms-website

# 남아 있는 이미지 확인 (현재, previous, latest)
docker image ls coms-backend
docker image ls coms-frontend

# 직전 버전으로 되돌리기
docker tag coms-backend:previous coms-backend:latest
docker tag coms-frontend:previous coms-frontend:latest
COMS_IMAGE_TAG=previous docker compose --env-file .env up -d --no-build coms-backend coms-frontend
curl -fsS http://127.0.0.1:8080/actuator/health
```

새 버전이 추가한 DB 마이그레이션은 되돌려지지 않습니다. 대부분의 마이그레이션은 컬럼과 테이블을 추가하기만 해서 이전 버전도 그대로 동작합니다. 그렇지 않은 경우에는 아래처럼 DB를 복원하세요.

### 회비 입금 신고(V155)를 되돌릴 때

V155는 회비에 `REPORTED`(입금 신고) 상태를 더합니다. V155보다 앞선 앱 이미지는 이 상태를 모르므로, 되돌리기 전에 신고 상태를 미납으로 돌려 두세요. 신고 메모와 시각은 남고, 회원은 다시 "입금했어요"를 누르면 됩니다.

```bash
docker compose --env-file .env exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  <<< "UPDATE dues_records SET status='UNPAID' WHERE status='REPORTED';"
```

### V158(프로필 v2: 사진·보상) 뒤로 되돌릴 때

V158은 V154~V157 다음에 들어갑니다. V158이 적용된 DB에서 그 앞 이미지로 되돌릴 때는 **이미지만 되돌리면 되고, Flyway repair는 하지 않습니다.**

- 이전 이미지는 자기가 모르는 더 높은 버전(V158)을 건너뛰고 그대로 뜹니다. Flyway의 기본 설정(`ignoreMigrationPatterns=*:future`)이 이렇게 동작합니다. PostgreSQL 16과 Flyway 12.4에서 확인했습니다.
- V158은 테이블과 컬럼을 더하고 `member_profiles.links`를 넓히기만 합니다. 이전 코드가 쓰는 행에는 `background` 기본값(`bg:plain`)이 들어갑니다.
- **데이터는 이전 앱과 다 맞지는 않습니다.** 새 버전에서 회원이 링크를 5개 이상 넣었거나 새 링크 종류(이메일, 웹사이트, Instagram, 티스토리, velog, LinkedIn, YouTube, Notion)를 썼다면, 이전 앱은 그 회원의 프로필 저장을 400으로 거절합니다. 이전 앱은 링크를 4개까지, 종류는 GitHub·백준·블로그·기타만 받습니다. 그래서 이미지만 되돌리면 앱은 뜨지만, 그런 회원은 다시 새 버전으로 올릴 때까지 프로필을 고치지 못합니다.
- 그래서 회원이 새 링크를 쓰기 시작한 뒤에는 **되돌리지 말고, 고친 새 버전을 배포(roll forward)** 하세요. 링크 데이터를 이전 형식으로 바꾸는 역마이그레이션은 만들지 않습니다.
- 운영 DB에 이미 적용된 `V158__member_rewards.sql`은 **고치지 마세요.** 내용이 바뀐 V158로 다시 배포하면 checksum이 맞지 않아 백엔드가 뜨지 않습니다. 바꿀 것이 있으면 V159 이후의 새 마이그레이션으로 만드세요.
- `COMS_FLYWAY_AUTO_REPAIR=true`는 이력에 실패한(FAILED) 마이그레이션이 있을 때만 `flyway.repair()`를 돌립니다. checksum만 어긋난 경우에는 돌지 않으므로 이 값으로는 풀리지 않습니다.
- 그래도 이력을 손으로 맞춰야 하면, 먼저 아래 '데이터베이스 복원'의 2번으로 지금 상태를 백업하세요. 그다음 `flyway_schema_history`의 V158 행을 확인하고 repair합니다.

### V159(모임 사진첩) 뒤로 되돌릴 때

V159는 `albums.study_group_id`, `albums.event_date` 컬럼과 제약만 더합니다. 이전 이미지는 컬럼을 몰라도 뜨지만, **이전 코드는 `study_group_id`를 무시합니다.** 그래서 V159 이전 이미지로 되돌리면 모임 사진첩이 동아리 사진첩처럼 취급되어 정회원 모두에게 목록과 사진이 보입니다.

- **자동 되돌리기도 무조건 안전하지는 않습니다.** 새 컨테이너는 헬스 체크가 실패하기 전에 이미 요청을 받을 수 있어서, 그 사이에 모임 사진첩이 만들어졌을 수 있습니다.
- **V159 앞으로 되돌리기 전에는 언제나(자동이든 손으로든) 먼저 이 개수를 확인하세요.**

```bash
docker compose --env-file .env exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At' \
  <<< "SELECT count(*) FROM albums WHERE study_group_id IS NOT NULL;"
```

0이면 이미지만 되돌리면 됩니다. 0보다 크면 아래 절차로 정리하거나, 되돌리지 말고 고친 새 버전을 배포(roll forward)하세요. 정리할 때는 백엔드를 멈춘 채 모임 사진첩을 지웁니다. 먼저 파일 목록을 따로 저장합니다.

```bash
# 1. 모임 사진첩의 파일 이름을 저장해 둔다 (한 줄이 stored_name|thumb_name, 뒤에 두 파일을 모두 지운다)
docker compose --env-file .env exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At' \
  <<< "SELECT p.stored_name, p.thumb_name FROM album_photos p JOIN albums a ON a.id = p.album_id WHERE a.study_group_id IS NOT NULL;" \
  > ~/group-album-files.txt

# 2. 모임 사진첩의 사진 행과 앨범 행을 지운다 (사진은 album_photos가 앨범에 ON DELETE CASCADE로 묶여 있다)
docker compose --env-file .env exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  <<< "DELETE FROM albums WHERE study_group_id IS NOT NULL;"
```

2번까지 마친 뒤 이미지를 되돌리고, 1번 파일 목록의 각 줄에서 `stored_name`과 `thumb_name` 두 파일을 모두 업로드 폴더에서 지웁니다. 사진을 지우지 않으려면 **V159 앞으로 되돌리지 말고** 고친 새 버전을 배포(roll forward)하세요. 모임 사진첩을 지우면 모임 회원의 사진이 사라지므로, 지우기 전에 모임장에게 알리세요.

## 데이터베이스 복원

> 복원하면 지금 DB 내용이 백업 시점으로 **덮어써집니다**. 복원 전에 지금 상태도 한 번 더 백업해 두세요.

```bash
cd ~/apps/coms-website
BACKUPS=../coms-backups

# 1. 복원할 파일 고르기 (최신 순)
ls -lt "$BACKUPS"

# 2. 지금 상태도 백업
docker compose --env-file .env exec -T db \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' \
  > "$BACKUPS/before-restore-$(date +%Y%m%dT%H%M%S).dump"

# 3. 백엔드를 멈춰서 복원 중에 쓰기가 일어나지 않게 하기
docker compose --env-file .env stop coms-backend

# 4. 복원 (기존 객체를 지우고 백업 내용으로 다시 만듦)
docker compose --env-file .env exec -T db \
  sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' \
  < "$BACKUPS/daily-20261026T030000.dump"

# 5. 백엔드 다시 시작하고 확인
docker compose --env-file .env start coms-backend
curl -fsS http://127.0.0.1:8080/actuator/health
```

복원 파일이 정상인지 미리 확인만 하려면 목록을 출력해 봅니다.

```bash
docker compose --env-file .env exec -T db pg_restore --list < "$BACKUPS/daily-20261026T030000.dump" | head
```

## 업로드 파일

게시글 이미지와 자료실 파일은 DB가 아니라 Docker 볼륨(`backend-uploads`)에 있습니다.

- `db-backup` 서비스가 매일 `uploads-*.tar.gz`로 압축해 둡니다.
- 디스크가 가득 차면 사이트가 멈추기 때문에, 여유 공간이 부족한 날은 건너뛰고 로그에 남깁니다. 로그는 `docker compose logs db-backup`으로 봅니다.

복원은 백엔드를 멈춘 뒤 압축을 풉니다.

```bash
docker compose --env-file .env stop coms-backend
docker run --rm -v coms-website_backend-uploads:/data -v "$PWD/../coms-backups":/in:ro alpine \
  sh -c 'tar xzf /in/uploads-20261026T030000.tar.gz -C /data'
docker compose --env-file .env start coms-backend
```

볼륨 이름은 `docker volume ls`로 확인합니다. 보통 `<저장소 폴더 이름>_backend-uploads`입니다.

## 채점기 기록

회원이 만든 문제, 대회, 대결, 풀이 기록은 DB가 아니라 채점기의 Docker 볼륨(`coms-study-runner-state`)에 JSON 파일로 있습니다.

- `db-backup` 서비스가 매일 `runner-state-*.tar.gz`로 압축해 둡니다. 용량이 작아서 디스크 여유를 따지지 않습니다.

복원은 채점기를 멈춘 뒤 압축을 풉니다. 압축을 풀면 같은 이름의 파일만 덮어쓰고, 백업 뒤에 생긴 파일은 그대로 남습니다.

```bash
docker compose --env-file .env stop coms-study-runner
docker run --rm -v coms-study-runner-state:/data -v "$PWD/../coms-backups":/in:ro alpine \
  sh -c 'tar xzf /in/runner-state-20261026T030000.tar.gz -C /data'
docker compose --env-file .env start coms-study-runner
```

## 프로필 배경 그림

프로필 배경 그림(`bg/<이름>.webp`)은 저장소(git)에도 이미지에도 들어 있지 않습니다. 서버의 `/home/kw/apps/coms-reward-art/`(배포 폴더 옆 `../coms-reward-art`, `.env`의 `COMS_REWARD_ART_DIR`로 바꿀 수 있음)에 있고, `coms-frontend`가 읽기 전용으로 마운트해 로그인한 회원에게만 `/reward-art/`로 내보냅니다. 파일이 없으면 배경은 그림 없이 색 그라데이션만 보입니다.

- 새 그림 추가: `scp 새그림.webp 서버:/home/kw/apps/coms-reward-art/bg/` 한 뒤 `chmod -R a+rX /home/kw/apps/coms-reward-art`. 파일 이름이 배경 키(`bg:이름`)와 같아야 합니다.
- 배포는 이 폴더가 비어 있거나 없으면 경고만 남기고 계속합니다. 배포의 `git clean`은 저장소 바깥이라 건드리지 않습니다.
- 서버 밖 백업은 관리자가 로컬에 원본 복사본을 따로 보관합니다. 서버 폴더를 잃으면 그 복사본을 같은 위치에 올립니다.
