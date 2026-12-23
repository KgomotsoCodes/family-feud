# Family Feud — Online Game

Live game board for family game nights. One screen shows the answers board,
you control the game from your phone or another browser tab.

- **Display** (audience / projector): `/` — shows a game chooser if several games are live
- **Controller** (host only, PIN-protected): `/control`

## Multiple games at once

The server can run several games simultaneously (e.g. *CousinsMas 2026*,
*Game Night 10*, *Book Club Trivia*). Each game gets its own board, its own
controller and its own live sync:

1. Controller → **Library** tab: build your **question bank** (questions + answers).
2. Controller → **Library** tab: group questions into a **set** (e.g. any 5 of 30).
3. Controller → **Games** tab: create a **game** from a set and hit *Control*.
4. Open `/` on the display and tap the game to show. Add `?game=<id>` to the
   URL to link a screen straight to one game.

Everything (questions, sets, live game state) is stored in `data.json`.

## Access levels and links

| Link | Who | Access |
|---|---|---|
| `/` | anyone | Display — chooser of **all** live games |
| `/?game=<id>` | anyone | Display — opens **directly into one game** |
| `/control` | master (`HOST_PIN`) | Everything: library, sets, games, all controllers |
| `/control?game=<id>` | that game's PIN | Controller **locked to that one game** |

**Master (you):** log in at `/control` with `HOST_PIN`. In the **Games** tab each
game has a *Save PIN* box — give each game its own PIN, and use **Display link**
/ **Host link** to copy the two shareable links for that game.

Every game also has a **default PIN** that is re-created on every fresh deploy,
so it works out of the box. You can change any PIN live from the Games tab
(changes last until the next redeploy, then the default applies again).

| Game (set) | Default PIN |
|---|---|
| CousinsXmas 2026 | `1234` |
| Patzers Night | `2345` |
| Friends 2022 | `3456` |
| mdc22 | `4567` |

> The defaults live in `server.js` (`DEFAULT_SETS`) and are visible to anyone
> who can read the repo — fine for a family game night, but change `HOST_PIN`
> (Render env var) to keep *master* access private.

**Limited host:** opens the host link (`/control?game=<id>`), enters that game's
PIN once, and gets a controller with only that game's board — no game switcher,
no Library or Games tabs, and the server rejects any action for any other game.
Watching the display is always public; only controlling needs a PIN.

## Run locally

```
npm start
```

Then open http://localhost:3000 (display) and http://localhost:3000/control (controller).

Optional local PIN protection:

```
# PowerShell
$env:HOST_PIN="1234"; npm start
```

## Deploy to Render (free)

Render runs the Node server in the cloud and gives you a public URL, so
anyone can open the display from anywhere — no need to keep your PC on.

### 1. Put the code on GitHub

```
git init
git add .
git commit -m "Family Feud online game"
```

Then create an empty repository on github.com (name it e.g. `family-feud`),
and push:

```
git remote add origin https://github.com/YOUR-USERNAME/family-feud.git
git push -u origin main
```

(If your branch is called `master`, use `git push -u origin master`.)

### 2. Create the Render service

1. Go to https://dashboard.render.com and sign up (can use your GitHub account).
2. Click **New +** → **Blueprint** (it reads `render.yaml` from the repo).
3. Select your `family-feud` GitHub repository → **Connect**.
4. Render shows the service settings. When asked for the `HOST_PIN` value,
   type a secret PIN of your choice (numbers are easiest to type on a phone).
5. Click **Apply** / **Create Service**.

Render builds and starts the server. After a minute you get a URL like
`https://family-feud-xxxx.onrender.com`.

### 3. Play

- Open `https://family-feud-xxxx.onrender.com/` on the TV/laptop/projector.
- Open `https://family-feud-xxxx.onrender.com/control` on your phone, and
  log in with your PIN.

### 4. Change the PIN later

Render dashboard → your service → **Environment** → edit `HOST_PIN` → Save.
The service redeploys automatically.

## Free-tier notes

- **Sleep**: after 15 minutes with nobody connected, the service sleeps.
  The next visit takes ~30–60 seconds to wake up. The display reconnects
  automatically — just refresh if it looks stuck.
- **Edits are temporary**: questions, sets and game state save to `data.json`
  on the server's disk, but Render's free disk resets on every
  restart/redeploy. To keep content permanent, edit `data.json` (or seed
  `questions.json`, which is imported on first run) in the repo and push.
- **Display stays public**: anyone with the URL can *watch*. Only the PIN
  holders can *control*.

## Game flow

1. **Face-off**: pick which team's guess you're revealing, tap the answer.
   Highest answer wins the face-off; #1 answer is an instant win.
2. **Play / Pass**: winner's team plays, or passes to the other team.
3. **In play**: reveal each answer the team gets right — points fill the bank.
   3 strikes hands the round to the other team for a **steal**.
4. Reveal remaining answers for the audience, then move to the next round.
