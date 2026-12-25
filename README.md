# Imagine Platform

Imagine Platform is a workspace for FTC team 19682 Imagineers. It brings the team’s work together from building and testing the robot to preparing for competition.

## What’s inside

- **Engineering:** Record robot changes and connect them to tasks and robot setups.
- **Tasks and notes:** Assign work, track progress, and share announcements with the team.
- **Practice:** Log autonomous and TeleOp sessions and see how results change over time.
- **Scouting:** Collect match observations and pit profiles, compare potential partners, and explore strategies.
- **Competitions:** Keep a team calendar and look up events, teams, matches, and standings using [FTCScout](https://ftcscout.org/).

The workspace supports English and Simplified Chinese. Team members sign in to a shared workspace, with administrators approving access.

## Run locally

Requires Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. `npm run dev` connects to the shared workspace over SSH. Run `npm run dev:demo` for the browser-only demo.

To run your own local database, copy `.env.example` to `.env.local`, run `npm run db:migrate`, and start `npm run api` and `npx vite`.

## Setup and deployment

The React frontend is built for Cloudflare Pages. A Node API and PostgreSQL run on the team server.
