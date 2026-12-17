# NONGDAM Calendar (휴대폰 앱)

Claude 안에서 쓰던 NONGDAM Calendar를 iOS·안드로이드 앱으로 옮긴 버전이야. Expo(React Native)로 만들었어.

## 들어 있는 것
- 크림색 종이 느낌의 월 달력, 큰 월 이름, 주말 파란 타원, 오늘 노란 동그라미
- **일정**(색 배경), **구간**(얇은 화살표), **할일**(체크박스), **기념일**(양력·음력, 윤달, n번째 생일·n주년)
- 반복: 매일 / 매주(요일 선택, 평일만·주말만) / 매월(n일, n째 주 요일, 마지막 요일) / 매년, 종료일·횟수
- 반복 일정 수정·삭제 시 "이 일정만 / 이 일정부터 전부 / 전부" 선택
- 프로젝트 태그 `[태그] 제목`: 태그별 색, 탭하면 그 프로젝트만 보기
- **프로젝트 공유 페이지**: 프로젝트마다 고정 링크(`https://nongdamzip.github.io/nongdam-calendar/p/?id=<코드>`)가 생겨. 앱에서 일정을 바꾸면 페이지도 자동으로 바뀌고, 비공개 일정과 끝난 할일은 빠져. 링크를 아는 사람만 볼 수 있고, 수정은 링크를 만든 폰에서만 돼. 일정을 글로 복사하거나 보내는 기능도 그대로 있어.
- 위쪽 버튼으로 캘린더별 보기 (구글 캘린더들, 내 폰, 휴일·기념일, 할일)
- 좌우로 밀어서 달 이동, 다크 모드

## 데이터는 어디에 저장돼?
| 항목 | 저장 위치 |
|---|---|
| 구글 캘린더 일정 | 구글 캘린더 (앱에서 직접 읽고 씀) |
| 할일, 기념일, "내 폰" 일정, 직접 고른 색 | 이 폰 안 (웹 버전은 홈 화면 앱의 저장소) |
| 공유 페이지에 보이는 일정 | Firestore (링크를 만든 폰만 수정 가능) |

> 웹 버전(Claude 아티팩트)에 저장했던 할일·기념일은 자동으로 옮겨지지 않아.

## 아이폰에서 쓰기 (웹 버전, 무료)
주소: **https://nongdamzip.github.io/nongdam-calendar/**

사파리로 열고 **공유 → 홈 화면에 추가**를 누르면 앱처럼 전체 화면으로 열려.
`main` 브랜치에 코드가 올라가면 GitHub Actions(`.github/workflows/pages.yml`)가 알아서 빌드해서 GitHub Pages에 올려.

### 처음 한 번만 하는 설정 (모두 폰 브라우저로 가능)
**1. GitHub Pages 켜기**
- 무료 계정에서는 Pages를 쓰려면 저장소가 공개여야 해: 저장소 **Settings → General → Danger Zone → Change visibility → Public**.
  - 코드에는 비밀번호나 키가 없어. `.env.production`에 있는 값도 원래 웹 페이지에 그대로 보이는 공개용 값이야.
- **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 바꿔.

**2. 구글 캘린더 연결 (Google Cloud Console)**
- **API 및 서비스 → 라이브러리**에서 **Google Calendar API**를 사용 설정해.
- **OAuth 동의 화면**을 만들고 범위에 `.../auth/calendar`를 추가해. 테스트 사용자에 내 구글 계정을 넣어.
- **사용자 인증 정보 → OAuth 클라이언트 ID → 웹 애플리케이션**을 만들어.
  - 승인된 자바스크립트 원본: `https://nongdamzip.github.io`
  - 승인된 리디렉션 URI: `https://nongdamzip.github.io/nongdam-calendar/`
- 만든 **클라이언트 ID**를 `.env.production`의 `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`에 넣어.
- 웹 버전은 구글 로그인이 1시간마다 만료돼. 앱을 다시 열면 자동으로 갱신을 시도하고, 그래도 안 되면 위의 **구글 캘린더 연결**을 다시 누르면 돼.

**3. 공유 페이지 (Firebase, 무료 요금제로 충분)**
- [Firebase 콘솔](https://console.firebase.google.com/)에서 프로젝트를 추가해. 위의 Google Cloud 프로젝트를 골라도 돼.
- **Authentication → 로그인 방법 → 익명**을 사용 설정해.
- **Firestore Database**를 만들어. 프로덕션 모드, 위치는 `asia-northeast3`(서울)을 추천해.
- Firestore의 **규칙** 탭에 `firebase/firestore.rules` 내용을 붙여넣고 **게시**해.
- **프로젝트 설정 → 내 앱 → 웹 앱 추가**를 하고, `apiKey`와 `projectId`를 `.env.production`에 넣어.

### 공유 페이지
- 프로젝트 태그를 누르고 **○○ 일정 공유 → 공유 페이지 만들기**를 누르면 `https://nongdamzip.github.io/nongdam-calendar/p/?id=<코드>` 링크가 생겨.
- 페이지는 이번 달 1일부터 1년 뒤까지의 일정을 보여줘. 공휴일은 구글 휴일 캘린더에서 가져와. 비공개 일정과 끝난 할일은 빠져.
- 앱을 열 때와 일정을 저장·삭제·체크할 때 자동으로 갱신돼.
- **페이지 끄기**를 누르면 그 링크로는 더 이상 볼 수 없어.
- 앱 데이터를 지우거나 홈 화면 앱을 지웠다가 다시 추가하면 예전 페이지는 더 이상 고칠 수 없어. 새로 만들어줘.

## 컴퓨터에서 실행하기 (개발용)
```bash
npm install
npx expo start          # 폰의 Expo Go로 QR 코드 찍기
npm run build:web       # 웹 버전을 dist/에 빌드
```
설치형 앱(iOS·안드로이드)에서 구글 로그인을 쓰려면 `.env.example`의 iOS·Android 클라이언트 ID와 개발 빌드(`npx expo run:ios`, `eas build`)가 필요해.

## 스토어에 올리려면
- `npx eas build --platform ios|android`로 빌드하고 `npx eas submit`으로 제출해.
- Apple Developer(연 $99), Google Play Console(1회 $25) 계정이 필요해.
- 다른 사람도 쓰게 하려면 Google OAuth 앱 **게시 및 검증**이 필요해. 캘린더 범위는 민감한 범위로 분류돼.

## 코드 구조
```
App.tsx                      메인 화면 (달력, 필터, 날짜 시트, 공유)
src/components/MonthGrid.tsx 주 단위 그리드, 일정·구간·할일 배치
src/components/EditSheet.tsx 추가·수정 화면, 반복 규칙, 기념일
src/components/EntryRow.tsx  날짜 시트의 한 줄
src/lib/google.ts            구글 로그인 토큰, Calendar API
src/lib/actions.ts           저장·삭제·체크 (반복 범위 포함)
src/lib/model.ts             항목 타입, 반복 펼치기, 기념일
src/lib/rrule.ts             반복 규칙 읽기·만들기·날짜 계산
src/lib/lunar.ts             한국 음력 (1900–2050)
src/lib/share.ts             공유 페이지 만들기·자동 갱신 (Firestore)
src/lib/store.ts             폰 저장소
public/p/index.html          공유 페이지
public/index.html            웹 버전 틀 (홈 화면 앱 설정)
firebase/firestore.rules     공유 페이지 보안 규칙 (Firestore 콘솔에 붙여넣기)
.github/workflows/pages.yml  웹 버전 자동 배포 (GitHub Pages)
src/lib/theme.ts             색, 구글 색 매핑
```
