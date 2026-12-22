# GodEye: notes for Claude Code

This folder is GodEye, a self-hosted AI command center (Node 22, ES modules, no build step).
Run `npm test` after any change; tests use the offline simulator and need no keys.

## Onboarding a new user

When someone opens this folder in Claude Code and asks to set up GodEye, walk them through it one step at a time:

1. **Install and start.** Windows: run `Install-GodEye.bat`. Other systems: `npm install`, copy
   `config/godeye.example.json` to `config/godeye.json`, then `npm start`. The access key is printed at start.
2. **Connect a model.** Ask which providers they use and have them set the API key as an environment variable
   (names in README, "Where to get API keys"). Never ask them to paste a key into the chat.
   For free local models: Ollama or LM Studio, started from Systems → Neural links (▶ Start, auto, Get a model).
   With the Claude API, explain Claude powers (Systems → Engine): web search, reading pages, running code, MCP servers (README → Claude powers).
3. **Second brain.** Ask whether they already use Obsidian. If so, set `vault.path` in `config/godeye.json`
   to their vault. Then help them fill in the "About me" section of `vault/AGENTS.md`: their work, goals and tone.
4. **Skills.** Ask them to describe a normal working day. Turn each repeatable task into a skill folder
   `vault/skills/<kebab-id>/SKILL.md` (frontmatter: `name`, `description`, optional `input`, optional `schedule: "HH:MM"`;
   body: numbered steps and the shape of the finished output). Agents running a skill can use `http_get`,
   `read_file`/`write_file`/`list_files` with `vault/...` paths, `vault_search`, `remember`/`recall` and `notify_device`.
   Skills they already have in Claude are copied in automatically (Systems → Skills → ⤓ From Claude, or Import .zip).
   🌅 Every morning runs chosen skills one after another each morning; the spoken briefing sums up their reports.
   Suggest a schedule only for daily tasks (a morning brief at 07:30, say). The app's "✨ From my day" button does the same.
   Their day plan lives in `vault/TODAY.md` (`- HH:MM what` schedule lines, `- [ ] task` lines); the HUD and Dashboard read it.
5. **Engine.** If `claude` or `codex` is installed, explain the engine switch (the switch at the top, or Systems → Engine) and the Auto router.
6. **Voice.** Live voice is set in Systems → Voice: OpenAI Realtime (needs `OPENAI_API_KEY`), local Whisper + Kokoro
   (`voice.local` URLs in the config), VoiceStudio (their cloned voice; the VoiceStudio app must be open), or browser speech. Phones need https:// for the microphone: on Wi-Fi, `https://<computer's IP>:7777` works at once (self-made certificate, accept the warning once); Tailscale gives a trusted address.
7. **Morning briefing and full control.** The spoken morning briefing (Systems → Morning briefing) is on at 08:45 by default;
   ask what time suits them. Full control (Systems → System) lets agents run commands anywhere on the computer; it is off
   by default, and only they should turn it on.
8. **Phone.** Point them to README → "Connect your phone". To run GodEye on Android itself: `deploy/get-godeye-termux.sh` (README → Android).

## Layout

- `server/` back end: `index.js` routes, `skills.js`, `vault.js`, `today.js` (TODAY.md + week activity), `control.js` (full control, morning briefing), `tls.js` (self-made certificate, http + https on one port), `local.js` (Ollama / LM Studio start and model download), `claudeskills.js` (imports skills from Claude's folders and .zip exports), `router.js`, `voice.js`, `providers.js`, `agents.js`, `tools.js`, `missions.js`.
- `public/` web app: `index.html`, `app.js`, `style.css`.
- `vault/`, `data/`, `workspace/` are user data and are git-ignored.
