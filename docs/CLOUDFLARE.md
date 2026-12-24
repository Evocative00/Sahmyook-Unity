# 삼육동행 독립 서버 운영 안내

[참여자 홈페이지](https://sudonghaeng.kr/)와 [운영자 로그인](https://sudonghaeng.kr/admin)은 같은 Cloudflare Worker를 사용합니다. 이전 Sites의 신청, 증빙, 세션, 행사 설정은 자동으로 복사되지 않습니다. Firebase 프로젝트를 공유해도 새 D1의 학생 등록·학적 검토 이력은 별개입니다. 비회원 조회키도 이전 서버 기록을 불러오지 않습니다.

## 행사 전에 할 일

1. 본인 PC에서 운영자 키 파일의 한 줄을 복사해 `/admin`에 입력합니다. 주소를 즐겨찾기에 저장해 두고 키는 다른 사람이나 채팅, URL, 저장소에 공유하지 않습니다. 키를 아는 사람은 운영자가 될 수 있습니다.
2. 행사의 날짜, 장소, 지원 상한, 문의처, 신청 기준, 택시 회차를 저장하고 송금 정보 보호 설정이 정상인지 확인합니다. 운영자 키와 학생 로그인은 분리됩니다. 후원자는 회원가입이 필요 없습니다.
3. **회원 인증**에서 Firebase 연결을 확인합니다. 새 환경은 사전 인증, 교통비 신청, 후원 접수를 닫고 시작합니다. 사전 인증만 먼저 열 수 있습니다. 학교 메일 수신, [수윙스 재학 인증](SERVICE_GUIDE.md#수윙스로-재학-인증하기), 다른 기기 로그인을 확인합니다. 이전 방식으로 승인된 학생도 수윙스로 다시 인증해야 지원을 받을 수 있습니다.
4. 카카오톡 공유 창에서 `https://sudonghaeng.kr/`가 표시되는지 확인합니다. 카카오톡 SDK 공유를 사용하려면 카카오 개발자 콘솔에 JavaScript SDK 도메인과 공유 링크용 웹 도메인으로 `https://sudonghaeng.kr`을 등록하고 운영 화면에서 JavaScript 키를 설정합니다. 설정 전에는 공유 메뉴와 링크 복사를 사용합니다.
5. [행사 체크리스트](EVENT_CHECK.md)를 마친 뒤 접수 창구를 한 곳만 엽니다. 개인 정보 처리 안내, 문의처, 증빙 보관 기간과 송금·분쟁 처리 방침을 확정합니다. 기존 사이트에서 진행 중인 건이 있다면 기존 창구에서 별도로 마무리합니다.
6. 행사 종료 후 새 신청과 후원부터 닫습니다. 남아 있는 이체·수령 확인 및 이의 처리를 마무리하고 정산표를 내려받아 대조합니다. 개인정보 정리와 요금제 복귀는 별도 작업입니다.

## 삼육동행 이메일 인증과 비밀번호 재설정

1. 가입한 주소로 직접 요청한 최신 메일을 엽니다. 메일이 보이지 않으면 정크 메일함에서 `noreply@sudonghaeng.kr`을 찾습니다.
2. **이메일 인증**은 메일 링크를 열고 **이메일 인증하기** 버튼이 보이면 누릅니다. 완료 후 가입 탭으로 돌아와 **메일 확인 후 계속하기**를 누릅니다. 탭을 닫았거나 다른 기기에서 이어가려면 [다시 로그인](https://sudonghaeng.kr/#login)합니다. 교통비 신청에는 학교 이메일 확인 후 [수윙스 재학 인증](SERVICE_GUIDE.md#수윙스로-재학-인증하기)이 필요합니다. 동문 인증을 원하는 경우 졸업증명서를 제출합니다.
3. **비밀번호 재설정**은 로그인 화면에서 **비밀번호를 잊으셨나요? → 재설정 메일 요청**을 선택합니다. 메일 링크를 열어 삼육동행 전용 비밀번호를 새로 정한 뒤 로그인합니다.
4. 링크가 열리지 않을 때만 메일 속 링크를 길게 누르거나 우클릭해 주소를 복사하고 [삼육동행 메일 링크 확인 화면](https://sudonghaeng.kr/auth/email)에 붙여넣습니다. 만료된 인증 링크는 로그인 후 **인증 메일 다시 받기**로, 만료된 재설정 링크는 **재설정 메일 요청**으로 다시 받습니다.

운영자나 팀원에게 인증 링크, 주소창 캡처, 일회용 코드 또는 비밀번호를 보내지 않습니다. 링크를 공유했다면 새 메일을 요청하세요. 문의 시에는 오류 문구와 발생 시각만 전달합니다.

### 개발자 점검

- 붙여넣은 주소는 브라우저 안에서 검사합니다. 삼육동행 링크와 연결된 프로젝트의 기존 Firebase 링크, Outlook Safe Links로 한 번 감싼 링크를 처리합니다. 메일 미리보기만으로 인증이 끝나지 않도록 **이메일 인증하기**를 눌렀을 때만 인증을 적용합니다. 로그인 시 서버가 Firebase 계정의 이메일 확인 상태를 다시 검사합니다.
- `npm run test:rehearsal`은 실제 메일을 보내지 않고 모의 코드로 이메일 인증과 비밀번호 재설정을 검사합니다. 실제 수신 테스트는 두 메일을 구분해 발신 주소, 제목과 본문에 표시되는 서비스 이름, 링크의 도메인, 다른 기기에서의 로그인을 확인합니다.
- Worker 배포 후 [삼육동행 메일 링크 확인 화면](https://sudonghaeng.kr/auth/email)을 먼저 점검합니다. Firebase Authentication의 [이메일 작업 주소 설정](https://firebase.google.com/docs/auth/custom-email-handler)에 `https://sudonghaeng.kr/auth/email`을 지정해야 새 메일의 링크가 바뀝니다. 이 주소는 다른 이메일 작업에도 적용되므로 변경 전에 이메일 인증과 비밀번호 재설정을 모두 확인하세요. 기존에 발송한 메일의 링크는 바뀌지 않습니다.
- Firebase에서 `EMAIL_TEMPLATE_UPDATE_NOT_ALLOWED`를 반환하면 기본 작업 주소를 유지합니다. 학교 Outlook에서 수신을 확인한 방식대로 가입 인증과 비밀번호 재설정 요청에 `continueUrl`을 넣지 않습니다. 이전 메일의 복귀 주소와 직접 링크 확인 화면은 계속 지원합니다. 서버는 로그인 시 계정의 실제 인증 상태를 다시 조회합니다.
- 재설정 요청이 접수돼도 Firebase는 가입 여부를 공개하지 않습니다. 접수 안내에 표시된 주소를 확인하고 정크 메일함도 살펴보세요. 이메일 전달 여부는 Firebase의 요청 성공 기록만으로 판단할 수 없습니다.
- 기본 언어는 한국어, 가입 인증과 비밀번호 재설정의 발신자 이름은 삼육동행으로 맞춥니다. 기본 양식의 `%APP_NAME%`은 [Google 인증 플랫폼의 브랜드 이름](https://firebase.google.com/docs/auth/faq-and-troubleshooting)을 사용합니다. 설정 변경 후에는 새로 받은 이메일로 확인하세요. 링크 설정을 변경할 수 없거나 API 키가 계속 비어 있으면 Firebase 지원팀에 문의합니다. 실제 링크는 첨부하지 않습니다.

## 운영자 로그인 관리

- 서버는 임의로 생성한 256비트 운영자 키의 SHA-256 해시를 Cloudflare Secret으로 보관합니다. 운영자 키는 브라우저 저장소에 기록하지 않습니다. 로그인 성공 후 HTTPS 전용 HttpOnly 쿠키가 발급되고, D1에는 세션의 변환값과 만료 시각만 기록됩니다. 세션은 6시간 후 만료됩니다. 공용 PC에서는 사용을 피하고 작업 후 로그아웃하세요.
- 로그인 시도는 Cloudflare 처리 위치별로 같은 IP에서 60초에 8번까지 허용합니다. 반복 시도 제한 안내가 뜨면 1분 후 다시 시도합니다.
- 로그인 키만 잃어버렸거나 노출됐다면 배포자가 **연결된 계정과 대상 이름을 먼저 확인**하고 `node scripts/cloudflare.mjs rotate`를 실행합니다. 현재 운영자 키가 바뀌고 이전 세션이 무효화됩니다. 이 작업이 중단됐다면 `next-owner-key.txt`와 Cloudflare 반영 여부를 대조하고 복구한 뒤 재시도합니다. `PAYMENT_KEY`와 `MAIL_KEY`를 바꾸면 기존 송금 정보 복구와 계정 연결이 어려워집니다.
- 팀원은 [로컬 실행 안내](LOCAL_SETUP.md)로 개발합니다. Cloudflare 접근권이나 운영 비밀값을 공유할 필요가 없습니다. 운영 배포는 코드 리뷰를 마친 버전에서만 진행합니다.

## 무료 운영과 행사 기간 전환

배포 명령은 요금제를 변경하지 않습니다. 행사 날짜를 저장해도 자동 결제나 자동 해지는 일어나지 않습니다.

| 시기 | 운영자가 확인할 내용 |
| --- | --- |
| 평소 | [Workers Free](https://developers.cloudflare.com/workers/platform/pricing/)는 하루 동적 요청 10만 회와 요청당 CPU 10ms가 기준입니다. [D1 무료](https://developers.cloudflare.com/d1/platform/pricing/)는 하루 500만 행 읽기와 10만 행 쓰기가 기준입니다. 무료 한도를 넘으면 요청이 실패할 수 있습니다. |
| 행사 직전 | 계정의 Workers 사용량과 행사 예상 인원을 비교합니다. 전환할 때는 [Cloudflare 대시보드](https://dash.cloudflare.com/)에서 대상 계정의 Workers Paid 금액, 다음 갱신일, 포함 사용량과 초과 요금을 확인합니다. 월 기본료는 최소 5달러이고 계정 단위로 적용됩니다. 실제 결제 후에도 앱에서 접수 스위치를 직접 열어야 합니다. |
| 행사 후 | [결제 및 구독 관리](https://developers.cloudflare.com/billing/manage/cancel-subscription/)에서 다음 갱신 시각보다 최소 24시간 먼저 유료 구독 해지 또는 무료 전환을 신청합니다. 일반적으로 결제 주기가 끝날 때 반영되며 사용하지 않은 기간은 환불되지 않습니다. 적용일과 무료 복귀 상태를 확인합니다. |

무료 배포는 R2를 신청하지 않습니다. [D1 데이터베이스 한도](https://developers.cloudflare.com/d1/platform/limits/)가 무료 기준 500MB이므로 검토 대기 중인 학생 인증 이미지와 영수증을 합해 256MiB까지만 받습니다. 사진마다 최소 4KiB로 계산합니다. 공간 부족 시 신청과 사진을 한꺼번에 취소합니다. 사진 검토와 삭제를 미루지 말고 대시보드에서 전체 DB 크기도 확인합니다. [D1 복구 기록](https://developers.cloudflare.com/d1/reference/time-travel/)은 삭제 후에도 무료 최대 7일, 유료 최대 30일 남을 수 있습니다.

**Workers 유료 전환만으로 앱의 사진 한도가 늘어나지 않습니다.** 예를 들어 학생 500명이 각각 300KiB 사진 두 장을 동시에 올리면 영수증만 약 293MiB입니다. 사전 인증과 신청 시기를 분산하고 검토 인력을 배치하세요. 이 규모라면 별도 비공개 R2를 미리 검토합니다. 배포 설정에 `BUCKET`을 연결하면 새 파일은 R2에 저장하고 기존 D1 사진은 계속 검토·삭제할 수 있습니다. R2 비용과 구독 여부는 따로 확인합니다.

## main 자동 배포

기존 `samyook-donghaeng` Worker에 [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)를 연결했습니다. GitHub 앱은 `Evocative00/Sahmyook-Unity`에만 설치했습니다. PR 병합 외에 `main` 직접 푸시도 배포를 시작하므로 브랜치 보호를 유지합니다. 미리보기와 다른 브랜치 배포는 꺼 둡니다.

| 항목 | 설정 |
| --- | --- |
| 운영 브랜치 / 감시 경로 | `main` / 저장소 전체 |
| 루트 디렉터리 | `deploy` |
| 빌드 명령 | `cd .. && node deploy/build.mjs` |
| 배포 명령 | `cd .. && node deploy/release.mjs --publish` |
| 빌드 환경 | Node.js 24 권장. `SKIP_DEPENDENCY_INSTALL=1`로 중복 설치 방지 가능 |

빌드에서 잠금 파일로 의존성을 설치하고 배포 안전장치와 `npm run test:rehearsal`을 실행합니다. 테스트한 결과물을 그대로 사용합니다. 저장소 루트의 `wrangler.json`은 로컬 전용입니다. 빌드 환경이나 GitHub에는 운영자 키, 결제·메일 키, Firebase 설정 파일을 넣지 않습니다. 배포 토큰으로 기존 Worker의 설정과 버전을 조회하고 업로드·전환합니다.

**권한 관리** 이 서비스의 빌드 토큰은 해당 Cloudflare 계정의 Workers Scripts 편집 권한만 사용하도록 설정했습니다. 이 권한으로 계정 내 다른 Worker도 수정할 수 있습니다. 배포 코드와 의존성 변경은 병합 전에 검토하세요. 토큰 교체 시 빌드를 일시 중지하고 새 토큰의 기본 권한을 축소한 다음 다시 활성화합니다. 운영 D1에 직접 쿼리를 실행할 권한은 부여하지 않습니다.

### 배포 확인과 복구

1. 현재 버전의 DB 연결과 필수 비밀 설정, 로그인 제한을 확인합니다. 현재 운영 상태가 달라졌거나 더 새 커밋이 있으면 중단합니다.
2. 새 버전을 업로드한 뒤 설정을 재확인하고 트래픽을 전환합니다. 홈페이지, 새 JS·CSS 및 증빙 접근 차단을 확인합니다. 점검이 반복 실패하고 방금 배포한 버전이 유지된 경우에만 이전 버전으로 복구를 시도합니다.
3. 병합 후 Cloudflare의 **Deployments**에서 빌드 로그를 확인하고, 트래픽 100%를 받는 활성 버전의 메시지 `main <커밋 SHA>`를 GitHub 병합 커밋과 대조합니다. 빌드 성공 후에도 학생 인증과 운영자 화면은 따로 확인합니다.
4. 장애가 계속되면 **Settings → Builds → Production → Disable builds**를 켜고 저장한 뒤 진행 중인 빌드를 취소합니다. **Deployments**에서 직전 정상 버전으로 되돌리고 사이트를 점검합니다. 원인을 수정하거나 변경을 되돌린 PR을 준비하고, 병합 전에 자동 빌드를 다시 켭니다. Worker 복구는 DB의 데이터를 되돌리지 않습니다.

**DB 변경** 자동 배포는 D1 마이그레이션을 실행하지 않습니다. `db/schema.ts` 또는 `drizzle/*.sql` 변경 시 멈춥니다. 운영 담당자가 백업과 구버전 호환성을 확인하고 별도로 마이그레이션을 적용·검증한 뒤 다음 명령의 출력으로 `deploy/guards.mjs`의 스키마 검증값을 갱신합니다. 검증값은 검토한 파일을 식별하며 운영 DB의 실제 스키마를 조회하지 않습니다.

```sh
node --input-type=module -e "import {schemaHash} from './deploy/guards.mjs'; console.log(schemaHash())"
```

## 운영자 전용 신청·후원 연습

운영자 로그인은 기존 `DB`에서 확인합니다. 연습의 가상 회원, 영수증, 신청, 후원, 정산은 별도 D1인 `samyook-donghaeng-practice`의 `PRACTICE_DB` 바인딩에서만 처리합니다. 운영자 세션 없이 연습 API를 호출하면 401로 차단합니다. 연습에서는 학교 메일, 외부 알림, 실제 계좌를 사용하지 않습니다.

연습 DB에 동일한 `drizzle` 변경을 적용하고 [연습 DB 표시](../deploy/practice.sql)는 연습 DB에만 적용합니다. 이 표시가 운영 DB에 있거나 연습 DB에 없으면 연습 요청은 실패합니다. 두 DB에 같은 변경이 필요한 경우 각각 적용·검증한 뒤 배포하세요. `연습 초기화`는 연습 내역과 예시 영수증을 지우며 운영자 로그인과 운영 자료에는 영향을 주지 않습니다.

최초 전환에서만 사전 검증한 비활성 Worker 버전의 연습 DB 바인딩을 참조합니다. 이후에는 현재 버전의 두 바인딩을 모두 검증하고 유지합니다. 수동 배포용 연습 DB 식별값은 운영 파일 보관 폴더의 `practice-db-id.txt`에 별도로 보관합니다.

## 공유 주소와 배포 주소

카카오톡, 기기 공유, 링크 복사와 미리보기에는 `app/site.mjs`의 공개 주소를 사용합니다. 미리보기 이미지는 [수야](https://sudonghaeng.kr/suya.png)입니다. 기존 [Worker 주소](https://samyook-donghaeng.joony1024.workers.dev/)는 배포 대상 식별과 상태 점검에 사용하므로 `origin.txt`에는 그대로 둡니다. 새 주소로 처음 접속하면 다시 로그인해야 할 수 있습니다.

## 배포자용 명령

아래 수동 `npm run cloudflare:deploy`는 원격 DB 마이그레이션도 실행합니다. 자동 배포와 동시에 실행하지 않습니다.

운영 비밀 폴더는 저장소 밖 `../cloudflare-private`입니다. 별도 위치는 `SYU_PRIVATE_DIR`로 지정합니다. 본인만 읽을 수 있게 만들고, 동기화·공유 폴더를 피해 암호화된 별도 백업을 준비합니다. Windows는 폴더 속성의 보안 권한을 확인합니다. 로컬 개발 폴더의 `.dev.vars`는 배포하지 않습니다.

**기존 독립 서버를 업데이트할 때** 다음 명령을 순서대로 사용합니다.

```sh
npm ci
npx wrangler whoami
npm run test:rehearsal
npm run cloudflare:prepare
npm run cloudflare:deploy
```

`prepare`는 빌드와 업로드 전 검사를 실행합니다. `deploy`는 원격 비밀값의 이름을 확인하고 미적용 SQL을 적용한 뒤 Worker를 갱신합니다. 기존 키는 덮어쓰지 않습니다. 운영 중 스키마를 바꾸기 전에는 복구 지점과 이전 버전 호환성을 확인합니다. Worker 롤백만으로 DB가 되돌아가지는 않습니다.

**새 환경을 최초 한 번 구축하는 경우에만** 아래 순서를 적용합니다. 기존 서버에서 재초기화하지 않습니다.

1. `npx wrangler login --scopes account:read user:read workers_scripts:write d1:write`로 연결하고 계정, workers.dev 하위 도메인, Worker 이름의 미사용 여부를 확인합니다.
2. `npx wrangler d1 create samyook-donghaeng-free --location apac`으로 전용 D1을 만듭니다. 보관 폴더의 `db-id.txt`에 새 ID, `origin.txt`에 `https://작업자이름.계정이름.workers.dev` 형식의 실제 영문 주소를 넣습니다.
3. 학생 인증을 미리 연결할 경우 해당 폴더에 `firebase-web.json`을 만들고 Firebase 웹 앱의 `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_KEY` 두 필드만 JSON 객체에 지정합니다. 서비스 계정 키를 쓰지 않습니다.
4. `node scripts/cloudflare.mjs init`은 `owner-key.txt`와 `worker-secrets.json`을 로컬에 생성합니다. 원격에는 서버용 값만 [Wrangler의 비밀 설정](https://developers.cloudflare.com/workers/configuration/secrets/)으로 전달합니다. `TRUST_SITES_AUTH`는 설정하지 않습니다.
5. 테스트와 `npm run cloudflare:prepare`를 통과한 뒤 **빈 신규 Worker에만** `npm run cloudflare:deploy -- --first`를 실행합니다. 공개 화면과 `/admin`, 로그아웃, 접수 닫힘과 Firebase 연결을 점검합니다. 실서버에 모의 신청을 넣지 않습니다.
