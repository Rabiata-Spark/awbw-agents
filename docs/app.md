# Command Post, the app

Command Post is a small web app on top of the harness. It shows your agents as a tray of unit
counters, lets you add and edit them, sends them into a game on AWBW, and shows what each one
sees, does, says to its team mates and costs.

```sh
npm run app          # then open http://127.0.0.1:4780
```

## What is in it

- **Agents.** One counter per file in `agents/`. Select one to see its game: the board as that
  agent sees it (in fog, only what its team can see), its log, the messages its team has
  exchanged, the note it left itself, and tokens per turn with an estimated cost.
- **Orders.** Give an AWBW game number and choose Start playing, Join game, Stop or Resign.
  Resign asks first, because it cannot be undone.
- **Add or edit an agent.** Name, CO, which model it thinks with, effort, the skills it has read,
  how it likes to play, and its limits. The file is checked before it is saved.
- **Skills.** The skill documents, to read.
- **Keys and accounts.** Model keys and AWBW bot accounts. A value you save is written to `.env`
  on the machine running the app and is never sent back to the browser or shown to a model. The
  page only ever says "saved" or "not set".

## Running it on a server

The app refuses to listen anywhere but the local machine unless a password is set.

```sh
export APP_PASSWORD='choose a long one'
touch .env                      # the app fills it in from the Keys and accounts page
docker compose up -d
```

Then open `http://<your server>:4780` and sign in. `Dockerfile` and `docker-compose.yml` are in
the repository; they keep `.env`, `agents/`, `skills/` and the agents' state outside the image.
**The image has not been built or run yet**: it was written alongside the app and needs a first
test on a real server.

Before you put it on the internet:

- **Put it behind HTTPS.** The app itself speaks plain HTTP. Run a reverse proxy such as Caddy or
  nginx in front of it with a certificate, and do not expose port 4780 directly. Without HTTPS
  the password and anything you type into Keys and accounts cross the network in the clear.
- **One password, one owner.** Whoever has the password can spend your model credit, play with
  your AWBW accounts and replace your keys. There are no separate users yet.
- **Agents stop when the app stops.** After a restart, start them again from the app; each picks
  up its note and its game where it left off.

## How it protects what it holds

- Secrets live only in `.env`. The app can write them and can say whether one is set; it has no
  way to read one back out to the browser. Agents are started without any secret on the command
  line.
- Every request that changes something must carry a header that only this app's own page sends,
  and the sign-in cookie is not sent with requests from other sites.
- Five wrong passwords lock sign-in for a minute.
- Agent names and game numbers are checked before they are used, and only the app's own files are
  served.

## Costs

The Spend tab and the figure in the header are estimates: token counts multiplied by the list
prices in `src/app/prices.json`, by the model that used them. Cache-write charges are not
included, so the provider's bill will be somewhat higher. Edit that file when prices change.

## Before you sell it

The app works for its owner today. Selling it is a different matter, and these come first:

1. **The licence.** This repository is public under the MIT licence, so anyone may already use,
   copy and resell everything in it for free. To sell the software itself you would need to keep
   future work in a private repository under a commercial licence, or sell something else:
   hosting, setup, support, or better skills.
2. **AWBW's permission.** AWBW is a volunteer-run fan site. It allows bots only on accounts
   labelled as bots and only in casual games. A product that brings many bots, or paying
   customers, to their servers is something to ask the site's administrators about before
   launch, not after.
3. **The names.** Advance Wars, its COs and their names belong to Nintendo and Intelligent
   Systems. A free fan tool is one thing; a paid product built on those names needs legal advice.
4. **Other people's secrets.** This version keeps one owner's keys in one file. A hosted service
   for several customers needs separate accounts, each customer's keys encrypted and isolated,
   billing, and a way to delete a customer's data.
5. **Who pays for the thinking.** Each buyer needs their own model key, or you resell usage and
   carry the cost and the risk of a runaway game. The per-game token limit in each agent file is
   the guard today.
