# 채니 — 말하는 스택챈 펌웨어

[English](./README.md) · **한국어** · [日本語](./README_ja.md)

**채니**는 M5Stack **CoreS3 스택챈**을 한국어로 대화하는 친구로 만들어 주는 펌웨어입니다.
머리를 톡 치고 말을 걸면 OpenAI 실시간 음성으로 바로 대답하고, 표정을 짓고, 고개를 끄덕입니다.

공식 [스택챈 펌웨어](https://github.com/stack-chan/stack-chan)(Apache 2.0)를 바탕으로 만들었습니다.

> 이 펌웨어에는 API 키가 들어 있지 않습니다. 각자 자기 OpenAI 키를 SD 카드 파일에 넣어 씁니다.

## 할 수 있는 것

| 분류 | 기능 |
|---|---|
| 대화 | 실시간 음성 대화(한국어·영어·일본어), 말하는 중에 끼어들기, 인터넷 검색 |
| 몸 | 표정·눈 모양, 말에 맞춘 고개 움직임, "고개 들어 봐", "도리도리" 같은 말로 시키기 |
| 생활 | 타이머·알람, 매일 알림, 할 일 목록, 날씨, 구글 캘린더 읽기·일정 추가 |
| 기억 | "기억해"라고 한 것과 이름·좋아하는 것·약속 같은 중요한 것을 알아서 기억(최근 15개), "잊어버려"로 지우기 |
| 감각 | 카메라로 보고 설명하기, 다가가면 반응(근접 센서), 들어 올리기·톡톡 두드리기 반응, 머리 쓰다듬기(두 번 쓸거나 세 번 토닥이면 하트), 어두우면 밤 모드 |
| 놀이 | 가위바위보·끝말잇기·스무고개, RFID 카드로 의상(얼굴) 바꾸기, 미니게임 |
| 설정 | 말로 음량·목소리 바꾸기, 화면 메뉴 한국어, 휴대폰(블루투스)으로 설정 |
| 듣기 | 인터넷 라디오("라디오 틀어줘", 머리를 톡 치면 멈춤) |
| 컴퓨터 | 내 컴퓨터의 Claude Code 같은 MCP 프로그램이 보낸 알림을 말로 전하기(`mcpToken` 필요) |
| 실험 기능 (v1.1) | 몸짓 대답(`tiltAnswer`, 기본 꺼짐 — 아직 잘 인식하지 못함), 밤에 목소리 작게, 사진 일기("이거 찍어 둬", SD 카드 `chani-photos`), 랄랄라 노래, 손으로 고개 춤 가르치기("춤 가르쳐 줄게" → "춤 춰"), 다가온 사람에게 인사(`visitorPhoto`, 기본 꺼짐) |

## 준비물

- M5Stack **CoreS3** 스택챈(M5StackChan)
- USB-C 데이터 케이블, 컴퓨터(크롬 또는 엣지 브라우저)
- microSD 카드(FAT32, 32GB 이하 권장)
- [OpenAI API 키](https://platform.openai.com/api-keys) — **쓴 만큼 요금이 나옵니다.** 사용량 한도를 꼭 걸어 두세요.

## 설치 (30분)

### 1. 펌웨어 쓰기 — 웹 브라우저 (쉬움)

1. 스택챈을 USB로 컴퓨터에 연결합니다.
2. 크롬이나 엣지로 **[채니 설치 페이지](https://toshiya01.github.io/chani-stackchan/)**를 엽니다.
3. **설치** 버튼을 누르고 **`USB JTAG/serial debug unit`**이라고 적힌 포트를 골라 **연결**합니다.
4. 영어 창에서 **Install Chani…** → "Erase device" 체크 해제 → **Next** → **Install**을 누릅니다.
5. 몇 분 뒤 **Installation complete**가 나오면 **Next**를 눌러 창을 닫고, 스택챈 뒤쪽 리셋 버튼을 한 번 누릅니다.

> 설치 페이지는 기기 설정(와이파이·기억)을 지우지 않습니다. 처음부터 깨끗하게 설치하려면 설치 화면의 "Erase device"에 체크하세요.

### 1-1. 펌웨어 쓰기 — 명령어 (고급)

[Releases](https://github.com/toshiya01/chani-stackchan/releases)에서 `chani-cores3-v1.0.0.bin`을 받고:

```bash
pip install esptool
esptool --chip esp32s3 write-flash 0x0 chani-cores3-v1.0.0.bin
```

> 이 파일 하나로 쓰면 기기 설정 저장 공간도 지워집니다(처음 설치용). 업데이트할 때 설정을 남기려면 Releases의 부품 파일로 씁니다:
> `esptool --chip esp32s3 write-flash 0x0 bootloader.bin 0x8000 partition-table.bin 0x10000 chani-app.bin 0xfa0000 chani-mod.xsa`

### 2. SD 카드에 설정 파일 넣기

1. [`docs/chani/chani.example.json`](./docs/chani/chani.example.json)을 받아 이름을 **`chani.json`**으로 바꿉니다.
2. 메모장 등으로 열어 `openaiApiKey`, `wifi`의 이름·비밀번호를 내 것으로 고칩니다.
3. SD 카드 **맨 위(폴더 밖)**에 저장하고, 카드를 스택챈에 꽂고 리셋합니다.

켤 때마다 채니가 이 파일을 읽어 기기에 저장합니다. 값을 바꾸려면 파일을 고치고 다시 켜면 됩니다.

### 3. 대화하기

화면에 얼굴이 나오면 **머리를 톡** 칩니다. 그리고 말을 걸어 보세요.

- "안녕, 넌 누구야?"
- "오늘 날씨 어때?" · "3분 타이머 맞춰 줘" · "이번 주 일정 알려줘"
- "고개 최대한 위로 들고 있어" · "도리도리 해 봐"
- "목소리 좀 크게" · "목소리 바꿔 줘"
- "내 생일은 5월 3일이야. 기억해"
- "지금 앞에 뭐가 보여?"(카메라)

대화를 끝내려면 머리를 다시 톡 칩니다.

## 설정 파일 항목 (`chani.json`)

| 항목 | 뜻 | 예 |
|---|---|---|
| `openaiApiKey` | **필수.** OpenAI API 키 | `"sk-..."` |
| `wifi` | 와이파이 이름·비밀번호. 개방형은 비밀번호를 `""`로(접속 뒤 로그인 화면이 뜨는 곳은 안 됨) | `{"ssid":"...","password":"..."}` |
| `wifiNetworks` | 추가로 기억할 와이파이(최대 10개, 신호 센 곳에 연결) | `[{"ssid":"...","password":"..."}]` |
| `language` | 화면 언어 `ko` / `en` / `ja` / `zh-CN` | `"ko"` |
| `timezone` | 시간대 | `"Asia/Seoul"` |
| `robotName` | 로봇 이름 | `"채니"` |
| `userName` | 나를 부를 이름(비우면 이름 없이) | `"민수"` |
| `voice` | 목소리 `noeul`(한국어 여성) `marin` `cedar` `harema` `shida` `gleam` `meridian` | `"noeul"` |
| `weatherCity` | 날씨 도시와 좌표(기본 서울) | `{"name":"부산","latitude":35.18,"longitude":129.08}` |
| `extraInstructions` | 성격·말투에 더할 말(1500자까지) | `"반말로 짧게 대답해"` |
| `webSearch` / `camera` / `proximity` | 인터넷 검색 / 카메라 / 근접 반응 끄기는 `false` | `true` |
| `radio` / `nightQuiet` / `petting` | 라디오 / 밤에 목소리 작게 / 쓰다듬기 반응 끄기는 `false` | `true` |
| `visitorPhoto` | `true`면 가까이 온 사람을 사진 한 장으로 확인하고 인사(사진이 OpenAI로 감, 하루 10번까지) | `false` |
| `mcpToken` | 컴퓨터 알림용 비밀 문자열(32자 이상). 넣으면 같은 와이파이에서 `http://채니주소:8080/mcp`로 받음 | |
| `googleCalendar` | 구글 캘린더 연결(고급, 아래 참고) | |

**휴대폰으로 설정하기:** SD 카드 대신 크롬 브라우저의 스택챈 웹 도구(블루투스) → 설정 → "채니(OpenAI)"에서 키·이름·목소리를 넣을 수 있습니다. 휴대폰에서 넣은 값이 카드보다 우선합니다.

### 구글 캘린더 (고급)

구글 클라우드에서 OAuth 클라이언트(데스크톱 앱)를 만들고 Calendar API를 켠 뒤, 아래 권한으로 refresh token을 받아 `chani.json`에 넣습니다.

```json
"googleCalendar": { "clientId": "...", "clientSecret": "...", "refreshToken": "..." }
```

필요한 권한: `calendar.events`(일정 읽기·추가), `calendar.calendarlist.readonly`(공유 캘린더 목록). 구글 캘린더에서 체크된 캘린더를 10개까지 읽고, 일주일치 일정을 30개까지 압니다.

## 문제 해결

| 증상 | 해결 |
|---|---|
| 설치 직후 화면이 회색·검은색 | 리셋 버튼을 한 번 더 누릅니다(설치 직후 첫 부팅에서 가끔 생김). |
| 머리를 쳐도 대답이 없음 | `chani.json`이 카드 맨 위에 있는지, 키가 맞는지, 와이파이가 2.4GHz인지 확인하세요. |
| 화면에 `?`가 보임 | 글꼴에 없는 글자입니다. 이슈로 알려 주세요. |
| 일정을 모름 | 그 캘린더가 구글 캘린더에서 체크되어 있는지, 권한 두 개를 모두 받았는지 확인하세요. 예전에 로그인했다면 다시 로그인해서 `chani.json`의 `googleCalendar`를 새 값으로 바꾸세요. |
| 소리가 끊김 | 공유기 가까이에서 써 보세요. 대화 중에는 다른 인터넷 요청을 하지 않도록 만들어져 있습니다. |

## 개인정보와 요금

- 대화 음성은 OpenAI로 전송됩니다. 카메라 사진은 "봐 줘", "찍어 둬"라고 할 때와 `visitorPhoto`를 켰을 때만 보냅니다(`store:false`). 사진 일기의 사진은 SD 카드에만 저장됩니다.
- 날씨는 좌표만 Open-Meteo로 보냅니다. 기기는 대화 내용·키를 기록에 남기지 않습니다.
- **SD 카드에 키가 그대로 있습니다.** 카드를 남에게 주거나 잃어버리지 않게 하세요.
- OpenAI 요금은 키 주인에게 나옵니다. [사용량 한도](https://platform.openai.com/settings/organization/limits)를 꼭 설정하세요.

## 직접 빌드하기 · 기여하기

- 빌드 방법: [firmware/README.md](./firmware/README.md)의 개발 환경(Moddable SDK, ESP-IDF)을 준비한 뒤,
  `npm run mod:build -- --mode=release mods/examples/openai_live_webrtc/manifest.release.json`
- 채니의 코드: `firmware/mods/examples/openai_live_webrtc/`
- 테스트: `npm run test:openai-live`
- 버그·아이디어는 [Issues](https://github.com/toshiya01/chani-stackchan/issues)에, 고친 코드는 Pull Request로 보내 주세요. 키나 와이파이 비밀번호를 올리지 않도록 주의해 주세요.

## 라이선스

- 코드: [Apache License 2.0](./LICENSE) (원본 스택챈과 같음)
- 한글 글꼴 `StackchanKO-Medium`: 나눔스퀘어 네오(© NAVER Corp.)의 부분 집합, [SIL Open Font License 1.1](./firmware/host/modules/ui/assets/fonts/StackchanKO-Medium.OFL.txt)
- 원본 스택챈 README: [docs/upstream](./docs/upstream/README.md)
