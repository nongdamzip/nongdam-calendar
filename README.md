# NONGDAM Calendar (휴대폰 앱)

Claude 안에서 쓰던 NONGDAM Calendar를 iOS·안드로이드 앱으로 옮긴 버전이야. Expo(React Native)로 만들었어.

## 들어 있는 것
- 크림색 종이 느낌의 월 달력, 큰 월 이름, 주말 파란 타원, 오늘 노란 동그라미
- **일정**(색 배경), **구간**(얇은 화살표), **할일**(체크박스), **기념일**(양력·음력, 윤달, n번째 생일·n주년)
- 반복: 매일 / 매주(요일 선택, 평일만·주말만) / 매월(n일, n째 주 요일, 마지막 요일) / 매년, 종료일·횟수
- 반복 일정 수정·삭제 시 "이 일정만 / 이 일정부터 전부 / 전부" 선택
- 프로젝트 태그 `[태그] 제목`: 태그별 색, 탭하면 그 프로젝트만 보기, 6개월 일정을 글로 복사하거나 공유(비공개 제외)
- 위쪽 버튼으로 캘린더별 보기 (구글 캘린더들, 내 폰, 휴일·기념일, 할일)
- 좌우로 밀어서 달 이동, 다크 모드

## 데이터는 어디에 저장돼?
| 항목 | 저장 위치 |
|---|---|
| 구글 캘린더 일정 | 구글 캘린더 (앱에서 직접 읽고 씀) |
| 할일, 기념일, "내 폰" 일정, 직접 고른 색 | 이 폰 안 (AsyncStorage) |

> 웹 버전(Claude 아티팩트)에 저장했던 할일·기념일은 자동으로 옮겨지지 않아.

## 실행해보기 (구글 연결 없이)
```bash
npm install
npx expo start
```
폰에 **Expo Go** 앱을 설치하고 QR 코드를 찍으면 돼. 구글 연결 없이 "내 폰" 캘린더, 할일, 기념일은 바로 쓸 수 있어.

## 구글 캘린더 연결하기
1. [Google Cloud Console](https://console.cloud.google.com/)에서 프로젝트를 만들어.
2. **API 및 서비스 → 라이브러리**에서 **Google Calendar API**를 사용 설정해.
3. **OAuth 동의 화면**을 만들고 범위에 `.../auth/calendar`를 추가해. 테스트 사용자에 내 구글 계정을 넣어.
4. **사용자 인증 정보 → OAuth 클라이언트 ID**를 만들어.
   - iOS: 번들 ID `com.nongdam.calendar`
   - Android: 패키지 이름 `com.nongdam.calendar`, SHA-1 인증서 지문(`eas credentials`나 `./gradlew signingReport`로 확인)
     - 고급 설정에서 **맞춤 URI 스킴 사용**을 켜줘.
   - (웹에서 테스트할 때만) 웹 애플리케이션
5. `.env.example`을 `.env`로 복사하고 클라이언트 ID를 넣어.
6. 구글 로그인은 Expo Go에서는 안 되고 **개발 빌드**가 필요해:
   ```bash
   npx expo run:ios       # Mac + Xcode
   npx expo run:android   # Android Studio
   # 또는 클라우드 빌드
   npx eas build --profile development --platform all
   ```
7. 앱 위쪽의 **구글 캘린더 연결**을 누르면 돼.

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
src/lib/store.ts             폰 저장소
src/lib/theme.ts             색, 구글 색 매핑
```
