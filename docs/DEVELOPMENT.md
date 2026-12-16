# 개발 가이드

COM's 웹사이트를 로컬에서 실행하고, 테스트하고, 배포하는 방법을 정리한 문서입니다.
프로젝트 소개는 [README](../README.md)를 참고하세요.

- [프로젝트 구조](#프로젝트-구조)
- [로컬에서 실행하기](#로컬에서-실행하기)
- [테스트와 빌드](#테스트와-빌드)
- [Docker로 실행하기](#docker로-실행하기)
- [주요 API](#주요-api)
- [환경 변수](#환경-변수)
- [배포](#배포)
- [운영 메모](#운영-메모)

## 프로젝트 구조

```text
coms-website/
├── src/                          # React 프론트엔드 (TypeScript)
│   ├── pages/                    # 화면 단위 컴포넌트 (admin/, community/, home/ 포함)
│   ├── features/                 # 활동 기록·캘린더·이벤트처럼 여러 화면이 쓰는 기능 묶음
│   ├── components/               # 공통 컴포넌트, 리치 에디터, 자료실 컴포넌트
│   ├── routes/                   # 라우트 가드, 페이지 제목, 래퍼
│   ├── services/                 # API 요청 모듈, 웹 푸시
│   ├── contexts/ hooks/ utils/   # 인증 컨텍스트, 공용 훅, 유틸리티
│   └── assets/ styles/           # 이미지, 로고, 폰트, 스타일
├── backend/                      # Spring Boot 백엔드 (Java 21)
│   └── src/main/
│       ├── java/com/coms/backend/
│       │   ├── controller/       # REST API
│       │   ├── service/          # 비즈니스 로직
│       │   ├── repository/       # JPA Repository
│       │   ├── domain/           # Entity
│       │   ├── dto/              # Request/Response DTO
│       │   ├── security/         # JWT, 인증 필터
│       │   └── config/           # 보안, 시간, Flyway 설정
│       └── resources/db/migration/   # Flyway migration
├── runner/                       # 스터디 코드 실행기(C·Java·Python 샌드박스 서비스, 직접 해보기가 호출)
├── lab/                          # COM's Circuit Lab (/lab/): 별도 Vite 앱과 Arduino 컴파일 서비스(lab/compiler)
├── tests/                        # 프론트엔드 단위 테스트(*.test.mjs)와 Playwright E2E(e2e/)
├── public/                       # 정적 파일, PWA manifest, 서비스 워커 푸시 핸들러
├── scripts/                      # 테스트 실행기, 운영 스모크 테스트, Windows 보조 스크립트
├── docs/                         # 문서, 설계 메모, README 이미지
├── docker-compose.yml
├── Dockerfile.frontend
└── nginx.frontend.conf
```

## 로컬에서 실행하기

### 1. 저장소 클론

```bash
git clone https://github.com/kw-coms/coms-website.git
cd coms-website
```

### 2. 환경 변수 설정

```powershell
Copy-Item .env.example .env
```

운영 환경에서는 `.env`의 `JWT_SECRET`, `DB_PASSWORD`, `CORS_ALLOWED_ORIGINS`, SMTP 관련 값을 반드시 실제 값으로 변경해야 합니다. `CORS_ALLOWED_ORIGINS`에는 실제로 사용하는 HTTPS 웹 출처와 모바일 앱 출처만 넣으세요.

새 운영 DB에는 기본 관리자나 실제 회원 명부가 생성되지 않습니다. 첫 관리자는 32자 이상의 무작위 `BOOTSTRAP_SECRET`을 서버의 `.env`에 설정한 뒤 `/api/maintenance/bootstrap`으로 한 번만 등록합니다. 등록 후 이 값을 `.env`에서 제거하고 백엔드를 다시 시작하세요. 기존 운영 DB에는 이 초기 설정이 다시 적용되지 않습니다.

### 3. 백엔드 실행

```powershell
cd backend
$env:SPRING_PROFILES_ACTIVE = "dev"
$env:JWT_SECRET = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
.\gradlew.bat bootRun
```

개발 프로필은 H2 파일 DB를 사용합니다. 서버는 기본적으로 `http://localhost:8080`에서 실행됩니다. 개발용 관리자 계정이 필요하면 실행 전에 `COMS_DEV_ADMIN_PASSWORD`에 12자 이상의 임의 비밀번호를 설정하세요. 소스에 고정 비밀번호는 없습니다.

JDK 21을 `JAVA_HOME`으로 지정했거나 스크립트가 인식하는 로컬 경로에 설치했다면 루트에서 다음 스크립트를 사용할 수 있습니다.

```powershell
.\scripts\start-backend.ps1
```

### 4. 프론트엔드 실행

새 터미널에서 실행합니다.

```powershell
npm ci
npm run dev
```

프론트엔드는 `http://localhost:3000`에서 실행됩니다. Vite 개발 서버는 `/api` 요청을 `http://localhost:8080`으로 프록시합니다.

### 5. Circuit Lab 실행 (선택)

Circuit Lab(`/lab/`)은 `lab/`에 있는 별도 앱입니다. 자체 `package.json`과 lockfile이 있고, 루트의 `npm test`·ESLint·타입 검사·Playwright는 `lab/`을 보지 않습니다. 사이트 메뉴(Tools → Circuit Lab)는 SPA 라우트가 아니라 `/lab/` 전체 페이지로 이동합니다.

```bash
cd lab
npm ci
npm run dev        # http://localhost:5173/lab/ (포트가 사용 중이면 Vite가 알려 주는 번호)
```

회로 보기·시뮬레이션은 이것만으로 됩니다. **스케치 컴파일**에는 Arduino 컴파일 서비스가 필요하며, 개발 서버가 `/lab/api`를 `http://127.0.0.1:8787`로 프록시합니다(`LAB_COMPILE_URL`로 변경). 컴파일 서비스는 Docker로 띄웁니다. 로그인 검사는 개발용에서 꺼져 있습니다.

```bash
docker compose -f lab/compiler/docker-compose.dev.yml up --build -d   # 127.0.0.1:8787
```

| 명령 (`lab/`에서) | 하는 일 |
| --- | --- |
| `npm run typecheck` / `npm test` | 타입 검사 / vitest (회로·시뮬레이터 코어 포함) |
| `npx vitest run src/core` | 시뮬레이터 코어 테스트만 |
| `node --test "compiler/test/*.test.mjs"` | 컴파일 서비스 테스트 (Node 22 이상) |
| `npm run e2e:browser`, `npm run e2e:prod` | 브라우저 e2e (자세한 사용법은 `lab/tools/`) |

운영 배포(이미지 구성, nginx, 소켓, 한도)는 [lab/docs/DEPLOY.md](../lab/docs/DEPLOY.md)에 있습니다.

### 6. 스터디 "직접 해보기"와 코드 실행기 (선택)

`/study/c`, `/study/java`, `/study/python`의 코드 블록은 **직접 해보기**로 편집·실행할 수 있습니다. 화면(CodeMirror 편집기, 결과·진단 패널, 저장, 공유 링크)은 `src/pages/study/playground/`에 있고, C·Java·Python 실행은 `runner/`의 별도 서비스가 맡습니다. HTML/CSS/JS는 기존 `/study-sandbox.html` iframe에서, Arduino는 Circuit Lab에서 실행합니다. API 계약은 [study-runner-api.md](study-runner-api.md)이고, 보안 모델·자원 제한·테스트는 [runner/README.md](../runner/README.md)에 있습니다.

실행기 없이도 화면 개발은 됩니다(`npm run dev`; 실행 요청은 로그인 안내나 연결 오류로 끝납니다). 실행까지 보려면 실행기를 Docker로 띄우고 개발 서버의 프록시로 연결합니다.

```bash
docker compose -f runner/docker-compose.dev.yml up --build -d   # 127.0.0.1:8788, 로컬 개발 전용(브리지 네트워크)
```

실행기는 TCP 포트가 없는 프로덕션 구성과 다릅니다(개발용은 IP 단위 제한, 인증 없음). 프로덕션 구성 전체를 로컬에서 보려면 아래 "Docker로 실행하기"의 Compose 스택을 쓰세요.

**프로덕션 배포 동작**

- `docker-compose.yml`의 `coms-study-runner`(이미지 `coms-study-runner:${COMS_IMAGE_TAG}`, 빌드 컨텍스트 `runner/`)가 `network_mode: none`, 읽기 전용 루트, 고정 seccomp 프로파일(`runner/seccomp.json`), `SETUID/SETGID/KILL/SYS_RESOURCE`만 남긴 capability, `/jobs` tmpfs로 실행합니다. 서버는 컨테이너 root이고 모든 작업은 uid 10100으로 강등해 실행합니다.
- `coms-frontend`(nginx)와 `study-runner-socket` 볼륨(소켓 전용 tmpfs)을 공유해 `/study/api/run`을 유닉스 소켓으로 프록시합니다. 요청마다 `auth_request`가 백엔드 `/api/auth/me`로 로그인을 확인하고, 백엔드가 돌려준 `X-Member-Id`가 회원 키(`X-Runner-Client`)가 됩니다. 로그인 전에는 주소별·공용 한도가, 로그인 후에는 실행기가 회원별 한도(분당 10회)와 동시 1건 제한을 적용합니다. `/study/api/health`는 컨테이너 헬스체크 전용이라 밖에서는 404입니다.
- 남용 이력(deny-list)은 디스크 볼륨 `coms-study-runner-state`에 있어 재시작해도 유지됩니다. 이 두 볼륨 이름은 프로덕션 전용이며, 테스트는 `RUNNER_SOCKET_VOLUME`/`RUNNER_STATE_VOLUME`으로 일회용 이름을 씁니다.
- **실행기는 사이트를 실패시키거나 롤백시킬 수 없습니다.** `coms-frontend`와 서로 `depends_on`이 없고, 배포는 Circuit Lab 컴파일러와 같은 경고 전용 단계(`scripts/deploy-sidecars.sh`)로만 다룹니다: 서버 여유(`free -m`, `df -h /`) 출력과 메모리 확인(가용 1200 MB 미만이면 건너뜀) → 실행 중 이미지를 `coms-study-runner:previous`로 스냅샷 → 빌드 실패는 경고만 → 사이트 헬스 체크 통과 후에만 기동(실패하면 previous로 복원) → 실제로 기동한 릴리스만 `latest`로 승격. 실행기가 내려가 있으면 `/study/api/run`은 502이고 플레이그라운드가 연결 오류를 안내합니다. 테스트: `scripts/test-deploy-sidecars.sh`.
- 호스트 nginx는 변경이 필요 없습니다(`/study/*`는 이미 프런트 컨테이너로 갑니다). 호스트 기본 `proxy_read_timeout`(60초)보다 짧게 프런트 nginx가 58초, 실행기가 약 55초 안에 끝냅니다.

| 확인 | 명령 |
| --- | --- |
| 실행기 단위·HTTP·Compose 계약 | `node --test "runner/test/*.test.mjs"` |
| 실제 툴체인과 공격 시나리오(프로덕션 제한의 컨테이너) | `runner/README.md`의 "프로덕션 Compose 파일 자체로 검증" |
| 사이트 연결(nginx·Compose·배포) 계약 | `node --import tsx tests/studyRunnerNginx.test.mjs` |
| 실제 스택에서 플레이그라운드 | 스택을 띄우고 `E2E_STACK=1 E2E_STACK_ADMIN_ID=… E2E_STACK_ADMIN_PASSWORD=… npx playwright test --project=stack` (CI의 "Production images build & boot" 잡이 같은 걸 실행) |

## 테스트와 빌드

### Frontend

| 명령 | 하는 일 |
| --- | --- |
| `npm test` | 타입 검사 + ESLint + 단위 테스트 |
| `npm run build` | 운영 빌드 |
| `npm run e2e` | 빌드 후 Playwright E2E (스모크, 접근성, 시각 회귀 포함) |
| `npm run e2e:update` | 시각 회귀 스냅샷 갱신 |
| `npm run test:e2e:backend` | 실제 백엔드를 띄워 로그인 흐름까지 검증 |
| `npm run smoke:production` | 운영 사이트 스모크 테스트 |

### Backend

```powershell
cd backend
.\gradlew.bat test
```

또는 루트에서 다음 스크립트를 사용할 수 있습니다.

```powershell
.\scripts\test-backend.ps1
```

## Docker로 실행하기

```powershell
docker compose --env-file .env up -d --build
```

Docker Desktop(Windows·macOS)에서는 `.env`에 `COMS_CTFLAB_PROPAGATION=rprivate`를 넣습니다. frontend의 CTF 랩 소켓 마운트는 기본값이 `rslave`인데, 공유 마운트가 없는 Docker Desktop은 이것을 거절해서 frontend가 시작하지 않습니다(`docs/ctf-live-labs.md` §1).

기본 포트는 다음과 같습니다.

| 서비스 | 주소 |
| --- | --- |
| Frontend | `http://127.0.0.1:3000` |
| Backend | `http://127.0.0.1:8080` |
| Health Check | `http://127.0.0.1:8080/actuator/health` |
| Circuit Lab | `http://127.0.0.1:3000/lab/` (컴파일은 로그인 필요) |

프론트엔드 Docker 빌드는 Vite 빌드 시점의 `.env` 값을 사용합니다. 로컬 Docker에서 프론트엔드가 백엔드에 직접 접근해야 한다면 `VITE_API_BASE_URL=http://localhost:8080/api`처럼 설정한 뒤 다시 빌드하세요. 운영 환경에서는 보통 reverse proxy가 `/api`를 백엔드로 전달하도록 구성합니다.

## 주요 API

전체 명세는 백엔드가 생성하는 OpenAPI 문서를 참고하세요. CI의 `OpenAPI Drift Check`가 명세와 코드가 어긋나지 않았는지 확인합니다.

| 영역 | 경로 | 권한 |
| --- | --- | --- |
| 인증 | `/api/auth/**` | 일부 공개, 일부 회원 |
| 모집 지원 | `POST /api/recruit/apply` | 공개 |
| 공지사항 조회 | `GET /api/notices/**` | 회원 |
| 공지사항 관리 | `POST`, `PUT`, `DELETE /api/notices/**` | 작성 권한 보유 회원 또는 작성자(동작별 상이) |
| 자료실 | `/api/files/**` | 회원 |
| 커뮤니티 | `/api/community/posts/**` | 회원 |
| 커뮤니티 공유 링크 | `GET /api/community/posts/{id}/share-link` | 회원 (글을 읽을 수 있는 회원에게 서명된 링크) |
| 커뮤니티 링크 미리보기 | `GET /api/community/posts/{id}/share`, `GET /api/community/posts/{id}/share-data`, `GET /api/community/posts/{id}/share-image` | 공개 (`?s=` 서명이 있을 때만 글 미리보기, 없으면 일반 카드·이미지 404) |
| 알림 | `/api/notifications/**` | 회원 |
| COM's Apps | `GET /api/club-projects/**` | 공개 |
| 폰트 조회 | `GET /api/fonts/**` | 공개 |
| 모바일 앱 | `/api/mobile/v1/**` | 회원 |
| 관리자 | `/api/admin/**` | 관리자 |
| 상태 확인 | `/actuator/health`, `/actuator/info` | 공개 |

로그인이 없거나 만료·폐기된 요청은 **401**, 로그인했지만 권한이 없는 요청은 **403**을 받습니다. 웹과 모바일 앱은 401일 때만 토큰을 새로 받습니다.

## 환경 변수

| 변수 | 설명 |
| --- | --- |
| `VITE_API_BASE_URL` | 프론트엔드 API base URL |
| `PUBLIC_BASE_URL` | 공유 미리보기용 공개 사이트 URL |
| `SPRING_PROFILES_ACTIVE` | Spring profile |
| `JWT_SECRET` | JWT 서명 secret |
| `DB_HOST`, `DB_PORT`, `DB_NAME` | DB 접속 정보 |
| `DB_USER`, `DB_PASSWORD` | DB 계정 |
| `COOKIE_SECURE` | HTTPS 쿠키 보안 옵션 |
| `COOKIE_SAME_SITE` | 쿠키 SameSite 정책 (`Lax` 기본값; 모바일 앱 연동 시 `None` 필요) |
| `CORS_ALLOWED_ORIGINS` | 허용할 origin 목록 |
| `AUTH_TRUSTED_PROXY_IPS` | 백엔드가 `X-Real-IP`를 신뢰할 바로 앞 리버스 프록시의 숫자 IP 목록. 운영 Docker 네트워크의 게이트웨이 IP를 지정해야 로그인·지원 조회 횟수 제한이 방문자별로 적용됩니다. |
| `MAIL_ENABLED` | 메일 발송 사용 여부 |
| `MAIL_LOG_VERIFICATION_CODES` | 인증 코드 로그 출력 여부 |
| `MAIL_FROM`, `RECRUIT_MAIL_TO` | 발신/수신 메일 주소 |
| `SMTP_HOST`, `SMTP_PORT` | SMTP 서버 |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | SMTP 계정 |
| `SPRING_JPA_HIBERNATE_DDL_AUTO` | JPA DDL 옵션 |
| `H2_CONSOLE_ENABLED` | H2 console 사용 여부 |
| `BOOTSTRAP_SECRET` | bootstrap API 보호용 secret |
| `COMS_BACKUP_DIR` | DB·업로드 백업을 쌓을 서버 폴더. 기본값 `../coms-backups` (저장소 폴더 옆) |
| `BACKUP_KEEP_DAYS` | 매일 백업 보관 일수. 기본값 14 |

전체 목록과 기본값은 [`.env.example`](../.env.example)에 있습니다.

### 백엔드 설정값 (기본값으로 충분할 때가 많습니다)

아래 값은 `docker-compose.yml`의 `coms-backend.environment`에 넘겨줄 때만 적용됩니다. `.env`에 적기만 해서는 컨테이너에 전달되지 않습니다.

| 설정 | 환경 변수 이름 | 기본값 | 설명 |
| --- | --- | --- | --- |
| `storage.min-free-bytes` | `STORAGE_MIN_FREE_BYTES` | 524288000 (500MB) | 업로드 디스크의 여유 공간이 이보다 적으면 업로드를 거절(507) |
| `coms.media.pending-total-max-bytes` | `COMS_MEDIA_PENDING_TOTAL_MAX_BYTES` | 8589934592 (8GiB) | 글에 붙지 않은(대기/분리된) 본문 업로드의 사이트 전체 합계 상한. 소프트 캡: 서로 다른 회원의 동시 업로드는 진행 중인 크기만큼 초과할 수 있다. 넘으면 429 |
| `coms.media.uploads-per-10-minutes` | `COMS_MEDIA_UPLOADS_PER_10_MINUTES` | 60 | 회원당 10분 동안 본문 미디어 업로드 횟수 상한. 넘으면 429 |
| `coms.retention.audit-ip-days` | `COMS_RETENTION_AUDIT_IP_DAYS` | 180 | 감사 로그의 IP를 지우는 기간 |
| `coms.retention.recruit-application-ip-days` | `COMS_RETENTION_RECRUIT_APPLICATION_IP_DAYS` | 30 | 지원서 접속 IP를 지우는 기간 |
| `coms.retention.recruit-application-days` | `COMS_RETENTION_RECRUIT_APPLICATION_DAYS` | 365 | 처리하지 않은 지원서를 지우는 기간 |
| `coms.retention.recruit-decision-contact-days` | `COMS_RETENTION_RECRUIT_DECISION_CONTACT_DAYS` | 365 | 합격·불합격 기록에서 전화번호·이메일을 지우는 기간 |

알려진 한계: 업로더가 아닌 다른 회원이 글에서 떼어낸(분리한) 본문 미디어는 누구의 회원별 업로드 쿼터에도 합산되지 않는다. 사이트 전체 소프트 캡과 24시간 뒤 자동 삭제가 그 총량을 제한한다.

## 배포

`main` 브랜치에 push한 뒤 CI가 성공하거나 GitHub Actions에서 검증된 커밋을 수동 지정하면 `.github/workflows/deploy.yml`이 서버에 접속해 Docker Compose로 서비스를 배포합니다.

필요한 GitHub Secrets:

| Secret | 필수 | 설명 |
| --- | --- | --- |
| `DEPLOY_HOST` | ✅ | 배포 서버 주소 |
| `DEPLOY_USER` | ✅ | SSH 사용자 |
| `DEPLOY_PORT` | ✅ | SSH 포트 |
| `DEPLOY_SSH_KEY` | ✅ | SSH 개인 키 |
| `DEPLOY_SSH_KNOWN_HOSTS` | ✅ | 서버 호스트 키 (엄격 검증용) |
| `DEPLOY_PATH` | 선택 | 서버의 배포 경로. 없으면 `~/apps/coms-website` |
| `PUBLIC_BASE_URL` | 선택 | 공개 사이트 주소. 없으면 `https://coms.kw.ac.kr` |

서버에는 `git`, Docker, Docker Compose가 설치되어 있어야 하며, 최초 배포 전 `DEPLOY_PATH/.env` 파일을 준비해야 합니다.

## 운영 메모

- 운영에서는 `JWT_SECRET`과 `DB_PASSWORD`를 기본값으로 두지 않습니다.
- 운영에서는 `COOKIE_SECURE=true`를 유지합니다.
- **Capacitor 모바일 앱 연동 시**: `COOKIE_SAME_SITE=None`과 `COOKIE_SECURE=true`를 설정하고, `CORS_ALLOWED_ORIGINS`에 `https://localhost`(Android)와 `capacitor://localhost`(iOS)를 추가해야 합니다. `SameSite=None`은 반드시 HTTPS(Secure=true)와 함께 사용해야 합니다.
- 운영에서는 `MAIL_LOG_VERIFICATION_CODES=false`를 유지합니다.
- 메일 기능을 사용할 때만 서버의 `.env`에 `RECRUIT_MAIL_TO`를 설정합니다.
- PostgreSQL 스키마는 Flyway migration으로 관리합니다.
- 기존 운영 DB에 공개 자격 증명·학번을 제거한 migration 파일을 처음 배포할 때는 DB를 백업한 뒤 Flyway 11.14.1로 `repair`와 `validate`를 수행해야 합니다. 기존 데이터는 삭제되지 않습니다.
- 운영 reverse proxy는 `/api`와 `/actuator` 요청을 백엔드로 전달해야 합니다.
- DB와 업로드 파일은 `db-backup` 서비스가 매일, 배포 스크립트가 배포 직전에 백업합니다. 백업 폴더(`COMS_BACKUP_DIR`)는 정기적으로 서버 밖으로 복사하세요. 복원 방법은 [백업과 되돌리기](operations/backup-and-rollback.md)에 있습니다.
- 배포한 새 버전이 헬스 체크에 실패하면 직전 이미지로 자동으로 되돌아갑니다.
