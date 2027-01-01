# Chani — a talking Stack-chan firmware

**English** · [한국어](./README_ko.md) · [日本語](./README_ja.md)

**Chani** turns an M5Stack **CoreS3 Stack-chan** into a friend you can talk to.
Tap its head and speak: it answers right away with OpenAI realtime voice, makes faces and nods along.

Built on the official [Stack-chan firmware](https://github.com/stack-chan/stack-chan) (Apache 2.0). The default persona speaks Korean; English and Japanese work too.

> This firmware contains no API key. Everyone puts their own OpenAI key in a file on the SD card.

## What it can do

| Area | Features |
|---|---|
| Talk | Realtime voice conversation (Korean, English, Japanese), barge-in, web search |
| Body | Expressions and eye shapes, head motion while talking, spoken commands like "look up" or "shake your head" |
| Daily life | Timers and alarms, daily reminders, to-do list, weather, Google Calendar (read and add events) |
| Memory | Remembers what you ask it to, and on its own the important things about you (name, likes, plans); newest 15 kept; "forget it" deletes |
| Senses | Look through the camera and describe, react when you come close (proximity), react to being lifted or tapped, petting the head (two strokes or three pats give hearts), night mode in the dark |
| Play | Rock-paper-scissors, word-chain and twenty questions, RFID cards for costumes (faces), mini-games |
| Settings | Change volume and voice by talking, Korean menus, settings from a phone over Bluetooth |
| Listen | Internet radio ("play the radio"; a tap on the head stops it) |
| Computer | Speaks notes sent by MCP clients on your computer, such as Claude Code (needs `mcpToken`) |
| Experimental (v1.1) | Answer by tipping (`tiltAnswer`, off by default — not reliable yet), quieter voice at night, photo diary ("keep this photo", SD card `chani-photos`), humming songs, teach a head dance by hand ("I'll teach you a dance" → "dance"), greet someone who comes close (`visitorPhoto`, off by default) |

## What you need

- An M5Stack **CoreS3** Stack-chan (M5StackChan)
- A USB-C data cable and a computer with Chrome or Edge
- A microSD card (FAT32, 32 GB or smaller recommended)
- An [OpenAI API key](https://platform.openai.com/api-keys). **Usage is billed.** Set a spending limit.

## Install (about 30 minutes)

### 1. Flash the firmware from the browser (easy)

1. Connect Stack-chan to your computer over USB.
2. Open the **[Chani installer page](https://toshiya01.github.io/chani-stackchan/)** in Chrome or Edge.
3. Press **Install**, pick the port named **`USB JTAG/serial debug unit`** and press **Connect**.
4. Choose **Install Chani…** → leave "Erase device" unticked → **Next** → **Install**.
5. At **Installation complete**, press **Next** to close the window, then press the reset button on the back once.

> The installer keeps the device settings (Wi-Fi, memories). For a clean install, tick "Erase device" in the installer.

### 1-1. Flash from the command line (advanced)

Download `chani-cores3-v1.0.0.bin` from [Releases](https://github.com/toshiya01/chani-stackchan/releases), then:

```bash
pip install esptool
esptool --chip esp32s3 write-flash 0x0 chani-cores3-v1.0.0.bin
```

> This single file also wipes the settings area (it is meant for a first install). To update and keep your settings, flash the part files from Releases instead:
> `esptool --chip esp32s3 write-flash 0x0 bootloader.bin 0x8000 partition-table.bin 0x10000 chani-app.bin 0xfa0000 chani-mod.xsa`

### 2. Put the settings file on the SD card

1. Download [`docs/chani/chani.example.json`](./docs/chani/chani.example.json) and rename it to **`chani.json`**.
2. Open it in a text editor. Put in your `openaiApiKey` and your `wifi` name and password.
3. Save it at the **top level of the SD card** (not in a folder), insert the card and reset.

Chani reads this file at every boot and stores it on the device. To change a value, edit the file and restart.

### 3. Talk

When the face appears, **tap the head** and speak. Try:

- "Hi, who are you?"
- "How's the weather today?" · "Set a 3-minute timer" · "What's on my calendar this week?"
- "Look up as far as you can and stay there" · "Shake your head"
- "Speak louder" · "Change your voice"
- "My birthday is May 3rd. Remember that."
- "What do you see in front of you?" (camera)

Tap the head again to end the conversation.

## Settings file (`chani.json`)

| Key | Meaning | Example |
|---|---|---|
| `openaiApiKey` | **Required.** Your OpenAI API key | `"sk-..."` |
| `wifi` | Wi-Fi name and password. Use `""` for an open network (ones with a login page do not work) | `{"ssid":"...","password":"..."}` |
| `wifiNetworks` | More networks to remember (up to 10; the strongest is used) | `[{"ssid":"...","password":"..."}]` |
| `language` | Screen language `ko` / `en` / `ja` / `zh-CN` | `"en"` |
| `timezone` | Time zone | `"America/New_York"` |
| `robotName` | The robot's name | `"Chani"` |
| `userName` | What to call you (empty: no name) | `"Sam"` |
| `voice` | `noeul` (Korean female) `marin` `cedar` `harema` `shida` `gleam` `meridian` | `"marin"` |
| `weatherCity` | Weather city and coordinates (default Seoul) | `{"name":"Tokyo","latitude":35.68,"longitude":139.69}` |
| `extraInstructions` | Added to the persona (up to 1500 characters) | `"Answer in English, briefly."` |
| `webSearch` / `camera` / `proximity` | Set `false` to turn off web search / camera / proximity reactions | `true` |
| `radio` / `nightQuiet` / `petting` | Set `false` to turn off radio / quieter night voice / petting reaction | `true` |
| `visitorPhoto` | `true` checks someone who comes close with one photo and greets them (the photo goes to OpenAI, up to 10 a day) | `false` |
| `mcpToken` | Secret (32+ characters) for notes from your computer; served at `http://<chani-address>:8080/mcp` on the same Wi-Fi | |
| `googleCalendar` | Google Calendar link (advanced, see below) | |

The default persona speaks Korean. For English, set `"extraInstructions": "Always answer in English."` and pick an English voice.

**From a phone:** instead of the SD card, open the Stack-chan web tool in Chrome (Bluetooth), go to Settings and use the "Chani (OpenAI)" section for key, names and voice. Values set from the phone win over the card.

### Google Calendar (advanced)

Create an OAuth client (desktop app) in Google Cloud, enable the Calendar API, get a refresh token with the scopes below and put it in `chani.json`:

```json
"googleCalendar": { "clientId": "...", "clientSecret": "...", "refreshToken": "..." }
```

Scopes: `calendar.events` (read and add events) and `calendar.calendarlist.readonly` (shared calendars). Chani reads up to 10 calendars that are ticked in Google Calendar, and up to 30 events of the coming week.

## Troubleshooting

| Problem | Fix |
|---|---|
| Gray or black screen right after flashing | Press reset once more (it sometimes happens on the first boot after flashing). |
| No answer when you tap the head | Check that `chani.json` is at the top of the card, that the key is right, and that the Wi-Fi is 2.4 GHz. |
| `?` on screen | A character missing from the font. Please open an issue. |
| It does not know your events | Make sure that calendar is ticked in Google Calendar and that both scopes were granted. If you signed in a while ago, sign in again and put the new `googleCalendar` values in `chani.json`. |
| Choppy sound | Try closer to the router. Chani makes no other internet requests during a conversation. |

## Privacy and cost

- Your voice goes to OpenAI. A camera photo is sent only when you ask it to look or to keep a photo, or when `visitorPhoto` is on (`store:false`). Photo diary pictures stay on the SD card.
- Weather sends only coordinates to Open-Meteo. The device never logs conversation text or keys.
- **Your key sits on the SD card in plain text.** Don't give the card away or lose it.
- The key's owner pays OpenAI. Set a [usage limit](https://platform.openai.com/settings/organization/limits).

## Build it yourself · Contribute

- Set up the toolchain from [firmware/README.md](./firmware/README.md) (Moddable SDK, ESP-IDF), then
  `npm run mod:build -- --mode=release mods/examples/openai_live_webrtc/manifest.release.json`
- Chani's code: `firmware/mods/examples/openai_live_webrtc/`
- Tests: `npm run test:openai-live`
- Report bugs and ideas in [Issues](https://github.com/toshiya01/chani-stackchan/issues); send fixes as pull requests. Never commit keys or Wi-Fi passwords.

## License

- Code: [Apache License 2.0](./LICENSE), the same as Stack-chan
- Korean font `StackchanKO-Medium`: a subset of NanumSquare Neo (© NAVER Corp.), [SIL Open Font License 1.1](./firmware/host/modules/ui/assets/fonts/StackchanKO-Medium.OFL.txt)
- The original Stack-chan README: [docs/upstream](./docs/upstream/README.md)
