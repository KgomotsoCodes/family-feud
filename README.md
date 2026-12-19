# Family Feud — Online Game

Live game board for family game nights. One screen shows the answers board,
you control the game from your phone or another browser tab.

- **Display** (audience / projector): `/`
- **Controller** (host only, PIN-protected): `/control`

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
- **Question edits are temporary**: rounds edited in the controller save to
  `questions.json` on the server's disk, but Render's free disk resets on
  every restart/redeploy. To make questions permanent, edit
  `questions.json` in the repo and push.
- **Display stays public**: anyone with the URL can *watch*. Only the PIN
  holders can *control*.

## Game flow

1. **Face-off**: pick which team's guess you're revealing, tap the answer.
   Highest answer wins the face-off; #1 answer is an instant win.
2. **Play / Pass**: winner's team plays, or passes to the other team.
3. **In play**: reveal each answer the team gets right — points fill the bank.
   3 strikes hands the round to the other team for a **steal**.
4. Reveal remaining answers for the audience, then move to the next round.
