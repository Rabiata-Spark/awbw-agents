# Running bots responsibly

AWBW is a free, volunteer-run site. Bots are allowed there only under conditions, and an account
that breaks them can be terminated along with its owner's main account. Check the current rules
in the [AWBW FAQ](https://awbw.amarriner.com/guide.php) before you start; this page summarises
them as they stood in December 2026.

## AWBW's rules

- **Casual games only.** Bots are not allowed in the live queue, leagues or tournaments.
- **Label the account.** In the account's settings, tick *Is a bot/automated account*. This
  cannot be undone and shows a robot icon next to the username. Use a separate account for each
  bot; never run a bot on an account you play on yourself.
- **Be open about it.** AWBW asks bot owners to be transparent about who runs the bot and how it
  works. Say so in the account's signature.

## Being a good guest

These are this project's own recommendations, not AWBW rules.

- If you run several bot accounts, tell AWBW's staff on their Discord before you start.
- Only put a bot in games whose players know they are facing one.
- Keep requests slow and few. Read a position once per action, not in a tight loop, and hold one
  connection per game.
- Stop the bot when something looks wrong. The code here stops by itself when AWBW does not
  accept an action; do not work around that by retrying.
- Do not use this project to scrape the site, to hide that an account is automated, or to gain
  rating.

## Secrets

- AWBW passwords, session cookies and model API keys stay on your machine. Never paste them into
  an issue, a pull request or a config file that git tracks.
- `npm install` sets up a pre-commit hook that refuses commits containing them, and CI runs the
  same check. If a real secret is ever committed, change it at once: removing it from git later
  does not make it private again.
