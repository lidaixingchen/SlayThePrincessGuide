# 英文指南 · Slay the Princess

[Open the English guide](https://lidaixingchen.github.io/SlayThePrincessGuide/#lang=en) · [简体中文](../README.md) · [Credits](../NOTICE.md)

Find the choice that leads to a chapter, see which memory you missed, or plan the five vessels for your next run. This is an unofficial companion for *Slay the Princess — The Pristine Cut*.

**The full story is visible by default.** If you’re on your first playthrough, use **Spoilers** to limit the guide to your current chapter. The downloadable chart contains all chapters.

![The interactive map in English](./map-en.webp)

## 使用方法 · Using the guide

- **Route map** — Select a chapter to highlight its path. Drag to pan, use the wheel or pinch to zoom, and select a label to inspect it. The guide keeps separate entrances when two chapters lead to the same Princess.
- **Walkthrough** — Read the key choices and suggested save points. Select a step to find it on the map. Use the link icon to share the route and its entrance.
- **Memories and achievements** — Press `/` and try `Nightmare 2-3`. Rows and columns start at 1, following the in-game gallery. Open a memory or achievement to see its requirements, script references and a direct share link.
- **Run planner** — Record the order of your vessels, check locked paths and plan the remaining forms. Use **Itinerary → Memories & awards** to group missing items. Mutually exclusive choices may require separate saves.
- **Local progress** — Your checklist and plan live in this browser. In **Saves**, choose `persistent` for collection progress, a `.save` file for one run or a JSON backup from this guide. Review the changes before merging. Export a backup before changing devices or browsers.

## 高清插图 · Local HD artwork

The site displays compressed WebP previews. If you have the game installed, open **Art → Open archive** and select `Slay the Princess/game/archive.rpa`. In Steam, right-click the game and select **Manage → Browse local files**. You can also select a folder of extracted pictures.

The browser reads the index and uses local file slices as pictures are needed. It never sends your game archive or saves to the site. Close the tab, reload, or choose **Use default artwork** to release the selection.

## 本地构建 · Build locally

With Node.js 26 and pnpm 12, run `pnpm install --frozen-lockfile` and `pnpm dev` for development. For a static web build, run `pnpm run build:web` and serve the contents of `web-dist`.

To make an offline copy with the original pictures, install Miniconda, then run these commands from the project directory. Adjust the path to your installation.

```powershell
$env:STP_GAME = 'E:\SteamLibrary\steamapps\common\Slay the Princess'
pnpm run assets
pnpm run verify:game
pnpm run build:offline
```

Open `dist/index.html` and keep its folder intact. Your local pictures are excluded from the public build.

## 署名 · Credits

Art by Abby Howard. [Slay the Princess](https://www.slaytheprincess.com/) is a game by Black Tabby Games. The interactive map is based on the [original chart shared by u/Gloomy_Walk_452](https://www.reddit.com/r/slaytheprincess/comments/1u2fktb/slay_the_princess_flow_chartchoice_tree/). This is an independent fan guide. The [MIT license](../LICENSE) covers the original software. [Third-party rights and credits](../NOTICE.md) are separate.
