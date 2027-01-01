# 英文指南 · Slay the Princess

[Open the English guide](https://lidaixingchen.github.io/SlayThePrincessGuide/#lang=en) · [简体中文](../README.md) · [Credits](../NOTICE.md)

Find the choice that leads to a chapter, see which memory you missed, or plan the five vessels for your next run. This is an unofficial companion for *Slay the Princess — The Pristine Cut*.

**Choose how much to reveal when you start.** First playthrough begins with a single step in Chapter I. Find missing memories starts with your uncollected entries and lets you reveal art and answers separately. Complete guide shows the full story. The downloadable chart always includes every chapter.

Select the reading mode and chapter limit in the top bar to adjust either setting or return to **Welcome**. Under **Reading settings**, you can change text size, motion and typefaces.

![The interactive map in English](./map-en.webp)

## 使用方法 · Using the guide

- **Route map** — Select a chapter to highlight its path. Drag to pan, use the wheel or pinch to zoom, and select a label to inspect it. The guide keeps separate entrances when two chapters lead to the same Princess.
- **Language** — Switch between English and Chinese in the top right of the welcome screen or main window. Your choice applies to both screens, the in-game choices and the companion window.
- **Walkthrough** — Start on the path in the woods, find a chapter, or choose a memory or achievement. If you’re tracking a goal on the map, select its name under **View tracked goal** to read the steps. When you’re already following a route, the Walkthrough tab returns you to your current choice. Use **Walkthrough start** in the sidebar to browse.
- **This chapter** opens at the first choice in the chapter. For the Wraith, choose **How to get here** and select the Nightmare or the Spectre to read the earlier choices one at a time. You can switch back to the chapter and keep your place.
- **Follow from this step** — After choosing in the game, select the matching line in the guide. Taking the blade keeps you at the table until you go downstairs. In Complete guide, hover over a choice or focus it with the keyboard to preview memories and achievements. On a wide screen, save advice appears below collectibles. On a phone or in the companion window, it appears above the choices. Use **Show this step on the map** to see the location and **Undo last action** to correct a mistake.
- **Preview and share** — Preview a step, open the step list or check the map without losing your place. Choose **Continue from here** to start at the current step. Earlier choices stay unconfirmed. Use **Choose a saved path** to switch between records for a route. Share a whole route or a single step, including steps in earlier chapters. When you open a route link, choose **Follow this route** to resume your own progress or **Read only** to keep your current goal. A link to one step opens a preview. **View only this content** keeps your spoiler limit in place.
- **Game companion** — Choose **Open a small window** to pin your current route. Progress syncs between the two views. You can browse other chapters in the main window and close the companion without changing the page. Use **Follow in companion** to switch the pinned goal.
- **Memories and achievements** — Press `/` and try `Nightmare 2-3`. Rows and columns start at 1, following the in-game gallery. Open a memory or achievement to see its requirements, route and share link. Choose **Follow guide** to begin. For Game Night, confirm the win with the Opportunist first. Continue to the end of the scene for the memory.
- **Achievement icons** — With illustrations on, visible uncollected achievements share a crown. Marking or importing an achievement reveals its own icon in both editions. Clearing the mark or resetting achievements restores the crown. The website caches icons as you view them. When offline, a star stands in for any collected icon you haven't loaded yet.
- **Finale memories** — When you deliver the Eye of the Needle, check memories 4-3 and 4-4 and the associated achievement. Memory 4-5 unlocks when you see her in the finale. If she was your second vessel, she appears in the fourth round after all five deliveries. Mark that memory separately.
- **Run planner** — Record the order of your vessels, check locked paths and plan the remaining forms. Use **Itinerary → Memories & awards** to group missing items. Mutually exclusive choices may require separate saves.
- **Local progress** — Your collections, run and walkthrough records live in this browser. In **Progress & saves**, choose `persistent` for collection progress, a `.save` file for one run or a JSON backup from this guide. Review the changes before applying them. Export a backup before changing devices or browsers.
- **Restore a backup** — The guide accepts `slay-the-princess/progress-v2` JSON. It restores collections by default. Select the run and walkthroughs separately to restore those too. If you have a different backup format, import the game files and resume at your current menu. Earlier actions stay unconfirmed.
- **Reset collection progress** — Open **Progress & saves → Restore and manage records**. Select memories, achievements or vessel forms, review the counts and confirm. Your run, walkthroughs and game files stay intact. Undo is available until you change a reset category, reset again, reload or close the page.

## 高清插图 · Local HD artwork

The site displays compressed WebP previews. If you have the game installed, open **Art → Open archive** and select `Slay the Princess/game/archive.rpa`. In Steam, right-click the game and select **Manage → Browse local files**. You can also select a folder of extracted pictures.

The browser reads the index and uses local file slices as pictures are needed. It never sends your game archive or saves to the site. Close the tab, reload, or choose **Use default artwork** to release the selection.

## 字体和离线阅读

The guide uses subsets of Amatic SC, East Sea Dokdo, Noto Serif SC, Noto Sans SC and DejaVu Sans. IM Fell English is the default for English menus. For the original menu typefaces, open **Art → Original typefaces** and choose `game/gui/fonts/KelmscottRomanNF.ttf` or `game/gui/fonts/tl/chinese/KaiTi.ttf`. Local fonts remain in memory until you close or reload the tab.

Select the reading mode in the top bar, then open **Art, type & offline access** to check the offline status and installation options. Once ready, the map and walkthroughs are available offline. Use **Download entire gallery** to save every preview before going offline.

For a portable copy, download the **SlayThePrincessGuide-v…zip** asset from [the latest release](https://github.com/lidaixingchen/SlayThePrincessGuide/releases/latest), extract the entire folder and open `index.html`. Progress is stored separately for the website and the downloaded copy.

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
