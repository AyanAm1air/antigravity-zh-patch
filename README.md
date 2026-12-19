# Google Antigravity 2.0 简体中文汉化补丁（纯源码 · 零依赖 · 安全可审计版）

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![Python 3.8+](https://img.shields.io/badge/Python-3.8%2B-blue.svg)](https://www.python.org/)
[![Antigravity](https://img.shields.io/badge/Antigravity-v2.42.0%2B-orange.svg)](#)

专为 **Google Antigravity 2.0 桌面客户端**（已适配最新 `v2.42.0+`，向下兼容 `v2.36.x ~ v2.41.x`）打造的开源简体中文本地化补丁。

本项目采用 **100% 纯文本明文源码架构**（仅使用 Python 官方内置标准库 + 纯 JavaScript + JSON 词典），**无需下载任何第三方 `.exe`/`.dll` 或他人预打包的 `app.asar`，无需 `pip install` / `npm install` 任何第三方依赖**，肉眼可直接完整审计全部代码，彻底杜绝供应链投毒、木马病毒与封号风险。

---

## 核心特性

- **100% 纯源码、零外部二进制、零网络请求**：所有文件均为明文源码，不触碰 `Antigravity.exe` 与 `language_server.exe` 官方数字签名，不劫持或修改任何 API / RPC / WebSocket 请求与遥测数据。
- **4,691+ 条全量深度精校词库（`v2.6.0`）**：全面覆盖顶栏原生菜单、右键菜单、托盘菜单、设置面板、Agent 对话区、外部编程应用配置迁移导入、网页元素点选入对话、插件组合包与自动更新管理、远程设备协同、UI 主题与壁纸定制（`/theme`）、Office/PDF 交付物技能、本地 Chrome 协同（Local Chrome）、电脑操控（Computer Use）、项目归档与团队邀请、企业组织策略、话题线程与延后提醒、网络密钥代理、语音听写、斜杠命令说明、全部内置技能（Skills）卡片及插件市场（Marketplace）货架。
- **科学保留必要专业英文**：完整保留斜杠命令触发词、`@` 引用词、模型名称、快捷键与通用技术缩写（`Git`、`MCP`、`SSH`、`WSL`、`PR`、`Token`、`Worktree`）；核心概念采用 `技能 (Skills)`、`规则 (Rules)`、`产物 (Artifacts)`、`集群协作 (Swarm)` 等中英对照呈现。
- **代码与终端 100% 物理隔离 & React 零污染**：运行于 Electron Preload 隔离上下文，仅原位替换纯文本节点及 `placeholder`/`title` 提示，**绝不增删任何 DOM 元素、不修改 `value`/`id`/`aria-label`**，自动跳过代码块（`<pre>`、`<code>`、`.monaco-editor`）、终端（`.xterm`）与公式（`.katex`）。
- **`Alt + Shift + Z` 毫秒级无刷新中英热切换**：运行中随时一键在「简体中文」与「English 原版」之间 0.05 秒动态切换，方便对照英文文档查设置。
- **SHA-256 双重备份 & 跨版本升级一键重刷**：首次汉化自动备份官方原版 `app.asar.orig.bak` 并记录 SHA-256 校验值；客户端自动更新后双击脚本即可自动备份新版原件并重刷汉化。

---

## 环境要求

- **操作系统**：Windows 10 / 11（提供 `.bat` 一键脚本），同时支持 macOS / Linux 命令行模式
- **运行环境**：已安装 **Python 3.8 或更高版本**（Windows 安装 Python 时请勾选 `Add Python to PATH`；**无需安装任何第三方库**）

---

## 快速开始

### Windows 用户（双击一键完成）

1. 点击本仓库右上角绿色的 **`<> Code` -> `Download ZIP`** 下载压缩包并解压到任意文件夹（或使用 `git clone` 克隆仓库）。
2. 根据场景双击对应批处理脚本：
   - **首次安装汉化**：双击 **`一键汉化.bat`**，按提示回车即可自动备份官方原版并注入中文补丁。
   - **客户端官方升级后恢复汉化（最省心）**：直接双击 **`快速重刷汉化并重启.bat`**，脚本会自动关闭客户端 -> 备份新版官方 `app.asar` -> 注入最新中文词库 -> 自动重新启动汉化后的 Antigravity。
   - **恢复官方英文原版**：双击 **`一键还原英文原版.bat`**，秒级无损恢复官方未修改原件。
   - **查看状态与安全诊断**：双击 **`查看补丁状态与安全自检.bat`**。

> **提示**：若您的 Antigravity 安装在 `C:\Program Files` 等受系统保护目录，请右键脚本选择「以管理员身份运行」。

### 命令行用法（Windows / macOS / Linux 通用）

```bash
# 1. 查看当前客户端版本、补丁状态与词库统计
python patcher.py status

# 2. 安装/更新中文补丁（自动备份官方原版）
python patcher.py apply

# 3. 全自动模式（若客户端正在运行则自动关闭并刷入补丁）
python patcher.py apply --yes

# 4. 一键无损还原为官方英文原版
python patcher.py restore

# 5. 若安装在非默认路径，可手动指定 resources/app.asar 路径
python patcher.py apply --asar "/path/to/Antigravity/resources/app.asar"
```

---

## 运行中动态切换【简体中文 / English】

无需重启客户端或刷新页面，提供两种实时热切换方式：
1. **键盘快捷键**：在客户端任意界面按下 **`Alt + Shift + Z`**，0.05 秒内在中文与英文原版之间无缝切换。
2. **系统托盘菜单**：右键点击屏幕右下角（或菜单栏）Antigravity 托盘图标，点击 **「切换中/英文界面 (Alt+Shift+Z)」**。

---

## 目录结构

```text
antigravity-zh-patch/
├── 快速重刷汉化并重启.bat       # [Windows] 全自动关闭、备份新版、注入汉化并重启客户端
├── 一键汉化.bat                 # [Windows] 交互式备份并安装/刷新中文补丁
├── 一键还原英文原版.bat         # [Windows] 一键无损恢复官方英文原版 app.asar
├── 查看补丁状态与安全自检.bat    # [Windows] 查看客户端版本、安装状态与词库统计
├── patcher.py                   # 纯 Python 标准库零依赖 ASAR 解包/注入/SHA-256 校验重打包引擎
├── locales/
│   └── zh-CN.json               # 核心简体中文全量词典（v2.6.0：菜单 63 + 精确 4,497 + 正则 131）
├── inject/
│   ├── main-i18n.js             # Electron 主进程菜单栏、托盘、右键菜单与原生弹窗本地化模块
│   └── preload-i18n.js          # 渲染进程零污染 DOM 实时翻译与 Alt+Shift+Z 热切换模块
└── LICENSE                      # MIT 开源许可证与非官方社区项目声明
```

> 注：首次在本地运行汉化时，脚本会自动在客户端目录生成 `app.asar.orig.bak` 并在本地生成 `backups/` 备份目录（已被 `.gitignore` 排除，不会包含在本开源仓库中）。

---

## 自定义词库与贡献指南

欢迎提交 Issue 反馈新版漏译词条，或直接提交 Pull Request 改进翻译质量！

1. 使用任意文本编辑器打开 `locales/zh-CN.json`：
   - `"menu"`：Electron 顶部菜单栏、右键菜单与托盘菜单词条；
   - `"exact"`：界面静态与动态精确匹配词条（格式：`"English Text": "中文翻译"`）；
   - `"regex"`：带数字、时间、文件名等动态参数的正则匹配规则。
2. 保存修改后，重新运行一次 `一键汉化.bat`（或 `python patcher.py apply`）并重启客户端即可生效。

---

## 免责声明

- 本项目为社区独立维护的非官方开源本地化工具，采用 [MIT License](./LICENSE) 开源，**不包含任何 Google Antigravity 官方闭源二进制文件或预打包归档**。
- `Google` 与 `Antigravity` 名称及相关商标归 Google LLC 所有，本项目与 Google 官方无任何隶属或背书关系。
