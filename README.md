# 《再见公主》双语手绘攻略

[打开中文攻略](https://lidaixingchen.github.io/SlayThePrincessGuide/#lang=zh) · [Open in English](https://lidaixingchen.github.io/SlayThePrincessGuide/#lang=en) · [English guide](docs/English.md) · [构建与数据](docs/开发与数据.md) · [授权与署名](NOTICE.md)

给《Slay the Princess — The Pristine Cut》玩家的交互式攻略。可以沿地图找分支，也可以从缺少的记忆或成就反查操作步骤和存档点。收录 25 组 439 格记忆、131 项 Steam 成就和 31 个容器交付值。

**默认显示完整剧情。** 初次游玩请先从「剧透范围」选择当前章节。可编辑图稿包含所有章节。

[![手绘地图与章节导航](docs/map.webp)](https://lidaixingchen.github.io/SlayThePrincessGuide/)

## 从一张缺图找到路线

1. 按 `/` 或 `Ctrl + K` 输入 `梦魇 2-3` 或 `Nightmare 2-3`。第一个数字是行，第二个是列，均从 1 开始。
2. 打开结果查阅游戏原文、译文、解锁方法和脚本出处。点「分步攻略」看前置选择，点「地图定位」回到对应分支。
3. 选定不同入口，查看对应的步骤和建议存档点。点链接图标，可分享某条路线、记忆或成就。
4. 解锁后勾选「已收集」，或在「本地存档」合并游戏记录。「周目规划 → 多周目安排」可以按交付形态排程，也能按尚未收集的记忆与成就反查。互斥选择需要另留分支档。

**快捷键**　方向键平移地图，`+` / `-` 缩放，`0` 看全图，`Home` 回起点。`Alt + ←` / `Alt + →` 切换访问位置，`Esc` 关闭浮层。

## 在网页中使用本机高清图

网页默认使用压缩预览。已安装游戏的玩家可直接读取本机插图。

1. 在 Steam 库右键游戏，选择「管理 → 浏览本地文件」。
2. 在攻略侧栏点「原画 → 选择资源包」，选中游戏目录下的 `game/archive.rpa`。也可选择提取后的图片目录。
3. 核对匹配数量。已匹配的图片会在页面中显示高清版，其他图片继续显示网页预览。

浏览器只在当前标签页读取所选文件。重新载入页面或点击「切回默认配图」即可释放本地文件。游戏包与存档不会上传到服务器。

## 导入和备份进度

常见存档目录为安装目录下的 `game\saves` 或 `%APPDATA%\RenPy\SlaythePrincess-1651597024`。选择文件后先核对预览，再决定是否应用。

| 文件 | 用途 |
| --- | --- |
| `persistent` | 合并记忆与成就，共用成就的形态需要手动确认 |
| `*.save` | 载入单个周目的交付、入口、镜前回应和可识别的当前章节 |
| 本攻略导出的 JSON | 合并收集清单，按需替换当前周目 |

勾选和周目保存在当前浏览器。更换浏览器、设备或站点地址前，请从「本地存档」导出攻略备份。分享链接只携带语言与阅读位置。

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
