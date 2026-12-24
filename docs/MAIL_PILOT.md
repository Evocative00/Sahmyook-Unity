# 삼육동행 학교 메일 인증 운영 가이드

운영 사이트에서는 재학생과 동문 모두 학교 메일(`@syuin.ac.kr`)로 가입하면 **6자리 번호**가 기본입니다. 학교 메일은 아이디만 입력해도 주소가 완성됩니다. 동문이 개인 메일 전체 주소를 입력하면 기존 Firebase 링크를 사용합니다. 비밀번호 재설정도 주소에 따라 같은 방식으로 진행합니다.

이미 가입을 시도한 동문은 [로그인](https://sudonghaeng.kr/#login)에서 기존 계정으로 들어가세요. 이메일 인증이 남아 있으면 **동문 · 졸업 증빙**을 선택한 뒤 **인증번호 받기**를 누릅니다. 학교 메일 확인만으로는 재학생이나 동문으로 승인되지 않습니다. 동문은 졸업 증빙, 교통비 신청과 택시 합승은 수윙스 재학 인증이 필요합니다. 비회원 후원도 그대로 이용할 수 있습니다.

## 인증번호로 확인하기

1. [회원가입](https://sudonghaeng.kr/#verify) 또는 [로그인](https://sudonghaeng.kr/#login) 화면에서 학교 메일 주소를 입력합니다. 비밀번호 재설정은 로그인 화면에서 선택합니다. 번호를 요청한 창을 열어 둡니다.
2. 메일 본문에 적힌 숫자 6자리를 원래 창에 입력합니다. 번호 앞의 0도 포함합니다. 유효 시간은 5분이고 입력을 다섯 번 틀리면 번호가 폐기됩니다. 60초 후 다시 요청할 수 있으며 같은 용도로 새 번호를 요청하면 이전 번호는 사용할 수 없습니다.
3. 가입 인증을 마치면 수윙스 화면 제출을 이어갑니다. 비밀번호 재설정은 인증번호가 확인된 후 삼육동행에서 사용할 새 비밀번호를 두 번 입력합니다. 비밀번호는 브라우저가 Firebase로 직접 보냅니다.

‘학교 메일 수신 테스트’라고 표시된 메일은 독립적인 배달 시험용입니다. 로컬 시험 화면에서만 사용하며 Firebase 계정을 생성하거나 변경할 수 없습니다.

주소가 잘못되었거나 가입 후 학교 메일 확인과 첫 로그인을 마치지 않은 경우 재설정 번호가 오지 않을 수 있습니다. 가입 여부를 공개하지 않도록 접수 화면은 동일합니다. 이때나 Resend 장애 시에는 **Firebase 링크**를 선택하고 직접 메일을 요청합니다. 자동으로 두 통을 보내지 않습니다. 비밀번호를 변경해도 이미 발급된 삼육동행 로그인 세션은 최대 12시간 유지될 수 있습니다.

## 운영 설정과 장애 대응

- 운영 D1에는 `0015_mail_pilot.sql`까지 적용합니다. 발송 횟수 제한용 표와 만료 인덱스만 추가합니다. 기존 `MAIL_KEY`는 계정 식별에 사용하므로 유지합니다.
- 운영 Worker의 **Secret** 3개를 한 세트로 관리합니다. `RESEND_API_KEY`는 sudonghaeng.kr 발송 전용입니다. `FIREBASE_MAIL_SERVICE`에는 프로젝트 전용 서비스 계정 sudonghaeng-auth-mail의 project_id, client_email, private_key_id, private_key만 JSON으로 저장합니다. Google 역할은 `firebaseauth.users.sendEmail` 한 개로 제한합니다. 이 권한으로 재설정 작업 코드를 얻을 수 있으므로 Worker 배포 권한도 제한하고 유출 의심 시 즉시 비활성화한 뒤 키를 교체합니다. 단기 토큰은 서버가 자동 갱신하고 인증 거절 시 한 번만 재발급합니다.
- `SCHOOL_MAIL_MODE`는 `school`일 때만 번호 발송을 허용합니다. 장애가 나면 이 값을 `disabled`로 바꾸고 새로고침합니다. 기존 링크 인증으로 돌아가며 활성 번호 확인도 중지됩니다. 비밀값 이름 자체는 삭제하지 않습니다. [공개 상태 확인](https://sudonghaeng.kr/api/auth-mail)은 발송 없이 school 또는 firebase만 표시합니다. workers.dev에서는 링크 방식만 제공합니다.
- 실제 켜기 전에는 비활성 상태에서만 임의의 32바이트를 16진수로 인코딩해 앞에 `check-`를 붙인 임시 모드로 변경할 수 있습니다. 같은 값을 Bearer 인증으로 보내는 `POST /api/auth-mail/check`는 Google 토큰 발급·갱신과 무작위 example.invalid 주소의 미가입 응답만 점검합니다. 메일과 계정 변경은 없습니다. 점검 후 즉시 school 또는 disabled로 전환합니다. 이 점검으로 Resend의 실제 수신 여부를 알 수는 없습니다.
- [Resend 무료 한도](https://resend.com/docs/knowledge-base/account-quotas-and-limits)는 팀 전체 하루 100통, 월 3,000통입니다. 수신과 재발송도 포함합니다. 학교 인증 발송은 **하루 90회, 주소당 6회**까지 예약하며 한국 시간 오전 9시에 초기화됩니다. 실패도 예약 횟수를 쓸 수 있습니다. 작업별 주소당 60초 대기, IP당 분당 요청 12회·확인 30회, 전체 발송은 1초 구간당 6회로 제한합니다. 학교 공용 와이파이에서는 IP 제한이 먼저 걸릴 수 있습니다.
- [HTTP 429](https://resend.com/docs/api-reference/rate-limit) 대기는 팀 전체에 공유합니다. 장애 때 자동 재시도를 하지 않습니다. [발송 내역](https://resend.com/emails)에서 지연, 반송, 스팸 신고, 차단을 구분하고 수신 거부를 임의 해제하지 마세요. 행사 전에 재발송과 재설정까지 포함해 인원을 추산하고 다른 학교 계정에서도 실제 받은편지함과 인증 완료를 확인하세요.
- [Resend 보관 정책](https://resend.com/security/gdpr/)상 수신 주소와 번호가 들어간 본문·발송 로그가 미국에 30일 보관됩니다. 대시보드 접근을 최소화하고 다중 인증을 사용하세요. 발송 메일 공유 링크, 본문 캡처, 요청 로그를 팀 채팅에 보내지 마세요. D1에는 번호와 주소 원문 대신 요청·용도에 묶인 HMAC을 씁니다. 만료된 번호는 다음 발급 시, 제한 기록은 다음 요청 시 정리합니다.

## 실제 메일을 보내지 않고 검사하기

Node.js 22.13 이상에서 저장소 루트로 이동한 뒤 아래 명령을 실행합니다. 이미 의존성을 설치했다면 첫 줄은 생략해도 됩니다.

```sh
npm ci
npm run check
npm run build
npm run test:mail
```

실제 Firebase Auth 에뮬레이터로 회원가입과 비밀번호 변경까지 확인할 때는 빌드 후 아래 명령을 실행합니다. 첫 줄은 처음 한 번만 필요합니다. 임시 서명 키와 가상 계정, 메모리 D1, 모의 Resend를 사용합니다.

```sh
npm install --prefix work/firebase-emulator --no-save --no-package-lock --ignore-scripts --no-fund --no-audit firebase-tools@16.0.1
npm run test:mail:emulator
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
4. `npm run dev`로 실행합니다. 가입 화면, 미인증 상태의 재발송, 비밀번호 재설정에서 시험 방식을 선택할 수 있습니다. 선택하지 않으면 Firebase가 발송합니다. 테스트 실패 시 자동 재시도하거나 두 경로로 중복 발송하지 않습니다.
5. 시험을 마치면 서버를 종료하고 시험용 변수와 키를 정리합니다. 새 키가 필요할 때는 별도 권한으로 발급합니다. 장기간 운영하려면 먼저 Google 단기 토큰 갱신 방식과 발송 한도, 개인정보 처리 안내를 검토합니다.

| 서버 설정 | 용도 |
| --- | --- |
| `MAIL_PILOT_ENABLED` | 값이 `1`일 때만 활성화합니다. 기본은 꺼짐입니다. |
| `MAIL_PILOT_FORMAT` | 시험 경로에서 기본은 `code`입니다. 이전 링크 방식과 비교할 때만 `link`로 지정합니다. |
| `MAIL_PILOT_RECIPIENTS` | 사전 동의한 @syuin.ac.kr 주소를 쉼표로 구분합니다. 최대 10개이며 와일드카드를 지원하지 않습니다. |
| `FIREBASE_ACCESS_TOKEN` | 해당 프로젝트의 `firebaseauth.users.sendEmail` 권한이 있는 Google OAuth 단기 액세스 토큰입니다. 웹 API 키와 다릅니다. 자동 갱신되지 않습니다. |
| `RESEND_API_KEY` | sudonghaeng.kr 도메인에만 발송 권한을 부여한 Resend 키입니다. |

## 로컬 시험 모드의 처리 흐름과 제한

1. 브라우저가 같은 출처의 `POST /api/auth-mail`로 가입 인증에는 Firebase ID 토큰을, 재설정에는 주소를 전송합니다. 비밀번호는 Firebase가 처리합니다. 인증 시 서버가 계정 조회에서 확인한 주소만 사용합니다.
2. 서버가 프로젝트, 허용 주소, 발송 빈도를 검사합니다. 시험 시작 시점부터 IP당 1분 12회, 주소와 작업별 60초 1회, 주소당 24시간 6회, 전체 24시간 30회까지 허용합니다. 실패한 요청도 한도를 쓸 수 있습니다. D1에는 발송 제한을 위한 HMAC 값, 횟수, 만료 시각만 저장합니다. 만료된 행은 다음 검사 때 지웁니다.
3. 번호 방식에서는 [Resend](https://resend.com/docs/api-reference/emails/send-email)가 주소와 인증번호를 처리합니다. 링크·이미지 없이 HTML과 일반 텍스트로 보내며 D1에는 요청 ID와 용도·주소·계정에 결합한 HMAC, 시각, 횟수, 발송 상태만 남깁니다. 만료된 값은 확인할 수 없고 다음 발급 때 정리됩니다. `POST /api/auth-mail/confirm`은 요청과 번호를 확인하면서 일치하는 행을 원자적으로 삭제합니다. 실제 발급 로그에 원문 번호, 링크, 토큰은 남기지 않습니다.
4. 번호 검사에 성공한 뒤에만 [Google Identity Platform](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v1/accounts/sendOobCode)에 `returnOobLink=true`로 작업 코드를 요청합니다. [작업 종류와 이메일을 대조](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v1/accounts/resetPassword)하고 가입은 서버에서 적용합니다. 재설정은 요청한 브라우저의 메모리에만 작업 코드를 전달합니다. 서버가 발송한 숫자 6자리와 Firebase 작업 코드는 서로 다른 값입니다. 이전 링크 비교 방식은 발송 전에 발급한 작업 코드를 삼육동행 링크에 넣습니다.
5. 가입 여부를 노출하지 않기 위해 등록되지 않은 주소의 재설정 요청도 정상 접수로 표시할 수 있습니다. 실제 메일이 오지 않으면 허용 목록, 토큰 만료, 프로젝트 일치, 발송 한도와 Resend 이벤트를 확인합니다. 메일 본문이나 일회용 코드를 로그에 남기지 않습니다.

## 수신 결과 비교

Resend의 Delivered는 수신 서버가 수락한 상태입니다. 정크메일 분류는 수신자 Outlook에서 따로 확인합니다. 메일이 도착한 폴더를 기록한 후에만 이동하거나 정크 해제를 합니다. 같은 계정에 링크를 연달아 보내는 대신 동의한 시험별로 결과를 한 줄씩 남깁니다.

| 익명 시험 구분 | 메일 종류 | 경로 | 발송 시각 | 서버 수락 | 받은편지함·정크·미수신 | 계정 작업 |
| --- | --- | --- | --- | --- | --- | --- |
| A | 비밀번호 재설정 | Resend | 2026-12-24 16시 38분 (한국 시간) | Microsoft 250 2.6.0 배달 대기열 접수 | 최초 확인 시 미수신 | 실제 링크 미사용 |
| B | 링크 없는 6자리 수신 시험 | Resend | 2026-12-24 17시 00분 (한국 시간) | Microsoft 250 2.6.0 배달 대기열 접수 | 수신자가 학교 Outlook 일반 받은편지함 도착 확인 | 로컬 시험 번호 확인 성공, 계정 변경 없음 |

Microsoft 서버가 수락해도 사용자에게 바로 보이지 않을 수 있습니다. Outlook 웹에서 발신자와 제목을 모든 폴더에서 검색하고 정크 메일함과 [Microsoft 365 격리함](https://security.microsoft.com/quarantine?viewid=Email)을 확인합니다. 사용자에게 표시되지 않는 격리 유형도 있습니다. 최종 위치가 불분명하면 재발송하기 전에 [Resend 안내](https://resend.com/guides/email/deliverability/delivered-but-not-received)와 [Microsoft 안내](https://learn.microsoft.com/ko-kr/defender-office-365/quarantine-end-user)를 참고합니다.

## 수신 결과 해석

학교 계정 한 곳에서 번호 메일의 일반 받은편지함 도착과 로컬 검증을 확인했습니다. 두 시험은 링크 유무 외에도 제목, 본문, 발송 시각이 달라 이전 미수신의 원인을 특정할 수 없습니다. 추가 수신 시험은 참여 가능한 학교 계정의 동의를 받아 진행합니다.
