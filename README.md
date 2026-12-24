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

Open the URL printed by Vite. Without Supabase configuration, the app runs as a local demo with sample data saved in your browser.

## Setup and deployment

The app uses React, TypeScript, Supabase, and Cloudflare Pages. See the [setup guide](docs/operations.md) to connect Supabase, deploy the app, or import scouting data.
