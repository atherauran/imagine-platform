# Imagine Platform

Imagine Platform is a workspace for FTC team 19682 Imagineers. It brings the team’s work together from building and testing the robot to preparing for competition.

## What’s inside

- **Engineering:** Record robot changes and connect them to tasks and robot setups.
- **Tasks and notes:** Assign work, track progress, and share announcements with the team.
- **Practice:** Log autonomous and TeleOp sessions and see how results change over time.
- **Auto:** Plan and preview BIOBUZZ routes, edit MK4 autos, and export Java files.
- **Scouting:** Collect match observations and pit profiles, compare potential partners, and explore strategies.
- **Competitions:** Keep a team calendar and look up events, teams, matches, and standings using [FTCScout](https://ftcscout.org/).

The workspace supports English and Simplified Chinese. Team members sign in to a shared workspace, with administrators approving access.

## Auto planner

In desktop Chrome or Edge, select **Open project** and choose your FTC project folder. Open an existing auto or create a new one, then use Cmd+S / Ctrl+S to save changes directly to TeamCode. In other browsers, download the files from the Java tab.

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
