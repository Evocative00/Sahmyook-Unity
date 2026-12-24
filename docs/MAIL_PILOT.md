# 삼육동행 인증 메일 시험 가이드

기본 경로는 기존 Firebase 메일입니다. 시험 경로는 학교 계정 중 테스트에 동의하고 사전 등록한 주소에만 사용합니다. 비회원 후원이나 수윙스 재학 판정에는 영향을 주지 않습니다.

## 실제 메일을 보내지 않고 검사하기

Node.js 22.13 이상에서 저장소 루트로 이동한 뒤 아래 명령을 실행합니다. 이미 의존성을 설치했다면 첫 줄은 생략해도 됩니다.

```sh
npm ci
npm run check
npm run build
npm run test:mail
```

- `test:mail`은 직전에 빌드한 Worker, 테스트 전용 D1, 가짜 Google·Resend 응답으로 실행합니다. API 키나 학교 계정은 필요하지 않습니다. 코드를 고쳤다면 다시 빌드합니다.
- 메일 제목과 링크, 미리보기에서 코드가 사용되지 않는지, 학교·동문 인증과 재설정 화면, 발송 제한, 중복 요청, 제공자 오류를 검사합니다.
- 전체 행사 리허설은 `npm run test:rehearsal`로 실행합니다. 이 명령은 빌드와 메일 검사도 함께 실행합니다.
- Windows에서 임시 SQLite 파일을 열 수 없으면 아래처럼 현재 PowerShell의 임시 폴더만 바꿔서 다시 실행합니다.

```powershell
New-Item -ItemType Directory -Force -Path .\work | Out-Null
$env:TEMP = (Resolve-Path .\work).Path
$env:TMP = $env:TEMP
$env:CLOUDFLARE_CF_FETCH_ENABLED = 'false'
npm run test:rehearsal
```

## 동의한 팀원과 실제 수신 시험하기

실제 재설정 링크를 발급하면 이전 링크가 무효가 될 수 있습니다. 메일을 받는 사람과 발송 종류·횟수를 먼저 정합니다. 링크와 계정 정보는 채팅, PR, 이슈, 테스트 기록에 붙이지 않습니다.

