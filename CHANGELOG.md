# 更新记录

## v0.2.0 — 2026-11-27

### 新特性与交互升级

- **全局快捷查词（`Cmd/Ctrl + K`）**：新增跨 5 本词书 18,308 词全局速查接口 `GET /api/words/search`（按精确匹配 → 前缀匹配 → 释义匹配排序并按词形去重）与 Claude 风格悬浮查词面板，支持键盘上下选择、即时发音、一键收藏与直达详情。
- **一键标熟 / 斩词（`K`）与真服务端撤销（`Z`）**：新增 `POST /api/words/:wordId/master`（一键标熟 90 天或重新加入学习）与 `POST /api/study/undo`（基于 `review_logs.prev_progress_json` 快照在 SQLite 事务内完整回滚 FSRS 状态、日志与当日打卡计数）。
- **个人词条助记笔记**：新增 `PUT /api/words/:wordId/note` 与 SQLite 幂等迁移列 `user_word_progress.note`，支持在词卡与词条详情弹窗中随时记录并云端同步个人助记。
- **多词源专项巩固**：`GET /api/study/practice` 新增 `source=deck|favorites|mistakes` 参数，支持从「当前词书」「收藏生词本」「易错强化本」一键发起拼写与听音专项训练。
- **账号安全与数据导出**：新增 `POST /api/auth/password`（修改密码，内置 `demo` 账号受保护）及 `GET /api/stats/export?format=csv|json`（导出带 UTF-8 BOM 的 Anki/Excel 兼容 CSV 词表与完整 JSON 备份）。

### 安全加固与底层优化

- **认证接口防爆破限流**：为登录与注册接口新增零依赖滑动窗口 IP 限流中间件（返回 `429` 与 `Retry-After`），并在生产环境沿用默认 `JWT_SECRET` 时输出安全告警。
- **复习时间戳防伪与音频并发落盘**：`POST /api/study/review` 对 `clientReviewedAt` 施加 ±24 小时合理窗口限制；`GET /api/audio/:word` 新增同词并发抓取去重与临时文件原子重命名，杜绝并发损坏 MP3 缓存。
- **自动化测试扩充**：后端测试扩充至 **16 项全通**，新增旧库无缝迁移、限流、密码修改、全局查词、笔记、斩词、撤销回滚、多词源练习与 CSV/JSON 导出覆盖。

## v0.1.0 — 2026-11-27

### 新特性与核心架构

- **Monorepo 全栈骨架（`@yesword/shared` + `@yesword/api` + `@yesword/web`）**：前后端共享 TypeScript 类型定义、Zod 校验规则与基于 `ts-fsrs` 的 FSRS-5 间隔重复引擎。
- **开源真实词库导入引擎**：内置从 `kajweb/dict` 同步的 5 本精选词书（四级 3,739 词、六级 2,345 词、考研 4,533 词、雅思 3,427 词、托福 4,264 词，合计 **18,308 词**），并同时兼容 `KyleBing/english-vocabulary` 的 JSONL 与简化 JSON 格式；首次冷启动单事务导入约 0.85 秒，二次启动毫秒级跳过。
- **Claude 式温润人文极简界面与三端自适应**：支持日间「温润羊皮纸」与夜间「深焙暖炭」双主题，桌面端提供可折叠侧栏、平板竖屏提供 74px 紧凑图标轨、手机端提供底栏导航与 PWA 主屏安装。
- **沉浸背词与多维巩固**：真实双语语境例句高亮与渐进展开、词根助记/派生词族/近义辨析、美/英音服务端缓存与 Web Speech 兜底、乐观同步队列（弱网/跨国部署 0 延迟切词），以及独立的拼写模式与听音辨义模式。
- **账号同步、统计与社交激励**：完整注册登录（`JWT` + `scrypt` + 可选内测邀请码）、16 周学习热力图、7 日 FSRS 到期预测、四维度好友排行榜（今日 / 本周 / 连签 / 掌握）以及 `1080×1440` 高清 HTML5 Canvas 极简打卡海报导出。
- **VPS 一键部署配置**：提供多阶段 `Dockerfile`、`docker-compose.yml` 与 `Caddyfile`（自动签发 HTTPS 与音频/静态资源长缓存）。
