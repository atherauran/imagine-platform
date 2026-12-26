# Imagine Platform

Imagine Platform is a workspace for FTC team 19682 Imagineers. It brings the team’s work together from building and testing the robot to preparing for competition.

## What’s inside

- **Engineering:** Record robot changes and connect them to tasks and robot setups.
- **Tasks and notes:** Assign work, track progress, and share announcements with the team.
- **Practice:** Log autonomous and TeleOp sessions and see how results change over time.
- **Auto** lets you plan BIOBUZZ routes and save MK4 Java OpModes.
- **Scouting:** Collect match observations and pit profiles, compare potential partners, and explore strategies.
- **Competitions:** Keep a team calendar and look up events, teams, matches, and standings using [FTCScout](https://ftcscout.org/).

The workspace supports English and Simplified Chinese. Team members sign in to a shared workspace, with administrators approving access.

## Auto planner

In desktop Chrome or Edge on localhost or HTTPS, use **Open project** and select the FTC project root or its TeamCode directory. Choose a program from the auto list or create one with **New auto**. Cmd+S or Ctrl+S saves directly. For example, saving `RED_LEFT_4` writes `auto/RED_LEFT_4.java` and `constants/RED_LEFT_4Poses.java` under `TeamCode/src/main/java/org/firstinspires/ftc/teamcode`. Browsers without folder access can download each file from the Java tab.

The sequence editor recalculates new shots from the preceding pose and current Robot settings. Select a command and choose **Section** to start a section there. Rename the heading inline, collapse it, or move its commands together. Removing a heading keeps the commands. Headings are saved as Java comments. The field preview plays at 1.25× speed. Imported routes use MK4 waits and deadlines, including parallel groups. Untimed drives are estimated from distance, heading changes and maximum power. Use Skip during a wait to jump ahead. Verify the estimated 18 by 13.4 inch chassis before relying on collision warnings. Shooting leaves the flywheel spinning until a stop command or the end of the sequence.

Generated programs and MK4 autos open as editable sequences. Imported MK4 shots keep their tuned angles until you choose **Use aim**. Parallel commands move and delete together. Unrecognized commands remain editable as Java. For programs without a recognized sequence, the Waypoints tab maps supported named poses, including those in `AutoConstRed.java`. Moving a shared point creates an override for that occurrence in the selected program’s poses file. Other autos retain their original coordinates. Save source edits to refresh the field. The planner remembers the last project folder and program per account in this browser. It reopens the files from disk on refresh. If the browser needs permission again, choose **Reconnect**.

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
