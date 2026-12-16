# COR3 Relay

[Download the latest release](https://github.com/RedeatI/cor3-relay/releases/latest) · [Release notes](https://github.com/RedeatI/cor3-relay/releases) · [简体中文](README.zh-CN.md)

COR3 Relay is a Chrome and Edge extension for [COR3](https://cor3.gg). It can pick up jobs when a market refreshes, send expeditions within your budget, solve puzzles, collect rewards and switch loadouts. Each game account keeps its own settings.

## Install

1. Under **Assets** on the [latest release](https://github.com/RedeatI/cor3-relay/releases/latest), download the ZIP with **Chrome** or **Edge** in its name. Extract it somewhere you plan to keep it.
2. Open `chrome://extensions` or `edge://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted `extension` folder. You should see `manifest.json` directly inside it.
4. Open the game or refresh the game tab if it's already open. Look for **C3** in the bottom left.

**Updating an existing copy?** Finish any active batch or timed puzzle first. Copy the new files into the same `extension` folder, click **Reload** on the extensions page, then refresh the game tab. Keeping the folder in place preserves the connection to your settings. Uninstalling can erase them.

**Planning to change your nickname?** Open the game with your original FREEL identifier in this browser profile first. Relay saves a local record of desktop item IDs. After a rename, it needs five matching items to recognize your profile. If you already changed your name before Relay saved that record, the nickname alone cannot recover the binding.

## Start with C3

Open **C3 → Tasks** and choose **Run one market batch** to try it out. If a batch is already running, select **In progress** in the batch details to see the current job and when it started.

| What you want to do | Where to look |
| --- | --- |
| Check market levels, XP and reset times | C3 → Tasks |
| Find jobs that need a closer look | C3 → Tasks → Batch results → Needs attention |
| Set goals, spending limits and repair thresholds | C3 → Operations → Mercenary expeditions or Drone expeditions |
| Compare equipment and save or switch presets | C3 → Operations → Loadout |
| See what's holding up a job | C3 → Status → Connection and queue, then Recent events |
| Search your stash, browse markets or check expedition timers | Click Relay in the browser toolbar. Open the side panel to keep it in view. |

The three puzzle solvers, Daily Ops, market refresh and automatic market jobs start enabled. Once you turn a feature off, it stays off.

## Choose an expedition goal

Try **Renown sprint** for frequent mercenary runs. Set a balance floor for credits you want to keep, then decide how much to spend per trip. To favor higher quotes within that budget, choose **Highest price by market (non-elite)**.

Drones have their own switch. Try **Endurance cycling** to conserve battery, then set your repair and reward preferences. After saving, check the game's active expeditions to see who has left.

## Common questions

**Why are there jobs in the market but nothing running?**

An available job is an offer. Once work starts, it appears under **In progress**. A timed puzzle or another action can hold the queue. Open **C3 → Status** to see what's running.

**Should I start again if a result is unconfirmed?**

Check **Recent events** and the job in the game first. Starting again while a reply is pending can repeat an action. C3 groups consecutive identical events. Hover over the count to see the timestamps.

**How do I change the language?**

Use the game's language menu in the top left. Relay follows English, Simplified Chinese, Russian, German, Japanese, French and Spanish. The popup and side panel use the active game tab or the only game tab in that window. They show English until they can read the game language.

## About the project

Relay is an independent fork of [SaltApocalypse/cor3-helper](https://github.com/SaltApocalypse/cor3-helper), originally created by [Femtoce11](https://github.com/Femtoce11/cor3-helper). Thanks to the contributors to both projects.

[Build from source](relay/README.md) · [Contribute](CONTRIBUTING.md) · [Upstream changes](relay/UPSTREAM-REVIEW.md) · [Test results](relay/VALIDATION.md) · [MIT license](LICENSE)
