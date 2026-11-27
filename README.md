<p align="center">
  <img src="docs/screenshots/logo.png" alt="YESword Logo" width="84" />
</p>

# YESword

简体中文 | [English](README.en.md)

[![CI](https://github.com/1Beyond1/YESword/actions/workflows/ci.yml/badge.svg)](https://github.com/1Beyond1/YESword/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

在真实语境里安静记词。对标「不背单词」核心体验、采用温润人文极简美学打造的自托管跨端背单词 Web / PWA 应用。

作者与维护者：[1Beyond1](https://github.com/1Beyond1) · [公开仓库](https://github.com/1Beyond1/YESword) · [更新记录](CHANGELOG.md)

**当前版本 v0.4.0**：面向电脑、平板与手机三端浏览器及 PWA 使用，内置 **18,308 词**开源真实词书（四级 / 六级 / 考研 / 雅思 / 托福）与**个人私密自定义词库**，采用 FSRS-5 间隔重复算法、真实双语语境卡片、**DIY 自定义背景图与组件样式工坊**（主题色 / 词头字体 / 卡片材质 / FSRS 评分栏样式 / 模块精简）、全局快捷查词（`Cmd/Ctrl + K`）、一键标熟与服务端撤销、个人词条助记笔记、拼写 / 听音 / **磨耳朵随身听连播**三模式巩固、16 周打卡热力图与学习节律画像、好友排行榜（含每日加油互动）、数据导出（CSV/JSON）与高清极简打卡海报，并支持 `APP_TIMEZONE` 精准时区与 Docker Compose + Caddy 单机部署至海外 VPS。

## 界面预览

### 日间羊皮纸 · 沉浸语境词卡

以暖调羊皮纸与衬线英文词头呈现真实双语语境，点击或按 `Space` 渐进展开释义、词根助记、派生词族与近义辨析，吸底 FSRS 四档评分栏实时预告下次复习间隔。

![日间羊皮纸沉浸语境词卡](docs/screenshots/study-light.png)

### 深焙暖炭 · 夜间护眼模式

一键切换低蓝光暖炭暗夜界面，保留清晰的文字对比度与陶土色视觉焦点，适合睡前与弱光环境专注背词。

![深焙暖炭夜间模式](docs/screenshots/study-dark.png)

## 核心能力

### 1. FSRS-5 科学记忆与语境背词

- **自适应间隔重复引擎**：前后端共享基于 `ts-fsrs` 的 FSRS-5 调度逻辑，按「重来 / 模糊 / 认识 / 很熟」四档反馈动态计算记忆稳定度（Stability）与难度（Difficulty），本轮点「重来」的生词会自动重排至 2–3 词后强化巩固；支持 **一键标熟/斩词（`K`）** 与 **真实服务端事务撤销（`Z`）**。
- **真实语境、深度词解与个人笔记**：每词呈现双语语境例句（支持词干变形感知高亮、译文雾化轻看与例句朗读），展开后展示中英释义、词根词缀/记忆法、派生词族、同近义辨析，并可记录云端同步的 **个人助记笔记**。
- **全局快捷查词（`Cmd/Ctrl + K`）与跨境 0 延迟手感**：任意页面按 `Cmd/Ctrl + K` 即可跨 18,308 词秒查发音、释义与收藏；背词采用「今日词单批量预取 + 本地乐观切卡 + 持久化异步同步队列」策略，配套服务端并发去重音频缓存与 Web Speech API 兜底。

### 2. 拼写、听音与多本开源大词书

- **18,308 词开源真实词库**：通过 [sync-dicts.mjs](apps/api/scripts/sync-dicts.mjs) 同步 `kajweb/dict` 5 本完整词书（CET-4 四级 3,739 词、CET-6 六级 2,345 词、考研 4,533 词、雅思 3,427 词、托福 4,264 词），导入引擎同时兼容 `KyleBing/english-vocabulary` 的 JSONL 与简化 JSON 格式，支持自由扩充词书。
- **多词源拼写与听音辨义巩固**：支持切换 **当前词书 / 收藏生词本 / 易错强化本** 三种词源；拼写模式提供遮罩例句、字母槽逐格比对（自动适配长词）与 `Tab` 逐字母提示；听音辨义模式自动抽选同词书干扰项，练习结果统一回写 FSRS 记忆模型。
- **词库检索与生词本**：SQL 索引检索与分页浏览，支持按「未学 / 学习中 / 已掌握 / 已收藏」筛选及跨词书生词本管理。

### 3. 账号安全、数据统计与极简打卡海报

- **账号安全与内测保护**：支持邮箱/用户名注册登录（`JWT` + `scrypt` 随机盐哈希）、在线修改密码、登录/注册 IP 滑动窗口防爆破限流，以及可选 `INVITE_CODE` 邀请码准入。
- **可视化学习统计、排行与数据导出**：内置 16 周暖陶土打卡热力图、未来 7 日 FSRS 到期复习预测柱状图、掌握度分布、四维度好友排行榜，以及一键导出 **UTF-8 CSV 词表（适配 Anki / Excel）** 与完整 **JSON 备份**。
- **高清打卡分享海报**：纯前端 HTML5 Canvas 渲染 `1080×1440` 极简打卡战报（支持羊皮纸日间与深焙暖炭双样式切换），一键下载 PNG 或复制图片分享。

### 4. 三端自适应与 PWA 体验

- **电脑 / 平板 / 手机专属布局**：桌面端提供可折叠编辑风左侧栏与全键盘快捷键（`Space` / `Enter` / `1-4` / `R` / `S` / `?`）；平板竖屏（768px）自动切换 74px 紧凑图标轨；手机端切换底栏五导航并隐藏键盘角标噪声。
- **PWA 主屏安装与 App 演进**：配备多尺寸 `apple-touch-icon`、`manifest.webmanifest` 与 Service Worker（App Shell + 音频缓存），HTTPS 部署后可在 iOS / iPadOS / Android 添加到主屏幕全屏使用，后续可直接接入 Capacitor 打包原生 App。

## 本机启动与开发

需要 **Node.js 24.11+（24.x）**，使用 `npm` workspaces 与 `package-lock.json`（后端直接调用 Node 24 原生 `node:sqlite`，无需额外安装数据库或 C++ 编译工具链）：

```sh
npm ci
npm run build -w @yesword/shared
npm run typecheck
npm test
npm run build
npm start
```

打开 [http://localhost:3001](http://localhost:3001) 即可使用。首次启动会自动建表、单事务导入 5 本开源词书（约 0.85 秒），并初始化内置体验账号（用户名 `demo`，密码 `yesword123`）与示例学友数据。运行期数据库默认存放在被 Git 忽略的 `/data/` 目录。

常用开发与检查脚本：

```sh
npm run dev          # 并行启动前后端热重载开发服务（Web: 5173, API: 3001）
npm run dev:api      # 仅启动后端开发服务（Hono + tsx watch）
npm run dev:web      # 仅启动前端 Vite 开发服务（/api 代理到 3001）
npm run typecheck    # 全仓 TypeScript 类型检查（shared + api + web）
npm test             # 运行开源词库解析导入与全量 API 集成测试
npm run build        # 依次构建 shared、api 与前端生产产物
npm run dicts:sync   # 重新从 kajweb/dict 同步 5 本开源词书至 apps/api/data/dicts/
npm start            # 启动生产服务（单进程同时托管 API 与前端静态资源）
```

## VPS 部署与环境变量

推荐使用 Docker Compose + Caddy 部署自动 HTTPS（PWA 安装强依赖 HTTPS）：

```sh
cp .env.example .env
# 编辑 .env，设置 YESWORD_DOMAIN（你的域名）与随机 JWT_SECRET
docker compose up -d --build
```

主要环境变量（完整示例见 [.env.example](.env.example)）：

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `YESWORD_DOMAIN` | `:80` | Caddy 绑定域名（填已解析域名自动签发 HTTPS，留空默认 HTTP 80） |
| `APP_TIMEZONE` | `Asia/Shanghai` | 打卡与每日刷新时区（海外 VPS 供国内使用时保持默认即可对齐北京时间） |
| `PORT` | `3001` | 后端服务监听端口 |
| `NODE_ENV` | `development` | 运行环境（容器内固定为 `production`） |
| `JWT_SECRET` | 开发占位值 | JWT 签名密钥（**生产环境务必替换为 ≥32 位强随机字符串**） |
| `INVITE_CODE` | 空 | 可选注册邀请码；留空开放注册，设置后新用户注册须校验 |
| `DB_PATH` | `./data/yesword.db` | SQLite（WAL 模式）数据库文件路径 |
| `AUDIO_CACHE_DIR` | `./data/audio-cache` | 单词发音 MP3 本地磁盘缓存目录 |
| `CORS_ORIGIN` | `http://localhost:5173` | 跨域允许来源（前后端分离开发时使用，生产同源托管无需修改） |
| `WEB_DIST_DIR` | 自动探测 `apps/web/dist` | 前端构建产物目录（存在时由后端直接托管 SPA） |

> 运维提示：
> - 切勿使用 `docker compose down -v` 删除 `yesword_data` 卷，定期备份卷内 `yesword.db` 即可完成全站数据备份。
> - 部署在海外 VPS 供国内朋友访问时，可将域名接入 Cloudflare 代理以加速 `/assets/*` 与 `/api/audio/*` 边缘缓存。

## 项目架构与目录

Monorepo 结构，前后端共享 `@yesword/shared` 类型与 FSRS 记忆调度算法：

```text
packages/shared/   共享 TypeScript 类型、Zod Schema 与 ts-fsrs 记忆算法封装
apps/api/          Hono + Node 24 原生 SQLite API、开源词库导入引擎、音频代理与集成测试
  ├── data/dicts/  内置 5 本 kajweb/dict 压缩词书（.jsonl.gz，合计 18,308 词）
  └── scripts/     词书同步脚本（sync-dicts.mjs）
apps/web/          React 19 + Vite + Tailwind CSS v4 + Framer Motion 前端与 PWA 资源
docs/screenshots/  README 图标与界面预览截图
```

- [更新记录](CHANGELOG.md) · [开源协议](LICENSE)

## 开源词库致谢与协议

- 词库数据来源于开源项目 [kajweb/dict](https://github.com/kajweb/dict)，导入器同时兼容 [KyleBing/english-vocabulary](https://github.com/KyleBing/english-vocabulary) 数据格式，特此致谢；词库内容遵循原项目说明。
- YESword 项目原创代码采用 [MIT License](LICENSE)，Copyright (c) 2026 1Beyond1。第三方依赖遵循各自的开源许可证。
