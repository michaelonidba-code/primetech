# GodEye: personal AI command center

GodEye is a self-hosted command center that runs on your own computer. It connects all your AI
models and agents in one place. Every device you own (laptop, phone, tablet) connects to it as
a live terminal. It keeps working on long jobs in the background, even while you are away.

*GodEye is a personal project. It is not made or endorsed by Anthropic; it uses Claude, among other models, through the public API.*

![The HUD](docs/desktop.png)

![The dashboard](docs/dashboard.png)

## The three layers

GodEye follows the "AI operating system" design: a **skill backbone**, a **second brain**, and an **interface** on top.

1. **Skills: one click, or on a schedule.** A skill is a repeatable task written as instructions in a `SKILL.md` file
   (the same format Claude Code uses). Click it and it runs in the background; you get a notification when the output is ready.
   Give it a time and it runs every day, so your morning brief is already waiting when you wake up.
   Not sure which skills you need? Click **✨ From my day**, describe (or dictate) a normal day, and GodEye writes the skills for you.
   Four starters come installed: **Morning brief**, **Compile wiki**, **Research digest** and **Weekly review**.
2. **Second brain: a Markdown vault.** Every conversation is saved to `vault/raw/conversations/`, every skill output to
   `vault/outputs/skills/`, and the **Compile wiki** skill distils them into linked pages in `vault/wiki/`
   (Karpathy's raw → wiki layout, with an `index.md` in each folder and `AGENTS.md` at the root to tell every agent how the vault works).
   Agents read and write it as `vault/…` and can search it. It is a plain folder: open it in **Obsidian**, or point GodEye at the Obsidian vault you already have.
3. **Interface: the same three views on every device.**
   * **HUD**: the GodEye core (a live particle sphere that shows whether it is idle, listening, working or speaking), system vitals,
     this week's activity, your top 3 directives, recent documents, quick-access skills, the voice card and the transcript.
     The bottom dock opens the shared **terminal** and the vault.
   * **Dashboard**: light cards with the week's activity, the latest output, stats, every workflow as a button
     (plus **Plan today**), today's schedule, tasks and morning headlines.
   * **Systems**: missions, the **engine switch**, voice settings, the full skills panel, the vault with search, devices, models, agents and memory.

   The engine switch (Auto, Claude Code, Codex, Claude API) also sits at the top of every view.

**Today.** The schedule and tasks come from `vault/TODAY.md`, a plain note: `- 09:30 Standup` lines are the schedule and
`- [ ] Inbox triage` lines are tasks. Edit it in Obsidian, tick tasks in the app, or press **Plan today** and an agent fills it in.
The morning headlines are the bullet points of your newest **Morning brief**.

**Live voice.** Tap **Tap to talk** on the HUD's voice card and talk; Escape ends it. Choose the voice in **Systems → Voice**:

| Mode | What it is | Needs |
|---|---|---|
| **OpenAI Realtime** | Speech to speech, answers in about a second, and you can interrupt it. It can run your skills, read their outputs ("what's in my morning brief?"), search your notes, and hand harder requests to GodEye's agents. Every exchange is saved to your second brain. | `OPENAI_API_KEY` on the GodEye computer. Billed by OpenAI per minute of audio. |
| **Whisper + Kokoro** | Hands-free and turn-based: it listens, sends what you said when you pause, answers through your chosen engine, and reads the answer aloud. Everything can stay on your computer. | A Whisper server and a Kokoro server (see below), or any OpenAI-compatible speech endpoints. |
| **VoiceStudio** | Like Whisper + Kokoro, but it answers in a voice you cloned or designed in the [VoiceStudio](https://github.com/debpalash/VoiceStudio) app, and listens through VoiceStudio's own speech recognition. Pick the voice in Systems → Voice. | The VoiceStudio app open on the GodEye computer (its MCP server at `http://127.0.0.1:3900/mcp/`). |
| **Browser speech** | The free built-in option: push-to-talk, the "Hey GodEye" wake word, and spoken answers. | Nothing. |

The microphone needs HTTPS on phones (see "HTTPS for your phone"). The API key stays on the server: the browser gets a key that expires after 10 minutes.

**Engines and the router.** The engine is the default model behind chat, agents, missions and skills. Switch it with one click:
**Auto**, **Claude Code**, **Codex** or the **Claude API** (or any model you have connected). Claude Code and Codex run as
command-line engines on your computer, inside the vault, using their own sign-in. **Auto** is a three-tier router:

| Tier | When | Cost |
|---|---|---|
| 1. Saved work | The question is answered by a skill output from the last 24 hours ("what's in my morning brief?") | no model call |
| 2. Small model | Quick facts, short rewrites, simple questions | `router.small` (Claude Haiku by default) |
| 3. Big model | Reasoning, planning, code, research, long writing | `router.big` (Claude Opus by default) |

A small model makes the call; the console shows which tier answered and why.

## What it does

| Capability | How |
|---|---|
| **One console for every model** | Claude (Anthropic SDK), OpenAI, Gemini, OpenRouter, Groq, DeepSeek, xAI, Mistral, any OpenAI-compatible server, and local models through **Ollama** and **LM Studio**. Responses stream token by token. Models are discovered automatically from each provider. |
| **Agents with tools** | Agents read and write files in a sandboxed workspace, fetch web pages, run shell commands (each one approved by you), ask other models for second opinions, delegate to other agents, and use persistent memory. The tool protocol works with every provider, local models included. Create your own agents in the UI. |
| **Council mode** | Several models answer the same question in parallel, each in its own lane. A fusion model then merges them into one answer and points out where they disagree. |
| **Missions** | Give GodEye a goal. An agent works on it in cycles. After each cycle a reviewer model decides whether the goal is met, and if not, work continues. State is saved after every step, so missions **resume after a crash or reboot**. Failed cycles retry with backoff. Missions can repeat on a schedule ("every 60 minutes"). Every device is notified when one finishes. |
| **Every device connected** | Laptop, phone and tablet sign in and appear on the Devices panel: online status, battery level, last seen. Ping a device, and approve or deny agent actions from whichever device is in your hand. GodEye installs as an app (PWA) on iOS, Android, Mac, Windows and Linux. |
| **Push notifications** | Mission results, approval requests and pings reach your phone even when GodEye is closed (Web Push, built on Node's own crypto). On Android and desktop, approval notifications have **Approve** and **Deny** buttons. |
| **Shared conversations** | Conversations are stored on your computer, not in one browser. Start one on the laptop, continue it on the phone, and each screen updates live. |
| **Always on** | "Keep host awake" stops the computer from sleeping, using caffeinate, systemd-inhibit or SetThreadExecutionState. "Keep this screen on" holds a screen wake lock. Service files in `deploy/` start GodEye at boot and restart it if it stops. |
| **Voice** | Push-to-talk, an optional wake word ("Hey GodEye, …" or "Hey Claude, …"), and spoken answers, all built on the browser's speech engine. |

## Install on Windows (easiest)

**One click:** download [**GodEye-Setup.bat**](https://github.com/michaelonidba-code/primetech/releases/latest/download/GodEye-Setup.bat) and double-click it.
If Windows shows "Windows protected your PC", click **More info → Run anyway**. It downloads GodEye to `%USERPROFILE%\GodEye`
and starts the installer. Run it again any time to update.

**Or paste one line** into **Windows PowerShell**:

```powershell
irm https://raw.githubusercontent.com/michaelonidba-code/primetech/main/godeye/deploy/get-godeye.ps1 | iex
```

Coming from Claude OS (or NEXUS)? The installer finds the old install, stops it, and brings across your access key,
paired phones, conversations, second brain and settings. Your phone keeps working at the same address.

Or by hand:

1. Download this repository: on GitHub, **Code → Download ZIP**, then unzip it (for example to `Documents\primetech`).
2. Open the `godeye` folder and double-click **`Install-GodEye.bat`**.
3. Follow the prompts. The installer:
   * installs Node.js if it is missing (using winget);
   * asks for API keys for Claude, OpenAI, Gemini, OpenRouter, Groq, DeepSeek, xAI and Mistral, showing where to get each one, and saves them as Windows user environment variables (press Enter to skip any; run it again later to add or replace keys);
   * asks whether to keep the PC awake and whether to start GodEye at every sign-in;
   * prints the access key, copies it to your clipboard, and opens GodEye in your browser.
4. Paste the key, name the device, and you're in.

**Upgrading from NEXUS** (this app's earlier name): run the line above. The installer finds your NEXUS install, stops it, removes its autostart, and copies your access key, paired devices, conversations, missions and settings, so nothing needs pairing again. On iPhone, delete the old Home Screen icon and add it again to see the new name.

If Windows SmartScreen warns about the file, choose **More info → Run anyway**: the script is plain text in `deploy\setup-windows.ps1`, and you can read it first.
For your phone to connect over Wi-Fi, set your network to **Private** in Windows settings. The installer shows a one-line firewall command to run as Administrator.

To remove auto-start, run `Unregister-ScheduledTask -TaskName 'GodEye'` in PowerShell.

## Start (any OS)

Requires Node.js 20+.

```bash
cd godeye
npm install
export ANTHROPIC_API_KEY=...        # and/or OPENAI_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY, GROQ_API_KEY,
                                    #        DEEPSEEK_API_KEY, XAI_API_KEY, MISTRAL_API_KEY
npm start
```

The terminal prints the URLs and your **access key**. Open the URL, paste the key, and name the device.

* **No keys yet?** The built-in `simulator` provider lets you try every feature offline.
  Or use free local models with [Ollama](https://ollama.com) or [LM Studio](https://lmstudio.ai). **Systems → Neural links** shows whether each one is
  installed and running. **▶ Start** starts it on the GodEye computer, **auto** starts it whenever GodEye starts, and for Ollama
  **Get a model** downloads one (e.g. `llama3.2`). GodEye finds the models automatically. Picking a stopped local engine
  starts it first. LM Studio is started with its `lms` command, which comes with the app; download models in the LM Studio app.
* **Claude without a key file:** if you have used `ant auth login`, the Anthropic SDK picks up that sign-in automatically.

### Connect your phone

1. On the laptop, go to **Devices → Pair new**. It shows a URL and a 6-digit code.
2. On the phone (same Wi-Fi), open the URL and enter the code.
3. Install it as an app:
   * **Android (Chrome):** tap **Install app** in the System panel, or Chrome menu ⋮ → **Install app**.
   * **iPhone / iPad:** tap **Add to Home Screen** in the System panel for the steps (Share → Add to Home Screen).

### Android

Installed from Chrome, GodEye becomes a real Android app (a WebAPK): it has its own icon in the app drawer, opens full screen, and shows up in recent apps.

* **Share into GodEye:** in any app, tap Share → **GodEye**. The text or link lands in the prompt, ready for you to say what to do with it.
* **App shortcuts:** long-press the GodEye icon for **Voice**, **New mission**, **Dashboard** and **Systems**.
* **Back button** closes the transcript, returns from the Dashboard or Systems to the HUD, then leaves the app.
* **Notifications** (over HTTPS) vibrate, and approvals have **Approve / Deny** buttons right in the notification shade.
* Chrome only offers **Install app** over HTTPS or on `localhost`. Use Tailscale (next section) for the phone.

**Run the GodEye server on the phone itself (Termux), non-stop.** Install [Termux](https://f-droid.org/packages/com.termux/)
from F-Droid (the Play Store build is outdated), and also Termux:Boot and Termux:API from F-Droid. Open Termux:Boot once.
Then, in Termux:

```sh
curl -fsSL https://raw.githubusercontent.com/michaelonidba-code/primetech/main/godeye/deploy/get-godeye-termux.sh | bash
```

It installs Node and GodEye, then starts GodEye in the background.

- **Stays running:** it holds a wake lock, restarts GodEye within 5 seconds if it stops, and starts it again when the phone starts.
- **Updating:** run the same line again. It updates GodEye and restarts it.
- **Address:** open `http://localhost:7777` in Chrome on the phone. The setup prints the access key.
- **API keys:** put lines such as `export ANTHROPIC_API_KEY=...` in `~/.godeye-env`.
- **Battery:** set Termux's battery use to **Unrestricted** in Android settings, or Android stops it in the background.
- **Your Claude skills:** the phone has no Claude folders, so use **Import .zip** in Systems → Skills.

If your PC already runs GodEye, turn on morning agents on one of the two only, or each agent runs twice.

### iPhone and iPad

Added to the Home Screen, GodEye opens full screen with its own icon and launch screen, fits around the notch and home indicator, and keeps working when you switch apps (it reconnects as soon as you come back).

* **Notifications** need iOS 16.4 or later, HTTPS (see below), and GodEye opened from the Home Screen. Turn on **Push** in the System panel. iOS shows no Approve/Deny buttons on the notification: tap it to open GodEye and decide there.
* **Voice:** tap the mic. Spoken replies work once you have tapped Send or the mic once after opening the app (an iOS rule). The always-on "Hey GodEye" wake word does not work on iPhone, because iOS stops background listening.
* **Share into GodEye and "Hey Siri":** iOS has no share target for web apps, so use a Shortcut. In the **Shortcuts** app, create a shortcut whose last action is **Open URLs**, set to:
  * share sheet: `https://YOUR-GODEYE-ADDRESS/?share_text=` followed by the result of a **URL Encode** action on **Shortcut Input** (turn on **Show in Share Sheet**);
  * Siri: `https://YOUR-GODEYE-ADDRESS/?action=voice`, named e.g. "Ask GodEye", or `?action=mission` for a new mission.
* Screen wake lock works on iOS 16.4+ in Safari, and in Home Screen apps from iOS 18.4.
* There is no App Store app, and an iPhone cannot run the GodEye server itself: it connects to GodEye running on your computer (or an Android phone).

### Live voice on your phone over Wi-Fi (no setup)

Browsers only let a page use the microphone over **https://**. GodEye answers both `http://` and `https://` on
port 7777, with a certificate it makes for your computer's addresses (kept in `data/tls`). On the phone, open
`https://<computer's IP>:7777`. If you're on the `http://` address, tap **Switch to secure address**, or tap **Tap to talk**, which offers the switch.
Chrome warns once that the connection is not private, because the certificate is self-made: tap **Advanced → Proceed**.
After that, live voice and the microphone work, and you stay signed in. Push notifications and installing as an app
need a trusted certificate, so for those use Tailscale (next section). To turn this off, set `"https": { "enabled": false }`.

### HTTPS for your phone (recommended)

Browsers only allow push notifications, the microphone, keeping the screen on and installing as an app on
**HTTPS** pages, so on a plain `http://192.168…` address those features are switched off (GodEye shows a warning).
The simplest fix is [Tailscale](https://tailscale.com), free for personal use. It also works away from home, without
opening any ports to the internet:

1. Install Tailscale on the computer and the phone, and sign in to both with the same account.
2. In the Tailscale admin console, under DNS, turn on **MagicDNS** and **HTTPS certificates**.
3. On the computer: `tailscale serve --bg 7777`. It prints an address like `https://my-pc.tail1234.ts.net`.
4. Put that address in `config/godeye.json` as `"publicUrl"` and restart GodEye, so pairing codes point to it.
   (The Windows installer does steps 3 and 4 for you.)
5. Pair the phone on the `https://` address, add it to the home screen, then turn on **Push notifications** in System.

Do **not** port-forward GodEye to the public internet.

### Run it 24/7

| OS | File | What it does |
|---|---|---|
| Linux | `deploy/godeye.service` | systemd user service with restart-on-failure; `loginctl enable-linger` keeps it running when you are logged out |
| macOS | `deploy/com.godeye.plist` | launchd agent, starts at login, kept alive |
| Windows | `deploy/install-windows.ps1` | scheduled task at sign-in, no window, restarted within a minute if it stops, plus a check every 5 minutes |

To keep the machine from sleeping while GodEye runs, turn on **Keep host awake** in Systems → System (GodEye remembers it
after a restart), or set `"keepAwake": { "onStart": true }`. On Windows, running the installer again updates GodEye and
restarts it in the background.
On a laptop, also keep it plugged in. Closing the lid still sleeps most laptops unless the OS is set to stay awake with the lid closed.

## Where to get API keys

One key is enough to start. Each is billed to your own account with that company.

| Model family | Create a key at | Variable |
|---|---|---|
| Claude (Anthropic) | https://console.anthropic.com/settings/keys | `ANTHROPIC_API_KEY` |
| OpenAI (GPT) | https://platform.openai.com/api-keys | `OPENAI_API_KEY` |
| Google Gemini (free tier) | https://aistudio.google.com/apikey | `GEMINI_API_KEY` |
| OpenRouter (many models, one key) | https://openrouter.ai/keys | `OPENROUTER_API_KEY` |
| Groq (free tier) | https://console.groq.com/keys | `GROQ_API_KEY` |
| DeepSeek | https://platform.deepseek.com/api_keys | `DEEPSEEK_API_KEY` |
| xAI (Grok) | https://console.x.ai | `XAI_API_KEY` |
| Mistral | https://console.mistral.ai/api-keys | `MISTRAL_API_KEY` |
| Ollama / LM Studio (on your own PC) | https://ollama.com, https://lmstudio.ai | none |

Restart GodEye after adding a key. Connected providers show **ready** in the Neural Links panel.

## Configure

Copy `config/godeye.example.json` to `config/godeye.json` and edit it. You can:

* use your Obsidian vault as the second brain: `"vault": { "path": "C:/Users/you/Documents/MyVault" }`. GodEye adds its folders and never overwrites your files;
* set the router's models: `"router": { "small": "anthropic:claude-haiku-5-5", "big": "anthropic:claude-opus-5-6" }`;
* turn on the terminal panel: `"tools": { "terminal": { "enabled": true } }`. It runs what you type, in the vault folder, from any signed-in device;
* set up local voice. Run a Whisper server such as [Speaches](https://github.com/speaches-ai/speaches) (port 8000) and
  [Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI) (port 8880); the defaults already point there:
  `"voice": { "local": { "sttUrl": "http://127.0.0.1:8000/v1", "ttsUrl": "http://127.0.0.1:8880/v1", "ttsVoice": "af_heart" } }`.
  To use OpenAI's hosted speech instead, set both URLs to `https://api.openai.com/v1`, `sttModel` to `gpt-4o-mini-transcribe`,
  `ttsModel` to `gpt-4o-mini-tts`, a voice such as `coral`, and `sttApiKeyEnv`/`ttsApiKeyEnv` to `OPENAI_API_KEY`.
  Any other text-to-speech server that speaks the OpenAI `/audio/speech` format works too, including voice-cloning tools that offer one;
* point VoiceStudio mode somewhere else, or tune it: `"voice": { "voicestudio": { "url": "http://127.0.0.1:3900/mcp/", "profileId": "", "steps": 8, "transcribe": true } }`.
  GodEye connects as client `godeye`, so you can also bind a voice to that client in VoiceStudio's MCP settings. `"transcribe": false` listens through `voice.local` instead;
* change the realtime model or voice: `"voice": { "realtime": { "model": "gpt-realtime", "voice": "marin" } }`;
* set the default engine (`defaultModel`): `auto`, `claude-code:default`, `codex:default`, or any `provider:model`. The engine switch in the app does the same and remembers it;
* add any OpenAI-compatible endpoint as a provider (`"type": "openai"`, `baseUrl`, `apiKeyEnv`);
* set `defaultModel` (format `provider:model`, e.g. `ollama:llama3.2`);
* enable the shell tool (`tools.shell.enabled`). Each command still needs your approval unless you set `requireApproval: false`, which is not recommended;
* tune mission concurrency, cycles and steps.

### Claude powers

With the Claude API engine (`ANTHROPIC_API_KEY`, or `ant auth login` on the GodEye computer), Claude Opus 5.6 is the default model.
Every agent, mission and skill on it can also:

* **search the web** and **read web pages** while it answers, with sources;
* **run code** in a sandbox on Anthropic's side (Python and shell), to calculate, check data or make files;
* **use your MCP servers**: remote tool servers you list under `providers.anthropic.mcpServers`, for example
  `[{ "name": "notes", "url": "https://example.com/mcp", "tokenEnv": "NOTES_MCP_TOKEN" }]` (https only; the token is read from that environment variable);
* **reuse its cache**: the shared start of a conversation is cached, so long agent runs cost less and answer sooner;
* **fall back** to another Claude model by itself if a request is declined.

Turn the first three on or off in Systems → Engine → Claude powers. Searches, page reads and sandbox time are billed by Anthropic.
Fast mode (same switches, off by default) answers up to 2.5 times faster on Claude Opus 5.5 and Claude Fable 5.2, at a higher price.
Claude Opus 5.6 needs an Anthropic account with standard 30-day data retention. If your organization uses zero data retention,
set the engine to `anthropic:claude-opus-5-5`.

Data lives in `data/` (agents, missions, devices, memory, skill runs, access key). Agent file output goes to `workspace/`;
notes, conversations, skills and their outputs go to `vault/`.

### Skills by hand

A skill is a folder in `vault/skills/` with a `SKILL.md`:

```markdown
---
name: Sponsor replies
description: Draft replies to new sponsorship emails I paste in.
input: Paste the emails
schedule: ""
---

1. For each email, decide: interested, not a fit, or needs more info.
2. Draft a short reply in my voice (see "About me" in vault/AGENTS.md).
3. Return the drafts as a list, one per email.
```

Edit skills in the app (the ⋯ button on a skill), in Obsidian, or with Claude Code. Changes show up at once.

### Your skills from Claude

GodEye uses the skills you already have in Claude. On start, and every 10 minutes while **keep in sync** is on
(Systems → Skills), it looks in the Claude folders on the GodEye computer: `~/.claude/skills`, `~/.claude/plugins`
(Claude Code and the plugins from your Claude account), the Claude desktop app's folder, and the `.claude/skills`
folder of this repository, so a skill committed there arrives with the next GodEye update.
Keep personal skills in a **private** repository instead: clone it as `GodEye/claude-skills` (next to the GodEye
folder, with its skills in `.claude/skills/`) and GodEye finds them too. The installers pull it when they update GodEye. It copies each skill folder,
with its references and scripts, into `vault/skills/` and marks it **✳ Claude**.

- **⤓ From Claude** checks now.
- **Import .zip** adds skills you exported from claude.ai (`.zip` or `.skill`), for when they are not on this computer.
- A skill that changes in Claude is updated in GodEye, unless you edited it in GodEye: then your version stays.
- A skill of your own with the same name is never replaced.
- Add more folders to search with `"skills": { "claudeDirs": ["D:/my-skills"] }`.

### Your agents every morning

**🌅 Every morning** (Systems → Skills) runs the skills you tick each morning, one after another: the first at 07:00,
then every 10 minutes (you choose both). It ticks your own agents from Claude for you. Each run looks at its earlier
reports, moves the work forward and saves a new report. Nobody watches a morning run, so it never sends, posts, applies,
buys or signs anything: those steps are listed under **Needs your OK**. The spoken morning briefing (08:45 by default)
then gives one line for each agent's report.

Skills that need a Claude connector (Gmail, Calendar and so on) can only do what GodEye's own tools can do: the web,
your vault and notifications.

## Full control and the morning briefing

**Full control** (Systems → System, off by default) lets GodEye's agents operate the computer it runs on: run commands
from your home folder without asking, open apps, files and websites, and read or write files anywhere you can.
Commands that could wreck the machine (formatting or wiping drives, deleting a whole drive or home folder, shutting down,
deleting system registry keys) still ask on your devices first. Every command is listed in the panel and saved in
`data/control-log.jsonl`. The **CONTROL** pill at the top shows whether it is on. Turn it off with the same switch.

**Morning briefing** (Systems → Morning briefing, on by default at 08:45) runs the *Morning brief* skill every day and
reads it aloud on the GodEye computer's speakers, in your VoiceStudio or Kokoro voice when that is your voice mode and
otherwise in the system voice. Your phone gets a notification with the summary. You can change the time and the skill,
also have open GodEye screens speak it, test the voice, or click **Brief me now**. The computer must be on and awake at
that time: turn on **Keep host awake**, or set Windows not to sleep. If it was asleep, the briefing runs as soon as GodEye is running again that day.

## Security model

* Every device has its own token, stored only as a hash, and can be revoked from the Devices panel. Pairing codes work once and expire after 10 minutes.
* Cookies are `HttpOnly` and `SameSite=Strict`. Writes also need a custom header, so other websites cannot send commands to GodEye. Login is rate-limited.
* File tools cannot leave the workspace and the vault. The shell tool is off by default, and when on it asks for approval on your devices before every command.
* **Full control** removes both limits for the agents (see above) for anyone signed in to GodEye. Only destructive commands still ask. Turn it on only on your own computer, with only your own devices paired.
* The terminal panel is off by default. When on, it runs commands without asking, for anyone signed in, so pair only your own devices.
* API keys stay on the server. Browsers never see them.

## Honest limits

* GodEye is only as capable as the models you connect. It orchestrates them; it does not make any single model smarter.
* It controls the computer it runs on, through the tools above. On a phone it can notify, ping and take commands. It cannot control other apps on the phone; iOS and Android do not allow that for web apps. There is no Play Store APK: on Android, Chrome's install builds the app for you.
* Push notifications need HTTPS (see above). On iPhone and iPad they work only after GodEye is added to the home screen (iOS 16.4 or later), and iOS shows no Approve/Deny buttons: tapping opens the app.
* Missions spend API credits on every cycle. Set `maxCycles` with your budget in mind. Scheduled skills spend credits every day they run.
* Live voice with OpenAI Realtime is OpenAI's model, not Claude; it hands real work to your GodEye engine through tools. Whisper + Kokoro and VoiceStudio are turn-based. Turn on **Interrupt by talking** in Systems → Voice to cut an answer off by speaking (it ignores quiet sounds, so speak up; on a loud speaker without headphones it may cut itself off). **Answer after a pause of** sets how long a silence ends your turn. Server voices (VoiceStudio, Kokoro) start speaking after the first sentence and make the rest while it plays; live turns ask the model for short spoken answers, and with **Fast routing for spoken questions** on, the Auto router skips its classifier call for them. VoiceStudio's Speed / quality setting (Fast, Balanced, Best) trades speed for sound.
* There is no Obsidian plugin; GodEye and Obsidian share the vault folder instead.
* Claude Code and Codex engines answer as a whole, not token by token, and need their command (`claude`, `codex`) installed and signed in on the GodEye computer.
  **Systems → Neural links** has an **Install** / **Update** button for each: Claude Code uses the official installer from claude.ai (or `claude update`), Codex uses npm.
  The Windows setup offers the same. After a first install, sign in once by running `claude` in a terminal on that computer.
  GodEye also looks in the installers' folders (`~/.local/bin`, `%APPDATA%\npm`), so a tool installed after GodEye started is found without a restart.

## Develop

```bash
npm test     # end-to-end tests against a live server, using the simulator (no keys needed)
```

```
server/
  index.js      HTTP server, auth, routes, live event stream
  providers.js  streaming adapters: Anthropic SDK, OpenAI-compatible, Gemini, Ollama, Claude Code/Codex CLIs, simulator
  local.js      Ollama / LM Studio: running or not, start, start with GodEye, download Ollama models
  agents.js     model-agnostic tool loop, council fusion, default agents
  tools.js      sandboxed tools (files, web, shell with approval, memory, delegation, notify)
  missions.js   persistent mission scheduler with review, retry and repeat
  devices.js    devices, pairing, approvals, broadcast, push fallback
  push.js       Web Push: VAPID signing and aes128gcm encryption
  threads.js    conversations shared by all devices
  skills.js     skill library: SKILL.md files, background runs, daily schedule, "from my day" generator
  vault.js      second brain: Markdown vault layout, conversation export, search
  router.js     auto routing: saved output, small model, big model
  voice.js      live voice: OpenAI Realtime sessions and tools, Whisper/Kokoro speech
  voicestudio.js VoiceStudio MCP client: cloned-voice speech and transcription
  keepawake.js  OS-level sleep prevention
public/         the web app (no build step): HUD, Dashboard and Systems views
deploy/         always-on service files for Linux, macOS and Windows
```
