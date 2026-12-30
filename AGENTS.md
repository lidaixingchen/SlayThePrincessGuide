# Repository Guidelines

## 项目结构

- `src/App.vue` 组织页面，组件和样式分别放在 `src/components/` 和 `src/styles/`。
- `src/domain/` 处理路线、收集和存档。`src/data/` 存放攻略数据，`src/i18n/` 词条按简体中文、英文排序。
- 地图源图为 `public/guide.excalidraw`，`tools/drawing.mjs` 生成英文版。更新 `web-art/` 预览图时同步修改 `src/data/site.json` 的 `previewEdition`。

## 本地开发与构建

在仓库根目录使用 Node.js 26 和 `package.json` 指定的 pnpm 版本。

- `pnpm install --frozen-lockfile` 按锁文件安装依赖。
- `pnpm dev` 生成地图并启动 Vite。
- `pnpm run build:web` 检查类型并构建网页版到 `web-dist/`。
- 提取原图后，运行 `pnpm run build` 或 `pnpm run build:offline` 生成完整版 `dist/index.html`。

## 游戏资源与数据核对

- 环境变量 `STP_GAME` 指向游戏安装根目录。资源包和字体的相对路径分别为 `game/archive.rpa` 和 `game/gui/fonts/`。
- 安装 Miniconda 后，用 `pnpm run assets` 提取原图，用 `pnpm run verify:game` 核对数据。详见[构建与数据](docs/开发与数据.md)。
- 修改攻略、剧情分支、成就或收集条件时，优先核对本机游戏数据。只读访问游戏目录，原始资源和个人存档仅保留在本机。

## 代码风格与命名

以当前需求为准，无需向后兼容。变更接口或数据格式时，同步更新调用方和测试，移除过时的兼容逻辑。

TypeScript 使用严格模式，显式标注变量、参数和返回类型。Vue 组件使用 `<script setup lang="ts">`，文件名用 PascalCase，如 `MapStage.vue`。多词模块名用连字符，如 `walk-progress.ts`。

Prettier 使用两空格缩进、单引号、行宽 108，省略行尾分号。`pnpm run format:check` 检查格式，`pnpm run typecheck` 检查类型。

## 测试与验收

`pnpm test` 用 Node.js 内置测试框架运行 `tests/*.test.mjs`。按模块命名，如 `tests/navigation.test.mjs`。路线测试覆盖正常入口和互斥分支。CI 未设覆盖率门槛。

构建网页版后，依次运行 `pnpm run test:web` 检查发布文件、`pnpm run test:public` 验证页面、`pnpm run test:experience` 验证阅读、伴随窗口、图集和离线体验。Playwright 使用 Edge 或 Chrome，可用 `GUIDE_BROWSER` 指定路径。

## 提交与合并请求

遵循 Conventional Commits，使用中文摘要，如 `feat(guide): 增加章节搜索`。PR 说明目的、影响和验证结果，链接相关议题。界面改动建议附中英文截图。构建产物留在本机。
