# 《再见公主》双语手绘攻略

[打开中文攻略](https://lidaixingchen.github.io/SlayThePrincessGuide/#lang=zh) · [Open in English](https://lidaixingchen.github.io/SlayThePrincessGuide/#lang=en) · [English guide](docs/English.md) · [构建与数据](docs/开发与数据.md) · [授权与署名](NOTICE.md)

给《Slay the Princess — The Pristine Cut》玩家的交互式攻略。可以沿地图找分支，也可以从缺少的记忆或成就反查操作步骤和存档点。收录 25 组 439 格记忆、131 项 Steam 成就和 31 个容器交付值。

**第一次打开时选择想知道多少。** 「初次游玩」从第一章的第一步开始。「补全收集」直接列出所有章节的未收集项，插图和解法可以分别揭示。「完整攻略」会显示全部剧情。可编辑的地图文件始终包含全部章节。

[![中英文阅读入口](docs/opening.webp)](https://lidaixingchen.github.io/SlayThePrincessGuide/)

## 边玩边查

- 在「分步攻略」里先看存档提醒，再按「在游戏中选择」下的原文操作。数字表示依次选择，分支按标题对照。可单独切换选项语言，遇到持刀和空手两条走法时可按手里的刀筛选。
- 在游戏里做完后，点攻略里的「完成本步并继续」。例如第一章走向小屋后，点「我已走向小屋，继续」。点错可以撤销。完成步骤后，记忆与成就由你另行确认。
- 用「预览下一步」、步骤目录或地图图钉查阅后文。点「回到跟随位置」接着读，点「从这里继续」才会换到预览的位置。普通路线、不同入口与追踪目标各自记录进度。
- 选择「游戏伴随模式 → 在小窗口打开」，把步骤放在游戏旁边。小窗固定当前目标，与主窗口同步进度。主窗口可以查阅别的路线，关闭小窗会保留主窗口的页面。
- 在「剧透范围」指定章节上限，进入「阅读设置」切换字号、清晰字体、章节装饰或减少动效。收到超过当前范围的分享链接时，可选「仅查看本次内容」，全站范围保持原样。

[![手绘地图与章节导航](docs/map.webp)](https://lidaixingchen.github.io/SlayThePrincessGuide/)

## 从一张缺图找到路线

1. 按 `/` 或 `Ctrl + K` 输入 `梦魇 2-3` 或 `Nightmare 2-3`。第一个数字是行，第二个是列，均从 1 开始。
2. 打开结果查阅游戏原文、译文、解锁方法和脚本出处。点「分步攻略」看前置选择，点「地图定位」回到对应分支。
3. 选定入口，查看对应的步骤和建议存档点。展开步骤下的「分享」，可以发送整条路线或精确到当前步的链接，包括前置章节。对方会先看到步骤预览。
4. 解锁后勾选「已收集」，或在「本地存档」合并游戏记录。「周目规划 → 多周目安排」可以按交付形态排程，也能按尚未收集的记忆与成就反查。互斥选择需要另留分支档。

**快捷键**　方向键平移地图，`+` / `-` 缩放，`0` 看全图，`Home` 回起点。`Alt + ←` / `Alt + →` 切换访问位置，`Esc` 关闭浮层。

## 在网页中使用本机高清图

网页默认使用压缩预览。已安装游戏的玩家可直接读取本机插图。

1. 在 Steam 库右键游戏，选择「管理 → 浏览本地文件」。
2. 在攻略侧栏点「原画 → 选择资源包」，选中游戏目录下的 `game/archive.rpa`。也可选择提取后的图片目录。
3. 核对匹配数量。已匹配的图片会在页面中显示高清版，其他图片继续显示网页预览。

浏览器只在当前标签页读取所选文件。重新载入页面或点击「切回默认配图」即可释放本地文件。游戏包与存档不会上传到服务器。

## 原版字体和离线阅读

**字体**　网页内置游戏使用的 Noto Serif SC、Noto Sans SC、Amatic SC、East Sea Dokdo 和 DejaVu Sans 的网页子集，英文菜单默认使用 IM Fell English。需要原版菜单字形时，在「原画 → 原版字体」分别选择游戏目录下的 `game/gui/fonts/KelmscottRomanNF.ttf` 和 `game/gui/fonts/tl/chinese/KaiTi.ttf`。字体只在本次打开期间使用。

**在线安装**　从「剧透范围 → 插图、字体与离线阅读」查看离线状态。在支持安装的浏览器中，可以将攻略添加到桌面。攻略就绪后，路线、选项和地图可断网使用。图集按浏览情况保存，也可以点「下载整个图集」。离线前请确认下载完成。

**下载使用**　从 [GitHub Releases](https://github.com/lidaixingchen/SlayThePrincessGuide/releases/latest) 下载文件名以 `SlayThePrincessGuide-v` 开头的 ZIP，完整解压后双击 `index.html`。压缩版包含全部网页预览、双语地图和字体子集。

## 导入和备份进度

常见存档目录为安装目录下的 `game\saves` 或 `%APPDATA%\RenPy\SlaythePrincess-1651597024`。选择文件后先核对预览，再决定是否应用。

| 文件 | 用途 |
| --- | --- |
| `persistent` | 合并记忆与成就，共用成就的形态需要手动确认 |
| `*.save` | 载入单个周目的交付、入口、镜前回应和可识别的当前章节 |
| 本攻略导出的 JSON | 合并收集清单和分步记录，保留已有路线的阅读位置，按需载入周目 |

收集、周目和各条路线的勾选保存在当前浏览器。更换浏览器、设备或站点地址前，请从「本地存档」导出攻略备份。分享链接只携带语言与阅读位置。

## 开发与离线阅读

项目使用 Vue 3、TypeScript 严格模式、Vite、Node.js 26 和 pnpm 12。

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm run build:web` 生成网页到 `web-dist`。本机通过 `pnpm run assets` 读取游戏配图后，执行 `pnpm run build:offline` 即可双击 `dist/index.html` 离线阅读。详见[构建与数据](docs/开发与数据.md)。

## 作品来源

游戏由 [Black Tabby Games](https://blacktabbygames.com/press-stp) 制作，美术由 Abby Howard 创作。手绘地图基于 [u/Gloomy_Walk_452 发布的流程图](https://www.reddit.com/r/slaytheprincess/comments/1u2fktb/slay_the_princess_flow_chartchoice_tree/)，可[查看原图](https://link.excalidraw.com/readonly/eZqhS10VdYvin4HljFUf)。

本项目是独立的非官方玩家攻略。[MIT 许可证](LICENSE)适用于原创程序代码。游戏素材、图稿、字体和文本遵循[各自的权利声明](NOTICE.md)。
