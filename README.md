# 삼육동행

삼육대 학생이 학생총회에 오고 집으로 돌아갈 때 쓴 교통비를 동문과 시민이 함께 지원하는 서비스입니다. 학생은 같은 방향으로 귀가할 사람을 찾고, 후원자는 회원가입 없이 교통비의 전부 또는 일부를 보탤 수 있습니다. 학생·동문·시민이 자율 운영하는 비공식 프로젝트입니다.

**[삼육동행 열기](https://sudonghaeng.kr/) · [이용 방법](docs/SERVICE_GUIDE.md) · [내 컴퓨터에서 실행하기](docs/LOCAL_SETUP.md) · [개발 내역과 코드 안내](docs/DEVELOPMENT.md)**

> **후원을 받으려면 학교 메일 인증과 [수윙스 재학 인증](docs/SERVICE_GUIDE.md#수윙스로-재학-인증하기)이 필요합니다.** 택시 합승은 조원 전원이 인증해야 합니다. 후원자는 가입 없이 참여할 수 있습니다. 현재 접수 여부와 행사 공지는 홈페이지에서 확인하세요.

## 어떤 순서로 이용하나요?

| 참여자 | 하는 일 |
| --- | --- |
| 학생 | 학교 메일을 확인하고 수윙스 학적정보조회 화면으로 재학을 인증합니다. 자동 판독이 어려우면 안내에 따라 다시 캡처하거나 운영자에게 검토를 요청합니다. 개인정보를 가린 영수증으로 교통비를 신청하고 마이페이지에서 후원 연결과 입금을 확인합니다. |
| 택시 동행 참여자 | 같은 역과 출발 시각을 선택한 2~4명이 한 조가 됩니다. 집결과 출발을 확인한 뒤 대표 한 명이 공동 영수증을 제출합니다. |
| 후원자 | 후원 한도와 전액·분할 방식을 고르고 원하면 응원을 남깁니다. 연결된 학생이 계좌 제공에 동의한 뒤 은행 앱에서 직접 송금합니다. |
| 운영자 | 행사 일정과 한도를 정하고 신청과 후원을 각각 엽니다. [회원 인증](docs/SERVICE_GUIDE.md#수윙스-검토-요청-처리)에서 재학 자동·수동 승인과 증빙 미제출 인원, 사유별 검토 요청 건수를 보고 수윙스 판독 보류 건과 동문 졸업 증빙을 확인합니다. 영수증과 신고를 처리하고 정산을 대조한 뒤 엑셀로 저장합니다. |

예를 들어 학생이 **12,300원**을 승인받았다면 첫 후원자가 5,000원을 맡은 뒤 남은 7,300원을 다른 사람이 맡을 수 있습니다. 연결만으로 입금이 끝나지는 않습니다. 학생이 실제 입금액을 건별로 확인해야 수령액에 반영됩니다. 삼육동행은 돈을 보관하거나 자동 이체하지 않습니다.

[학생 인증](https://sudonghaeng.kr/#verify) · [교통비 신청](https://sudonghaeng.kr/#apply) · [택시 동행](https://sudonghaeng.kr/#taxi) · [후원하기](https://sudonghaeng.kr/#give) · [마이페이지](https://sudonghaeng.kr/#me)

## 처음 개발에 참여한다면

Git과 Node.js 22.13 이상이 필요합니다. 이 프로젝트는 Node.js 24와 npm 11로 테스트했습니다. 기본 연습은 운영자 키, Firebase 계정, Cloudflare 결제 없이 할 수 있습니다.

### 처음 내려받을 때

```sh
git clone https://github.com/Evocative00/Sahmyook-Unity.git
cd Sahmyook-Unity
npm ci
npm run dev
```

### 이미 내려받은 폴더가 있을 때

작업 중인 파일이 있다면 먼저 별도 브랜치에 저장하세요. 아래 명령은 저장소 폴더에서 실행합니다. `--ff-only`가 실패하면 로컬 변경을 지우지 말고 [기존 작업을 지키며 갱신하는 방법](docs/DEVELOPMENT.md#이미-작업하던-코드가-있다면)을 확인하세요.

```sh
git switch main
git pull --ff-only origin main
npm ci
npm run dev
```

데이터베이스 변경을 적용할지 물으면 대상이 **local**인지 확인한 뒤 `y`를 입력합니다. Windows PowerShell에서 npm 실행 정책 오류가 나면 `npm.cmd ci`, `npm.cmd run dev`로 실행하세요.

1. [로컬 운영자 화면](http://127.0.0.1:5173/admin)에서 모의 행사 설정을 저장합니다. 개발 환경에서는 모의 운영자로 자동 로그인됩니다.
2. 다른 브라우저 프로필에서 [로컬 참여자 화면](http://127.0.0.1:5173/)을 엽니다. 계정이나 실제 캡처 없이 신청부터 후원까지 검증하려면 별도 터미널에서 `npm run test:rehearsal`을 실행하세요.
3. [첫 신청부터 후원·정산까지 따라 하기](docs/LOCAL_SETUP.md#2-메일이나-송금-없이-첫-신청-테스트하기)를 참고하세요. 서버는 `Ctrl+C`로 종료합니다.

## 필요한 문서 찾기

| 하고 싶은 일 | 읽을 문서 |
| --- | --- |
| 학교 계정, 비회원 조회키, 합승, 분할 후원, 신고 절차 이해하기 | [참여자와 운영자 이용 안내](docs/SERVICE_GUIDE.md) |
| 개발 환경 설치, 가상 신청, 오류 해결하기 | [로컬 실행 가이드](docs/LOCAL_SETUP.md) |
| 학교 메일 6자리 인증, 비밀번호 재설정, 발송 한도와 장애 대응 | [Firebase와 Resend 운영·테스트 가이드](docs/MAIL_PILOT.md) |
| 증빙 보관 기간, 검토 후 삭제, R2 전환과 예약 작업 확인 | [사진 보관 안내](docs/SERVICE_GUIDE.md#제출한-사진은-언제-삭제되나요) · [비공개 증빙 사진 운영](docs/CLOUDFLARE.md#비공개-증빙-사진-운영) |
| 단계별 변경 내용과 수정할 파일 찾기, 팀원과 협업하기 | [개발 내역과 코드 안내](docs/DEVELOPMENT.md) |
| 화면별 연동 상태, 운영진이 정할 기준, 서버에 필요한 데이터 확인하기 | [프론트엔드·백엔드 통합 인수인계](docs/frontend-backend-handoff.md) |
| 최종 화면 검수 결과와 배포 전 할 일 확인하기 | [프론트엔드 최종 QA 보고서](docs/frontend-final-qa.md) |
| 휴대폰으로 직접 점검하기 | [실기기 점검표](docs/frontend-device-test-checklist.md) |
| 커밋할 파일에서 비밀키 찾기, 보안 경고 대응하기 | [팀 보안 안내](SECURITY.md) |
| 모의 행사 결과와 실제 행사 전 남은 일 확인하기 | [행사 점검 기록](docs/EVENT_CHECK.md) · [인쇄용 점검표](docs/event-check.html) |
| 독립 서버 배포, 운영자 키 관리, 요금제 변경하기 | [Cloudflare 운영 안내](docs/CLOUDFLARE.md) |

**GitHub에 올리기 전** 실제 학번, 이메일, 계좌, 영수증, 개인 조회키, 운영자 키와 정산 파일이 포함되지 않았는지 확인하세요. 개발과 시연에는 가상 자료만 사용합니다.

**운영 반영** Cloudflare Workers Builds 연결 시 `main` 갱신이 [운영 배포 절차](docs/CLOUDFLARE.md#main-자동-배포)를 시작합니다. 병합 전에 코드와 배포 스크립트를 함께 검토하세요. DB 변경은 별도 적용이 필요합니다. [첫 R2 전환](docs/CLOUDFLARE.md#첫-전환과-예약-작업-등록) 때는 병합 전에 비공개 버킷을 준비하고 배포 후 사진 정리 예약을 별도로 등록하세요.

## 자료와 라이선스

- 대학 마크와 캐릭터의 권리는 삼육대학교에 있습니다. [대학 마크](https://www.syu.ac.kr/about-sahmyook/symbols-ui/logo-ui/)와 [수야·수호](https://www.syu.ac.kr/about-sahmyook/symbols-ui/character/)의 사용 범위는 학교에 확인하세요.
- [로컬 인증 플러그인의 MIT 라이선스](scripts/vite/sites-vite-plugin.LICENSE)와 [문자 인식 도구의 출처 및 라이선스](public/ocr/v6/NOTICE.txt)를 보존합니다.
