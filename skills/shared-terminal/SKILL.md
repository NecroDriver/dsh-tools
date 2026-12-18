---
name: shared-terminal
description: 在「共享终端」里运行 dev server、watcher、构建、tunnel、java -jar 等长驻命令——用户在页面上能直接看到实时输出，任何会话的 AI 都能读取、搜索日志、等待就绪、重启同一个进程（shared_terminal_* 工具）。
whenToUse: 准备启动任何长时间运行的进程（pnpm dev / npm run dev / nuxt dev / vite / nest / spring boot / go run / watch 模式），需要 tty 的交互命令，或在某个 dev 服务的日志里找报错 / 某行输出时，先走这个 skill，而不是 run_in_background 或私有的 pwsh 后台任务。
---

# 共享终端（shared terminal）

共享终端是 **Host 持有的交互式 shell**，不属于任何会话：

- 用户在右侧栏「共享终端」页签（或弹出窗口）里看到同一个终端的实时输出；
- 任何会话的 AI 都能用 `shared_terminal_*` 工具操作同一个终端；
- 启动它的会话结束后，进程继续运行；只有 `shared_terminal_close` 或 DSH 退出才会结束。

这正是用户想要的："dev 服务只起一次，所有会话都能看日志"，所以 **不要** 用 `run_in_background` 另起一个只有你能看到的 dev server。

## 何时不用

一次性的短命令（`git status`、`pnpm typecheck`、读文件）直接用 pwsh / 读写工具即可。
只有"长驻 + 别人需要看"的进程才进共享终端。

## 标准流程

1. **先查有没有现成的**
   `shared_terminal_list {}` → 看 `name` / `cwd` / `state`。
   已有同项目的终端（例如 `aicx-dev`，cwd 是该项目根）就 **复用**，不要新开。

2. **没有就新开**
   `shared_terminal_open { "name": "aicx-dev", "cwd": "D:\\Workspace\\pty\\AICX-V3" }`
   `name` 用"项目-用途"，`cwd` 用项目根的绝对路径。记下返回的 `id`（如 `T1`）。

3. **启动服务并等待就绪**
   `shared_terminal_send { "id": "T1", "input": "pnpm dev", "until": "Local:", "waitMs": 60000 }`
   - `until` 填 **只会在输出里出现** 的就绪标志：Nuxt/Nitro `Local:`、Vite `ready in`、Spring Boot `Started`、`Listening on`、`BUILD SUCCESS`。
     不要填命令里就有的词（如 `dev`）——shell 回显的命令本身会被匹配到，导致立刻返回。
   - 不填 `until` 时，命令跑完（提示符重新出现，返回 `promptSeen: true`）或输出安静下来就返回；
     `matched: true` 表示看到就绪标志；`timedOut: true` 表示还没就绪 → 用 `shared_terminal_wait` 继续等。
   - 返回里的 `toLine` 是游标，之后读新输出用 `shared_terminal_read { "id", "sinceLine": toLine }`。

4. **查看后续日志**
   `shared_terminal_read { "id": "T1", "sinceLine": 120 }`（只读新增）
   `shared_terminal_read { "id": "T1", "lines": 80 }`（最新 80 行）
   进度条 / 原地重绘的程序（webpack、vitest watch）把 `sinceLine` 往回减 10 行。

   **找东西用搜索，不要一页页翻**：
   `shared_terminal_search { "id": "T1", "query": "error", "context": 2 }`
   - 返回匹配行的 `line` / `col` / `text`（长行只保留匹配位置附近 240 字符），`context` 带上下文行（在 `blocks` 里）；
   - `regex: true` 时 `query` 是 JS 正则（有 1.5 秒超时保护，别写回溯爆炸的模式）；`matchCase: true` 区分大小写；
   - 省略 `id` 则搜 **所有** 共享终端，结果按终端分组（`results[]`）——"哪个服务报错了"这类问题一次调用就够；
   - 每个终端最多保留 20000 行；`truncated: true` 表示匹配数被 `maxMatches`（默认 2000，只保留最新的）截断了。

5. **等待某个事件**
   `shared_terminal_wait { "id": "T1", "until": "compiled", "waitMs": 30000 }`

6. **重启 / 中断**
   `shared_terminal_signal { "id": "T1" }` 发 Ctrl+C（默认 SIGINT），再 `shared_terminal_send` 重新启动。
   服务挂了（端口无监听、`state` 变成 `exited`）也是先 read 看日志，再在同一终端里重启——**不要**换地方另起一个。

7. **结束**
   `shared_terminal_close { "id": "T1" }`。用户自己开的终端（名字是用户起的）不要关，除非用户要求。

## 必须遵守

- **同一个服务只在一个共享终端里跑**。先 `list`，再决定复用还是新开；上限 8 个。
- 你发送的每条输入都会以 `[AI <会话id>] <命令>` 记录在用户可见的输出里，所以：
  - **不要发送密码、token、密钥**；
  - 一条 `input` 就是一条命令，让用户看得懂你在做什么。
- 终端里的环境变量 / 目录在命令之间 **会保留**（它是真正的 shell）。
- Windows 下默认是 PowerShell 5.1：设环境变量用 `$env:NAME = 'value'`，不是 `NAME=value`。
- `waitMs` 上限 60000；长编译用 `shared_terminal_wait` 分段等，不要把 `waitMs` 当成唯一手段。
- 完成后告诉用户：终端名 + id（例如"dev 服务在共享终端 `aicx-dev`（T1）里跑着，右侧栏可以直接看日志"）。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| `st-not-found` | id 写错或终端已关闭；`shared_terminal_list` 看当前 id 列表 |
| `st-exited` | 终端已退出（shell 被关掉）；重新 `shared_terminal_open` |
| `st-limit` | 已到 8 个上限，先 `shared_terminal_close` 不用的 |
| `st-bad-query` | 搜索词为空 / 超过 200 字符，或正则写错了（`regex: true` 时） |
| `st-search-failed` | 正则跑得太慢被中止（1.5 秒）；换成更简单的模式或用字面量搜 |
| `send` 立刻返回，输出里是命令本身 | `until` 匹配到了回显，换一个只在输出里出现的词 |
| 日志里出现 `+ ~~`、`CategoryInfo` | 这是 PowerShell 的错误报表，上面一行就是真正的错误 |
