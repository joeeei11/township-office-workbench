<div align="center">

<img src="assets/banner.jpg" alt="乡镇党政办公室协同工作台" width="100%" />

# 乡镇党政办公室协同工作台

**面向基层党政办的多人协同督办、资料速查与 AI 周小结系统（Web / 微信 H5 / 原生微信小程序）**

![Node.js 24](https://img.shields.io/badge/Node.js-24-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=0F172A)
![Hono](https://img.shields.io/badge/Hono-4.7-E36002?style=flat-square&logo=hono&logoColor=white)
![SQLite WAL](https://img.shields.io/badge/SQLite-WAL%20(node:sqlite)-003B57?style=flat-square&logo=sqlite&logoColor=white)
![WeChat Mini Program](https://img.shields.io/badge/WeChat%20Mini%20Program-Native%20JS-07C160?style=flat-square&logo=wechat&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Single%20Container-2496ED?style=flat-square&logo=docker&logoColor=white)

[核心能力](#核心能力) · [系统架构](#系统架构) · [快速运行](#快速运行) · [验证与测试](#验证与测试) · [目录结构](#目录结构)

</div>

---

## 核心能力

| 模块 | 关键实现与边界 |
| :--- | :--- |
| **统一任务与周期引擎** | 单表统一管理 `routine`（常规固定）、`adhoc`（临时交办）、`supervision`（重点督办）；按 `(templateId, periodKey)` 幂等生成日/周/月实例，临期 3 天自动浮现至今日待办，支持 5 秒撤销与完整操作留痕。 |
| **实时多人协同** | Web 端使用 SSE (`/api/v1/events`)，原生微信小程序使用带心跳的 WebSocket (`/api/v1/ws`)，双方共用同一 `EventBus`；弱网或断连时自动降级为 15 秒轮询同步。 |
| **重点督办与总览下钻** | 6 项月度 KPI 实时聚合与右侧明细抽屉下钻；督办台账支持状态筛选、关键词检索、进度条展示及 `.xlsx` 导出；内置月历视图与当日任务快速新增。 |
| **双模式 AI 本周小结** | 第一步按周一至周日（`Asia/Shanghai`）确定性汇总真实台账生成四段式规则初稿；第二步可选接入 OpenAI 兼容大模型润色（25 秒超时、禁改统计数字、失败自动回退初稿），支持归档、一键复制与导出 Markdown。 |
| **混合资料速查专区** | 内置 5 大默认分类（工作手册、人员分工表、内部通讯录、日常签到册、公文台账模板库），支持外链、在线正文与附件上传（MIME 白名单 + 20 MB 上限 + UUID 键防路径穿越）。 |
| **双模式鉴权与微信接入** | `scrypt` 密码哈希 + 30 天可吊销 Bearer 会话 + `admin` / `staff` 双角色 RBAC；已接入 `wx.login()` `code2Session`、5 分钟一次性 `bindTicket` 自助绑定与解绑；后台密钥返回前自动打码。 |
| **原生微信小程序 (V2)** | 纯原生 ES6+ JS / WXML / WXSS 编写（零跨端框架、免 npm 构建），采用极简黑白灰 + 黑曜石悬浮底栏设计，支持原生 `wx.makePhoneCall` 拨号与 `wx.downloadFile` + `wx.openDocument` 附件预览。 |

## 系统架构

<img src="assets/system_architecture.svg" alt="系统架构图" width="100%" />

## 快速运行

### 1. 本地开发（Node.js 24+）

```bash
npm install
npm run dev
```

- 前端开发服务：`http://localhost:5173`（自动代理 `/api` 至 `3001`）
- 后端 API 服务：`http://localhost:3001`
- 环境变量参考 [`.env.example`](.env.example)（未配置 `LLM_*` 或 `WECHAT_*` 时仍可完整运行核心功能与账号密码登录）

### 2. 生产构建与启动

```bash
npm run build
npm start
```

构建后由单个 Node.js / Hono 进程同时托管静态前端页面、`/api/v1/*` 接口、SSE 推流与 `/api/v1/ws` WebSocket 服务。

### 3. Docker 单容器部署

```bash
docker build -t township-workbench .
docker run -d \
  -p 3001:3001 \
  -v $(pwd)/data:/app/data \
  --env-file .env \
  --name township-workbench \
  township-workbench
```

SQLite 数据库与上传附件均持久化在 `/app/data` 挂载卷下。

### 4. 原生微信小程序联调

1. 启动本地或远程后端服务（默认地址配置位于 `miniprogram/config.js`）。
2. 使用微信开发者工具导入 `miniprogram/` 目录（项目已配置 `touristappid` 与 `urlCheck: false`，免 npm 构建）。
3. 上线前将 `miniprogram/config.js` 中的 `BASE_URL` / `WS_URL` 替换为已备案的 `https://` / `wss://` 域名，并在服务端配置 `WECHAT_APPID` 与 `WECHAT_APPSECRET`。

## 验证与测试

```bash
# Seam 1 后端接口与服务测试（Vitest）
npm test

# 前后端 TypeScript 类型检查
npm run typecheck

# 原生小程序静态规范校验（app.json、语法、wx:key、iOS 日期兼容等）
node scripts/check-miniprogram.mjs

# Seam 2 端到端测试（Playwright，Desktop 1440×900 + Mobile 390×844）
npm run test:e2e
```

## 目录结构

```text
.
├── server/                 # Hono 后端、SQLite (node:sqlite)、鉴权、AI 周报、文件存储、SSE/WS
├── web/                    # React 19 + Vite + Tailwind CSS 4 桌面与微信 H5 前端
├── shared/                 # 前后端共享 TypeScript DTO 与枚举标签
├── miniprogram/            # V2 原生 JS 微信小程序（含自定义悬浮黑曜石 bottom dock）
├── tests/                  # Vitest API 测试与 Playwright E2E 测试
├── scripts/                # 小程序静态校验脚本
├── assets/                 # README 矢量架构图等展示资源
├── Dockerfile              # Node 24 多阶段单容器部署文件
└── .env.example            # 环境变量示例
```