1. 별도 로컬 개발 환경에서 `npm run setup`을 실행합니다. 로컬 D1에 `0015_mail_pilot.sql`까지 적용되어야 합니다. 운영 D1에 연결하지 않습니다.
2. 로컬 관리 화면에서 이메일 인증을 연결합니다. `FIREBASE_PROJECT_ID`는 연결된 프로젝트 ID와 같아야 합니다. 수신 링크는 항상 [삼육동행 인증 페이지](https://sudonghaeng.kr/auth/email)로 가므로 이 페이지에서 사용하는 Firebase 프로젝트와도 같아야 합니다. 다른 프로젝트라면 모의 검사만 실행합니다.
3. 서버에서만 아래 시험 설정을 사용합니다. 운영자 개인 키와 장기 Google 비공개 키를 팀원에게 공유하지 않습니다. VITE_ 또는 NEXT_PUBLIC_ 변수나 소스에 비밀값을 넣지 않습니다. 로컬에서 .dev.vars를 쓴다면 기존 키는 유지하고 테스트 값만 일시적으로 추가합니다. 빌드 전에 비밀값을 제거합니다.
4. `npm run dev`로 실행합니다. 학교 이메일을 입력한 뒤 **팀원용 테스트 메일 받기**를 선택합니다. 가입 화면, 미인증 상태의 재발송, 비밀번호 재설정에서 사용할 수 있습니다. 선택하지 않으면 Firebase가 발송합니다. 테스트 실패 시 자동 재시도하거나 두 경로로 중복 발송하지 않습니다.
5. 시험을 마치면 서버를 종료하고 시험용 변수와 키를 정리합니다. 새 키가 필요할 때는 별도 권한으로 발급합니다. 장기간 운영하려면 먼저 Google 단기 토큰 갱신 방식과 발송 한도, 개인정보 처리 안내를 검토합니다.

| 서버 설정 | 용도 |
| --- | --- |
| `MAIL_PILOT_ENABLED` | 값이 `1`일 때만 활성화합니다. 기본은 꺼짐입니다. |
| `MAIL_PILOT_RECIPIENTS` | 사전 동의한 @syuin.ac.kr 주소를 쉼표로 구분합니다. 최대 10개이며 와일드카드를 지원하지 않습니다. |
| `FIREBASE_ACCESS_TOKEN` | 해당 프로젝트의 `firebaseauth.users.sendEmail` 권한이 있는 Google OAuth 단기 액세스 토큰입니다. 웹 API 키와 다릅니다. 자동 갱신되지 않습니다. |
| `RESEND_API_KEY` | sudonghaeng.kr 도메인에만 발송 권한을 부여한 Resend 키입니다. |

## 처리 흐름과 제한

1. 브라우저가 같은 출처의 `POST /api/auth-mail`로 가입 인증에는 Firebase ID 토큰을, 재설정에는 주소를 전송합니다. 비밀번호는 Firebase가 처리합니다. 인증 시 서버가 계정 조회에서 확인한 주소만 사용합니다.
2. 서버가 프로젝트, 허용 주소, 발송 빈도를 검사합니다. 시험 시작 시점부터 IP당 1분 12회, 주소와 작업별 60초 1회, 주소당 24시간 6회, 전체 24시간 30회까지 허용합니다. 실패한 요청도 한도를 쓸 수 있습니다. D1에는 발송 제한을 위한 HMAC 값, 횟수, 만료 시각만 저장합니다. 만료된 행은 다음 검사 때 지웁니다.
3. [Google Identity Platform](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v1/accounts/sendOobCode)에 `returnOobLink=true`로 코드를 요청합니다. 모드와 코드를 검증한 뒤 삼육동행 주소로 링크를 만들고 [Resend](https://resend.com/docs/api-reference/emails/send-email)로 HTML과 일반 텍스트를 함께 보냅니다. 메일 사업자가 수신 주소와 일회용 링크를 처리하므로 관리자 접근을 제한하고 링크 추적을 켜지 않습니다.
4. 가입 여부를 노출하지 않기 위해 등록되지 않은 주소의 재설정 요청도 정상 접수로 표시할 수 있습니다. 실제 메일이 오지 않으면 허용 목록, 토큰 만료, 프로젝트 일치, 발송 한도와 Resend 이벤트를 확인합니다. 메일 본문이나 일회용 코드를 로그에 남기지 않습니다.

## 수신 결과 비교

Resend의 Delivered는 수신 서버가 수락한 상태입니다. 정크메일 분류는 수신자 Outlook에서 따로 확인합니다. 메일이 도착한 폴더를 기록한 후에만 이동하거나 정크 해제를 합니다. 같은 계정에 링크를 연달아 보내는 대신 동의한 시험별로 결과를 한 줄씩 남깁니다.

| 익명 시험 구분 | 메일 종류 | 경로 | 발송 시각 | 서버 수락 | 받은편지함·정크·미수신 | 링크 화면 확인 |
| --- | --- | --- | --- | --- | --- | --- |
| A | 비밀번호 재설정 | Resend | 2026-12-24 16시 38분 (한국 시간) | Microsoft 250 2.6.0 배달 대기열 접수 | 최초 확인 시 미수신 | 실제 링크 미사용 |

Microsoft 서버가 수락해도 사용자에게 바로 보이지 않을 수 있습니다. Outlook 웹에서 발신자와 제목을 모든 폴더에서 검색하고 정크 메일함과 [Microsoft 365 격리함](https://security.microsoft.com/quarantine?viewid=Email)을 확인합니다. 사용자에게 표시되지 않는 격리 유형도 있습니다. 최종 위치가 불분명하면 재발송하기 전에 [Resend 안내](https://resend.com/guides/email/deliverability/delivered-but-not-received)와 [Microsoft 안내](https://learn.microsoft.com/ko-kr/defender-office-365/quarantine-end-user)를 참고합니다.

시험 결과 한 건으로 전체 학교 계정의 도착률을 판단하지 않습니다. 팀원별 시험에 앞서 발송 동의와 한도를 확인합니다.
