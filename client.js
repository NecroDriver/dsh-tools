// dsh-tools — client half: "更多/More" button in the Windows caption menubar.
//
// The Windows caption menubar (应用/编辑) is installed by the desktop preload as
// an open shadow root on <div data-windows-menu>. This module waits for that
// host, appends one matching button to its [role=menubar], and opens a dropdown
// with "重启 DSH". The restart itself runs on the Host half through
// ctx.connection.rpc.call('/api', 'dsh-tools', { method, payload }) — the same
// production-proven bus dsh-im-notify uses.
//
// In a plain browser (no preload menubar) the button has no home and nothing
// renders. All DOM lives inside the preload's shadow root with .dsh-tools-*
// class names; every listener/observer registered here is removed on cleanup.

window.__ModuleLoader__.load({
  id: 'dsh-tools',
  factory(require) {
    // React for the composer slot render; if the loader cannot resolve it the
    // generate button degrades away and the More menu still works.
    let React = null;
    try { React = require('react'); } catch { React = null; }
    // v0.12.1: the image zoom overlay portals into <body> when react-dom is
    // reachable; otherwise it renders in place (position:fixed).
    let scCreatePortal = null;
    try { scCreatePortal = require('react-dom')?.createPortal ?? null; } catch { scCreatePortal = null; }

    const DICTS = {
      zh: {
        more: '更多',
        restart: '重启 DSH',
        restartHint: '⚠ 点击立即重启，正在运行的任务将会中断',
        reload: '重载插件',
        reloadHint: '重载插件后端代码并热替换界面（相当于刷新页面），不打断会话',
        reloadBusy: '正在重载…',
        reloadDone: '已重载',
        reloadDoneHint: '界面马上重新挂载，最新代码即刻生效；会话和共享终端不受影响',
        reloadNoHot: '此 Host 不支持界面热替换，即将刷新整个界面…',
        reloadFallback: '热替换没有生效，即将刷新整个界面…',
        reloadUnknown: '已触发，但未确认结果；若界面没有变化，请重启 DSH',
        actionFailed: '操作失败',
        scheduling: '正在安排重启…',
        restarting: '正在重启，请稍候…',
        close: '关闭',
        errorTitle: '重启失败',
        errorGeneric: '请求失败，请重试。',
        generate: '生成',
        generateTitle: '根据最后一轮 AI 回复起草一条意向回复',
        generating: '生成中…',
        generateNoReply: '未找到可参考的 AI 回复',
        generateFailed: '生成失败',
        optimize: '优化',
        optimizeTitle: '优化输入框中的提示词，使其更易于 AI 理解',
        optimizing: '优化中…',
        optimizeEmpty: '输入框为空，先写下提示词再优化',
        optimizeFailed: '优化失败',
        settingsTitle: '工具设置',
        settingsIntro: '单独开关 dsh-tools 的各项功能；生成/优化可选用更快的模型。',
        fMoreMenu: '标题栏「更多」菜单（重启 DSH）',
        fGenerate: '输入栏「生成」按钮（意向回复）',
        fOptimize: '输入栏「优化」按钮（提示词优化）',
        fHistory: '↑/↓ 输入历史',
        modelTitle: '生成 / 优化模型',
        modelFollow: '跟随应用默认模型',
        modelProvider: '提供方',
        modelModel: '模型',
        modelCustom: '自定义（选择更快的模型）',
        save: '保存',
        saving: '保存中…',
        saved: '已保存',
        saveFailed: '保存失败',
        modelsLoading: '正在加载模型列表…',
        modelsFailed: '模型列表加载失败',
        modelsEmpty: '未发现可用模型',
        sc: '资源控制',
        scGuideDesc: '查看变更，生成提交信息并提交推送',
        scRefresh: '刷新',
        scLoading: '正在扫描仓库…',
        scEmpty: '未发现 git 仓库',
        scEmptyHint: '仅扫描当前工作区；如需其他目录请在工具设置里添加根目录。',
        scFailed: '加载失败',
        scClean: '没有变更',
        scTruncated: '变更过多，仅显示前一部分',
        scSelectAll: '全选',
        scClear: '清空',
        scStagedDot: '已暂存',
        stA: '新增',
        stM: '修改',
        stD: '删除',
        stR: '重命名',
        scMessagePlaceholder: '提交信息（可编辑）…',
        scGenMsg: 'AI 生成',
        scGenMsging: '生成中…',
        scCommit: '提交',
        scCommitPush: '提交并推送',
        scCommitting: '提交中…',
        scCommitted: '已提交',
        scPush: '推送',
        scPushing: '推送中…',
        scPushed: '已推送',
        scUpdateCode: '更新代码',
        scUpdateCodeTitle: '更新代码：git pull --rebase --autostash',
        scUpdateCodeAllTitle: '对所有仓库执行 git pull --rebase --autostash',
        scPulling: '更新代码中…',
        scPulled: '代码已更新',
        scUpdateDb: '更新数据库',
        scUpdateDbTitle: '更新数据库：pnpm prisma:generate → pnpm prisma:push',
        scUpdateDbAllTitle: '对所有仓库执行 pnpm prisma:generate → pnpm prisma:push',
        scDbRunning: '更新数据库中…',
        scDbDone: '数据库已更新',
        scNoPrisma: '无 prisma 脚本，已跳过',
        scBatchSkipped: '跳过',
        scBatchFailed: '失败',
        // v0.8.1 进程控制台
        scConsoleRun: '运行中',
        scConsoleExit: '退出码',
        scConsoleKilled: '已终止',
        scConsoleTimeout: '超时终止',
        scConsoleOutputHint: '完整输出（等宽显示，可滚动）',
        scConsoleInputHint: '输入并回车，发送到进程 stdin',
        scConsoleSend: '发送',
        scConsoleKill: '终止',
        scConsoleCopy: '复制输出',
        scConsoleCopied: '已复制',
        scConsoleRetryDataLoss: '接受数据损失并重试',
        scConsoleRetryDataLossTitle: '附加 --accept-data-loss 重新运行 prisma:push（Prisma 在非交互环境提示可能丢数据时需要它）',
        scConsoleAbortRebase: '放弃本次更新',
        scConsoleAbortRebaseTitle: 'git rebase --abort：回到拉取前的状态，本地改动由 autostash 恢复',
        scConsoleAbortDone: '已放弃，可重新更新代码',
        scConsoleClose: '关闭控制台',
        scConsoleBusy: '有命令正在运行',
        scNoMsg: '先填写或生成提交信息',
        scNoFiles: '勾选要提交的文件',
        scDiffFailed: 'diff 加载失败',
        scDiffStyleTitle: '切换比对方向（横向并排 / 纵向逐行）',
        scDiffSplit: '横向',
        scDiffUnified: '纵向',
        scImageNew: '新文件',
        scImageHead: '改动前（HEAD）',
        scImageCurrent: '改动后（当前）',
        scImageDeleted: '将删除的文件（HEAD）',
        scImageTooLarge: '图片太大，无法预览',
        scImageOpen: '点击查看大图',
        scImageClose: '关闭',
        scImageFit: '适应窗口',
        scImageActual: '实际大小',
        scImageFailed: '图片加载失败',
        scImageNone: '没有可预览的图片',
        scSelectHint: '勾选文件后可单笔提交',
        scRevert: '撤销',
        scRevertHint: '撤销此文件的改动：修改/删除还原，新增删除',
        scRevertConfirmTitle: '撤销改动？',
        scRevertConfirmRestore: '还原以下改动（回到最近提交）：',
        scRevertConfirmDelete: '删除以下新增文件（不可恢复）：',
        scRevertConfirmCancel: '取消',
        scRevertConfirmOk: '撤销',
        scReverting: '撤销中…',
        scReverted: '已撤销',
        scRevertRestored: '还原',
        scRevertDeleted: '删除',
        fSc: '开始页「资源控制」入口',
        st: '共享终端',
        stGuideDesc: 'Host 级共享终端：任意会话的 AI 与你在页面里看到同一份输出，不用反复启动或手抄日志',
        fSt: '右侧栏「共享终端」页签',
        stNew: '新建终端',
        stNewHint: '打开一个新的终端，任意会话的 AI 和你都能看到它的输出',
        stCreate: '创建',
        stCancel: '取消',
        stName: '名称',
        stCwd: '目录',
        stAll: '全部终端',
        stMaxed: '已达上限（8 个）。关闭一个后再新建。',
        stEmptyTitle: '还没有共享终端',
        stEmpty: '点右上角「+」新建一个，或让任意会话的 AI 调用 shared_terminal_open。',
        stUnavailable: '当前 Host 未提供终端能力（subprocess 服务不可用）。',
        stRunning: '运行中',
        stExited: '已退出',
        stExit: '退出',
        stClose: '关闭',
        stCloseConfirm: '关闭并结束这个终端里的进程？',
        stRename: '重命名',
        stPopup: '弹出窗口',
        stMore: '更多操作',
        stLatest: '回到最新',
        stInterrupt: 'Ctrl+C',
        stInterruptHint: '发送 Ctrl+C 中断当前命令',
        stInputPlaceholder: '输入命令，回车发送到终端…',
        stSend: '发送',
        stClearView: '清屏视图',
        stCopy: '复制输出',
        stCopied: '已复制',
        stCopyEmpty: '没有可复制的输出',
        stFailed: '操作失败',
        stLines: '行',
        stAiHint: '任意会话的 AI 都能操作这些终端：',
        stPopupTitle: '共享终端',
        stBack: '返回',
        stBackApp: '返回应用',
        stCols: '宽度',
        stRows: '高度',
        stFind: '搜索',
        stFindPlaceholder: '在终端输出里搜索…',
        stFindClose: '关闭搜索',
        stFindPrev: '上一个匹配',
        stFindNext: '下一个匹配',
        stFindNone: '无结果',
        stFindPartial: '只搜索了最近 2000 行',
        stMatchCase: '区分大小写',
        stRegex: '正则表达式',
        stSearchAll: '在所有终端里搜索…',
        stSearchNone: '所有终端里都没有找到',
        stHitCount: '处匹配',
        stClear: '清除',
        phrasesTitle: '常用语',
        phrasesIntro: '悬浮在输入框上方的快捷短语，点击即插入到光标处（最多 5 条）。',
        phrasesChipTitle: '点击插入到输入框光标处',
        phrasesAdd: '添加常用语',
        phrasesFull: '最多 5 条，先删除一条再添加',
        phrasesPlaceholder: '输入常用语，如：使用 xxx skill，优化这份代码',
        fPhrases: '输入框常用语悬浮条',
        fAutoSuggest: 'AI 回复结束后自动生成灰色意向回复（Tab 采纳）',
        autoSuggestTitle: '意向回复',
        autoSuggestHint: '按 Tab 采纳这条意向回复',
        autoSuggestKey: 'Tab',
        scRootsTitle: '资源控制扫描根目录',
        scRootsIntro: '自动扫描所有工作区目录；可再添加其他根目录（向下最多 3 层）。',
        scAddRoot: '添加目录',
        scRemoveRoot: '移除',
        fUsage: '侧栏「今日用量」组件',
        fOpenSidebar: '新会话默认展开右侧栏',
        usageTodayLabel: '今日',
        usageTitle: '今日 Token 用量',
        usageInput: '输入',
        usageOutput: '输出',
        usageCacheRead: '缓存读',
        usageCacheWrite: '缓存写',
        usageRequests: '请求',
        usageSessions: '活跃会话',
        usageWeek: '近 7 天',
        usageUpdated: '更新于',
        usageRefresh: '刷新',
        usageEmpty: '今日暂无用量',
        usageError: '用量读取失败',
        usageRetry: '重试',
        usagePartial: '部分会话读取失败，统计可能不完整',
        usageDayNames: '周日,周一,周二,周三,周四,周五,周六',
        usageTodayShort: '今',
        fModeSwitch: '会话头部「切换模式」按钮（已开始的会话也能换）',
        modeSwitchTitle: '切换模式',
        modeSwitchCurrent: '当前',
        modeSwitchHint: '切换后从下一轮对话开始生效',
        modeSwitchLoading: '读取模式列表…',
        modeSwitchRunning: '当前回合运行中，结束后才能切换',
        modeSwitchBroken: '不可用',
        modeSwitchEmpty: '没有可切换的模式',
        modeSwitchListError: '模式列表读取失败',
        modeSwitchRetry: '重试',
        modeSwitchDone: '已切换到「{name}」，下一轮生效',
        modeSwitchSame: '已经是「{name}」了',
        modeSwitchError: '切换失败',
        // Shipped-preset copy, mirroring the agent-preset plugin's own
        // dictionary (namespace settings.agentPreset) as a fallback.
        presetStandardName: '标准模式',
        presetStandardDescription: '处理代码、文件和资料，适合大多数任务。Agent 会按需使用检索、编辑和终端等工具。',
        presetChatName: '聊天模式',
        presetChatDescription: '接近 DeepSeek 网页端的对话体验：按需联网搜索、阅读链接后作答。不读写文件，也不运行命令。',
        presetPtcName: 'PTC 模式',
        presetPtcDescription: '包含标准模式的所有能力，更适合批量调用工具，并对结果进行筛选、整理、去重、统计或汇总的任务。',
        presetMinimalName: '极简模式',
        presetMinimalDescription: 'Agent 使用终端和图片读取工具，并支持上下文压缩，适合测试和对比其基础表现。',
        presetCordisName: '创造模式',
        presetCordisDescription: '用对话定制 DSH：让 Agent 编写插件，添加新功能或界面；也能组合工具和提示词，创建自己的模式。',
      },
      en: {
        more: 'More',
        restart: 'Restart DSH',
        restartHint: '⚠ Restarts immediately; running tasks will be interrupted',
        reload: 'Reload plugins',
        reloadHint: 'Reload plugin code on the Host and remount this UI (like a page refresh); sessions keep running',
        reloadBusy: 'Reloading…',
        reloadDone: 'Reloaded',
        reloadDoneHint: 'The UI remounts now with the latest code; sessions and shared terminals are unaffected',
        reloadNoHot: 'This Host cannot hot-swap the UI; refreshing the whole page…',
        reloadFallback: 'The hot swap never arrived; refreshing the whole page…',
        reloadUnknown: 'Triggered, but the result is unconfirmed; if nothing changes, restart DSH',
        actionFailed: 'Action failed',
        scheduling: 'Scheduling restart…',
        restarting: 'Restarting…',
        close: 'Close',
        errorTitle: 'Restart failed',
        errorGeneric: 'Request failed; try again.',
        generate: 'Draft',
        generateTitle: 'Draft an intent reply from the latest AI reply',
        generating: 'Drafting…',
        generateNoReply: 'No AI reply found to reference',
        generateFailed: 'Draft failed',
        optimize: 'Optimize',
        optimizeTitle: 'Rewrite the prompt in the composer so the AI understands it better',
        optimizing: 'Optimizing…',
        optimizeEmpty: 'The composer is empty — write a prompt first',
        optimizeFailed: 'Optimize failed',
        settingsTitle: 'Tools',
        settingsIntro: 'Toggle each dsh-tools feature; pick a faster model for draft/optimize.',
        fMoreMenu: 'Titlebar "More" menu (restart DSH)',
        fGenerate: 'Composer "Draft" button (intent reply)',
        fOptimize: 'Composer "Optimize" button (prompt rewrite)',
        fHistory: '↑/↓ input history',
        modelTitle: 'Draft / Optimize model',
        modelFollow: 'Follow the app default model',
        modelProvider: 'Provider',
        modelModel: 'Model',
        modelCustom: 'Custom (pick a faster model)',
        save: 'Save',
        saving: 'Saving…',
        saved: 'Saved',
        saveFailed: 'Save failed',
        modelsLoading: 'Loading models…',
        modelsFailed: 'Failed to load models',
        modelsEmpty: 'No models discovered',
        sc: 'Source Control',
        scGuideDesc: 'Review changes, draft a message, commit and push',
        scRefresh: 'Refresh',
        scLoading: 'Scanning repositories…',
        scEmpty: 'No git repositories found',
        scEmptyHint: 'Only the current workspace is scanned; add extra roots in Tools settings.',
        scFailed: 'Failed to load',
        scClean: 'No changes',
        scTruncated: 'Too many changes; showing the first part only',
        scSelectAll: 'Select all',
        scClear: 'Clear',
        scStagedDot: 'Staged',
        stA: 'Added',
        stM: 'Modified',
        stD: 'Deleted',
        stR: 'Renamed',
        scMessagePlaceholder: 'Commit message (editable)…',
        scGenMsg: 'AI generate',
        scGenMsging: 'Generating…',
        scCommit: 'Commit',
        scCommitPush: 'Commit & push',
        scCommitting: 'Committing…',
        scCommitted: 'Committed',
        scPush: 'Push',
        scPushing: 'Pushing…',
        scPushed: 'Pushed',
        scUpdateCode: 'Update code',
        scUpdateCodeTitle: 'Update code: git pull --rebase --autostash',
        scUpdateCodeAllTitle: 'Run git pull --rebase --autostash on every repository',
        scPulling: 'Updating code…',
        scPulled: 'Code updated',
        scUpdateDb: 'Update database',
        scUpdateDbTitle: 'Update database: pnpm prisma:generate → pnpm prisma:push',
        scUpdateDbAllTitle: 'Run pnpm prisma:generate → pnpm prisma:push on every repository',
        scDbRunning: 'Updating database…',
        scDbDone: 'Database updated',
        scNoPrisma: 'No prisma scripts; skipped',
        scBatchSkipped: 'skipped',
        scBatchFailed: 'failed',
        // v0.8.1 process console
        scConsoleRun: 'running',
        scConsoleExit: 'exit code',
        scConsoleKilled: 'terminated',
        scConsoleTimeout: 'timed out',
        scConsoleOutputHint: 'full output (monospace, scrollable)',
        scConsoleInputHint: 'type and press Enter to send to the process stdin',
        scConsoleSend: 'Send',
        scConsoleKill: 'Stop',
        scConsoleCopy: 'Copy output',
        scConsoleCopied: 'Copied',
        scConsoleRetryDataLoss: 'Retry with data loss accepted',
        scConsoleRetryDataLossTitle: 'rerun prisma:push with --accept-data-loss (needed when Prisma warns about data loss outside a terminal)',
        scConsoleAbortRebase: 'Abort this update',
        scConsoleAbortRebaseTitle: 'git rebase --abort: back to the pre-pull state, autostash restores local changes',
        scConsoleAbortDone: 'Aborted; you can update code again',
        scConsoleClose: 'Close console',
        scConsoleBusy: 'a command is already running',
        scNoMsg: 'Write or generate a commit message first',
        scNoFiles: 'Select files to commit',
        scDiffFailed: 'Failed to load diff',
        scDiffStyleTitle: 'Toggle diff layout (side-by-side / unified)',
        scDiffSplit: 'Side-by-side',
        scDiffUnified: 'Unified',
        scImageNew: 'New file',
        scImageHead: 'Before (HEAD)',
        scImageCurrent: 'After (working copy)',
        scImageDeleted: 'Deleted file (HEAD)',
        scImageTooLarge: 'Image too large to preview',
        scImageOpen: 'Click to enlarge',
        scImageClose: 'Close',
        scImageFit: 'Fit to window',
        scImageActual: 'Actual size',
        scImageFailed: 'Failed to load image',
        scImageNone: 'Nothing to preview',
        scSelectHint: 'Select files to commit them alone',
        scRevert: 'Revert',
        scRevertHint: 'Revert this file: edits/deletions are restored, additions deleted',
        scRevertConfirmTitle: 'Revert changes?',
        scRevertConfirmRestore: 'Restore these changes (back to the last commit):',
        scRevertConfirmDelete: 'Delete these new files (cannot be undone):',
        scRevertConfirmCancel: 'Cancel',
        scRevertConfirmOk: 'Revert',
        scReverting: 'Reverting…',
        scReverted: 'Reverted',
        scRevertRestored: 'restored',
        scRevertDeleted: 'deleted',
        fSc: '"Start" page Source Control entry',
        st: 'Shared terminals',
        stGuideDesc: 'Host-level terminals every session (and you) watch together — no re-launching, no pasting logs by hand',
        fSt: '"Shared terminals" tab in the right sidebar',
        stNew: 'New terminal',
        stNewHint: 'Open a new terminal that every session (and you) can watch',
        stCreate: 'Create',
        stCancel: 'Cancel',
        stName: 'Name',
        stCwd: 'Directory',
        stAll: 'All terminals',
        stMaxed: 'Limit reached (8). Close one before opening another.',
        stEmptyTitle: 'No shared terminals yet',
        stEmpty: 'Tap "+" in the top-right corner, or ask the AI in any session to call shared_terminal_open.',
        stUnavailable: 'This Host does not provide terminals (subprocess service unavailable).',
        stRunning: 'running',
        stExited: 'exited',
        stExit: 'exit',
        stClose: 'Close',
        stCloseConfirm: 'Close this terminal and end its process?',
        stRename: 'Rename',
        stPopup: 'Pop out',
        stMore: 'More actions',
        stLatest: 'Jump to latest',
        stInterrupt: 'Ctrl+C',
        stInterruptHint: 'Send Ctrl+C to interrupt the running command',
        stInputPlaceholder: 'Type a command, Enter sends it to the terminal…',
        stSend: 'Send',
        stClearView: 'Clear view',
        stCopy: 'Copy output',
        stCopied: 'Copied',
        stCopyEmpty: 'Nothing to copy',
        stFailed: 'Operation failed',
        stLines: 'lines',
        stAiHint: 'The AI in any session can drive these terminals:',
        stPopupTitle: 'Shared terminal',
        stBack: 'Back',
        stBackApp: 'Back to app',
        stCols: 'cols',
        stRows: 'rows',
        stFind: 'Find',
        stFindPlaceholder: 'Search this terminal…',
        stFindClose: 'Close search',
        stFindPrev: 'Previous match',
        stFindNext: 'Next match',
        stFindNone: 'No results',
        stFindPartial: 'Only the latest 2000 lines were searched',
        stMatchCase: 'Match case',
        stRegex: 'Regular expression',
        stSearchAll: 'Search all terminals…',
        stSearchNone: 'No matches in any terminal',
        stHitCount: 'matches',
        stClear: 'Clear',
        phrasesTitle: 'Quick phrases',
        phrasesIntro: 'Phrases floating above the composer; click one to insert it at the caret (max 5).',
        phrasesChipTitle: 'Insert into the composer at the caret',
        phrasesAdd: 'Add phrase',
        phrasesFull: 'Maximum 5 phrases; remove one first',
        phrasesPlaceholder: 'Type a phrase, e.g.: Use the xxx skill to optimize this code',
        fPhrases: 'Composer quick-phrase bar',
        fAutoSuggest: 'Auto suggested reply after each AI turn (Tab to accept)',
        autoSuggestTitle: 'Suggested reply',
        autoSuggestHint: 'Press Tab to accept this suggested reply',
        autoSuggestKey: 'Tab',
        scRootsTitle: 'Source Control scan roots',
        scRootsIntro: 'Workspace directories are scanned automatically; add more roots (up to 3 levels deep).',
        scAddRoot: 'Add directory',
        scRemoveRoot: 'Remove',
        fUsage: 'Sidebar "Today\'s usage" widget',
        fOpenSidebar: 'Open the right sidebar on new sessions',
        fModeSwitch: 'Header "Switch mode" button (works on started sessions too)',
        modeSwitchTitle: 'Switch mode',
        modeSwitchCurrent: 'Current',
        modeSwitchHint: 'Applies from the next turn',
        modeSwitchLoading: 'Loading modes…',
        modeSwitchRunning: 'A turn is running; switch after it finishes',
        modeSwitchBroken: 'Unavailable',
        modeSwitchEmpty: 'No other mode to switch to',
        modeSwitchListError: 'Failed to load modes',
        modeSwitchRetry: 'Retry',
        modeSwitchDone: 'Switched to "{name}" — applies next turn',
        modeSwitchSame: 'Already on "{name}"',
        modeSwitchError: 'Switch failed',
        presetStandardName: 'Standard mode',
        presetStandardDescription: 'Works with code, files, and information. Suits most tasks, with search, editing, terminal commands and other tools available as needed.',
        presetChatName: 'Chat mode',
        presetChatDescription: 'A conversation close to DeepSeek Chat on the web. Searches the web and reads links as needed; does not read or change files or run commands.',
        presetPtcName: 'PTC mode',
        presetPtcDescription: 'Includes everything in Standard mode. Better for tasks that call tools in batches, then filter, organize, deduplicate, count or summarize the results.',
        presetMinimalName: 'Minimal mode',
        presetMinimalDescription: 'The agent uses a terminal and image reading, with context compaction. Useful for testing and comparing its basic performance.',
        presetCordisName: 'Creator mode',
        presetCordisDescription: 'Customize DSH through conversation: have the agent write plugins that add features or UI, or combine tools and prompts into a mode of your own.',
        usageTodayLabel: 'Today',
        usageTitle: 'Today\'s token usage',
        usageInput: 'Input',
        usageOutput: 'Output',
        usageCacheRead: 'Cache read',
        usageCacheWrite: 'Cache write',
        usageRequests: 'Requests',
        usageSessions: 'Active sessions',
        usageWeek: 'Last 7 days',
        usageUpdated: 'Updated',
        usageRefresh: 'Refresh',
        usageEmpty: 'No usage recorded today',
        usageError: 'Failed to load usage',
        usageRetry: 'Retry',
        usagePartial: 'Some sessions failed to load; totals may be incomplete',
        usageDayNames: 'Sun,Mon,Tue,Wed,Thu,Fri,Sat',
        usageTodayShort: 'Now',
      },
    };

    // Shared feature flags, refreshed from the Host settings on boot and after
    // every save in the settings panel. Components and listeners read these
    // live, so a toggle applies without re-registering slots.
    const featureFlags = {
      moreMenu: true,
      generate: true,
      optimize: true,
      history: true,
      sc: true,
      st: true,
      phrases: true,
      usage: true,
      openSidebar: true,
      autoSuggest: true,
      modeSwitch: true,
    };
    const modelOverride = { provider: '', model: '' };
    // apply() installs a hook so flag changes can (un)mount the caption menu.
    const runtime = { applyFlags: null };
    // Bridge to the mounted composer's official InputActions (setDraft…),
    // published by the auto-suggest ghost component through its slot props.
    // Writing the draft through it goes straight into the Lexical state
    // (discrete update, no native editing event), which keeps the text and
    // the editor selection consistent; execCommand-based writes stay as the
    // fallback for when no composer slot is mounted yet.
    const composerBridge = { inputActions: null };
    // Replace the whole composer draft through the bridge when available.
    function setComposerDraft(editor, text) {
      const actions = composerBridge.inputActions;
      if (actions && typeof actions.setDraft === 'function') {
        try {
          actions.setDraft(text);
          if (editor) editor.focus();
          return true;
        } catch (error) {
          console.warn('[dsh-tools] setDraft failed, falling back to execCommand:', error);
        }
      }
      return false;
    }
    // Set by registerScUi: re-evaluates the sidebarRightTabs type registration
    // against featureFlags.sc when settings change.
    let scFlagsHook = null;
    // Set by registerStUi: same hook for the shared-terminal tab.
    let stFlagsHook = null;

    // Quick-phrase store: shared by the composer bar and the settings editor,
    // so saving in ToolsPanel updates every mounted bar immediately.
    const phraseStore = {
      items: [],
      listeners: new Set(),
      set(items) {
        phraseStore.items = Array.isArray(items) ? items.filter((t) => typeof t === 'string') : [];
        for (const listener of phraseStore.listeners) listener();
      },
      subscribe(listener) {
        phraseStore.listeners.add(listener);
        return () => phraseStore.listeners.delete(listener);
      },
      snapshot() { return phraseStore.items; },
    };

    // ---- today's token usage (sidebar footer widget) ----
    //
    // SWR store fed by the Host RPC 'usage.today' (per-day token aggregate
    // over every logical session; see index.js for the fold semantics).
    // `usageCall` is bound by registerUsageWidget so the store also works
    // before/after slot teardown. State object is REPLACED (not mutated) on
    // every change so useSyncExternalStore sees a new snapshot reference.
    let usageCall = null;
    // `usageBeacon` (bound by apply) writes diagnostic tags to the host debug
    // log; usageStore lives at factory scope so it cannot see apply locals.
    let usageBeacon = null;
    const usageStore = {
      state: { status: 'idle', data: null, error: '', updatedAt: 0 },
      listeners: new Set(),
      _inflight: null,
      _slowTimer: 0,
      subscribe(listener) {
        usageStore.listeners.add(listener);
        return () => usageStore.listeners.delete(listener);
      },
      snapshot() { return usageStore.state; },
      _set(patch) {
        usageStore.state = { ...usageStore.state, ...patch };
        for (const listener of usageStore.listeners) listener();
      },
      /** Refresh if no data yet or older than maxAge; concurrent calls coalesce. */
      ensure(maxAge = 300_000) {
        const { status, data, updatedAt } = usageStore.state;
        if (status === 'ready' && data !== null && Date.now() - updatedAt < maxAge) return Promise.resolve();
        return usageStore.refresh(false);
      },
      refresh(force) {
        if (usageStore._inflight !== null) return usageStore._inflight;
        if (usageCall === null) {
          usageBeacon?.('usage-rpc-null');
          usageStore._set({ status: 'error', error: 'rpc unavailable' });
          return Promise.resolve();
        }
        // Loading state only matters when there is nothing to show yet —
        // otherwise keep the stale numbers on screen (no flashing).
        if (usageStore.state.data === null && usageStore._slowTimer === 0) {
          usageStore._slowTimer = setTimeout(() => {
            usageStore._slowTimer = 0;
            if (usageStore.state.data === null) usageStore._set({ status: 'loading' });
          }, 250);
        }
        const startedAt = Date.now();
        usageStore._inflight = usageCall('usage.today', { force: force === true }).then((result) => {
          if (result?.ok === true && result.value !== null && typeof result.value === 'object') {
            usageStore._set({ status: 'ready', data: result.value, error: '', updatedAt: Date.now() });
          } else {
            const err = result?.error;
            const message = typeof err?.message === 'string' && err.message !== '' ? err.message : 'usage.today failed';
            usageStore._set({ status: 'error', error: message, updatedAt: startedAt });
          }
          return result;
        }).catch((error) => {
          usageStore._set({ status: 'error', error: error?.message ?? String(error), updatedAt: startedAt });
          return null;
        }).finally(() => {
          usageStore._inflight = null;
          if (usageStore._slowTimer !== 0) {
            clearTimeout(usageStore._slowTimer);
            usageStore._slowTimer = 0;
          }
        });
        return usageStore._inflight;
      },
    };

    // 1234 → '1234'; 12_500 → '12.5K'; 1_250_000 → '1.25M' ('.0' trimmed).
    const formatTokens = (n) => {
      if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '—';
      if (n < 1000) return String(Math.round(n));
      const unit = n < 1e6 ? [1e3, 'K'] : n < 1e9 ? [1e6, 'M'] : [1e9, 'B'];
      const value = n / unit[0];
      const text = value >= 100 ? value.toFixed(0) : value.toFixed(2).replace(/\.?0+$/, '');
      return `${text}${unit[1]}`;
    };

    const MENU_CSS = [
      '.dsh-tools-menu{position:absolute;top:calc(var(--dsh-windows-titlebar-height,40px) - 4px);z-index:1200;min-width:250px;padding:6px;border-radius:10px;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l1);box-shadow:0 10px 30px rgba(0,0,0,.20);font:inherit;font-size:14px;color:var(--dsw-alias-label-primary);}',
      '.dsh-tools-menu *{box-sizing:border-box;font:inherit;}',
      '.dsh-tools-sep{height:1px;margin:6px 8px;background:var(--dsw-alias-border-l1);}',
      '.dsh-tools-hintInfo{color:var(--dsw-alias-label-secondary,inherit);}',
      '.dsh-tools-item{display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;border:0;border-radius:7px;background:transparent;color:inherit;font-size:14px;text-align:left;cursor:default;}',
      '.dsh-tools-item:hover:not(:disabled),.dsh-tools-item:focus-visible:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.16));outline:none;}',
      '.dsh-tools-itemGlyph{display:inline-flex;color:var(--dsw-alias-label-secondary);flex:none;}',
      '.dsh-tools-itemMain{display:flex;flex-direction:column;min-width:0;gap:1px;}',
      '.dsh-tools-itemTitle{white-space:nowrap;}',
      '.dsh-tools-itemHint{font-size:12px;color:var(--dsw-alias-state-warn-primary,#b8860b);white-space:nowrap;}',
      '.dsh-tools-strong{font-weight:600;}',
      '.dsh-tools-actions{display:flex;gap:8px;justify-content:flex-end;}',
      '.dsh-tools-btn{border:1px solid var(--dsw-alias-border-l2);background:transparent;color:inherit;border-radius:7px;padding:5px 13px;font-size:13px;cursor:default;}',
      '.dsh-tools-btn:hover{border-color:var(--dsw-alias-label-secondary);}',
      '.dsh-tools-status{display:flex;flex-direction:column;gap:7px;padding:10px 10px 8px;}',
      '.dsh-tools-statusTitle{display:flex;align-items:center;gap:9px;}',
      '.dsh-tools-errorText{font-size:12.5px;color:var(--dsw-alias-state-error-primary);word-break:break-word;}',
      '.dsh-tools-spin{animation:dsh-tools-rot 1s linear infinite;}',
      '@keyframes dsh-tools-rot{to{transform:rotate(360deg);}}',
    ].join('\n');

    const RESTART_GLYPH = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>';

    const GEN_CSS = [
      '.dsh-tools-gen{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 9px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;line-height:1;cursor:default;white-space:nowrap;}',
      '.dsh-tools-gen:hover:not(:disabled),.dsh-tools-gen:focus-visible:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.16));color:var(--dsw-alias-label-primary);outline:none;}',
      '.dsh-tools-gen:disabled{opacity:.6;}',
      '.dsh-tools-gen.is-error{color:var(--dsw-alias-state-error-primary);max-width:280px;overflow:hidden;text-overflow:ellipsis;}',
      '.dsh-tools-gen .dsh-tools-genIcon{display:inline-flex;flex:none;}',
      '.dsh-tools-gen.is-busy .dsh-tools-genIcon{animation:dsh-tools-rot 1s linear infinite;}',
      // Composer lock while draft/optimize streams (user request 2026-11-20):
      // the contenteditable stops accepting input and dims; buttons stay alive
      // so the state is visible, and the lock releases on success OR failure.
      '[data-composer-card][data-dsh-tools-locked] [contenteditable]{opacity:.5;pointer-events:none;}',
      // ---- auto suggested reply: grey ghost text over the empty composer ----
      // v0.9.0: mounted inside the composer's overlay anchor (position:absolute;
      // height:0), so the ghost is lifted to the editor's first text line
      // (8px card padding + 4px editor padding) and painted above the native
      // placeholder (z-index:1 — the anchor precedes the editor in DOM order).
      // It never takes events: Tab is handled by a document-level key listener.
      '.dsh-tools-ghost{position:absolute;top:12px;left:14px;right:8px;height:24px;display:flex;align-items:center;gap:8px;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-caption));background:var(--dsw-specific-input-major,transparent);pointer-events:none;user-select:none;z-index:1;font:inherit;white-space:nowrap;overflow:hidden;}',
      '.dsh-tools-ghost[hidden]{display:none;}',
      '.dsh-tools-ghostText{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.dsh-tools-ghostKey{flex:0 0 auto;font-size:11px;line-height:16px;padding:0 6px;border:1px solid var(--dsw-alias-border-l4,var(--dsw-alias-border-l2));border-radius:4px;color:var(--dsw-alias-label-caption,var(--dsw-alias-label-secondary));}',
      // ---- settings panel (settings.section slot) ----
      '.dsh-tools-panel{display:flex;flex-direction:column;gap:16px;font-size:14px;color:var(--dsw-alias-label-primary);}',
      '.dsh-tools-panel section{display:flex;flex-direction:column;gap:10px;}',
      '.dsh-tools-panel h4{margin:0;font-size:13.5px;font-weight:600;}',
      '.dsh-tools-panel p{margin:0;font-size:12.5px;color:var(--dsw-alias-label-secondary);}',
      '.dsh-tools-toggle{display:flex;align-items:center;gap:10px;padding:2px 0;}',
      '.dsh-tools-toggle input[type=checkbox]{accent-color:var(--dsw-alias-brand-primary,#3b82f6);width:16px;height:16px;flex:none;}',
      '.dsh-tools-radio{display:flex;align-items:center;gap:8px;padding:2px 0;}',
      '.dsh-tools-radio input[type=radio]{accent-color:var(--dsw-alias-brand-primary,#3b82f6);width:15px;height:15px;flex:none;}',
      '.dsh-tools-selects{display:flex;gap:10px;flex-wrap:wrap;padding-left:23px;}',
      '.dsh-tools-select{flex:1;min-width:180px;padding:6px 8px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2,transparent);color:inherit;font:inherit;font-size:13px;}',
      '.dsh-tools-panelFooter{display:flex;align-items:center;gap:12px;}',
      '.dsh-tools-primary{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-brand-primary,#3b82f6);color:#fff;border-radius:7px;padding:6px 16px;font-size:13px;cursor:default;}',
      '.dsh-tools-primary:disabled{opacity:.6;}',
      '.dsh-tools-note{font-size:12.5px;color:var(--dsw-alias-label-secondary);}',
      '.dsh-tools-note.is-error{color:var(--dsw-alias-state-error-primary);}',
      // ---- quick phrases row (mounted in flow inside the composer card) ----
      // v0.6.7: the row renders in normal flow inside the composer card,
      // directly above the draft editor. It used to float above the card
      // through the overlay anchor (bottom:100% + gap), but that band is
      // shared with DSH popup shells and still read as overlapping the card
      // edge (user feedback 2026-11-23: "感觉没变化").
      '.dsh-tools-phraseBar{display:flex;gap:6px;padding:6px 12px 0;overflow-x:auto;scrollbar-width:none;}',
      '.dsh-tools-phraseBar::-webkit-scrollbar{display:none;}',
      '.dsh-tools-phrase{flex:none;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;height:24px;padding:0 11px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsh-specific-input-major,var(--dsw-alias-bg-layer-1,#fff));box-shadow:var(--dsw-elevation-soft,none);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:22px;cursor:pointer;}',
      '.dsh-tools-phrase:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-brand-primary,#3b82f6);}',
      '.dsh-tools-phrase:focus-visible{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-brand-primary,#3b82f6);outline:2px solid var(--dsw-alias-brand-primary,#3b82f6);outline-offset:1px;}',
      '.dsh-tools-phrase:active{filter:brightness(.95);}',
      // ---- quick phrases editor (settings panel section) ----
      '.dsh-tools-phraseRow{display:flex;align-items:center;gap:8px;}',
      '.dsh-tools-phraseInput{flex:1;min-width:0;padding:6px 9px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2,transparent);color:inherit;font:inherit;font-size:13px;}',
    ].join('\n');

    const GEN_GLYPH = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/></svg>';

    const OPT_GLYPH = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 4V2"/><path d="M15 16v-2"/><path d="M8 9h2"/><path d="M20 9h2"/><path d="M17.8 11.8L19 13"/><path d="M15 9h0"/><path d="M17.8 6.2L19 5"/><path d="m3 21 9-9"/><path d="M12.2 6.2L11 5"/></svg>';

    const SC_GLYPH = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>';
    // v0.7.11: push = upload-style arrow (arrow up out of the tray) — the
    // previous two-arrow loop glyph read as "refresh" at 13px (user request).
    const SC_PUSH_GLYPH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>';
    const SC_REFRESH_GLYPH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>';
    // v0.7.9 diff-layout toggle: split = vertical divider (side-by-side),
    // unified = horizontal divider (rows).
    const SC_COLS_GLYPH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="12" y1="3" x2="12" y2="21"/></svg>';
    const SC_ROWS_GLYPH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="12" x2="21" y2="12"/></svg>';
    const SC_CLOSE_GLYPH = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    // v0.8.1 process console: square "stop" for terminating a running child.
    const SC_STOP_GLYPH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>';
    const SC_CHEVRON_GLYPH = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
    const SC_PLUS_GLYPH = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
    const SC_SPARK_GLYPH = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/></svg>';
    // v0.8.4 commit = check mark ("this is done, land it").
    const SC_COMMIT_GLYPH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';
    const SC_PULL_GLYPH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
    const SC_DB_GLYPH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>';
    const SC_REVERT_GLYPH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>';
    const SC_REVERT_SM_GLYPH = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>';

    const SC_CSS = [
      // tab body inside the right-sidebar pane (sidebar.right.pane.tab slot);
      // the pane provides the box, this fills it edge to edge.
      '.dsh-tools-scTab{display:flex;flex-direction:column;height:100%;min-height:0;font-size:13.5px;color:var(--dsw-alias-label-primary);}',
      '.dsh-tools-scHeader{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none;}',
      '.dsh-tools-scHeaderTitle{display:flex;align-items:center;gap:8px;font-weight:600;font-size:14px;flex:1;min-width:0;}',
      // v0.7.5 update bar: 更新代码 / 更新数据库 sweep EVERY listed repository.
      '.dsh-tools-scNoteRow{display:flex;align-items:center;padding:6px 14px;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none;}',
      '.dsh-tools-scBatchNote{min-width:0;font-size:11.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.dsh-tools-scIconBtn{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;flex:none;transition:background-color 120ms ease,color 120ms ease;}',
      '.dsh-tools-scIconBtn:hover:not(:disabled),.dsh-tools-scIconBtn:focus-visible:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.16));color:var(--dsw-alias-label-primary);outline:none;}',
      '.dsh-tools-scIconBtn:active:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.3));}',
      '.dsh-tools-scIconBtn:disabled{opacity:.55;}',
      '.dsh-tools-scBody{flex:1;overflow-y:auto;padding:8px 8px 16px;}',
      '.dsh-tools-scState{display:flex;flex-direction:column;gap:8px;padding:18px 10px;color:var(--dsw-alias-label-secondary);}',
      '.dsh-tools-scGroup{margin:4px 0 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:9px;overflow:hidden;background:var(--dsw-alias-bg-layer-2,transparent);}',
      '.dsh-tools-scGroupHead{display:flex;align-items:center;gap:7px;padding:7px 10px;background:transparent;}',
      '.dsh-tools-scGroupHeadMain{flex:1;min-width:0;display:flex;align-items:center;gap:7px;background:transparent;border:0;padding:2px 4px;border-radius:5px;color:inherit;font:inherit;text-align:left;cursor:pointer;}',
      '.dsh-tools-scGroupHeadMain:hover,.dsh-tools-scGroupHeadMain:focus-visible{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12));outline:none;}',
      '.dsh-tools-scRepoName{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.dsh-tools-scBranch{font-size:11.5px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));border-radius:5px;padding:1px 6px;white-space:nowrap;max-width:110px;overflow:hidden;text-overflow:ellipsis;flex:none;}',
      '.dsh-tools-scCount{font-size:11.5px;color:var(--dsw-alias-label-secondary);flex:none;}',
      '.dsh-tools-scChev{display:inline-flex;flex:none;color:var(--dsw-alias-label-secondary);transition:transform 150ms ease;}',
      // v0.7.8 default icon wrapper: svg as block inside a centered flex box
      // kills baseline alignment (no descender gap, true optical centering).
      '.dsh-tools-scIco{display:inline-flex;align-items:center;justify-content:center;flex:none;line-height:0;}',
      '.dsh-tools-scIco svg{display:block;}',
      '.dsh-tools-scChev.is-open{transform:rotate(180deg);}',
      '.dsh-tools-scMini{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 7px;border:1px solid var(--dsw-alias-border-l2);border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:11.5px;cursor:pointer;flex:none;white-space:nowrap;transition:color 120ms ease,border-color 120ms ease,background-color 120ms ease;}',
      '.dsh-tools-scMini:hover:not(:disabled),.dsh-tools-scMini:focus-visible:not(:disabled){color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-secondary);outline:none;}',
      '.dsh-tools-scMini:active:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.16));}',
      '.dsh-tools-scMini:disabled{opacity:.55;}',
      '.dsh-tools-scVDiv{width:1px;height:16px;background:var(--dsw-alias-border-l2);flex:none;}',
      '.dsh-tools-scFiles{display:flex;flex-direction:column;}',
      '.dsh-tools-scFile{display:flex;align-items:center;gap:7px;padding:3px 10px 3px 12px;cursor:default;content-visibility:auto;contain-intrinsic-size:auto 26px;}',
      '.dsh-tools-scFile:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12));}',
      '.dsh-tools-scFile input[type=checkbox]{accent-color:var(--dsw-alias-brand-primary,#3b82f6);width:14px;height:14px;flex:none;margin:0;}',
      '.dsh-tools-scFileMain{flex:1;min-width:0;background:transparent;border:0;padding:2px 3px;border-radius:4px;color:inherit;font:inherit;text-align:left;cursor:pointer;overflow:hidden;}',
      '.dsh-tools-scFileMain:hover,.dsh-tools-scFileMain:focus-visible{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));outline:none;}',
      '.dsh-tools-scFileName{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.dsh-tools-scFileDir{display:block;font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.dsh-tools-scBadge{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:4px;font-size:10.5px;font-weight:700;flex:none;}',
      '.dsh-tools-scBadge.is-A{color:var(--dsw-alias-state-success-primary,#3fb950);background:rgba(63,185,80,.14);}',
      '.dsh-tools-scBadge.is-M{color:var(--dsw-alias-brand-primary,#3b82f6);background:rgba(59,130,246,.14);}',
      '.dsh-tools-scBadge.is-D{color:var(--dsw-alias-state-error-primary,#f85149);background:rgba(248,81,73,.14);}',
      '.dsh-tools-scBadge.is-R{color:var(--dsw-alias-state-warn-primary,#d29922);background:rgba(210,153,34,.14);}',
      '.dsh-tools-scFile.is-selected{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.10));}',
      '.dsh-tools-scDiff{margin:0;padding:6px 10px;font-family:var(--dsh-alias-font-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-size:11.5px;line-height:1.55;background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.18));overflow-x:auto;white-space:pre;border-top:1px solid var(--dsw-alias-border-l1);max-height:300px;overflow-y:auto;}',
      '.dsh-tools-scDiff .dsh-tools-dl{display:block;}',
      '.dsh-tools-scDiff .dsh-tools-dl.is-add{color:var(--dsw-alias-state-success-primary,#3fb950);}',
      '.dsh-tools-scDiff .dsh-tools-dl.is-del{color:var(--dsw-alias-state-error-primary,#f85149);}',
      '.dsh-tools-scDiff .dsh-tools-dl.is-hunk{color:var(--dsw-alias-label-secondary);font-size:10.5px;}',
      // v0.7.9 diff-layout toggle: slim bar above the diff with the switch,
      // then either the classic unified <pre> or a side-by-side grid.
      '.dsh-tools-scDiffBar{display:flex;justify-content:flex-end;align-items:center;padding:3px 10px;border-top:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.18));}',
      // v0.12.1 image previews: before/after cells on a checkerboard (so
      // transparency reads), click → full-window zoom overlay.
      '.dsh-tools-scImageView{display:flex;flex-wrap:wrap;gap:8px;padding:8px 10px;border-top:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.18));}',
      '.dsh-tools-scImageCell{flex:1 1 200px;min-width:0;display:flex;flex-direction:column;gap:4px;}',
      '.dsh-tools-scImageLabel{font-size:10.5px;color:var(--dsw-alias-label-secondary);display:flex;justify-content:space-between;gap:6px;font-variant-numeric:tabular-nums;}',
      '.dsh-tools-scImageBtn{display:block;width:100%;padding:0;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:repeating-conic-gradient(rgba(128,128,128,.14) 0% 25%,transparent 0% 50%) 50% / 14px 14px;cursor:zoom-in;overflow:hidden;line-height:0;}',
      '.dsh-tools-scImageBtn:hover{border-color:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.3));}',
      '.dsh-tools-scImage{display:block;max-width:100%;max-height:320px;margin:0 auto;object-fit:contain;}',
      '.dsh-tools-scImageNote{padding:10px;font-size:11.5px;color:var(--dsw-alias-label-secondary);}',
      '.dsh-tools-scZoom{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.84);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;cursor:zoom-out;overflow:auto;}',
      '.dsh-tools-scZoom.is-actual{align-items:flex-start;justify-content:flex-start;}',
      '.dsh-tools-scZoomBar{position:sticky;top:0;z-index:1;display:flex;align-items:center;gap:8px;padding:8px 12px;color:#eee;font-size:12px;cursor:default;background:rgba(0,0,0,.6);border-radius:8px;}',
      '.dsh-tools-scZoomBar .dsh-tools-scMini{background:rgba(255,255,255,.14);color:#fff;border-color:transparent;}',
      '.dsh-tools-scZoomImg{max-width:calc(100vw - 48px);max-height:calc(100vh - 110px);object-fit:contain;cursor:zoom-in;background:repeating-conic-gradient(rgba(128,128,128,.14) 0% 25%,transparent 0% 50%) 50% / 14px 14px;}',
      '.dsh-tools-scZoom.is-actual .dsh-tools-scZoomImg{max-width:none;max-height:none;}',
      // v0.7.10 VSCode-style: full-row tint backgrounds + inset edge markers
      // instead of text color alone. The rgba tints are deliberately not
      // theme tokens — they must read on both light and dark aliases the way
      // editor diff views do (state colors stay tokenized for the text).
      '.dsh-tools-scDiff .dsh-tools-dl.is-add{color:var(--dsw-alias-state-success-primary,#3fb950);background:rgba(63,185,80,.10);margin:0 -10px;padding:0 10px;}',
      '.dsh-tools-scDiff .dsh-tools-dl.is-del{color:var(--dsw-alias-state-error-primary,#f85149);background:rgba(248,81,73,.10);margin:0 -10px;padding:0 10px;}',
      '.dsh-tools-scDiffSplit{border-top:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.18));max-height:300px;overflow:auto;display:grid;grid-template-columns:4ch minmax(0,1fr) 4ch minmax(0,1fr);font-family:var(--dsh-alias-font-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-size:11.5px;line-height:1.55;}',
      '.dsh-tools-scDiffSplit .dsh-tools-dh{grid-column:1 / -1;color:var(--dsw-alias-label-secondary);padding:0 10px;white-space:pre;font-size:10.5px;line-height:1.9;background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));}',
      '.dsh-tools-scDiffSplit .dsh-tools-dno{color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.75));text-align:right;padding:0 4px 0 6px;user-select:none;font-variant-numeric:tabular-nums;}',
      '.dsh-tools-scDiffSplit .dsh-tools-dno.is-new{border-left:1px solid var(--dsw-alias-border-l1);}',
      '.dsh-tools-scDiffSplit .dsh-tools-dc{white-space:pre-wrap;overflow-wrap:anywhere;padding-right:8px;content-visibility:auto;contain-intrinsic-size:auto 18px;}',
      '.dsh-tools-scDiffSplit .dsh-tools-dc.is-add{color:var(--dsw-alias-state-success-primary,#3fb950);background:rgba(63,185,80,.10);box-shadow:inset 2px 0 0 rgba(63,185,80,.55);}',
      '.dsh-tools-scDiffSplit .dsh-tools-dc.is-del{color:var(--dsw-alias-state-error-primary,#f85149);background:rgba(248,81,73,.10);box-shadow:inset 2px 0 0 rgba(248,81,73,.55);}',
      // v0.8.1 process console: embedded terminal-style block inside a repo
      // group — head (command + state + stop/close), streamed output, stdin
      // input row while running, smart action buttons after a failure.
      '.dsh-tools-scConsole{display:flex;flex-direction:column;margin:8px 12px 2px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;overflow:hidden;background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.18));}',
      '.dsh-tools-scConsoleHead{display:flex;align-items:center;gap:8px;padding:2px 4px 2px 10px;background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.10));}',
      '.dsh-tools-scConsoleCmd{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--dsh-alias-font-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-size:10.5px;color:var(--dsw-alias-label-secondary);}',
      '.dsh-tools-scConsoleState{flex:none;font-size:10.5px;color:var(--dsw-alias-label-secondary);}',
      '.dsh-tools-scConsoleState.is-run{color:var(--dsw-alias-brand-primary,#3b82f6);}',
      '.dsh-tools-scConsoleState.is-ok{color:var(--dsw-alias-state-success-primary,#3fb950);}',
      '.dsh-tools-scConsoleState.is-err{color:var(--dsw-alias-state-error-primary,#f85149);}',
      '.dsh-tools-scConsoleOut{margin:0;padding:6px 10px;max-height:220px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-family:var(--dsh-alias-font-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-size:11px;line-height:1.5;}',
      '.dsh-tools-scConsoleInput{display:flex;gap:6px;align-items:center;padding:4px 8px 4px 10px;border-top:1px solid var(--dsw-alias-border-l1);}',
      '.dsh-tools-scConsoleInput input{flex:1;min-width:0;height:24px;padding:0 7px;border-radius:5px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:inherit;font-family:var(--dsh-alias-font-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-size:11px;}',
      '.dsh-tools-scConsoleInput input:focus-visible{outline:none;border-color:var(--dsw-alias-brand-primary,#3b82f6);}',
      '.dsh-tools-scConsoleActions{display:flex;flex-wrap:wrap;gap:6px;padding:6px 10px;border-top:1px solid var(--dsw-alias-border-l1);}',
      '.dsh-tools-scMini.is-danger{color:var(--dsw-alias-state-error-primary,#f85149);}',
      '.dsh-tools-scCommitBar{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-top:1px solid var(--dsw-alias-border-l1);}',
      '.dsh-tools-scMsgRow{display:flex;gap:6px;align-items:flex-start;}',
      '.dsh-tools-scMsg{flex:1;min-width:0;resize:vertical;min-height:34px;max-height:110px;padding:6px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2,transparent);color:inherit;font:inherit;font-size:12.5px;}',
      '.dsh-tools-scMsg:focus-visible{outline:none;border-color:var(--dsw-alias-brand-primary,#3b82f6);}',
      '.dsh-tools-scActions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;}',
      '.dsh-tools-scBtn{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 11px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:inherit;font-size:12.5px;cursor:default;}',
      '.dsh-tools-scBtn:hover:not(:disabled){border-color:var(--dsw-alias-label-secondary);}',
      '.dsh-tools-scBtn:disabled{opacity:.55;}',
      '.dsh-tools-scBtn.is-primary{background:var(--dsw-alias-brand-primary,#3b82f6);border-color:transparent;color:#fff;}',
      '.dsh-tools-scBtn.is-primary:disabled{opacity:.6;}',
      '.dsh-tools-scBtn.is-danger{color:var(--dsw-alias-state-error-primary,#f85149);border-color:rgba(248,81,73,.45);}',
      '.dsh-tools-scBtn.is-danger:hover:not(:disabled){border-color:var(--dsw-alias-state-error-primary,#f85149);background:rgba(248,81,73,.08);}',
      '.dsh-tools-scFileRevert{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;flex:none;opacity:0;transition:opacity 120ms ease,color 120ms ease,background-color 120ms ease;}',
      '.dsh-tools-scFile:hover .dsh-tools-scFileRevert,.dsh-tools-scFileRevert:focus-visible{opacity:1;}',
      '.dsh-tools-scFileRevert:hover{color:var(--dsw-alias-state-error-primary,#f85149);background:rgba(248,81,73,.10);}',
      '.dsh-tools-scModalWrap{position:fixed;inset:0;z-index:2100;display:flex;align-items:center;justify-content:center;background:rgba(15,17,23,.40);}',
      '.dsh-tools-scModal{width:min(420px,calc(100vw - 48px));display:flex;flex-direction:column;gap:10px;padding:16px;border-radius:12px;background:var(--dsw-alias-bg-overlay,#242428);border:1px solid var(--dsw-alias-border-l1);box-shadow:0 12px 32px rgba(15,17,23,.24);font:inherit;font-size:12.5px;color:var(--dsw-alias-label-primary);}',
      '.dsh-tools-scModalTitle{font-size:13.5px;font-weight:600;}',
      '.dsh-tools-scModalHead{font-weight:600;}',
      '.dsh-tools-scModalHead.is-del{color:var(--dsw-alias-state-error-primary,#f85149);}',
      '.dsh-tools-scModalList{display:flex;flex-direction:column;gap:4px;max-height:180px;overflow:auto;padding:8px 10px;border-radius:8px;background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.10));font-family:var(--dsw-alias-font-family-mono,monospace);font-size:11.5px;word-break:break-all;}',
      '.dsh-tools-scModalList .is-del{color:var(--dsw-alias-state-error-primary,#f85149);}',
      '.dsh-tools-scModalList .is-dim{color:var(--dsw-alias-label-secondary);}',
      '.dsh-tools-scModalActions{display:flex;gap:8px;justify-content:flex-end;}',
      '.dsh-tools-scNote{font-size:11.5px;color:var(--dsw-alias-label-secondary);min-width:0;word-break:break-word;}',
      '.dsh-tools-scNote.is-dim{color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));opacity:.75;font-family:var(--dsw-alias-font-family-mono,monospace);}',
      '.dsh-tools-scNote.is-error{color:var(--dsw-alias-state-error-primary);}',
      '.dsh-tools-scNote.is-ok{color:var(--dsw-alias-state-success-primary,#3fb950);}',
      '.dsh-tools-scFootHint{padding:2px 12px 0;font-size:11px;color:var(--dsw-alias-label-secondary);flex:none;}',
      '.dsh-tools-scRootRow{display:flex;align-items:center;gap:8px;padding:2px 0;}',
      '.dsh-tools-scRootPath{flex:1;min-width:0;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;direction:rtl;text-align:left;}',
        '.dsh-tools-scRootRemove{display:inline-flex;align-items:center;height:22px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:11.5px;cursor:default;flex:none;}',
        '.dsh-tools-scRootRemove:hover{color:var(--dsw-alias-state-error-primary);border-color:currentColor;}',
      ].join('\n');

    // Idempotent style injection that also survives client HMR: when the plugin
    // is re-applied, the old <style> element is still in the document, so an
    // "exists → return" guard would keep stale CSS forever. Refresh the text
    // when it differs instead of bailing out.
    function upsertStyle(id, css) {
      let style = document.getElementById(id);
      if (style === null) {
        style = document.createElement('style');
        style.id = id;
        (document.head ?? document.documentElement).appendChild(style);
      }
      if (style.textContent !== css) style.textContent = css;
    }

    function ensureScStyles() {
      upsertStyle('dsh-tools-sc-styles', SC_CSS);
    }

    // Bolt: energy/usage meter for the sidebar footer widget (drawn inside a
    // 20px icon box so it sits on the same optical line as neighbouring buttons).
    const USAGE_GLYPH = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12z"/></svg>';

    const USAGE_REFRESH_GLYPH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>';

    // Sidebar footer chip (sidebar.footer.action renders its occupants in a
    // horizontal flex row; wide = expanded sidebar, !wide = 56px rail) plus
    // the detail popover it opens (body-level fixed panel).
    // the detail popover it opens (body-level fixed panel).
    //
    // Metrics deliberately mirror the other footer action buttons in that row
    // (dsh-mneko-footer-btn: 36px tall, 10px padding/radius, 13px/500 label,
    // 8px gap, 20px icon box, hover wash, trailing status dot) so the row
    // reads as one family instead of two unrelated widgets.
    const USAGE_CSS = [
      '.dsh-tools-usageChip{display:inline-flex;align-items:center;gap:8px;height:36px;padding:0 10px;border:0;border-radius:10px;background:transparent;color:var(--dsw-alias-label-secondary,#5f6368);font-family:var(--dsw-font-family,-apple-system,BlinkMacSystemFont,"SF Pro Text",sans-serif);font-size:13px;font-weight:500;cursor:pointer;white-space:nowrap;position:relative;text-align:left;transition:background-color 140ms ease,color 140ms ease;}',
      '.dsh-tools-usageChip:hover,.dsh-tools-usageChip:focus-visible{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05));color:var(--dsw-alias-label-primary,#1f1f1f);outline:none;}',
      '.dsh-tools-usageChip:focus-visible{box-shadow:0 0 0 2px var(--dsw-alias-brand-primary,#3b82f6);}',
      '.dsh-tools-usageChip.is-open{background:var(--dsw-alias-interactive-bg-hover,rgba(69,117,180,.1));color:var(--dsw-alias-label-primary,#1f1f1f);}',
      '.dsh-tools-usageChipIcon{position:relative;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;flex:none;color:inherit;}',
      '.dsh-tools-usageChipIcon.is-error{color:var(--dsw-alias-state-warn-primary,#d29922);}',
      '.dsh-tools-usageChipLabel{flex:none;min-width:0;color:inherit;}',
      '.dsh-tools-usageChipValue{font-family:var(--dsw-alias-font-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-size:12.5px;font-weight:500;color:var(--dsw-alias-label-primary,#1f1f1f);font-variant-numeric:tabular-nums;}',
      '.dsh-tools-usageChipValue.is-empty{color:var(--dsw-alias-label-tertiary,#9aa0a6);}',
      '.dsh-tools-usageChipValue.is-error{color:var(--dsw-alias-state-warn-primary,#d29922);}',
      // trailing status dot, same size/colours as the neighbours' dots
      '.dsh-tools-usageChipDot{width:6.5px;height:6.5px;border-radius:9999px;background:var(--dsw-alias-label-tertiary,#9aa0a6);flex:none;transition:background-color 180ms ease,box-shadow 180ms ease;}',
      '.dsh-tools-usageChipDot.is-live{background:var(--dsw-alias-state-success-primary,#34a853);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-state-success-primary,#34a853) 24%,transparent);}',
      '.dsh-tools-usageChipDot.is-error{background:var(--dsw-alias-state-warn-primary,#d29922);}',
      // rail (collapsed sidebar): icon-only square with the same 36px footprint
      '.dsh-tools-usageChip.is-rail{width:36px;height:36px;justify-content:center;padding:0;margin:0 auto;}',
      // ---- popover (fixed, body-level) — theme-adaptive data card ----
      '.dsh-tools-usagePop{--u-line:var(--dsw-alias-border-l1,rgba(128,128,128,.24));--u-fill:rgba(128,128,128,.07);--u-fill:color-mix(in srgb,var(--dsw-alias-label-primary,#8f8f96) 7%,transparent);--u-bar:rgba(128,128,128,.32);--u-bar:color-mix(in srgb,var(--dsw-alias-label-primary,#8f8f96) 26%,transparent);--u-in:#0284c7;--u-out:#d97706;--u-cr:var(--dsw-alias-brand-primary,#3b82f6);--u-cw:#7c3aed;position:fixed;z-index:2000;width:280px;padding:16px 16px 12px;border-radius:14px;background:var(--dsw-alias-bg-overlay,#232327);border:1px solid var(--u-line);box-shadow:0 12px 32px rgba(15,17,23,.16),0 2px 6px rgba(15,17,23,.08);font:inherit;font-size:12.5px;color:var(--dsw-alias-label-primary,#f2f2f2);animation:dsh-tools-usageIn 180ms cubic-bezier(.16,1,.3,1);}',
      '@keyframes dsh-tools-usageIn{from{opacity:0;transform:translateY(6px) scale(.98);}to{opacity:1;transform:none;}}',
      '@media (prefers-reduced-motion: reduce){.dsh-tools-usagePop{animation:none;}}',
      '.dsh-tools-usagePop *{box-sizing:border-box;}',
      '.dsh-tools-usageEyebrow{margin-bottom:5px;font-size:10.5px;font-weight:600;letter-spacing:.06em;color:var(--dsw-alias-label-tertiary,#78787f);}',
      '.dsh-tools-usageHead{display:flex;align-items:flex-end;justify-content:space-between;gap:10px;}',
      '.dsh-tools-usageTotal{font-family:var(--dsh-alias-font-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-size:24px;line-height:1.05;font-weight:600;letter-spacing:-.01em;font-variant-numeric:tabular-nums;}',
      '.dsh-tools-usageDelta{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:999px;font-size:10.5px;font-weight:600;font-variant-numeric:tabular-nums;background:rgba(128,128,128,.12);background:color-mix(in srgb,currentColor 11%,transparent);}',
      '.dsh-tools-usageDelta.is-up{color:#dc2626;}',
      '.dsh-tools-usageDelta.is-down{color:#16a34a;}',
      '.dsh-tools-usageComp{display:flex;gap:2px;height:8px;margin:14px 0 4px;}',
      '.dsh-tools-usageCompSeg{flex:none;min-width:0;border-radius:999px;transition:width 420ms cubic-bezier(.16,1,.3,1);}',
      '.dsh-tools-usageBuckets{display:flex;flex-direction:column;gap:1px;}',
      '.dsh-tools-usageBucketRow{display:flex;align-items:center;gap:8px;height:24px;padding:0 6px;margin:0 -6px;border-radius:7px;}',
      '.dsh-tools-usageBucketRow:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12));}',
      '.dsh-tools-usageDot{width:8px;height:8px;border-radius:3px;flex:none;}',
      '.dsh-tools-usageBucketName{flex:1;min-width:0;color:var(--dsw-alias-label-secondary,#a8a8ad);font-size:12px;}',
      '.dsh-tools-usageBucketValue{flex:none;font-family:var(--dsw-alias-font-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-size:12px;font-variant-numeric:tabular-nums;}',
      '.dsh-tools-usageBucketShare{width:44px;flex:none;text-align:right;color:var(--dsw-alias-label-tertiary,#78787f);font-size:11px;font-variant-numeric:tabular-nums;}',
      '.dsh-tools-usageStats{display:flex;gap:8px;margin:12px 0 0;}',
      '.dsh-tools-usageStat{flex:1;min-width:0;padding:8px 10px;border-radius:10px;background:var(--u-fill);}',
      '.dsh-tools-usageStatValue{font-family:var(--dsh-alias-font-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-size:14px;font-weight:600;font-variant-numeric:tabular-nums;}',
      '.dsh-tools-usageStatLabel{margin-top:1px;font-size:10.5px;color:var(--dsw-alias-label-tertiary,#78787f);}',
      '.dsh-tools-usageChartTitle{margin:14px 0 7px;font-size:10.5px;font-weight:600;letter-spacing:.06em;color:var(--dsw-alias-label-tertiary,#78787f);}',
      '.dsh-tools-usageChart{display:flex;flex-direction:column;}',
      '.dsh-tools-usageChartRow{position:relative;display:flex;align-items:flex-end;gap:6px;height:44px;padding-bottom:5px;border-bottom:1px solid var(--u-line);}',
      '.dsh-tools-usageCol{flex:1;display:flex;align-items:flex-end;justify-content:center;height:100%;min-width:0;}',
      '.dsh-tools-usageColBar{width:100%;max-width:18px;min-height:3px;border-radius:4px 4px 2px 2px;background:var(--u-bar);transition:height 300ms cubic-bezier(.16,1,.3,1);}',
      '.dsh-tools-usageCol.is-today .dsh-tools-usageColBar{background:var(--dsw-alias-brand-primary,#3b82f6);box-shadow:0 0 10px rgba(59,130,246,.35);}',
      '.dsh-tools-usageCol:hover .dsh-tools-usageColBar{filter:brightness(1.45);}',
      '.dsh-tools-usageChartTags{display:flex;gap:6px;margin-top:4px;}',
      '.dsh-tools-usageColTag{flex:1;min-width:0;text-align:center;font-size:9.5px;line-height:1;color:var(--dsw-alias-label-tertiary,#78787f);font-variant-numeric:tabular-nums;}',
      '.dsh-tools-usageColTag.is-today{color:var(--dsw-alias-label-secondary,#a8a8ad);font-weight:600;}',
      '.dsh-tools-usageTip{position:absolute;bottom:calc(100% + 9px);left:0;transform:translateX(-50%);padding:5px 9px;border-radius:7px;background:var(--dsw-alias-bg-overlay,#242428);border:1px solid var(--u-line);box-shadow:0 4px 14px rgba(15,17,23,.18);white-space:nowrap;font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-primary,#f2f2f2);pointer-events:none;opacity:0;transition:opacity 120ms ease;z-index:3;}',
      '.dsh-tools-usageTip.is-open{opacity:1;}',
      '.dsh-tools-usageTipDate{color:var(--dsw-alias-label-tertiary,#78787f);font-size:10.5px;}',
      '.dsh-tools-usageTipValue{font-family:var(--dsw-alias-font-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-weight:600;}',
      '.dsh-tools-usageTipValue .dsh-tools-usageTipReq{margin-left:6px;color:var(--dsw-alias-label-secondary,#a8a8ad);font-weight:400;}',
      '.dsh-tools-usageFoot{display:flex;align-items:center;gap:6px;margin-top:12px;padding-top:9px;border-top:1px solid var(--u-line);color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));font-size:11px;}',
      '.dsh-tools-usageStamp{flex:1;min-width:0;}',
      '.dsh-tools-usageRefresh{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:default;flex:none;}',
      '.dsh-tools-usageRefresh:hover:not(:disabled),.dsh-tools-usageRefresh:focus-visible:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.16));color:var(--dsw-alias-label-primary);outline:none;}',
      '.dsh-tools-usageRefresh:disabled{opacity:.5;}',
      '.dsh-tools-usageRefresh.is-busy svg{animation:dsh-tools-rot 1s linear infinite;}',
      '.dsh-tools-usageWarn{margin-top:6px;color:var(--dsw-alias-state-warn-primary,#d29922);font-size:11px;}',
      '.dsh-tools-usageState{display:flex;flex-direction:column;gap:8px;padding:10px 2px 6px;color:var(--dsw-alias-label-secondary);}',
      '.dsh-tools-usageStateText{font-size:12px;}',
      '.dsh-tools-usageRetry{align-self:flex-start;height:24px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:transparent;color:inherit;font-size:11.5px;cursor:default;}',
      '.dsh-tools-usageRetry:hover{border-color:var(--dsw-alias-label-secondary);color:var(--dsw-alias-label-primary);}',
      '.dsh-tools-usageSkel{display:flex;flex-direction:column;gap:8px;padding:4px 0;}',
      '.dsh-tools-usageSkelBar{height:10px;border-radius:5px;background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.18));animation:dsh-tools-usagePulse 1.2s ease-in-out infinite;}',
      '.dsh-tools-usageSkelBar:nth-child(2){width:78%;animation-delay:.12s;}',
      '.dsh-tools-usageSkelBar:nth-child(3){width:56%;animation-delay:.24s;}',
      '@keyframes dsh-tools-usagePulse{0%,100%{opacity:.45;}50%{opacity:.9;}}',
      '@media (prefers-reduced-motion: reduce){.dsh-tools-usageCompSeg,.dsh-tools-usageColBar,.dsh-tools-usageTip{transition:none;}.dsh-tools-usageSkelBar{animation:none;}}',
    ].join('\n');

    // ---- mode switch (header chip + portaled menu) ----
    //
    // Occupies conversation.session.header.actions right after the built-in
    // agent-preset label. The header clips overflow, so the menu portals to
    // <body> and is positioned from the chip's bounding rect.
    const MODE_GLYPH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 3h5v5"/><path d="M8 21H3v-5"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/></svg>';
    const MODE_CHEVRON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
    const MODE_CHECK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
    // The menu mirrors DSH's own dropdown (ui-primitives Menu + the agent-preset
    // picker's rows): a borderless translucent card with the elevation shadow,
    // 34px rows at 13px/20px with a 12px/16px caption, and a trailing check as
    // the only mark of the current row — no fill, no pill.
    const MODE_CSS = [
      '.dsh-tools-modeChip{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 8px;border:0;border-radius:var(--dsw-radius-md,6px);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1;white-space:nowrap;cursor:pointer;transition:background 120ms ease,color 120ms ease;}',
      '.dsh-tools-modeChip:hover,.dsh-tools-modeChip:focus-visible,.dsh-tools-modeChip[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));color:var(--dsw-alias-label-primary);outline:none;}',
      '.dsh-tools-modeChip:focus-visible{box-shadow:0 0 0 2px var(--dsw-alias-brand-primary,#3b82f6);}',
      '.dsh-tools-modeChipIcon{display:inline-flex;flex:none;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));}',
      '.dsh-tools-modeChip:hover .dsh-tools-modeChipIcon,.dsh-tools-modeChip[aria-expanded="true"] .dsh-tools-modeChipIcon{color:inherit;}',
      '.dsh-tools-modeChipChevron{display:inline-flex;flex:none;opacity:.7;transition:transform 160ms ease;}',
      '.dsh-tools-modeChip[aria-expanded="true"] .dsh-tools-modeChipChevron{transform:rotate(180deg);}',
      '.dsh-tools-modeChip.is-busy .dsh-tools-modeChipIcon{animation:dsh-tools-modeRot 1s linear infinite;}',
      '@keyframes dsh-tools-modeRot{to{transform:rotate(360deg);}}',
      // ---- menu (fixed, body-level) ----
      '.dsh-tools-modeMenu{--m-line:var(--dsw-alias-border-l2,rgba(128,128,128,.28));--dsw-elevation-stroke-color:var(--dsw-alias-border-l1,rgba(128,128,128,.24));position:fixed;z-index:2000;box-sizing:border-box;display:flex;flex-direction:column;gap:0;min-width:224px;max-width:min(288px,calc(100vw - 24px));padding:4px;border:0;border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-overlay,#232327));-webkit-backdrop-filter:var(--dsw-menu-backdrop-filter,none);backdrop-filter:var(--dsw-menu-backdrop-filter,none);box-shadow:var(--dsw-elevation-prominent,0 12px 32px rgba(15,17,23,.16),0 2px 6px rgba(15,17,23,.08));isolation:isolate;font:inherit;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary,#f2f2f2);animation:dsh-tools-modeIn 80ms ease-out;}',
      '.dsh-tools-modeMenu *{box-sizing:border-box;}',
      '@keyframes dsh-tools-modeIn{from{opacity:0;}to{opacity:1;}}',
      '@media (prefers-reduced-motion: reduce){.dsh-tools-modeMenu,.dsh-tools-modeNotice{animation:none;}.dsh-tools-modeChipChevron,.dsh-tools-modeChip{transition:none;}}',
      '.dsh-tools-modeOption{display:flex;align-items:center;gap:6px;width:100%;min-height:34px;padding:6px 8px;border:0;border-radius:var(--dsw-radius-md,8px);background:transparent;color:inherit;font:inherit;font-size:13px;line-height:20px;text-align:left;cursor:pointer;}',
      '@media (hover: hover){.dsh-tools-modeOption:hover:not(:disabled),.dsh-tools-modeOption:focus-visible:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));outline:none;}}',
      '.dsh-tools-modeOption:focus-visible:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));outline:none;}',
      '.dsh-tools-modeOption:disabled{cursor:default;}',
      '.dsh-tools-modeOption.is-broken{opacity:.5;}',
      '.dsh-tools-modeOptionBody{flex:1;min-width:0;max-width:280px;display:flex;flex-direction:column;gap:2px;}',
      '.dsh-tools-modeOptionName{font-size:13px;line-height:20px;font-weight:400;color:var(--dsw-alias-label-primary,inherit);}',
      '.dsh-tools-modeOptionDesc{font-size:12px;line-height:16px;color:var(--dsw-alias-label-caption,var(--dsw-alias-label-secondary,#a8a8ad));white-space:normal;}',
      '.dsh-tools-modeOptionCheck{flex:none;width:14px;height:14px;display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-primary,inherit);visibility:hidden;}',
      '.dsh-tools-modeOption.is-current .dsh-tools-modeOptionCheck{visibility:visible;}',
      '.dsh-tools-modeTag{flex:none;font-size:11px;line-height:15px;color:var(--dsw-alias-label-tertiary,#78787f);}',
      '.dsh-tools-modeTag.is-warn{color:var(--dsw-alias-state-warn-primary,#d29922);}',
      // Footnote row (hairline above), like a Menu heading.
      '.dsh-tools-modeNote{display:flex;align-items:center;gap:8px;margin-top:3px;padding:6px 8px;border-top:.5px solid var(--m-line);font-size:11px;line-height:15px;color:var(--dsw-alias-label-tertiary,#78787f);}',
      '.dsh-tools-modeNote.is-warn{color:var(--dsw-alias-state-warn-primary,#d29922);}',
      // A refusal sits above the rows: hairline below, body size for the message.
      '.dsh-tools-modeNote.is-error{margin:0 0 3px;padding:4px 8px 6px;border-top:0;border-bottom:.5px solid var(--m-line);font-size:12px;line-height:16px;color:var(--dsw-alias-state-error-primary,#ef4444);}',
      '.dsh-tools-modeState{display:flex;flex-direction:column;gap:2px;padding:6px 8px;color:var(--dsw-alias-label-secondary,#a8a8ad);font-size:13px;line-height:20px;}',
      '.dsh-tools-modeRetry{align-self:flex-start;height:24px;margin-left:-8px;padding:0 8px;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:12px;line-height:20px;cursor:pointer;}',
      '.dsh-tools-modeRetry:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));}',
      // ---- transient pill under the chip (success / "already on") ----
      '.dsh-tools-modeNotice{position:fixed;z-index:2000;max-width:320px;padding:5px 10px;border-radius:var(--dsw-radius-md,8px);background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-overlay,#232327));box-shadow:var(--dsw-elevation-prominent,0 8px 24px rgba(15,17,23,.18));font-size:12px;line-height:16px;color:var(--dsw-alias-label-primary,#f2f2f2);animation:dsh-tools-modeIn 80ms ease-out;pointer-events:none;}',
      '.dsh-tools-modeNotice.is-ok{color:var(--dsw-alias-state-success-primary,#16a34a);}',
      '.dsh-tools-modeNotice.is-error{color:var(--dsw-alias-state-error-primary,#ef4444);}',
    ].join('\n');

    function ensureModeStyles() {
      upsertStyle('dsh-tools-mode-styles', MODE_CSS);
    }

    function ensureUsageStyles() {
      upsertStyle('dsh-tools-usage-styles', USAGE_CSS);
    }

    // ---- usage popover (plain DOM, body-level, anchored to the chip) ----
    //
    // Managed outside React on purpose: the chip lives in the sidebar footer
    // slot, but the popover must escape any overflow container and survive
    // slot re-mounts. One popover at a time; re-renders ride usageStore.
    const usagePopover = {
      el: null,
      anchor: null,
      opts: null,
      unsubscribe: null,
      onPointerDown: null,
      onKeyDown: null,
      onLayout: null,

      open(anchor, opts) {
        if (usagePopover.el !== null) {
          if (usagePopover.anchor === anchor) return;
          usagePopover.close();
        }
        ensureUsageStyles();
        usagePopover.anchor = anchor;
        usagePopover.opts = opts ?? {};
        const pop = document.createElement('div');
        pop.className = 'dsh-tools-usagePop';
        pop.setAttribute('role', 'dialog');
        pop.setAttribute('aria-label', usagePopover.opts.t?.('usageTitle') ?? 'usage');
        usagePopover.el = pop;
        usagePopover.render();
        document.body.append(pop);
        usagePopover.position();
        usagePopover.unsubscribe = usageStore.subscribe(() => usagePopover.render());
        usagePopover.onPointerDown = (event) => {
          const target = event.target;
          if (pop.contains(target) || (usagePopover.anchor !== null && usagePopover.anchor.contains(target))) return;
          usagePopover.close();
        };
        usagePopover.onKeyDown = (event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            usagePopover.close();
            usagePopover.anchor?.focus?.();
          }
        };
        usagePopover.onLayout = () => usagePopover.position();
        window.addEventListener('pointerdown', usagePopover.onPointerDown, true);
        window.addEventListener('keydown', usagePopover.onKeyDown, true);
        window.addEventListener('resize', usagePopover.onLayout, true);
        window.addEventListener('scroll', usagePopover.onLayout, true);
      },

      position() {
        const { el, anchor } = usagePopover;
        if (el === null || anchor === null || anchor.isConnected !== true) return;
        const rect = anchor.getBoundingClientRect();
        const margin = 8;
        const width = 280;
        let left = Math.round(rect.left);
        left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
        let top = Math.round(rect.top) - el.offsetHeight - 8;
        if (top < margin) top = Math.min(rect.bottom + 8, window.innerHeight - el.offsetHeight - margin);
        el.style.left = `${Math.max(margin, left)}px`;
        el.style.top = `${Math.max(margin, top)}px`;
      },

      render() {
        const { el, opts } = usagePopover;
        if (el === null) return;
        const t = typeof opts.t === 'function' ? opts.t : (key) => key;
        const { status, data, error, updatedAt } = usageStore.state;
        el.textContent = '';

        if (data === null && (status === 'idle' || status === 'loading')) {
          const box = document.createElement('div');
          box.className = 'dsh-tools-usageState';
          const skel = document.createElement('div');
          skel.className = 'dsh-tools-usageSkel';
          skel.append(
            Object.assign(document.createElement('div'), { className: 'dsh-tools-usageSkelBar' }),
            Object.assign(document.createElement('div'), { className: 'dsh-tools-usageSkelBar' }),
            Object.assign(document.createElement('div'), { className: 'dsh-tools-usageSkelBar' }),
          );
          box.append(skel);
          el.append(box);
          usagePopover.position();
          return;
        }
        if (status === 'error' && data === null) {
          const box = document.createElement('div');
          box.className = 'dsh-tools-usageState';
          const text = document.createElement('div');
          text.className = 'dsh-tools-usageStateText';
          text.textContent = `${t('usageError')} · ${error}`;
          const retry = document.createElement('button');
          retry.type = 'button';
          retry.className = 'dsh-tools-usageRetry';
          retry.textContent = t('usageRetry');
          retry.addEventListener('click', () => { usageStore.refresh(true); });
          box.append(text, retry);
          el.append(box);
          usagePopover.position();
          return;
        }

        const today = data?.today;
        const buckets = [
          ['usageInput', today?.inputTokens ?? 0, 'var(--u-in,#0284c7)'],
          ['usageOutput', today?.outputTokens ?? 0, 'var(--u-out,#d97706)'],
          ['usageCacheRead', today?.cacheReadTokens ?? 0, 'var(--u-cr,#3b82f6)'],
          ['usageCacheWrite', today?.cacheWriteTokens ?? 0, 'var(--u-cw,#7c3aed)'],
        ];
        const totalTokens = today?.total ?? 0;
        const isEmpty = totalTokens === 0 && (today?.requests ?? 0) === 0;

        // eyebrow + hero total + vs-yesterday delta chip
        const eyebrow = document.createElement('div');
        eyebrow.className = 'dsh-tools-usageEyebrow';
        eyebrow.textContent = t('usageTitle');
        const head = document.createElement('div');
        head.className = 'dsh-tools-usageHead';
        const total = document.createElement('div');
        total.className = 'dsh-tools-usageTotal';
        total.title = String(totalTokens);
        total.textContent = formatTokens(totalTokens);
        head.append(total);
        const allDays = Array.isArray(data?.days) ? data.days : [];
        const yesterday = allDays.length >= 2 ? allDays[allDays.length - 2] : null;
        if (yesterday !== null && (yesterday.total ?? 0) > 0 && totalTokens > 0) {
          const pct = Math.max(-999, Math.min(999, Math.round(((totalTokens - yesterday.total) / yesterday.total) * 100)));
          if (pct !== 0) {
            const delta = document.createElement('div');
            delta.className = `dsh-tools-usageDelta ${pct > 0 ? 'is-up' : 'is-down'}`;
            delta.title = `${t('usageWeek')} Δ`;
            delta.textContent = `${pct > 0 ? '↑' : '↓'}${Math.abs(pct)}%`;
            head.append(delta);
          }
        }
        el.append(eyebrow, head);

        if (isEmpty) {
          const empty = document.createElement('div');
          empty.className = 'dsh-tools-usageStateText';
          empty.style.marginTop = '10px';
          empty.textContent = t('usageEmpty');
          el.append(empty);
        } else {
          // stacked composition bar (proportions of today's total)
          const comp = document.createElement('div');
          comp.className = 'dsh-tools-usageComp';
          buckets.forEach(([, value], i) => {
            const seg = document.createElement('div');
            seg.className = 'dsh-tools-usageCompSeg';
            seg.style.background = buckets[i][2];
            seg.style.width = `${Math.max(0, Math.round((value / Math.max(1, totalTokens)) * 100))}%`;
            seg.style.transitionDelay = `${i * 40}ms`;
            comp.append(seg);
          });
          // legend rows: dot + label + value + share
          const rows = document.createElement('div');
          rows.className = 'dsh-tools-usageBuckets';
          for (const [key, value, color] of buckets) {
            const row = document.createElement('div');
            row.className = 'dsh-tools-usageBucketRow';
            const dot = document.createElement('div');
            dot.className = 'dsh-tools-usageDot';
            dot.style.background = color;
            const name = document.createElement('div');
            name.className = 'dsh-tools-usageBucketName';
            name.textContent = t(key);
            const valueEl = document.createElement('div');
            valueEl.className = 'dsh-tools-usageBucketValue';
            valueEl.textContent = formatTokens(value);
            const share = document.createElement('div');
            share.className = 'dsh-tools-usageBucketShare';
            share.textContent = `${Math.round((value / Math.max(1, totalTokens)) * 100)}%`;
            row.append(dot, name, valueEl, share);
            rows.append(row);
          }
          el.append(comp, rows);
        }

        // request / active-session stat cells
        const stats = document.createElement('div');
        stats.className = 'dsh-tools-usageStats';
        const statDefs = [
          [String((today?.requests ?? 0).toLocaleString()), t('usageRequests')],
          [String((data?.activeSessions ?? 0).toLocaleString()), t('usageSessions')],
        ];
        for (const [valueText, labelText] of statDefs) {
          const cell = document.createElement('div');
          cell.className = 'dsh-tools-usageStat';
          const v = document.createElement('div');
          v.className = 'dsh-tools-usageStatValue';
          v.textContent = valueText;
          const l = document.createElement('div');
          l.className = 'dsh-tools-usageStatLabel';
          l.textContent = labelText;
          cell.append(v, l);
          stats.append(cell);
        }
        el.append(stats);

        // last-7-days mini chart (payload carries 14; show the recent week)
        const days = Array.isArray(data?.days) ? data.days.slice(-7) : [];
        if (days.length > 0) {
          const chartTitle = document.createElement('div');
          chartTitle.className = 'dsh-tools-usageChartTitle';
          chartTitle.textContent = t('usageWeek');
          const chart = document.createElement('div');
          chart.className = 'dsh-tools-usageChart';
          const row = document.createElement('div');
          row.className = 'dsh-tools-usageChartRow';
          const tags = document.createElement('div');
          tags.className = 'dsh-tools-usageChartTags';
          const maxDay = Math.max(1, ...days.map((day) => day.total ?? 0));
          const dayNames = String(t('usageDayNames') || '').split(',');
          const weekdayOf = (key) => {
            const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key ?? ''));
            if (!m) return '';
            const idx = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay();
            return dayNames[idx] ?? '';
          };
          // one shared tooltip repositioned over the hovered column (instant, no native title lag)
          const tip = document.createElement('div');
          tip.className = 'dsh-tools-usageTip';
          tip.setAttribute('aria-hidden', 'true');
          const tipDate = document.createElement('div');
          tipDate.className = 'dsh-tools-usageTipDate';
          const tipValue = document.createElement('div');
          tipValue.className = 'dsh-tools-usageTipValue';
          tip.append(tipDate, tipValue);
          const hideTip = () => { tip.className = 'dsh-tools-usageTip'; };
          for (const day of days) {
            const col = document.createElement('div');
            col.className = `dsh-tools-usageCol${day.isToday ? ' is-today' : ''}`;
            const bar = document.createElement('div');
            bar.className = 'dsh-tools-usageColBar';
            const height = Math.max(3, Math.round(((day.total ?? 0) / maxDay) * 38));
            bar.style.height = `${height}px`;
            const mmdd = String(day.day ?? '').slice(5);
            const weekday = weekdayOf(day.day);
            const dateText = `${mmdd}${weekday ? ` ${weekday}` : ''}${day.isToday ? ` · ${t('usageTodayLabel')}` : ''}`;
            const totalText = formatTokens(day.total ?? 0);
            col.setAttribute('role', 'img');
            col.setAttribute('aria-label', `${dateText} · ${totalText} · ${t('usageRequests')} ${day.requests ?? 0}`);
            const showTip = () => {
              tipDate.textContent = dateText;
              tipValue.textContent = '';
              const valueText = document.createElement('span');
              valueText.textContent = totalText;
              const req = document.createElement('span');
              req.className = 'dsh-tools-usageTipReq';
              req.textContent = `${t('usageRequests')} ${day.requests ?? 0}`;
              tipValue.append(valueText, req);
              tip.className = 'dsh-tools-usageTip is-open';
              // clamp horizontally inside the chart so edge columns stay readable
              const rowWidth = row.offsetWidth || 0;
              const center = (col.offsetLeft ?? 0) + (col.offsetWidth || 0) / 2;
              let x = center;
              if (rowWidth > 0) {
                const half = (tip.offsetWidth || 0) / 2;
                if (x - half < 0) x = half;
                if (x + half > rowWidth) x = Math.max(half, rowWidth - half);
              }
              tip.style.left = `${Math.round(x)}px`;
            };
            col.addEventListener('mouseenter', showTip);
            col.addEventListener('mouseleave', hideTip);
            col.append(bar);
            row.append(col);
            const tag = document.createElement('div');
            tag.className = `dsh-tools-usageColTag${day.isToday ? ' is-today' : ''}`;
            tag.textContent = day.isToday ? t('usageTodayShort') : (weekday.length === 2 ? weekday.slice(1) : weekday);
            tags.append(tag);
          }
          row.append(tip);
          row.addEventListener('mouseleave', hideTip);
          chart.append(row, tags);
          el.append(chartTitle, chart);
        }

        const foot = document.createElement('div');
        foot.className = 'dsh-tools-usageFoot';
        const stamp = document.createElement('div');
        stamp.className = 'dsh-tools-usageStamp';
        stamp.textContent = updatedAt > 0
          ? `${t('usageUpdated')} ${new Date(updatedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
          : '';
        const refresh = document.createElement('button');
        refresh.type = 'button';
        refresh.className = 'dsh-tools-usageRefresh';
        refresh.title = t('usageRefresh');
        refresh.setAttribute('aria-label', t('usageRefresh'));
        refresh.innerHTML = USAGE_REFRESH_GLYPH;
        if (usageStore.state.status === 'loading' || usageStore._inflight !== null) refresh.disabled = true;
        refresh.addEventListener('click', () => { usageStore.refresh(true); });
        foot.append(stamp, refresh);
        el.append(foot);

        if (data?.partial === true) {
          const warn = document.createElement('div');
          warn.className = 'dsh-tools-usageWarn';
          warn.textContent = t('usagePartial');
          el.append(warn);
        }
        usagePopover.position();
      },

      close() {
        if (usagePopover.unsubscribe !== null) {
          usagePopover.unsubscribe();
          usagePopover.unsubscribe = null;
        }
        if (usagePopover.onPointerDown !== null) {
          window.removeEventListener('pointerdown', usagePopover.onPointerDown, true);
          usagePopover.onPointerDown = null;
        }
        if (usagePopover.onKeyDown !== null) {
          window.removeEventListener('keydown', usagePopover.onKeyDown, true);
          usagePopover.onKeyDown = null;
        }
        if (usagePopover.onLayout !== null) {
          window.removeEventListener('resize', usagePopover.onLayout, true);
          window.removeEventListener('scroll', usagePopover.onLayout, true);
          usagePopover.onLayout = null;
        }
        if (usagePopover.el !== null) {
          usagePopover.el.remove();
          usagePopover.el = null;
        }
        const onClose = usagePopover.opts?.onClose;
        usagePopover.anchor = null;
        usagePopover.opts = null;
        if (typeof onClose === 'function') {
          try { onClose(); } catch { /* chip may already be gone */ }
        }
      },
    };

    function ensureGenStyles() {
      upsertStyle('dsh-tools-gen-styles', GEN_CSS);
    }

    // The chat flow renders one [data-chat-flow-kind] row per node; assistant
    // prose lives in kind="assistant-step" rows. innerText is the rendered
    // markdown, which is exactly what a reader would reply to.
    function findLastAssistantText() {
      const rows = typeof document.querySelectorAll === 'function'
        ? document.querySelectorAll('[data-chat-flow-kind="assistant-step"]') : [];
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        const text = (rows[i].innerText ?? '').trim();
        if (text !== '') return text;
      }
      return '';
    }

    // The composer is a Lexical contenteditable inside [data-composer-card].
    // Preferred path: the official InputActions.setDraft (see composerBridge);
    // fallback: focus + select-all + insertText, which Lexical applies through
    // beforeinput.
    function insertDraftIntoComposer(startNode, draft) {
      const card = startNode?.closest?.('[data-composer-card]') ?? null;
      const editor = card?.querySelector('[contenteditable="true"]') ?? null;
      if (editor === null) return false;
      if (setComposerDraft(editor, draft)) return true;
      editor.focus();
      document.execCommand('selectAll', false, null);
      const inserted = document.execCommand('insertText', false, draft);
      if (inserted !== true) {
        editor.textContent = draft;
        editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: draft }));
      }
      return true;
    }

    // Quick phrases insert at the caret instead of replacing the draft: focus
    // restores Lexical's last selection, and insertText without a prior
    // selectAll appends right after the caret (user request 2026-11-23).
    function insertPhraseAtCaret(startNode, text) {
      const card = startNode?.closest?.('[data-composer-card]') ?? null;
      const editor = card?.querySelector('[contenteditable="true"]') ?? null;
      if (editor === null) return false;
      editor.focus();
      const inserted = document.execCommand('insertText', false, text);
      if (inserted !== true) {
        // Rare fallback: append at the end via an input event Lexical accepts.
        editor.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      }
      return true;
    }

    /** Current text of the composer nearest to startNode ('' when absent). */
    function readComposerText(startNode) {
      const card = startNode?.closest?.('[data-composer-card]') ?? null;
      const editor = card?.querySelector('[contenteditable]') ?? null;
      return editor === null ? '' : String(editor.innerText ?? '').trim();
    }

    /**
     * Lock/unlock the composer while a draft/optimize request streams, so the
     * user cannot race the model by typing over the box (user request
     * 2026-11-20). Toggling contenteditable also stops Lexical from accepting
     * beforeinput; pointer-events + dimming make the state visible.
     */
    function setComposerLock(startNode, locked) {
      const card = startNode?.closest?.('[data-composer-card]') ?? null;
      const editor = card?.querySelector('[contenteditable]') ?? null;
      if (card === null || editor === null) return;
      if (locked) {
        card.setAttribute('data-dsh-tools-locked', '');
        editor.setAttribute('contenteditable', 'false');
      } else {
        card.removeAttribute('data-dsh-tools-locked');
        editor.setAttribute('contenteditable', 'true');
      }
    }

    // TEMP diagnostic sink for the ↑/↓ history navigation (bound in apply()).
    let historyDiag = () => {};

    // Terminal-style input history: with the caret in the composer, ArrowUp
    // loads the previous message you sent, ArrowDown walks back toward the
    // newest; cycling past the newest restores the draft you were typing.
    // Reading the history from the DOM ([data-chat-flow-kind="user"] rows)
    // keeps it always in sync with what the session actually shows.
    function registerHistoryNavigation() {
      if (typeof document === 'undefined' || typeof window === 'undefined') return () => {};
      let diagLeft = 4;

      const editorFor = (node) => {
        const card = node?.closest?.('[data-composer-card]');
        return card?.querySelector('[contenteditable="true"]') ?? null;
      };

      // A timestamp that can sit between the visible text and an extra copy of
      // it inside one row's innerText: zh dates, times, ISO dates, en dates.
      const STAMP_LINE = /^(?:\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APap][Mm])?|\d{1,2}月\s*\d{1,2}日(?:\s*\d{1,2}:\d{2}(?::\d{2})?)?|\d{4}-\d{1,2}-\d{1,2}(?:[T ]\d{1,2}:\d{2}(?::\d{2})?)?)$/;
      const STAMP_GAP = /^\s*(?:\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APap][Mm])?|\d{1,2}月\s*\d{1,2}日(?:\s*\d{1,2}:\d{2}(?::\d{2})?)?|\d{4}-\d{1,2}-\d{1,2}(?:[T ]\d{1,2}:\d{2}(?::\d{2})?)?|[A-Za-z]{3,9}\s+\d{1,2}(?:,?\s*\d{4})?|[A-Za-z]{3,9},?\s+\d{1,2},?\s+\d{4})\s*$/;

      // User rows can render the message text more than once (a visible copy
      // plus a hidden preview/edit copy) plus an inline clock stamp. The
      // preferred reader takes the bubble's own text — the clock lives outside
      // [data-message-bubble], so no stamp stripping is needed there. The full
      // row fallback additionally folds the "TEXT stamp TEXT" duplication so
      // only the plain text the user actually typed remains. Folding only ever
      // removes a copy separated from its twin by an actual timestamp, so real
      // repeated text ("哈哈哈哈哈哈哈哈") is never mangled.
      const cleanHistoryText = (raw, allowFold = false) => {
        let text = String(raw ?? '').replace(/\u00a0/g, ' ');
        // Standalone stamp lines are dropped; times inside a sentence
        // ("会议改到 14:30") survive because they are not whole lines.
        const lines = text.split('\n').map((line) => line.trim())
          .filter((line) => line !== '' && !STAMP_LINE.test(line));
        text = lines.join('\n').trim();
        if (!allowFold) return text;
        // Whole-line twins with only stamp lines between them.
        if (lines.length >= 2 && lines[0].length >= 2 && lines[0] === lines[lines.length - 1]
          && lines.slice(1, -1).every((line) => STAMP_LINE.test(line) || STAMP_GAP.test(line.trim()))) {
          return lines[0];
        }
        // Inline twins: identical head and tail with a timestamp-only gap
        // ("帮我安装 11:11帮我安装"). The gap must be a real timestamp, so
        // ordinary sentences with repeated phrases are left alone.
        const max = Math.floor(text.length / 2);
        for (let len = Math.min(max, 400); len >= 2; len -= 1) {
          const head = text.slice(0, len);
          const tail = text.slice(text.length - len);
          if (head !== tail) continue;
          const gap = text.slice(len, text.length - len);
          if (gap !== '' && STAMP_GAP.test(gap)) return head;
        }
        return text;
      };

      const readHistory = () => {
        // Durable user rows only: pending echoes render without the flow-kind
        // wrapper, so a message never appears twice from echo + durable.
        const rows = document.querySelectorAll('[data-chat-flow-kind="user"], [data-chat-flow-kind="steering"]');
        const items = [];
        for (const row of rows) {
          const bubble = row.querySelector('[data-message-bubble]');
          const fromBubble = bubble !== null;
          const text = cleanHistoryText(fromBubble ? bubble.innerText : row.innerText, !fromBubble);
          if (text !== '') items.push(text);
        }
        // Collapse adjacent twins (same text mounted in neighboring rows after
        // retries/rewind forks) so stepping through history is one step per
        // distinct message.
        return items.filter((text, index) => index === 0 || text !== items[index - 1]);
      };

      const isCaretAtVeryStart = (editor) => {
        const selection = window.getSelection();
        if (selection === null || !selection.isCollapsed) return false;
        if ((editor.textContent ?? '') === '') return true;
        let node = editor.firstChild;
        while (node !== null) {
          if (node.nodeType === Node.TEXT_NODE) {
            return selection.anchorNode === node && selection.anchorOffset === 0;
          }
          if (node.nodeType !== Node.ELEMENT_NODE) { node = node.nextSibling; continue; }
          node = node.firstChild ?? node.nextSibling;
        }
        return false;
      };

      // Navigation tracks the recalled TEXT, not an array index: readHistory()
      // rebuilds the array on every keypress and rows mount/unmount as the
      // session streams, which used to shift a raw pointer and make ArrowUp
      // replay the same entry or get stuck. `hintIndex` only survives the
      // unlikely case of the recalled row vanishing between keypresses.
      let recalled = null;   // null = at the live draft; otherwise the history text in the box
      let hintIndex = null;  // last known index of `recalled` in the history array
      let draft = '';
      let loading = false;   // true while loadInto drives the editor itself
      const loadInto = (editor, text) => {
        loading = true;
        try {
          // Official path first (Lexical state write, caret at the end). The
          // execCommand fallback is kept for a composer without slot props;
          // its selectAll + insertText relies on Lexical's beforeinput and a
          // stale editor selection can append instead of replacing, so no
          // synthetic input event is dispatched on top of it any more.
          if (!setComposerDraft(editor, text)) {
            editor.focus();
            document.execCommand('selectAll', false, null);
            const inserted = document.execCommand('insertText', false, text);
            if (inserted !== true && editor.innerText.trim() !== text.trim()) {
              editor.textContent = text;
              editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
            }
          }
        } finally {
          loading = false;
        }
      };

      const locateRecalled = (history) => {
        for (let i = history.length - 1; i >= 0; i -= 1) {
          if (history[i] === recalled) return i;
        }
        const hint = hintIndex === null ? history.length : hintIndex;
        return Math.min(hint, history.length - 1);
      };

      const onKeyDown = (event) => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        if (diagLeft > 0) {
          // TEMP diagnostic: one line per (first few) arrow presses.
          diagLeft -= 1;
          const card = event.target?.closest?.('[data-composer-card]') ?? null;
          const kinds = {};
          for (const row of document.querySelectorAll('[data-chat-flow-kind]')) {
            const kind = row.getAttribute('data-chat-flow-kind') ?? '?';
            kinds[kind] = (kinds[kind] ?? 0) + 1;
          }
          historyDiag('history-key', {
            key: event.key,
            flag: !!featureFlags.history,
            hasCard: card !== null,
            hasEditor: card !== null ? card.querySelector('[contenteditable="true"]') !== null : false,
            composing: !!event.isComposing,
            mod: !!(event.altKey || event.ctrlKey || event.metaKey),
            defaultPrevented: !!event.defaultPrevented,
            kinds,
            histLen: readHistory().length,
          });
        }
        if (!featureFlags.history) return;
        const editor = editorFor(event.target);
        if (editor === null) return;
        if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          const history = readHistory();
          // The composer can also be rewritten from the outside without any
          // beforeinput (Lexical clears it after send). If the text on screen
          // no longer matches what we believe we recalled, the pointer is
          // stale: drop back to live-draft mode so the next ArrowUp re-enters
          // at the newest entry instead of walking from a dead position.
          if (recalled !== null && cleanHistoryText(editor.innerText) !== recalled) {
            recalled = null;
            hintIndex = null;
          }
          if (event.key === 'ArrowUp') {
            if (recalled === null) {
              if (history.length === 0) return;
              // Enter history from an empty box, any caret position in a
              // single-line draft (terminal habit: ↑ always recalls), or the
              // very start of a multiline draft — there ArrowUp must keep
              // moving the caret between lines instead.
              const singleLine = !(editor.innerText ?? '').includes('\n');
              if (!singleLine && !isCaretAtVeryStart(editor)) return;
              draft = editor.innerText ?? '';
              hintIndex = history.length - 1;
              recalled = history[hintIndex];
            } else {
              // Walk one distinct entry older; stay put at the oldest.
              let i = locateRecalled(history);
              let j = i - 1;
              while (j >= 0 && history[j] === recalled) j -= 1;
              if (j < 0) return; // already at the oldest distinct entry
              hintIndex = j;
              recalled = history[j];
            }
            event.preventDefault();
            event.stopPropagation();
            loadInto(editor, recalled);
            return;
          }
          if (recalled === null) return; // ArrowDown at the draft: caret moves normally
          event.preventDefault();
          event.stopPropagation();
          const i = locateRecalled(history);
          let j = i + 1;
          while (j < history.length && history[j] === recalled) j += 1;
          if (j >= history.length) {
            recalled = null;
            hintIndex = null;
            loadInto(editor, draft);
          } else {
            hintIndex = j;
            recalled = history[j];
            loadInto(editor, history[j]);
          }
          return;
        }
      };

      // Any real edit of the composer text (typing, IME, paste, cut, drop,
      // submit clearing the box) returns to live-draft mode. beforeinput fires
      // for all of those; loadInto's own execCommand writes are excluded via
      // the `loading` guard, so recalling never resets itself.
      const onBeforeInput = (event) => {
        if (loading || recalled === null) return;
        const target = event.target;
        if (target instanceof Element && target.closest?.('[data-composer-card]') != null) {
          recalled = null;
          hintIndex = null;
        }
      };

      // Exactly one live instance per window. HMR can re-apply this module
      // without running the previous instance's cleanup (a graph sync after a
      // reinstall, or a double refresh), and two live listeners fight over the
      // same keypress: each loadInto fires beforeinput, which resets the other
      // instance's `recalled` pointer, so ↑/↓ get stuck on the newest entry.
      // The newest instance retires the previous one through this window slot.
      const PREVIOUS = '__dshToolsHistoryNav';
      let disposed = false;
      const dispose = () => {
        if (disposed) return;
        disposed = true;
        document.removeEventListener('keydown', onKeyDown, true);
        document.removeEventListener('beforeinput', onBeforeInput, true);
        try {
          if (typeof window.__dshToolsHistoryNavs === 'number') window.__dshToolsHistoryNavs -= 1;
          if (window[PREVIOUS] === dispose) delete window[PREVIOUS];
        } catch { /* ignore */ }
        historyDiag('history-nav-detach', { n: window.__dshToolsHistoryNavs ?? -1 });
        recalled = null;
        hintIndex = null;
      };
      try {
        if (typeof window[PREVIOUS] === 'function') window[PREVIOUS]();
      } catch { /* ignore */ }

      document.addEventListener('keydown', onKeyDown, true);
      document.addEventListener('beforeinput', onBeforeInput, true);
      try {
        window.__dshToolsHistoryNavs = (window.__dshToolsHistoryNavs ?? 0) + 1;
        window[PREVIOUS] = dispose;
      } catch { /* ignore */ }
      historyDiag('history-nav-attach', { n: window.__dshToolsHistoryNavs ?? -1 });
      return dispose;
    }


    // ---- auto suggested reply: Session tracker (outside React) ----
    //
    // Why: the ghost component used to request a draft itself, on the falling
    // edge of ITS OWN `running` prop. Composer instances are short-lived —
    // switching Sessions, a Session controller rebind or a plugin hot reload
    // remounts the whole conversation tree — so most instances were replaced
    // before the turn ended and never asked (over 20 days of debug logs: 759
    // instance starts vs 187 turn ends seen, i.e. ~73% never got there).
    // The tracker lives at factory scope (and on `window`, so a client
    // re-apply keeps it): every mounted composer feeds it the shell's GLOBAL
    // per-Session status snapshot (`useSessionStatus`), it asks the Host once
    // on each running falling edge of a Session that was on screen while it
    // ran, and keeps the draft. The component then only renders whatever the
    // tracker holds for its Session — the same instance, a remount, or a
    // later visit (switched away and back) all show it.
    const AUTO_SUGGEST_TTL_MS = 30 * 60_000;   // mirrors the Host-side cache
    const AUTO_SUGGEST_HUB_VERSION = 1;
    const AUTO_SUGGEST_HUB_KEY = '__dshToolsAutoSuggestHub';
    function createAutoSuggestHub() {
      const running = new Map();      // SessionId → last running flag observed
      const engaged = new Set();      // Sessions on screen while running → one draft each
      const drafts = new Map();       // SessionId → { key, draft, seq, time }
      const dismissed = new Map();    // SessionId → draft key dismissed by typing
      const pending = new Set();      // Sessions with a request in flight
      const rerun = new Set();        // ...whose turn ended again meanwhile
      const readers = new Map();      // SessionId → DOM text reader of the mounted composer
      const mounts = new Map();       // SessionId → live instance count
      const leftAt = new Map();       // SessionId → when its last instance unmounted
      const aliases = new Map();      // SessionId → small log number (ids stay out of the log)
      const listeners = new Set();
      let api = null;                 // { call, beacon, flags, langOf } — bound by apply()
      let turns = 0;
      const now = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now() : Date.now());
      const alias = (id) => {
        if (!aliases.has(id)) aliases.set(id, aliases.size + 1);
        return aliases.get(id);
      };
      const emit = () => { for (const listener of listeners) listener(); };
      const hub = {
        version: AUTO_SUGGEST_HUB_VERSION,
        bind(next) { api = next; },
        alias,
        subscribe(listener) {
          listeners.add(listener);
          return () => { listeners.delete(listener); };
        },
        get(id) {
          const entry = drafts.get(id);
          if (entry === undefined) return null;
          if (dismissed.get(id) === entry.key) return null;
          if (now() - entry.time > AUTO_SUGGEST_TTL_MS) {
            drafts.delete(id);
            return null;
          }
          return entry;
        },
        age(entry) { return Math.max(0, Math.round(now() - entry.time)); },
        // Typing anything yourself dismisses the current suggestion for good.
        dismiss(id) {
          const entry = drafts.get(id);
          if (entry === undefined || dismissed.get(id) === entry.key) return;
          dismissed.set(id, entry.key);
          emit();
        },
        // The composer of `id` is on screen while the Session runs.
        engage(id) {
          if (typeof id === 'string' && id !== '') engaged.add(id);
        },
        // Instance lifecycle: live counts and the gap since the previous
        // instance of the same Session left (mount diagnostics), plus the
        // DOM text reader for the Host's fallback when it has no logged turn.
        mount(id, { running: runningAtMount = false, read = null } = {}) {
          const live = mounts.get(id) ?? 0;
          mounts.set(id, live + 1);
          if (typeof read === 'function') readers.set(id, read);
          const left = leftAt.get(id);
          const gap = left === undefined ? null : Math.max(0, Math.round(now() - left));
          if (api) api.beacon('autoSuggest-mount', { s: alias(id), running: runningAtMount === true, live, gap });
          const startedAt = now();
          return () => {
            const rest = (mounts.get(id) ?? 1) - 1;
            if (rest <= 0) {
              mounts.delete(id);
              leftAt.set(id, now());
              readers.delete(id);
            } else mounts.set(id, rest);
            if (api) {
              api.beacon('autoSuggest-unmount', {
                s: alias(id), live: Math.max(rest, 0), life: Math.max(0, Math.round(now() - startedAt)),
              });
            }
          };
        },
        // Feed the global snapshot: detect running falling edges for EVERY
        // Session, including the ones whose composer is not mounted.
        observe(snapshot) {
          if (snapshot === null || typeof snapshot.forEach !== 'function') return;
          snapshot.forEach((status, id) => {
            if (typeof id !== 'string') return;
            const before = running.get(id);
            const isRunning = status?.running === true;
            if (before === isRunning) return;
            running.set(id, isRunning);
            if (before === true) hub.turnEnd(id, 'status');
          });
          if (typeof snapshot.has === 'function' && snapshot.size < running.size) {
            for (const id of running.keys()) {
              if (snapshot.has(id)) continue;
              running.delete(id);
              engaged.delete(id);
            }
          }
        },
        // `running` of Session `id` fell. `source` is 'status' (global
        // snapshot) or 'instance' (the composer's own flag, fallback when the
        // shell exposes no snapshot — and a late echo otherwise, which the
        // consumed engagement absorbs).
        turnEnd(id, source) {
          if (typeof id !== 'string' || id === '') return;
          const watched = engaged.has(id);
          if (api) api.beacon('autoSuggest-turn-end', { s: alias(id), source, watched, live: mounts.get(id) ?? 0 });
          if (!watched) return;       // never on screen while running → browsing, not billing
          engaged.delete(id);         // one draft per engagement
          hub.request(id);
        },
        async request(id) {
          if (api === null || api.flags.autoSuggest !== true) return;
          if (pending.has(id)) { rerun.add(id); return; }
          pending.add(id);
          const key = `${id}#${(turns += 1)}`;
          try {
            let lastReply = '';
            try { lastReply = readers.get(id)?.() ?? ''; } catch { /* DOM optional */ }
            const result = await api.call('suggest.auto', {
              sessionId: id, lang: api.langOf() === 'en' ? 'en' : 'zh',
              lastReply: typeof lastReply === 'string' ? lastReply : '',
            });
            const text = result?.ok === true ? result.value?.draft : '';
            if (api) {
              api.beacon('autoSuggest-result', {
                s: alias(id), ok: result?.ok === true,
                len: typeof text === 'string' ? text.length : -1,
                error: result?.error?.code ?? null,
              });
            }
            if (typeof text === 'string' && text !== '') {
              drafts.set(id, { key, draft: text, seq: result.value?.seq ?? 0, time: now() });
              emit();
            }
          } catch (error) {
            if (api) api.beacon('autoSuggest-call-fail', { message: String(error?.message ?? error) });
            /* the ghost is optional — stay silent */
          } finally {
            pending.delete(id);
            if (rerun.delete(id)) hub.request(id);
          }
        },
      };
      return hub;
    }
    // One tracker per window: a client re-apply (HMR graph sync, double
    // refresh) keeps the drafts already in flight or stored.
    let autoSuggestHubFallback = null;
    function autoSuggestHub() {
      try {
        if (typeof window !== 'undefined') {
          const existing = window[AUTO_SUGGEST_HUB_KEY];
          if (existing?.version === AUTO_SUGGEST_HUB_VERSION) return existing;
          const hub = createAutoSuggestHub();
          window[AUTO_SUGGEST_HUB_KEY] = hub;
          return hub;
        }
      } catch { /* fall through */ }
      if (autoSuggestHubFallback === null) autoSuggestHubFallback = createAutoSuggestHub();
      return autoSuggestHubFallback;
    }

    function detectLang() {
      const lang = String(document.documentElement.lang ?? '').toLowerCase();
      return lang.startsWith('zh') ? 'zh' : 'en';
    }

    return {
      inject: ['connection', 'slots'],
      apply(ctx) {
        const disposers = [];
        const keep = (dispose) => { disposers.push(dispose); return dispose; };

        // ---- locale: prefer the Client locale service; fall back to <html lang> ----
        let lang = detectLang();
        let translate = null;
        let localeService = null;
        try {
          const locale = ctx.get('locale');
          if (locale && typeof locale.register === 'function' && typeof locale.bind === 'function') {
            localeService = locale;
            locale.register('dsh-tools', 'zh', DICTS.zh);
            locale.register('dsh-tools', 'en', DICTS.en);
            const bound = locale.bind('dsh-tools');
            if (typeof bound === 'function') translate = bound;
          }
        } catch { /* fall back to <html lang> */ }
        const t = (key) => {
          if (translate !== null) {
            try {
              const value = translate(key);
              if (typeof value === 'string' && value !== '') return value;
            } catch { /* fall through */ }
          }
          const dict = DICTS[lang] ?? DICTS.en;
          return dict[key] ?? DICTS.en[key] ?? key;
        };

        // Shipped presets (standard/chat/ptc/minimal/cordis) publish no `name`
        // in the roster; the official surfaces resolve their copy through the
        // agent-preset plugin's dictionary (namespace `settings.agentPreset`),
        // the same fold as dsh-agent-preset-registry/display. Prefer that so the
        // mode menu always matches the header label in the active locale, and
        // fall back to the mirrored copy in DICTS. User-authored presets keep
        // their own metadata untranslated.
        const BUILT_IN_PRESET_KEYS = {
          standard: ['presetStandardName', 'presetStandardDescription'],
          chat: ['presetChatName', 'presetChatDescription'],
          ptc: ['presetPtcName', 'presetPtcDescription'],
          minimal: ['presetMinimalName', 'presetMinimalDescription'],
          cordis: ['presetCordisName', 'presetCordisDescription'],
        };
        let presetTranslate = null;
        try {
          const boundPreset = localeService?.bind?.('settings.agentPreset');
          if (typeof boundPreset === 'function') presetTranslate = boundPreset;
        } catch { /* fall back to DICTS */ }
        const presetT = (key) => {
          if (presetTranslate !== null) {
            try {
              const value = presetTranslate(key);
              if (typeof value === 'string' && value !== '' && value !== key) return value;
            } catch { /* fall through */ }
          }
          const dict = DICTS[lang] ?? DICTS.en;
          return dict[key] ?? DICTS.en[key] ?? key;
        };
        const presetDisplayText = (preset) => {
          const keys = preset?.name === undefined ? BUILT_IN_PRESET_KEYS[preset?.id] : undefined;
          if (keys !== undefined) return { name: presetT(keys[0]), description: presetT(keys[1]) };
          return {
            name: preset?.name ?? preset?.id ?? '',
            ...(preset?.description === undefined ? {} : { description: preset.description }),
          };
        };
        const presetNameOf = (id) => presetDisplayText({ id }).name;

        const call = (method, payload) =>
          ctx.connection.rpc.call('/api', 'dsh-tools', { method, payload });

        // TEMP diagnostic beacon: lands in the host debug log via debug.beacon.
        const beacon = (tag, extra) => {
          try {
            Promise.resolve(call('debug.beacon', { tag, ...(extra ?? {}) }))
              .catch(() => {});
          } catch { /* ignore */ }
        };
        beacon('client-apply');
        // TEMP: route the ↑/↓ history diagnostics through the same sink.
        historyDiag = beacon;
        // Bind the usage RPC EARLY and never unbind: HMR swaps dispose the old
        // apply AFTER the new one registers, so a cleanup-time `usageCall = null`
        // races the new registration and leaves the store silently erroring
        // with 'rpc unavailable' (no RPC, no log entry — chip dead).
        usageCall = (method, payload) => call(method, payload);
        usageBeacon = (tag, extra) => { try { beacon(tag, extra); } catch { /* ignore */ } };

        // ---- composer assist buttons (slot conversation.input.right) ----
        // One registrar, two slot items: 生成 (intent reply from the last AI
        // reply) and 优化 (rewrite the prompt in the composer). Both lock the
        // composer while their request streams and unlock it on settle.
        const registerComposerButtons = () => {
          if (React === null || typeof ctx?.slots?.register !== 'function'
            || typeof ctx.slots.inject !== 'function') {
            return () => {};
          }
          ensureGenStyles();

          // shared busy guard: only one assist flight at a time, per window
          let assistBusy = false;

          const runAssist = async (anchor, method, payload, messages) => {
            if (assistBusy) return;
            assistBusy = true;
            setComposerLock(anchor, true);
            try {
              const result = await call(method, payload);
              if (result?.ok === true && typeof result.value?.draft === 'string' && result.value.draft !== '') {
                setComposerLock(anchor, false);
                insertDraftIntoComposer(anchor, result.value.draft);
                return { ok: true };
              }
              const err = result?.error;
              return {
                ok: false,
                message: typeof err?.message === 'string' && err.message !== ''
                  ? (typeof err?.code === 'string' && err.code !== '' ? `[${err.code}] ${err.message}` : err.message)
                  : messages.failed,
              };
            } catch (error) {
              return { ok: false, message: error?.message ?? String(error) };
            } finally {
              setComposerLock(anchor, false);
              assistBusy = false;
            }
          };

          const AssistButton = ({ kind }) => {
            const [state, setState] = React.useState('idle');   // idle | busy | done | error
            const [note, setNote] = React.useState('');
            const revertTimer = React.useRef(null);
            React.useEffect(() => () => {
              if (revertTimer.current !== null) clearTimeout(revertTimer.current);
            }, []);

            const flash = (message, ms) => {
              setNote(message);
              if (revertTimer.current !== null) clearTimeout(revertTimer.current);
              revertTimer.current = setTimeout(() => { setState('idle'); setNote(''); }, ms);
            };

            const enabled = kind === 'optimize' ? featureFlags.optimize : featureFlags.generate;

            const onRun = async (event) => {
              if (state === 'busy') return;
              const anchor = event?.currentTarget ?? document.activeElement;
              let payload;
              if (kind === 'optimize') {
                const prompt = readComposerText(anchor);
                if (prompt === '') {
                  setState('error');
                  flash(t('optimizeEmpty'), 3000);
                  return;
                }
                payload = { prompt, lang: lang === 'zh' ? 'zh' : 'en' };
              } else {
                const lastReply = findLastAssistantText();
                if (lastReply === '') {
                  setState('error');
                  flash(t('generateNoReply'), 3000);
                  return;
                }
                payload = { lastReply, lang: lang === 'zh' ? 'zh' : 'en' };
              }
              setState('busy');
              setNote(kind === 'optimize' ? t('optimizing') : t('generating'));
              const result = await runAssist(anchor, kind === 'optimize' ? 'optimize' : 'suggest', payload,
                { failed: kind === 'optimize' ? t('optimizeFailed') : t('generateFailed') });
              if (result.ok) {
                setState('done');
                setNote(kind === 'optimize' ? t('optimize') : t('generate'));
                if (revertTimer.current !== null) clearTimeout(revertTimer.current);
                revertTimer.current = setTimeout(() => { setState('idle'); setNote(''); }, 2000);
              } else {
                setState('error');
                flash(result.message, 5000);
              }
            };

            const busy = state === 'busy';
            const className = `dsh-tools-gen${busy ? ' is-busy' : ''}${state === 'error' ? ' is-error' : ''}`;
            const idleLabel = kind === 'optimize' ? t('optimize') : t('generate');
            const label = busy || state === 'error' ? note : (state === 'done' ? note : idleLabel);
            return React.createElement('button', {
              type: 'button',
              className,
              title: state === 'error' ? note : (kind === 'optimize' ? t('optimizeTitle') : t('generateTitle')),
              disabled: busy,
              onClick: (event) => { void onRun(event); },
            },
            React.createElement('span', {
              className: 'dsh-tools-genIcon',
              dangerouslySetInnerHTML: { __html: kind === 'optimize' ? OPT_GLYPH : GEN_GLYPH },
            }),
            React.createElement('span', null, label));
          };

          const GenerateButton = () => (featureFlags.generate
            ? React.createElement(AssistButton, { kind: 'generate' }) : null);
          const OptimizeButton = () => (featureFlags.optimize
            ? React.createElement(AssistButton, { kind: 'optimize' }) : null);

          const effectBody = () => ctx.slots.inject('conversation.input.right', () => {
            const disposers = [];
            disposers.push(ctx.slots.register(
              { name: 'conversation.input.right', id: 'dsh-tools-generate', order: 10, label: () => t('generate') },
              () => React.createElement(GenerateButton),
            ));
            disposers.push(ctx.slots.register(
              { name: 'conversation.input.right', id: 'dsh-tools-optimize', order: 11, label: () => t('optimize') },
              () => React.createElement(OptimizeButton),
            ));
            return () => { for (const dispose of disposers) { try { dispose(); } catch { /* already gone */ } } };
          });
          // ctx.effect ties the contribution to the fiber lifetime when the
          // service exposes it; plain call otherwise.
          if (typeof ctx.effect === 'function') {
            return ctx.effect(effectBody, 'dsh-tools: composer buttons');
          }
          return effectBody();
        };

        // ---- quick phrases row (in flow inside the composer card) ----
        // Click inserts at the caret (user request 2026-11-23). Reads
        // phraseStore so the settings panel can refresh every mounted row
        // without re-registering the slot.
        // Placement (user report 2026-11-23 "感觉没变化"): the overlay anchor
        // band is shared with DSH popup shells, so floating above the card
        // kept reading as an overlap. Instead the overlay slot registers an
        // invisible bootstrap <span>; from it we climb to the composer card
        // and insert a plain-DOM row directly above the draft editor, in
        // normal flow. React leaves foreign nodes alone, and a
        // MutationObserver re-inserts the row if a re-render ever drops it.
        const registerPhrasesBar = () => {
          if (React === null || typeof ctx?.slots?.register !== 'function'
            || typeof ctx.slots.inject !== 'function') {
            return () => {};
          }
          ensureGenStyles();

          let rowEl = null;
          let cardEl = null;
          let reinsertGuard = null;
          let unsubscribe = null;

          const buildPill = (text) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'dsh-tools-phrase';
            btn.textContent = text;
            btn.title = `${text}\n${t('phrasesChipTitle')}`;
            btn.setAttribute('aria-label', text);
            btn.addEventListener('click', () => { insertPhraseAtCaret(btn, text); });
            return btn;
          };

          const syncPills = () => {
            if (rowEl === null) return;
            const items = phraseStore.snapshot();
            const show = featureFlags.phrases === true && items.length > 0;
            rowEl.style.display = show ? '' : 'none';
            if (!show) return;
            const pills = items.map((text) => buildPill(text));
            if (typeof rowEl.replaceChildren === 'function') {
              rowEl.replaceChildren(...pills);
            } else {
              rowEl.textContent = '';
              for (const pill of pills) rowEl.appendChild(pill);
            }
          };

          const insertRow = () => {
            if (rowEl === null || cardEl === null
              || typeof cardEl.querySelector !== 'function') return;
            if (rowEl.parentElement === cardEl) return;
            const editor = cardEl.querySelector('[contenteditable="true"]')
              ?? cardEl.querySelector('[contenteditable]');
            if (editor == null) return; // hero variant: no draft editor yet
            let host = editor;
            while (host != null && host.parentElement !== cardEl) host = host.parentElement;
            if (host != null) {
              cardEl.insertBefore(rowEl, host);
            } else {
              cardEl.appendChild(rowEl);
            }
          };

          const teardownRow = () => {
            if (reinsertGuard !== null) {
              try { reinsertGuard.disconnect(); } catch { /* already gone */ }
              reinsertGuard = null;
            }
            if (unsubscribe !== null) {
              try { unsubscribe(); } catch { /* already gone */ }
              unsubscribe = null;
            }
            if (rowEl !== null && typeof rowEl.remove === 'function') {
              try { rowEl.remove(); } catch { /* already gone */ }
            }
            rowEl = null;
            cardEl = null;
          };

          // Stable ref callback: React calls it once per mount/unmount, so
          // the injected row's lifecycle follows the bootstrap span exactly.
          // Finding the card via closest('[data-composer-card]') is robust to
          // any wrapper levels the slot renderer adds around entries (the
          // fixed "two hops up" assumption broke in v0.6.7 when the overlay
          // entry turned out not to be a direct child of the anchor).
          const attachBootstrap = (node) => {
            teardownRow();
            if (node === null) return;
            let card = null;
            if (typeof node.closest === 'function') {
              try { card = node.closest('[data-composer-card]'); } catch { card = null; }
            }
            if (card === null) {
              const anchor = node.parentElement ?? null;
              card = anchor !== null ? anchor.parentElement ?? null : null;
            }
            if (card === null || typeof card.querySelector !== 'function') return;
            rowEl = document.createElement('div');
            rowEl.className = 'dsh-tools-phraseBar';
            cardEl = card;
            insertRow();
            syncPills();
            unsubscribe = phraseStore.subscribe(syncPills);
            if (typeof MutationObserver === 'function') {
              reinsertGuard = new MutationObserver(() => { insertRow(); });
              reinsertGuard.observe(card, { childList: true });
            }
          };

          const PhrasesHost = () => {
            if (featureFlags.phrases !== true) return null;
            // Invisible mount point inside the overlay anchor. The visible
            // row lives in the card flow (see attachBootstrap); the span only
            // gives us a node to climb from and stays display:none forever.
            return React.createElement('span', {
              ref: attachBootstrap,
              className: 'dsh-tools-phraseHost',
              style: { display: 'none' },
              'aria-hidden': 'true',
            });
          };

          const effectBody = () => ctx.slots.inject('conversation.input.overlay', () => {
            const unregister = ctx.slots.register(
              { name: 'conversation.input.overlay', id: 'dsh-tools-phrases', order: 10 },
              () => React.createElement(PhrasesHost),
            );
            return () => {
              try { unregister(); } catch { /* already gone */ }
              teardownRow();
            };
          });
          if (typeof ctx.effect === 'function') {
            return ctx.effect(effectBody, 'dsh-tools: phrase bar');
          }
          return effectBody();
        };

        // ---- auto suggested reply (grey ghost text inside the composer) ----
        // v0.9.0: when an AI turn finishes, ask the Host (`suggest.auto`) for a
        // short "intended reply" drafted from the logged assistant message. It
        // renders as grey ghost text over the EMPTY composer (covering the
        // placeholder). Tab accepts it into the input; typing anything yourself
        // dismisses it until the next turn ends. The slot renders only an
        // invisible bootstrap span — the ghost is a plain DOM node appended to
        // the composer's overlay anchor (same technique as the phrase bar), so
        // it never fights Lexical for the editor's content.
        const registerAutoSuggest = () => {
          if (React === null || typeof ctx?.slots?.register !== 'function'
            || typeof ctx.slots.inject !== 'function') {
            beacon('autoSuggest-reg', { skipped: true, hasReact: React !== null });
            return () => {};
          }
          ensureGenStyles();
          beacon('autoSuggest-reg', { ok: true });
          // The tracker (factory scope) requests through this apply's connection.
          autoSuggestHub().bind({ call, beacon, flags: featureFlags, langOf: () => lang });

          // Shared with the document-level Tab handler (plain DOM, below).
          const live = { suggestion: null, inputActions: null };
          let propsLogged = false;

          const acceptSuggestion = (editable, text) => {
            let inserted = false;
            const actions = live.inputActions;
            if (actions !== null && typeof actions.setDraft === 'function') {
              try { actions.setDraft(text); inserted = true; } catch { inserted = false; }
            }
            if (!inserted) insertDraftIntoComposer(editable, text);
            try {
              editable.focus();
              const selection = window.getSelection();
              if (selection !== null) {
                const range = document.createRange();
                range.selectNodeContents(editable);
                range.collapse(false);   // caret after the accepted text
                selection.removeAllRanges();
                selection.addRange(range);
              }
            } catch { /* best effort — the text is in regardless */ }
          };

          // Tab anywhere inside the composer's editor accepts the ghost. The
          // listener is capture-phase on document so it wins over the editor's
          // own keymap; everything else (modifiers, non-empty draft) falls
          // through untouched.
          const onKeyDown = (event) => {
            if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
            if (event.defaultPrevented) return;
            const suggestion = live.suggestion;
            if (suggestion === null || typeof suggestion.draft !== 'string' || suggestion.draft === '') return;
            const target = event.target;
            // Duck-typed (no instanceof) so events from any realm work.
            if (target === null || typeof target !== 'object' || typeof target.closest !== 'function') return;
            const card = target.closest('[data-composer-card]');
            if (card === null) return;
            const editable = target.closest('[contenteditable="true"]');
            if (editable === null || !card.contains(editable)) return;
            if (readComposerText(target) !== '') return;
            event.preventDefault();
            event.stopPropagation();
            acceptSuggestion(editable, suggestion.draft);
          };

          // v0.11.0: the component no longer requests anything. It (1) reports
          // its lifecycle and its Session's `running` flag to the tracker,
          // (2) feeds the global status snapshot to it, and (3) renders the
          // draft the tracker holds for this Session.
          const GhostHost = (props) => {
            const { sessionId, useSession, useInput, useSessionStatus, inputActions } = props ?? {};
            if (!propsLogged) {
              propsLogged = true;
              call('debug.beacon', { tag: 'autoSuggest.props', keys: Object.keys(props ?? {}).sort() }).catch(() => {});
            }
            const hub = autoSuggestHub();
            const running = typeof useSession === 'function'
              ? (useSession((snapshot) => snapshot?.running === true) ?? false) : false;
            const draft = typeof useInput === 'function'
              ? (useInput((state) => (typeof state?.draft === 'string' ? state.draft : '')) ?? '') : '';
            // The tracker owns the suggestion (null once dismissed/expired);
            // this component only mirrors it.
            const getSnapshot = React.useCallback(() => hub.get(sessionId), [hub, sessionId]);
            const suggestion = React.useSyncExternalStore(hub.subscribe, getSnapshot);
            const bootstrapRef = React.useRef(null);
            const ghostRef = React.useRef(null);
            const hostRef = React.useRef(null);
            const previousRunningRef = React.useRef(running);
            const aliveLoggedRef = React.useRef(false);
            const shownKeyRef = React.useRef(null);
            const sessionRef = React.useRef(sessionId);
            sessionRef.current = sessionId;

            // Instance lifecycle → tracker (live count, gap since the previous
            // instance of this Session, DOM reader). `running` is the flag of
            // the render that mounted this instance.
            React.useEffect(() => {
              const unmount = hub.mount(sessionRef.current, { running, read: findLastAssistantText });
              return unmount;
            }, [hub, sessionId]);

            // This composer's own `running` flag: engages the tracker while
            // the Session runs on screen (one draft per engagement), and is
            // the fallback edge detector when the shell exposes no global
            // status snapshot. Never on mount: switching to an idle Session
            // must not bill the model.
            React.useEffect(() => {
              const wasRunning = previousRunningRef.current;
              previousRunningRef.current = running;
              const id = sessionRef.current;
              if (running) {
                hub.engage(id);
                if (!aliveLoggedRef.current) {
                  aliveLoggedRef.current = true;
                  beacon('autoSuggest-alive', {
                    id: typeof id === 'string', flag: featureFlags.autoSuggest, s: hub.alias(id),
                  });
                }
                return;
              }
              if (wasRunning) hub.turnEnd(id, 'instance');
            }, [running, hub]);

            // The shell's GLOBAL per-Session status snapshot: turn ends of
            // Sessions whose composer is gone (switched away, remounting) are
            // seen here, not by the instance that left.
            const status = typeof useSessionStatus === 'function' ? useSessionStatus((snapshot) => snapshot) : null;
            React.useEffect(() => {
              if (status !== null) hub.observe(status);
            }, [hub, status]);

            const empty = draft.trim() === '';
            const active = suggestion;
            const show = active !== null && empty && !running && featureFlags.autoSuggest === true;

            // Typing anything yourself dismisses the current suggestion for good.
            React.useEffect(() => {
              if (empty || suggestion === null) return;
              hub.dismiss(sessionRef.current);
            }, [empty, suggestion, hub]);

            React.useEffect(() => {
              live.suggestion = show ? active : null;
              live.inputActions = inputActions ?? live.inputActions;
              // Publish the composer's official actions for history recall /
              // Generate / Optimize (whole-draft writes).
              if (inputActions) composerBridge.inputActions = inputActions;
            }, [show, active, inputActions]);
            React.useEffect(() => {
              const published = inputActions ?? null;
              return () => {
                if (published && composerBridge.inputActions === published) composerBridge.inputActions = null;
              };
            }, [inputActions]);

            // Align the ghost with the editor's first text line (the phrase
            // bar or attachments may push the editor down inside the card).
            const alignGhost = (el, card) => {
              const editor = card.querySelector('[contenteditable="true"]');
              const host = hostRef.current;
              if (editor === null || host === null) return;
              const editorRect = editor.getBoundingClientRect();
              const hostRect = host.getBoundingClientRect();
              const style = typeof window.getComputedStyle === 'function'
                ? window.getComputedStyle(editor) : null;
              const lineHeight = style ? parseFloat(style.lineHeight) : NaN;
              const padTop = style ? (parseFloat(style.paddingTop) || 0) : 0;
              const padLeft = style ? (parseFloat(style.paddingLeft) || 0) : 0;
              el.style.top = `${editorRect.top - hostRect.top + padTop}px`;
              el.style.left = `${editorRect.left - hostRect.left + padLeft}px`;
              if (Number.isFinite(lineHeight) && lineHeight > 0) {
                el.style.height = `${lineHeight}px`;
                el.style.lineHeight = `${lineHeight}px`;
              }
            };

            // Bootstrap span → composer card → overlay anchor; the ghost node
            // lives there for the component's whole lifetime. Idempotent: a
            // re-attach keeps the existing ghost (the visibility effect below
            // only re-runs when show/active change, so a fresh hidden node
            // would otherwise swallow a visible suggestion).
            const attachBootstrap = React.useCallback((node) => {
              const ghost = ghostRef.current;
              if (node === null) {
                if (ghost !== null) ghost.remove();
                ghostRef.current = null;
                hostRef.current = null;
                return;
              }
              if (ghost !== null && ghost.isConnected) return;
              const card = typeof node.closest === 'function' ? node.closest('[data-composer-card]') : null;
              if (card === null) return;
              const host = card.querySelector('[data-composer-overlay]') ?? node.parentElement ?? card;
              const el = document.createElement('div');
              el.className = 'dsh-tools-ghost';
              el.hidden = true;
              el.setAttribute('aria-hidden', 'true');
              const text = document.createElement('span');
              text.className = 'dsh-tools-ghostText';
              const keycap = document.createElement('span');
              keycap.className = 'dsh-tools-ghostKey';
              keycap.textContent = t('autoSuggestKey');
              el.append(text, keycap);
              host.appendChild(el);
              ghostRef.current = el;
              hostRef.current = host;
            }, []);

            // Stable identity: React re-runs ref callbacks whenever their
            // identity changes, which would detach/re-create the ghost on
            // every render.
            const bootstrapRefCallback = React.useCallback((node) => {
              bootstrapRef.current = node;
              attachBootstrap(node);
            }, [attachBootstrap]);

            React.useEffect(() => {
              const el = ghostRef.current;
              if (el === null) return;
              if (!show) {
                el.hidden = true;
                return;
              }
              const card = bootstrapRef.current?.closest?.('[data-composer-card]') ?? null;
              if (!el.isConnected && hostRef.current !== null) hostRef.current.appendChild(el);
              if (card !== null) alignGhost(el, card);
              el.firstChild.textContent = active.draft;
              el.title = t('autoSuggestHint');
              el.hidden = false;
              // Shown once per draft: `age` is how long ago the Host drafted
              // it — small right after a turn, large when replayed on a
              // later visit / remount.
              if (shownKeyRef.current !== active.key) {
                shownKeyRef.current = active.key;
                beacon('autoSuggest-show', { s: hub.alias(sessionRef.current), age: hub.age(active) });
              }
            }, [show, active]);

            return React.createElement('span', {
              ref: bootstrapRefCallback,
              className: 'dsh-tools-ghostHost',
              style: { display: 'none' },
              'aria-hidden': 'true',
            });
          };

          // Register through ctx.slots.inject(): on a cold page load the shell
          // declares `conversation.input.overlay` ~1s AFTER this module's
          // apply() runs, and a direct ctx.slots.register() throws
          // "slot … is not declared" (which is exactly why the ghost went
          // missing after an app restart while hot reloads worked). inject()
          // waits for the declaration and re-runs this body on re-declaration.
          // On re-declaration the renderer disposes the previous entry
          // asynchronously, so the immediate re-register can hit
          // "already has an entry with id" — retry briefly instead of throwing
          // (an exception here retires the injection permanently).
          const effectBody = () => ctx.slots.inject('conversation.input.overlay', () => {
            const attemptRegistration = (attempt) => {
              try {
                const unregister = ctx.slots.register(
                  { name: 'conversation.input.overlay', id: 'dsh-tools-auto-suggest', order: 9 },
                  (props) => React.createElement(GhostHost, props),
                );
                beacon('autoSuggest-registered', { attempt });
                return unregister;
              } catch (error) {
                const message = String(error?.message ?? error);
                beacon('autoSuggest-register-retry', { attempt, message: message.slice(0, 160) });
                if (attempt >= 12) return () => {};
                let unregister = null;
                let done = false;
                const timer = setTimeout(() => {
                  if (done) return;
                  try { unregister = attemptRegistration(attempt + 1); } catch { /* give up */ }
                }, 50);
                return () => { done = true; clearTimeout(timer); if (unregister) unregister(); };
              }
            };

            beacon('autoSuggest-inject', {});
            let unregisterSlot = null;
            try { unregisterSlot = attemptRegistration(1); } catch (error) {
              beacon('autoSuggest-register-fail', { message: String(error?.message ?? error).slice(0, 160) });
            }
            // One Tab listener per window: a re-apply without cleanup (HMR
            // graph sync, double refresh) must not stack accept handlers.
            const PREVIOUS_KEY = '__dshToolsGhostKeyDispose';
            try { if (typeof window[PREVIOUS_KEY] === 'function') window[PREVIOUS_KEY](); } catch { /* ignore */ }
            let keyDisposed = false;
            const disposeKey = () => {
              if (keyDisposed) return;
              keyDisposed = true;
              document.removeEventListener('keydown', onKeyDown, true);
              try { if (window[PREVIOUS_KEY] === disposeKey) delete window[PREVIOUS_KEY]; } catch { /* ignore */ }
            };
            document.addEventListener('keydown', onKeyDown, true);
            try { window[PREVIOUS_KEY] = disposeKey; } catch { /* ignore */ }
            return () => {
              if (unregisterSlot) { try { unregisterSlot(); } catch { /* already gone */ } }
              disposeKey();
              live.suggestion = null;
            };
          });
          if (typeof ctx.effect === 'function') {
            return ctx.effect(effectBody, 'dsh-tools: auto suggested reply');
          }
          return effectBody();
        };

        // ---- settings panel (slot settings.section) ----
        const registerSettingsPanel = () => {
          if (React === null || typeof ctx?.slots?.register !== 'function'
            || typeof ctx.slots.inject !== 'function') {
            return () => {};
          }
          ensureGenStyles();

          const TOGGLES = [
            ['moreMenu', 'fMoreMenu'],
            ['generate', 'fGenerate'],
            ['optimize', 'fOptimize'],
            ['autoSuggest', 'fAutoSuggest'],
            ['history', 'fHistory'],
            ['sc', 'fSc'],
            ['st', 'fSt'],
            ['usage', 'fUsage'],
            ['openSidebar', 'fOpenSidebar'],
            ['modeSwitch', 'fModeSwitch'],
            ['phrases', 'fPhrases'],
          ];

          // Native directory picker (Client uiWorkspace service), when present.
          // ctx.get on an undeclared service may throw (Cordis inject rules),
          // so fall back to a runtime child fiber capture.
          let pickDirectory = null;
          try { pickDirectory = ctx.get('uiWorkspace')?.pickDirectory ?? null; } catch { pickDirectory = null; }
          if (typeof pickDirectory !== 'function') {
            try {
              const pickerFiber = ctx.inject(['uiWorkspace'], (scope) => {
                pickDirectory = typeof scope?.uiWorkspace?.pickDirectory === 'function' ? scope.uiWorkspace.pickDirectory : null;
              });
              if (pickerFiber && typeof pickerFiber.dispose === 'function') {
                keep(() => { try { pickerFiber.dispose(); } catch { /* already disposed */ } });
              }
            } catch { /* client runtime without callback inject — picker stays unavailable */ }
          }

          const ToolsPanel = () => {
            const [flags, setFlags] = React.useState({ ...featureFlags });
            const [custom, setCustom] = React.useState(modelOverride.provider !== '' && modelOverride.model !== '');
            const [provider, setProvider] = React.useState(modelOverride.provider);
            const [model, setModel] = React.useState(modelOverride.model);
            const [providers, setProviders] = React.useState(null);   // null = loading
            const [modelsError, setModelsError] = React.useState('');
            const [saveState, setSaveState] = React.useState('idle'); // idle | busy | saved | error
            const [saveNote, setSaveNote] = React.useState('');
            const [roots, setRoots] = React.useState(null);           // null = loading
            const [rootError, setRootError] = React.useState('');
            const [phrasesDraft, setPhrasesDraft] = React.useState(null); // null = loading

            React.useEffect(() => {
              let alive = true;
              (async () => {
                try {
                  const result = await call('models.list', {});
                  if (!alive) return;
                  if (result?.ok === true && Array.isArray(result.value?.providers)) {
                    setProviders(result.value.providers);
                  } else {
                    setModelsError(result?.error?.message ?? t('modelsFailed'));
                  }
                } catch (error) {
                  if (alive) setModelsError(error?.message ?? String(error));
                }
              })();
              (async () => {
                try {
                  const result = await call('settings.get', {});
                  if (!alive) return;
                  if (result?.ok === true && Array.isArray(result.value?.settings?.sc?.roots)) {
                    setRoots(result.value.settings.sc.roots.slice());
                  } else {
                    setRoots([]);
                  }
                  if (result?.ok === true && Array.isArray(result.value?.settings?.phrases)) {
                    setPhrasesDraft(result.value.settings.phrases.slice(0, 5));
                  } else {
                    setPhrasesDraft([]);
                  }
                } catch (error) {
                  if (alive) { setRoots([]); setPhrasesDraft([]); setRootError(error?.message ?? String(error)); }
                }
              })();
              return () => { alive = false; };
            }, []);

            const providerModels = React.useMemo(() => {
              if (providers === null) return [];
              const group = providers.find((p) => p.provider === provider);
              return Array.isArray(group?.models) ? group.models : [];
            }, [providers, provider]);

            const addRoot = async () => {
              setRootError('');
              try {
                if (typeof pickDirectory !== 'function') {
                  setRootError(t('scAddRoot') + ': pickDirectory unavailable');
                  return;
                }
                const picked = await pickDirectory();
                if (typeof picked === 'string' && picked !== '') {
                  setRoots((current) => {
                    const list = current ?? [];
                    const lower = new Set(list.map((r) => r.toLowerCase()));
                    return lower.has(picked.toLowerCase()) ? list : [...list, picked];
                  });
                }
              } catch (error) {
                setRootError(error?.message ?? String(error));
              }
            };

            const removeRoot = (path) => {
              setRoots((current) => (current ?? []).filter((r) => r !== path));
            };

            const addPhrase = () => {
              setPhrasesDraft((current) => {
                const list = current ?? [];
                if (list.length >= 5) return list;
                return [...list, ''];
              });
            };
            const editPhrase = (index, value) => {
              setPhrasesDraft((current) => (current ?? []).map((p, i) => (i === index ? value.slice(0, 200) : p)));
            };
            const removePhrase = (index) => {
              setPhrasesDraft((current) => (current ?? []).filter((_, i) => i !== index));
            };

            const onSave = async () => {
              setSaveState('busy');
              setSaveNote(t('saving'));
              const payload = {
                features: Object.fromEntries(TOGGLES.map(([key]) => [key, flags[key] === true])),
                model: custom && provider !== '' && model !== '' ? { provider, model } : { provider: '', model: '' },
                sc: { roots: roots ?? [] },
                phrases: phrasesDraft ?? [],
              };
              try {
                const result = await call('settings.set', payload);
                if (result?.ok === true && result.value?.settings) {
                  const settings = result.value.settings;
                  Object.assign(featureFlags, settings.features);
                  Object.assign(modelOverride, settings.model);
                  setFlags({ ...featureFlags });
                  if (Array.isArray(settings.phrases)) phraseStore.set(settings.phrases);
                  runtime.applyFlags?.();
                  setSaveState('saved');
                  setSaveNote(t('saved'));
                } else {
                  setSaveState('error');
                  setSaveNote(result?.error?.message ?? t('saveFailed'));
                }
              } catch (error) {
                setSaveState('error');
                setSaveNote(error?.message ?? String(error));
              }
            };

            const toggleRow = (key, dictKey) => React.createElement('label', { className: 'dsh-tools-toggle', key: key },
              React.createElement('input', {
                type: 'checkbox',
                checked: flags[key] === true,
                onChange: (event) => setFlags({ ...flags, [key]: event.target.checked }),
              }),
              React.createElement('span', null, t(dictKey)));

            const radio = (value, dictKey) => React.createElement('label', { className: 'dsh-tools-radio', key: value },
              React.createElement('input', {
                type: 'radio',
                name: 'dsh-tools-model-mode',
                checked: custom === value,
                onChange: () => {
                  setCustom(value);
                  if (!value) { setProvider(''); setModel(''); }
                },
              }),
              React.createElement('span', null, t(dictKey)));

            return React.createElement('div', { className: 'dsh-tools-panel' },
              React.createElement('section', null,
                React.createElement('h4', null, t('settingsTitle')),
                React.createElement('p', null, t('settingsIntro')),
                ...TOGGLES.map(([key, dictKey]) => toggleRow(key, dictKey))),
              React.createElement('section', null,
                React.createElement('h4', null, t('modelTitle')),
                radio(false, 'modelFollow'),
                radio(true, 'modelCustom'),
                custom ? React.createElement('div', { className: 'dsh-tools-selects' },
                  React.createElement('select', {
                    className: 'dsh-tools-select',
                    value: provider,
                    onChange: (event) => { setProvider(event.target.value); setModel(''); },
                  },
                  React.createElement('option', { value: '' }, `— ${t('modelProvider')} —`),
                  ...(providers ?? []).map((p) => React.createElement('option', { key: p.provider, value: p.provider }, p.label ?? p.provider))),
                  React.createElement('select', {
                    className: 'dsh-tools-select',
                    value: model,
                    disabled: provider === '',
                    onChange: (event) => setModel(event.target.value),
                  },
                  React.createElement('option', { value: '' }, `— ${t('modelModel')} —`),
                  providerModels.map((m) => React.createElement('option', { key: m.id, value: m.id }, m.label ?? m.id))),
                ) : null,
                providers === null ? React.createElement('p', null, modelsError !== '' ? modelsError : t('modelsLoading'))
                  : (modelsError !== '' ? React.createElement('p', { className: 'dsh-tools-note is-error' }, modelsError)
                    : (providers.every((p) => !p.models?.length) ? React.createElement('p', null, t('modelsEmpty')) : null))),
              React.createElement('section', null,
                React.createElement('h4', null, t('scRootsTitle')),
                React.createElement('p', null, t('scRootsIntro')),
                ...(roots ?? []).map((root) => React.createElement('div', { className: 'dsh-tools-scRootRow', key: root },
                  React.createElement('span', { className: 'dsh-tools-scRootPath', title: root }, root),
                  React.createElement('button', {
                    type: 'button',
                    className: 'dsh-tools-scRootRemove',
                    onClick: () => removeRoot(root),
                  }, t('scRemoveRoot')))),
                React.createElement('button', {
                  type: 'button',
                  className: 'dsh-tools-scBtn',
                  onClick: () => { void addRoot(); },
                },
                React.createElement('span', { dangerouslySetInnerHTML: { __html: SC_PLUS_GLYPH } }),
                React.createElement('span', null, t('scAddRoot'))),
                rootError !== '' ? React.createElement('p', { className: 'dsh-tools-note is-error' }, rootError) : null),
              React.createElement('section', null,
                React.createElement('h4', null, t('phrasesTitle')),
                React.createElement('p', null, t('phrasesIntro')),
                ...(phrasesDraft ?? []).map((phrase, index) => React.createElement('div', { className: 'dsh-tools-phraseRow', key: `phrase-${index}` },
                  React.createElement('input', {
                    className: 'dsh-tools-phraseInput',
                    type: 'text',
                    value: phrase,
                    placeholder: t('phrasesPlaceholder'),
                    onChange: (event) => editPhrase(index, event.target.value),
                  }),
                  React.createElement('button', {
                    type: 'button',
                    className: 'dsh-tools-scRootRemove',
                    onClick: () => removePhrase(index),
                  }, t('scRemoveRoot')))),
                (phrasesDraft ?? []).length < 5 ? React.createElement('button', {
                  type: 'button',
                  className: 'dsh-tools-scBtn',
                  onClick: addPhrase,
                },
                React.createElement('span', { dangerouslySetInnerHTML: { __html: SC_PLUS_GLYPH } }),
                React.createElement('span', null, t('phrasesAdd')))
                  : React.createElement('p', { className: 'dsh-tools-note' }, t('phrasesFull'))),
              React.createElement('div', { className: 'dsh-tools-panelFooter' },
                React.createElement('button', {
                  type: 'button',
                  className: 'dsh-tools-primary',
                  disabled: saveState === 'busy' || (custom && (provider === '' || model === '')),
                  onClick: (event) => { void onSave(event); },
                }, t('save')),
                saveNote !== '' ? React.createElement('span', {
                  className: `dsh-tools-note${saveState === 'error' ? ' is-error' : ''}`,
                }, saveNote) : null));
          };

          const effectBody = () => ctx.slots.inject('settings.section', () => {
            const unregister = ctx.slots.register(
              { name: 'settings.section', id: 'dsh-tools', order: 23, label: () => t('settingsTitle') },
              () => React.createElement(ToolsPanel),
            );
            return () => { try { unregister(); } catch { /* already gone */ } };
          });
          if (typeof ctx.effect === 'function') {
            return ctx.effect(effectBody, 'dsh-tools: settings panel');
          }
          return effectBody();
        };

        // ---- shared terminals (right sidebar tab + pop-out window) ----
        // The PTYs are owned by the Host (index.js st.*) and outlive every
        // session. This UI only streams them through st.read (sinceLine
        // cursor) and types into them through st.send. The transcript is
        // plain text the Host already stripped of ANSI escapes, so a <pre>
        // is all the rendering we need — no xterm dependency.
        // Visual language: iOS-style grouped lists and sheets on top of the
        // app's semantic color aliases (light/dark adaptive), one Lucide-style
        // outline icon family, 10/12/16px radii, 150-300ms ease-out motion.
        const ST_TAB_TYPE_ID = 'dsh-tools-st';
        const ST_POPUP_QUERY = 'dsh-tools-st';
        const ST_POPUP_HASH = /^#dsh-tools-st=(T\d+)$/;
        const ST_POLL_MS = 500;
        const ST_POLL_EXITED_MS = 2000;
        const ST_VIEW_LINES = 2000;
        // Shells redraw the prompt line in place while a person types
        // (PSReadLine) and spinners/progress bars rewrite their own line, so
        // every poll re-reads a trailing window instead of appending blindly.
        const ST_REREAD_LINES = 40;

        function ensureStStyles() {
          if (typeof document === 'undefined') return;
          upsertStyle('dsh-tools-st-styles', [
            // Tokens: DSH semantic aliases with iOS-like fallbacks, so the
            // panel follows the app's light/dark theme instead of hard-coding.
            '.dsh-tools-st{--st-bg:var(--dsw-alias-bg-base,#f2f2f7);--st-surface:var(--dsw-alias-bg-layer-1,#fff);--st-surface2:var(--dsw-alias-bg-layer-2,#f2f2f7);--st-label:var(--dsw-alias-label-primary,#1c1c1e);--st-label2:var(--dsw-alias-label-secondary,#636366);--st-label3:var(--dsw-alias-label-tertiary,#8e8e93);--st-sep:var(--dsw-alias-border-l1,rgba(60,60,67,.18));--st-fill:var(--dsw-alias-interactive-bg-hover,rgba(118,118,128,.12));--st-accent:#007aff;--st-ok:#34c759;--st-err:#ff3b30;--st-mono:var(--dsw-alias-font-mono,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace);position:relative;display:flex;flex-direction:column;height:100%;min-height:0;background:var(--st-bg);color:var(--st-label);font-size:13px;line-height:1.45;-webkit-font-smoothing:antialiased;}',
            // Dark surface (set by stApplyTheme): iOS dark-mode system colours.
            '.dsh-tools-st.dsh-tools-stDark{--st-accent:#0a84ff;--st-ok:#30d158;--st-err:#ff453a;}',
            '.dsh-tools-st *{box-sizing:border-box;}',
            '.dsh-tools-st button{font:inherit;margin:0;}',
            '.dsh-tools-st :focus-visible{outline:2px solid var(--st-accent);outline-offset:2px;}',
            '.dsh-tools-st :focus:not(:focus-visible){outline:none;}',
            // Filled controls always carry white glyphs, whatever a host stylesheet does to `button`.
            '.dsh-tools-st .dsh-tools-stBtnPri,.dsh-tools-st .dsh-tools-stIconBtnPri,.dsh-tools-st .dsh-tools-stSend{color:#fff;}',
            // Large-title nav bar (list view)
            '.dsh-tools-stNav{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:16px 16px 6px;}',
            '.dsh-tools-stNavTitle{font-size:22px;font-weight:700;letter-spacing:-.01em;line-height:1.2;}',
            '.dsh-tools-stNavSub{margin-top:2px;font-size:11px;color:var(--st-label3);}',
            '.dsh-tools-stScroll{flex:1;min-height:0;overflow:auto;padding-bottom:12px;}',
            // Circular icon buttons (28px in the sidebar, 40px in the pop-out)
            '.dsh-tools-stIconBtn{display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;height:28px;padding:0;border:0;border-radius:50%;background:var(--st-fill);color:var(--st-accent);cursor:pointer;transition:background .15s ease-out,filter .15s ease-out,transform .1s ease-out;}',
            '.dsh-tools-stIconBtn:not(.dsh-tools-stIconBtnPri):not(:disabled):hover{background:var(--st-surface2);filter:brightness(.96);}',
            '.dsh-tools-stIconBtn:not(:disabled):active{transform:scale(.92);}',
            '.dsh-tools-stIconBtnPri{background:var(--st-accent);color:#fff;}',
            '.dsh-tools-stIconBtnPri:not(:disabled):hover{filter:brightness(1.08);}',
            '.dsh-tools-stIconBtnPlain{background:transparent;color:var(--st-label2);}',
            '.dsh-tools-stIconBtnPlain:not(:disabled):hover{background:var(--st-fill);filter:none;color:var(--st-label);}',
            '.dsh-tools-stIconBtn:disabled{opacity:.35;cursor:default;}',
            '.dsh-tools-stItemClose{color:var(--st-label3);}',
            '.dsh-tools-stItemClose:not(:disabled):hover{background:var(--st-fill);color:var(--st-err);}',
            // Text buttons
            '.dsh-tools-stBtn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:30px;padding:0 14px;border:0;border-radius:10px;background:var(--st-fill);color:var(--st-label);font-size:13px;font-weight:500;white-space:nowrap;cursor:pointer;transition:background .15s ease-out,filter .15s ease-out,transform .1s ease-out,opacity .15s ease-out;}',
            '.dsh-tools-stBtn:not(:disabled):hover{filter:brightness(.95);}',
            '.dsh-tools-stBtn:not(:disabled):active{transform:scale(.97);}',
            '.dsh-tools-stBtn:disabled{opacity:.4;cursor:default;}',
            '.dsh-tools-stBtnPri{background:var(--st-accent);color:#fff;}',
            '.dsh-tools-stBtnPri:not(:disabled):hover{filter:brightness(1.08);}',
            '.dsh-tools-stBtnGhost{background:transparent;color:var(--st-accent);}',
            '.dsh-tools-stBtnGhost:not(:disabled):hover{background:var(--st-fill);filter:none;}',
            '.dsh-tools-stBtnDanger{background:var(--st-fill);color:var(--st-err);}',
            '.dsh-tools-stBtnSm{min-height:26px;padding:0 10px;font-size:12px;}',
            // Inset grouped list
            '.dsh-tools-stSection{padding:12px 20px 6px;font-size:11px;font-weight:500;color:var(--st-label3);}',
            '.dsh-tools-stGroup{margin:0 12px;background:var(--st-surface);border:1px solid var(--st-sep);border-radius:12px;overflow:hidden;}',
            '.dsh-tools-stItem{position:relative;display:flex;align-items:center;gap:10px;padding:10px 8px 10px 14px;cursor:pointer;transition:background .15s ease-out;}',
            '.dsh-tools-stItem:hover{background:var(--st-fill);}',
            '.dsh-tools-stItem + .dsh-tools-stItem::before{content:"";position:absolute;left:34px;right:0;top:0;border-top:1px solid var(--st-sep);}',
            '.dsh-tools-stDot{flex:none;width:10px;height:10px;border-radius:50%;background:var(--st-label3);}',
            '.dsh-tools-stDotRun{background:var(--st-ok);box-shadow:0 0 0 3px rgba(52,199,89,.18);animation:dshToolsStPulse 1.8s ease-in-out infinite;}',
            '@keyframes dshToolsStPulse{0%,100%{box-shadow:0 0 0 3px rgba(52,199,89,.18);}50%{box-shadow:0 0 0 6px rgba(52,199,89,.04);}}',
            '@media (prefers-reduced-motion:reduce){.dsh-tools-stDotRun{animation:none;}.dsh-tools-st *{transition:none!important;}}',
            '.dsh-tools-stItemMain{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;}',
            '.dsh-tools-stItemName{font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
            '.dsh-tools-stItemMeta{font-family:var(--st-mono);font-size:11px;color:var(--st-label2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
            // Loading skeleton / empty state / hint / error banner
            '.dsh-tools-stSkel{height:44px;margin:0 12px 8px;border-radius:12px;background:linear-gradient(90deg,var(--st-fill) 25%,transparent 50%,var(--st-fill) 75%);background-size:200% 100%;animation:dshToolsStShimmer 1.2s linear infinite;}',
            '@keyframes dshToolsStShimmer{from{background-position:200% 0;}to{background-position:-200% 0;}}',
            '.dsh-tools-stEmpty{display:flex;flex-direction:column;align-items:center;gap:6px;padding:36px 24px 28px;text-align:center;color:var(--st-label2);}',
            '.dsh-tools-stEmptyIcon{display:flex;align-items:center;justify-content:center;width:56px;height:56px;margin-bottom:4px;border-radius:18px;background:var(--st-fill);color:var(--st-accent);}',
            '.dsh-tools-stEmptyTitle{font-size:15px;font-weight:600;color:var(--st-label);}',
            '.dsh-tools-stEmptyText{max-width:260px;font-size:12px;line-height:1.6;}',
            '.dsh-tools-stHint{margin:12px 12px 0;padding:10px 12px;border-radius:12px;background:var(--st-surface);border:1px solid var(--st-sep);font-size:11px;line-height:1.6;color:var(--st-label2);}',
            '.dsh-tools-stHint code{font-family:var(--st-mono);font-size:11px;padding:1px 4px;border-radius:4px;background:var(--st-fill);color:var(--st-label);}',
            '.dsh-tools-stBanner{margin:12px 12px 0;padding:9px 12px;border-radius:12px;background:rgba(255,59,48,.1);color:var(--st-err);font-size:12px;line-height:1.5;}',
            // Sheet ("New terminal" alert with a text field)
            '.dsh-tools-stSheetWrap{position:absolute;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.22);}',
            '.dsh-tools-stSheet{width:100%;max-width:300px;padding:20px 16px 14px;border-radius:16px;background:var(--st-surface);box-shadow:0 20px 60px rgba(0,0,0,.28),0 0 0 1px var(--st-sep);text-align:center;}',
            '.dsh-tools-stSheetTitle{font-size:16px;font-weight:600;}',
            '.dsh-tools-stSheetText{margin:4px 0 12px;font-size:12px;line-height:1.5;color:var(--st-label2);}',
            '.dsh-tools-stSheetCwd{display:block;margin-top:4px;font-family:var(--st-mono);font-size:11px;color:var(--st-label3);word-break:break-all;}',
            '.dsh-tools-stSheetInput{width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--st-sep);background:var(--st-surface2);color:var(--st-label);font:inherit;font-size:14px;text-align:center;}',
            '.dsh-tools-stSheetInput:focus{outline:none;border-color:var(--st-accent);box-shadow:0 0 0 3px rgba(0,122,255,.2);}',
            '.dsh-tools-stSheetBtns{display:flex;gap:8px;margin-top:14px;}',
            '.dsh-tools-stSheetBtns .dsh-tools-stBtn{flex:1;}',
            // Console: nav bar, transcript card, jump pill, composer, action row
            '.dsh-tools-stNavBar{display:flex;align-items:center;gap:8px;padding:8px 10px 6px 8px;}',
            '.dsh-tools-stNavBarMain{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px;}',
            '.dsh-tools-stNavBarTitle{font-size:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
            '.dsh-tools-stNavBarSub{font-family:var(--st-mono);font-size:11px;color:var(--st-label3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
            '.dsh-tools-stBadge{display:inline-flex;align-items:center;gap:5px;padding:2px 8px 2px 6px;border-radius:999px;background:var(--st-fill);font-size:11px;font-weight:500;color:var(--st-label2);white-space:nowrap;}',
            '.dsh-tools-stBadgeDot{width:7px;height:7px;border-radius:50%;background:var(--st-label3);}',
            '.dsh-tools-stBadgeDotRun{background:var(--st-ok);}',
            '.dsh-tools-stMenuAnchor{position:relative;display:flex;}',
            '.dsh-tools-stMenu{position:absolute;top:32px;right:0;z-index:30;display:flex;flex-direction:column;gap:2px;min-width:168px;padding:4px;border-radius:12px;background:var(--st-surface);border:1px solid var(--st-sep);box-shadow:0 12px 32px rgba(0,0,0,.18);}',
            '.dsh-tools-stMenuItem{display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;border:0;border-radius:8px;background:transparent;color:var(--st-label);font-size:13px;text-align:left;cursor:pointer;}',
            '.dsh-tools-stMenuItem:hover{background:var(--st-fill);}',
            '.dsh-tools-stMenuItem svg{color:var(--st-label2);}',
            '.dsh-tools-stMenuDanger{color:var(--st-err);}',
            '.dsh-tools-stMenuDanger svg{color:var(--st-err);}',
            '.dsh-tools-stBody{position:relative;flex:1;min-height:0;display:flex;flex-direction:column;margin:0 10px;border-radius:12px;background:var(--st-surface);border:1px solid var(--st-sep);overflow:hidden;}',
            '.dsh-tools-stPre{flex:1;min-height:0;overflow:auto;margin:0;padding:10px 0;font-family:var(--st-mono);font-size:12px;line-height:1.55;white-space:pre-wrap;word-break:break-all;user-select:text;}',
            '.dsh-tools-stPre div{min-height:1.55em;padding-right:12px;}',
            '.dsh-tools-stPre div::before{content:attr(data-n);display:inline-block;width:44px;padding-right:10px;text-align:right;font-size:10.5px;color:var(--st-label3);opacity:.75;user-select:none;}',
            '.dsh-tools-stAi{background:rgba(0,122,255,.08);box-shadow:inset 3px 0 0 var(--st-accent);}',
            '.dsh-tools-stDark .dsh-tools-stAi{background:rgba(10,132,255,.18);}',
            '.dsh-tools-stJump{position:absolute;right:14px;bottom:12px;z-index:5;display:inline-flex;align-items:center;gap:4px;padding:6px 10px;border-radius:999px;border:1px solid var(--st-sep);background:var(--st-surface);color:var(--st-accent);font-size:12px;font-weight:500;box-shadow:0 6px 20px rgba(0,0,0,.12);cursor:pointer;}',
            '.dsh-tools-stComposer{display:flex;align-items:center;gap:6px;margin:10px 10px 0;padding:5px 5px 5px 12px;border-radius:16px;background:var(--st-surface);border:1px solid var(--st-sep);transition:border-color .15s ease-out,box-shadow .15s ease-out;}',
            '.dsh-tools-stComposer:focus-within{border-color:var(--st-accent);box-shadow:0 0 0 3px rgba(0,122,255,.18);}',
            '.dsh-tools-stInput{flex:1;min-width:0;padding:6px 0;border:0;background:transparent;color:var(--st-label);font:inherit;font-size:13px;}',
            '.dsh-tools-stInput:focus{outline:none;}',
            '.dsh-tools-stInput::placeholder{color:var(--st-label3);}',
            '.dsh-tools-stSend{width:30px;height:30px;}',
            '.dsh-tools-stActions{display:flex;align-items:center;gap:8px;padding:8px 10px 10px;}',
            '.dsh-tools-stNote{flex:1;min-width:0;font-size:11px;color:var(--st-label3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
            '.dsh-tools-stErr{color:var(--st-err);}',
            // Find bar (console) and all-terminals search (list): iOS search field + capsule toggles
            '.dsh-tools-stFind{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 10px 6px;}',
            '.dsh-tools-stFindField{flex:1;min-width:120px;display:flex;align-items:center;gap:6px;height:32px;padding:0 8px;border-radius:10px;background:var(--st-surface2);color:var(--st-label3);transition:box-shadow .15s ease-out;}',
            '.dsh-tools-stFindField:focus-within{background:var(--st-surface);box-shadow:0 0 0 3px rgba(0,122,255,.18);}',
            '.dsh-tools-stFindInput{flex:1;min-width:0;border:0;background:transparent;color:var(--st-label);font:inherit;font-size:13px;}',
            '.dsh-tools-stFindInput:focus{outline:none;}',
            '.dsh-tools-stFindInput::placeholder{color:var(--st-label3);}',
            '.dsh-tools-stFindClear{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;padding:0;border:0;border-radius:50%;background:var(--st-label3);color:#fff;cursor:pointer;}',
            '.dsh-tools-stFindOpt{display:inline-flex;align-items:center;height:24px;padding:0 8px;border:0;border-radius:7px;background:var(--st-fill);color:var(--st-label2);font-family:var(--st-mono);font-size:11px;font-weight:600;cursor:pointer;transition:background .15s ease-out;}',
            '.dsh-tools-stFindOpt[aria-pressed="true"]{background:var(--st-accent);color:#fff;}',
            '.dsh-tools-stFindCount{min-width:44px;text-align:center;font-size:11px;font-variant-numeric:tabular-nums;color:var(--st-label2);white-space:nowrap;}',
            '.dsh-tools-stFind .dsh-tools-stIconBtn{width:24px;height:24px;}',
            '.dsh-tools-stHit{background:rgba(255,214,10,.55);color:inherit;border-radius:2px;box-decoration-break:clone;}',
            '.dsh-tools-stHitCur{background:var(--st-accent);color:#fff;}',
            '.dsh-tools-stDark .dsh-tools-stHit{background:rgba(255,214,10,.32);}',
            '.dsh-tools-stSearch{display:flex;align-items:center;gap:6px;margin:4px 12px 8px;height:34px;padding:0 10px;border-radius:10px;background:var(--st-surface2);color:var(--st-label3);transition:box-shadow .15s ease-out;}',
            '.dsh-tools-stSearch:focus-within{background:var(--st-surface);box-shadow:0 0 0 3px rgba(0,122,255,.18);}',
            '.dsh-tools-stSearchInput{flex:1;min-width:0;border:0;background:transparent;color:var(--st-label);font:inherit;font-size:13px;}',
            '.dsh-tools-stSearchInput:focus{outline:none;}',
            '.dsh-tools-stSearchInput::placeholder{color:var(--st-label3);}',
            '.dsh-tools-stSearchClear{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;padding:0;border:0;border-radius:50%;background:var(--st-label3);color:#fff;cursor:pointer;}',
            '.dsh-tools-stResultLine{display:block;width:100%;padding:4px 14px 4px 34px;border:0;background:transparent;color:var(--st-label2);font-family:var(--st-mono);font-size:11px;line-height:1.5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left;cursor:pointer;}',
            '.dsh-tools-stResultLine:hover{background:var(--st-fill);}',
            '.dsh-tools-stResultLine .dsh-tools-stHit{color:var(--st-label);}',
            '.dsh-tools-stResultLast{padding:6px 14px 8px 34px;font-size:11px;color:var(--st-label3);}',
            '.dsh-tools-stGroupItem + .dsh-tools-stGroupItem{border-top:1px solid var(--st-sep);}',
            '.dsh-tools-stGroupItem .dsh-tools-stItem + .dsh-tools-stResultLine{margin-top:2px;}',
            '.dsh-tools-stGroupItem .dsh-tools-stResultLine:last-child{padding-bottom:8px;}',
            // Pop-out window: full viewport, 40px targets
            '.dsh-tools-stKiosk{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base,#f2f2f7);}',
            '.dsh-tools-stKiosk .dsh-tools-st{flex:1;min-height:0;}',
            '.dsh-tools-stKiosk .dsh-tools-stIconBtn{width:40px;height:40px;}',
            '.dsh-tools-stKiosk .dsh-tools-stComposer{padding:8px 8px 8px 16px;border-radius:22px;}',
            '.dsh-tools-stKiosk .dsh-tools-stInput{font-size:15px;padding:8px 0;}',
            '.dsh-tools-stKiosk .dsh-tools-stSend{width:36px;height:36px;}',
            '.dsh-tools-stKiosk .dsh-tools-stPre{font-size:13px;}',
            '.dsh-tools-stHidden{display:none!important;}',
          ].join('\n'));
        }

        // The host theme's `--dsw-alias-*` variables are optional. A token whose
        // alias is missing (or defined as an unusable chain) computes to
        // transparent; it then falls back to the iOS default. A dark surface
        // switches the system colours. Called with the mounted root element.
        const ST_TOKEN_FALLBACKS = [
          ['--st-bg', '#f2f2f7'], ['--st-surface', '#ffffff'], ['--st-surface2', '#f2f2f7'],
          ['--st-label', '#1c1c1e'], ['--st-label2', '#636366'], ['--st-label3', '#8e8e93'],
          ['--st-sep', 'rgba(60,60,67,.18)'], ['--st-fill', 'rgba(118,118,128,.12)'],
        ];
        function stParseColor(value) {
          const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/.exec(String(value || ''));
          if (!m) return null;
          return { r: Number(m[1]) / 255, g: Number(m[2]) / 255, b: Number(m[3]) / 255, a: m[4] === undefined ? 1 : Number(m[4]) };
        }
        function stLuminance(color) {
          const f = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
          return 0.2126 * f(color.r) + 0.7152 * f(color.g) + 0.0722 * f(color.b);
        }
        function stApplyTheme(root) {
          if (!root || typeof getComputedStyle !== 'function' || typeof document === 'undefined') return;
          try {
            const probe = document.createElement('span');
            probe.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden;pointer-events:none;';
            root.appendChild(probe);
            const read = (token) => { probe.style.background = `var(${token})`; return stParseColor(getComputedStyle(probe).backgroundColor); };
            for (const [token, fallback] of ST_TOKEN_FALLBACKS) {
              const color = read(token);
              if (!color || color.a === 0) root.style.setProperty(token, fallback);
            }
            const surface = read('--st-surface') || read('--st-bg');
            const dark = !!surface && stLuminance(surface) < 0.4;
            root.classList.toggle('dsh-tools-stDark', dark);
            root.dataset.stTheme = dark ? 'dark' : 'light';
            probe.remove();
          } catch { /* no layout engine here: keep the light defaults */ }
        }
        const stThemeRef = (el) => { if (el) stApplyTheme(el); };

        // Lucide-style outline icons: one stroke family, drawn as inline SVG
        // (never emoji as structural UI glyphs).
        const ST_ICON_PATHS = {
          plus: ['M12 5v14', 'M5 12h14'],
          back: ['M15 18l-6-6 6-6'],
          close: ['M18 6L6 18', 'M6 6l12 12'],
          more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
          send: ['M12 19V5', 'M5 12l7-7 7 7'],
          copy: ['M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1z', 'M16 5H6a1 1 0 0 0-1 1v10'],
          popup: ['M14 4h6v6', 'M20 4l-9 9', 'M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5'],
          clear: ['M20 20H8.7a1.5 1.5 0 0 1-1.1-.4L3.4 15.4a1.5 1.5 0 0 1 0-2.1l9.9-9.9a1.5 1.5 0 0 1 2.1 0l6.2 6.2a1.5 1.5 0 0 1 0 2.1L14.5 19', 'M8.5 8.5l7 7'],
          terminal: ['M4 17l6-5-6-5', 'M12 19h8'],
          down: ['M12 5v14', 'M19 12l-7 7-7-7'],
          up: ['M12 19V5', 'M5 12l7-7 7 7'],
          search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M21 21l-4.3-4.3'],
        };
        const stIconHtml = (name, size = 16) => {
          const paths = (ST_ICON_PATHS[name] ?? []).map((d) => `<path d="${d}"/>`).join('');
          return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
        };
        const StIcon = ({ name, size = 16, className }) => React.createElement('svg', {
          className, width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
          stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round',
          'aria-hidden': 'true', focusable: 'false',
        }, ...(ST_ICON_PATHS[name] ?? []).map((d, i) => React.createElement('path', { key: i, d })));

        const stPopupId = () => {
          try {
            const hash = ST_POPUP_HASH.exec(location.hash);
            if (hash) return hash[1];
            const query = new URLSearchParams(location.search).get(ST_POPUP_QUERY);
            return /^T\d+$/.test(query ?? '') ? query : null;
          } catch { return null; }
        };
        const stPopupUrl = (id) => {
          try {
            return location.origin + location.pathname + '?' + ST_POPUP_QUERY + '=' + encodeURIComponent(id);
          } catch { return ''; }
        };

        const registerStUi = () => {
          if (React === null || typeof ctx?.slots?.register !== 'function'
            || typeof ctx.slots.inject !== 'function') {
            return () => {};
          }
          ensureStStyles();
          const disposers = [];
          const fmtStError = (error, fallback) => {
            if (typeof error?.message === 'string' && error.message !== '') {
              const code = typeof error?.code === 'string' && error.code !== '' ? `[${error.code}] ` : '';
              return code + error.message;
            }
            return fallback;
          };
          // Main-view session cwd → default directory for new terminals.
          let sessionsService = null;
          try {
            const sessionsFiber = ctx.inject(['sessions'], (scope) => {
              sessionsService = scope?.sessions ?? null;
            });
            if (sessionsFiber && typeof sessionsFiber.dispose === 'function') {
              disposers.push(() => { try { sessionsFiber.dispose(); } catch { /* already disposed */ } });
            }
          } catch { /* sessions unavailable → default cwd is the home directory */ }
          const stMainViewCwd = () => {
            try {
              const rows = Object.values(sessionsService?.list?.getSnapshot?.()?.byId ?? {});
              const mainView = rows.find((row) => (row?.retainedBy?.mainView ?? 0) > 0
                && typeof row?.cwd === 'string' && row.cwd.trim() !== '');
              return mainView ? mainView.cwd.trim() : '';
            } catch { return ''; }
          };

          // Transcript kept as { n, text } rows so React can render stable keys.
          // Every poll re-reads ST_REREAD_LINES before the cursor and REPLACES
          // rows from `from` (the shell edits earlier lines in place); rows below
          // `minN` were cleared from view by the person and stay hidden.
          const stMergeRows = (prev, from, lines, minN) => {
            const floor = minN === undefined || minN === null ? -Infinity : minN;
            const next = prev.filter((row) => row.n < from && row.n >= floor);
            for (let i = 0; i < lines.length; i++) {
              const n = from + i;
              if (n >= floor) next.push({ n, text: lines[i] });
            }
            return next.length > ST_VIEW_LINES ? next.slice(next.length - ST_VIEW_LINES) : next;
          };
          const stIsAiRow = (text) => /^\[AI [0-9a-f]{1,16}\] /.test(text);
          // One matching line for the all-terminals results: text, <mark>, text.
          const stMarkMatch = (text, col, length) => {
            const start = Math.max(0, Math.min(col, text.length));
            const end = Math.max(start, Math.min(start + length, text.length));
            return [
              text.slice(0, start),
              React.createElement('mark', { key: 'm', className: 'dsh-tools-stHit' }, text.slice(start, end)),
              text.slice(end),
            ];
          };
          const stExitLabel = (terminal) => terminal && terminal.exitCode !== null && terminal.exitCode !== undefined
            ? ' ' + terminal.exitCode : '';
          // Status is a colored dot AND a word — never color alone.
          const StBadge = ({ terminal }) => {
            const running = terminal?.state === 'running';
            return React.createElement('span', { className: 'dsh-tools-stBadge', role: 'status' },
              React.createElement('span', { className: 'dsh-tools-stBadgeDot' + (running ? ' dsh-tools-stBadgeDotRun' : '') }),
              running ? t('stRunning') : t('stExited') + stExitLabel(terminal));
          };

          const StConsole = ({ id, onBack, onClosed, initialFind = null }) => {
            const [terminal, setTerminal] = React.useState(null);
            const [rows, setRows] = React.useState([]);
            const [input, setInput] = React.useState('');
            const [busy, setBusy] = React.useState(false);
            const [error, setError] = React.useState('');
            const [notice, setNotice] = React.useState('');
            const [follow, setFollow] = React.useState(true);
            const [menuOpen, setMenuOpen] = React.useState(false);
            // Find bar: searches the Host transcript from the first loaded row
            // on (so every hit has a row to highlight), debounced.
            const [findOpen, setFindOpen] = React.useState(!!initialFind);
            const [findText, setFindText] = React.useState(initialFind?.query ?? '');
            const [findCase, setFindCase] = React.useState(false);
            const [findRegex, setFindRegex] = React.useState(false);
            const [hits, setHits] = React.useState(null); // { matches, total, partial } | null
            const [hitSel, setHitSel] = React.useState(0);
            const [findErr, setFindErr] = React.useState('');
            const menuRef = React.useRef(null);
            const sinceRef = React.useRef(null);
            const clearedRef = React.useRef(null);
            const preRef = React.useRef(null);
            const noticeRef = React.useRef(null);
            const findInputRef = React.useRef(null);
            const findSeq = React.useRef(0);
            const jumpRef = React.useRef(initialFind?.line ?? null);
            const idRef = React.useRef(id);
            idRef.current = id;

            React.useEffect(() => {
              let alive = true;
              let timer = null;
              sinceRef.current = null;
              clearedRef.current = null;
              setRows([]); setTerminal(null); setError(''); setNotice(''); setFollow(true);
              const step = async () => {
                const current = idRef.current;
                const first = sinceRef.current === null;
                let delay = ST_POLL_MS;
                try {
                  const r = await call('st.read', first
                    ? { id: current }
                    : { id: current, sinceLine: Math.max(0, sinceRef.current - ST_REREAD_LINES) });
                  if (!alive || current !== idRef.current) return;
                  if (r?.ok !== true) { setError(fmtStError(r?.error, t('stFailed'))); return; }
                  const v = r.value ?? {};
                  sinceRef.current = v.toLine;
                  setTerminal(v.terminal ?? null);
                  if (Array.isArray(v.lines) && v.lines.length) setRows((prev) => stMergeRows(prev, v.from, v.lines, clearedRef.current));
                  if (v.terminal?.state !== 'running') delay = ST_POLL_EXITED_MS;
                } catch (err) {
                  if (!alive) return;
                  setError(err?.message ?? String(err));
                  delay = ST_POLL_EXITED_MS;
                }
                timer = setTimeout(step, delay);
              };
              step();
              return () => { alive = false; if (timer) clearTimeout(timer); };
            }, [id]);

            React.useEffect(() => {
              if (!follow || !preRef.current) return;
              preRef.current.scrollTop = preRef.current.scrollHeight;
            }, [rows, follow]);

            React.useEffect(() => () => { if (noticeRef.current) clearTimeout(noticeRef.current); }, []);
            React.useEffect(() => { setMenuOpen(false); }, [id]);

            // Opened from an all-terminal search result: the bar opens on that
            // query and the first hit at or after the clicked line is selected.
            React.useEffect(() => {
              if (!initialFind) return;
              jumpRef.current = initialFind.line ?? null;
              setFindOpen(true);
              setFindText(initialFind.query ?? '');
            }, [initialFind]);

            React.useEffect(() => {
              if (!findOpen || findText === '') { setHits(null); setHitSel(0); setFindErr(''); return; }
              let alive = true;
              const seq = ++findSeq.current;
              const timer = setTimeout(async () => {
                try {
                  const r = await call('st.search', { id, query: findText, matchCase: findCase, regex: findRegex, sinceLine: rows.length ? rows[0].n : 0, maxMatches: ST_VIEW_LINES });
                  if (!alive || seq !== findSeq.current) return;
                  if (r?.ok !== true) { setHits(null); setFindErr(fmtStError(r?.error, t('stFailed'))); return; }
                  const result = r.value?.results?.[0];
                  const matches = Array.isArray(result?.matches) ? result.matches : [];
                  const first = rows.length ? rows[0].n : 0;
                  setHits({ matches, total: result?.total ?? matches.length, partial: (terminal?.startLine ?? 0) < first });
                  setFindErr('');
                  setHitSel(() => {
                    const want = jumpRef.current;
                    jumpRef.current = null;
                    if (want === null) return 0;
                    const i = matches.findIndex((m) => m.line >= want);
                    return i < 0 ? Math.max(0, matches.length - 1) : i;
                  });
                } catch (err) {
                  if (!alive || seq !== findSeq.current) return;
                  setHits(null); setFindErr(err?.message ?? String(err));
                }
              }, 200);
              return () => { alive = false; clearTimeout(timer); };
            }, [findOpen, findText, findCase, findRegex, id]);

            // Keep the selected hit in view; navigating away from the bottom
            // stops following the live output.
            React.useEffect(() => {
              const m = hits?.matches[hitSel];
              const pre = preRef.current;
              if (!m || !pre) return;
              const el = pre.querySelector(`[data-n="${m.line}"]`);
              if (!el) return;
              const pb = pre.getBoundingClientRect();
              const eb = el.getBoundingClientRect();
              if (eb.top < pb.top || eb.bottom > pb.bottom) {
                setFollow(false);
                el.scrollIntoView({ block: 'center' });
              }
            }, [hitSel, hits]);
            // The overflow menu closes on outside press or Escape.
            React.useEffect(() => {
              if (!menuOpen || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
              const onDown = (event) => {
                if (!menuRef.current || !menuRef.current.contains(event.target)) setMenuOpen(false);
              };
              const onKey = (event) => { if (event.key === 'Escape') setMenuOpen(false); };
              document.addEventListener('mousedown', onDown);
              document.addEventListener('keydown', onKey);
              return () => {
                document.removeEventListener('mousedown', onDown);
                document.removeEventListener('keydown', onKey);
              };
            }, [menuOpen]);

            const run = async (fn) => {
              setBusy(true); setError('');
              try { await fn(); } catch (err) { setError(err?.message ?? String(err)); }
              finally { setBusy(false); }
            };
            const flash = (message) => {
              setNotice(message);
              if (noticeRef.current) clearTimeout(noticeRef.current);
              noticeRef.current = setTimeout(() => setNotice(''), 1500);
            };
            const submit = () => {
              const text = input.replace(/[\r\n]+$/, '');
              if (text === '' || busy) return;
              setInput('');
              setFollow(true);
              void run(async () => {
                const r = await call('st.send', { id, input: text, source: 'user' });
                if (r?.ok !== true) setError(fmtStError(r?.error, t('stFailed')));
              });
            };
            const signal = (name) => void run(async () => {
              const r = await call('st.signal', { id, signal: name });
              if (r?.ok !== true) setError(fmtStError(r?.error, t('stFailed')));
            });
            const onScroll = () => {
              const el = preRef.current;
              if (!el) return;
              setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
            };
            const jump = () => {
              setFollow(true);
              if (preRef.current) preRef.current.scrollTop = preRef.current.scrollHeight;
            };
            const copy = async () => {
              const text = rows.map((row) => row.text).join('\n');
              if (text.trim() === '') { flash(t('stCopyEmpty')); return; }
              try { await navigator.clipboard.writeText(text); flash(t('stCopied')); } catch { /* clipboard unavailable */ }
            };
            const popup = () => {
              if (typeof window === 'undefined' || typeof window.open !== 'function') return;
              const opened = window.open(stPopupUrl(id), '_blank', 'width=960,height=640');
              if (!opened) setError(t('stFailed'));
            };
            const closeTerminal = async () => {
              if (typeof window !== 'undefined' && typeof window.confirm === 'function'
                && !window.confirm(t('stCloseConfirm'))) return;
              setMenuOpen(false);
              await run(async () => {
                const r = await call('st.close', { id });
                if (r?.ok !== true) { setError(fmtStError(r?.error, t('stFailed'))); return; }
                if (typeof onClosed === 'function') onClosed();
              });
            };
            const menuItems = [
              { key: 'popup', icon: 'popup', label: t('stPopup'), run: popup },
              { key: 'copy', icon: 'copy', label: t('stCopy'), run: () => void copy() },
              // Clearing hides history but keeps the current prompt line, so the
              // echo of what the person types next stays visible.
              { key: 'clear', icon: 'clear', label: t('stClearView'), run: () => { clearedRef.current = Math.max(0, (sinceRef.current ?? 0) - 1); setRows([]); setFollow(true); } },
              { key: 'close', icon: 'close', label: t('stClose'), danger: true, run: () => void closeTerminal() },
            ];
            const stepHit = (dir) => {
              if (!hits || hits.matches.length === 0) return;
              const n = hits.matches.length;
              setHitSel((s) => (s + dir + n) % n);
            };
            const openFind = () => {
              setFindOpen(true);
              setTimeout(() => { const el = findInputRef.current; if (el) { el.focus(); el.select(); } }, 0);
            };
            const closeFind = () => { setFindOpen(false); setHits(null); setFindErr(''); };
            const onRootKeyDown = (e) => {
              if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'f' || e.key === 'F')) {
                e.preventDefault();
                openFind();
              }
            };
            const hitLines = React.useMemo(() => {
              const map = new Map();
              for (const m of hits?.matches ?? []) {
                if (!map.has(m.line)) map.set(m.line, []);
                map.get(m.line).push(m);
              }
              return map;
            }, [hits]);
            const currentHit = hits?.matches[hitSel];
            const renderRow = (row) => {
              const ms = hitLines.get(row.n);
              if (!ms) return row.text === '' ? ' ' : row.text;
              const parts = [];
              let pos = 0;
              for (const m of ms) {
                if (m.col < pos) continue;
                if (m.col > pos) parts.push(row.text.slice(pos, m.col));
                const cur = currentHit && currentHit.line === m.line && currentHit.col === m.col;
                parts.push(React.createElement('mark', { key: `${m.col}`, className: cur ? 'dsh-tools-stHit dsh-tools-stHitCur' : 'dsh-tools-stHit' }, row.text.slice(m.col, m.col + m.length)));
                pos = m.col + m.length;
              }
              if (pos < row.text.length) parts.push(row.text.slice(pos));
              return parts.length ? parts : ' ';
            };
            const running = terminal?.state === 'running';
            const title = terminal?.name ?? id;
            const meta = terminal ? `${terminal.cols}×${terminal.rows} · ${terminal.endLine - terminal.startLine} ${t('stLines')}` : '';
            const canType = running && !busy;
            const hitCount = hits ? (hits.matches.length > 0 ? `${hitSel + 1} / ${hits.total}` : t('stFindNone')) : '';
            const status = error || findErr || notice || (hits?.partial ? t('stFindPartial') : '') || meta;
            return React.createElement('div', { className: 'dsh-tools-st', ref: stThemeRef, onKeyDown: onRootKeyDown },
              React.createElement('div', { className: 'dsh-tools-stNavBar' },
                onBack ? React.createElement('button', { className: 'dsh-tools-stIconBtn', type: 'button', title: t('stBack'), 'aria-label': t('stBack'), onClick: onBack },
                  React.createElement(StIcon, { name: 'back' })) : null,
                React.createElement('div', { className: 'dsh-tools-stNavBarMain' },
                  React.createElement('div', { className: 'dsh-tools-stNavBarTitle', title }, title),
                  React.createElement('div', { className: 'dsh-tools-stNavBarSub', title: terminal?.cwd ?? '' }, terminal?.cwd ?? '')),
                terminal ? React.createElement(StBadge, { terminal }) : null,
                React.createElement('div', { className: 'dsh-tools-stMenuAnchor', ref: menuRef },
                  React.createElement('button', { className: 'dsh-tools-stIconBtn dsh-tools-stIconBtnPlain', type: 'button', title: t('stFind') + ' (Ctrl+F)', 'aria-label': t('stFind'), onClick: openFind },
                    React.createElement(StIcon, { name: 'search' })),
                  React.createElement('button', { className: 'dsh-tools-stIconBtn dsh-tools-stIconBtnPlain', type: 'button', title: t('stMore'), 'aria-label': t('stMore'), 'aria-haspopup': 'menu', 'aria-expanded': menuOpen, onClick: () => setMenuOpen((open) => !open) },
                    React.createElement(StIcon, { name: 'more' })),
                  menuOpen ? React.createElement('div', { className: 'dsh-tools-stMenu', role: 'menu' },
                    ...menuItems.map((item) => React.createElement('button', { key: item.key, className: 'dsh-tools-stMenuItem' + (item.danger ? ' dsh-tools-stMenuDanger' : ''), type: 'button', role: 'menuitem', onClick: item.run },
                      React.createElement(StIcon, { name: item.icon, size: 15 }), item.label))) : null),
              ),
              findOpen ? React.createElement('div', { className: 'dsh-tools-stFind', role: 'search', 'aria-label': t('stFind') },
                React.createElement('div', { className: 'dsh-tools-stFindField' },
                  React.createElement(StIcon, { name: 'search', size: 14 }),
                  React.createElement('input', { ref: findInputRef, className: 'dsh-tools-stFindInput', value: findText, placeholder: t('stFindPlaceholder'), 'aria-label': t('stFind'),
                    spellCheck: false, autoComplete: 'off', autoFocus: true,
                    onChange: (e) => setFindText(e.target.value),
                    onKeyDown: (e) => {
                      if (e.nativeEvent?.isComposing) return;
                      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(); }
                      else if (e.key === 'Enter') { e.preventDefault(); stepHit(e.shiftKey ? -1 : 1); }
                      else if (e.key === 'F3') { e.preventDefault(); stepHit(e.shiftKey ? -1 : 1); }
                    } }),
                  findText !== '' ? React.createElement('button', { className: 'dsh-tools-stFindClear', type: 'button', title: t('stClear'), 'aria-label': t('stClear'), onClick: () => setFindText('') },
                    React.createElement(StIcon, { name: 'close', size: 11 })) : null),
                React.createElement('button', { className: 'dsh-tools-stFindOpt', type: 'button', 'aria-pressed': findCase, title: t('stMatchCase'), onClick: () => setFindCase((v) => !v) }, 'Aa'),
                React.createElement('button', { className: 'dsh-tools-stFindOpt', type: 'button', 'aria-pressed': findRegex, title: t('stRegex'), onClick: () => setFindRegex((v) => !v) }, '.*'),
                React.createElement('span', { className: 'dsh-tools-stFindCount', 'aria-live': 'polite' }, hitCount),
                React.createElement('button', { className: 'dsh-tools-stIconBtn dsh-tools-stIconBtnPlain', type: 'button', disabled: !hits || hits.matches.length === 0, title: t('stFindPrev'), 'aria-label': t('stFindPrev'), onClick: () => stepHit(-1) },
                  React.createElement(StIcon, { name: 'up', size: 14 })),
                React.createElement('button', { className: 'dsh-tools-stIconBtn dsh-tools-stIconBtnPlain', type: 'button', disabled: !hits || hits.matches.length === 0, title: t('stFindNext'), 'aria-label': t('stFindNext'), onClick: () => stepHit(1) },
                  React.createElement(StIcon, { name: 'down', size: 14 })),
                React.createElement('button', { className: 'dsh-tools-stIconBtn dsh-tools-stIconBtnPlain', type: 'button', title: t('stFindClose'), 'aria-label': t('stFindClose'), onClick: closeFind },
                  React.createElement(StIcon, { name: 'close', size: 14 })))
                : null,
              React.createElement('div', { className: 'dsh-tools-stBody' },
                React.createElement('pre', { className: 'dsh-tools-stPre', ref: preRef, onScroll },
                  rows.map((row) => React.createElement('div', { key: row.n, 'data-n': row.n, className: stIsAiRow(row.text) ? 'dsh-tools-stAi' : undefined }, renderRow(row)))),
                !follow ? React.createElement('button', { className: 'dsh-tools-stJump', type: 'button', onClick: jump },
                  React.createElement(StIcon, { name: 'down', size: 14 }), t('stLatest')) : null,
              ),
              React.createElement('div', { className: 'dsh-tools-stComposer' },
                React.createElement('input', { className: 'dsh-tools-stInput', value: input, disabled: !running, 'aria-label': t('stInputPlaceholder'),
                  placeholder: running ? t('stInputPlaceholder') : t('stExited'),
                  onChange: (e) => setInput(e.target.value),
                  onKeyDown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) { e.preventDefault(); submit(); } } }),
                React.createElement('button', { className: 'dsh-tools-stIconBtn dsh-tools-stIconBtnPri dsh-tools-stSend', type: 'button', disabled: !canType || input.trim() === '', title: t('stSend'), 'aria-label': t('stSend'), onClick: submit },
                  React.createElement(StIcon, { name: 'send' }))),
              React.createElement('div', { className: 'dsh-tools-stActions' },
                React.createElement('button', { className: 'dsh-tools-stBtn dsh-tools-stBtnSm', type: 'button', disabled: !running || busy, title: t('stInterruptHint'), onClick: () => signal('SIGINT') }, t('stInterrupt')),
                React.createElement('span', { className: (error || findErr) ? 'dsh-tools-stNote dsh-tools-stErr' : 'dsh-tools-stNote', role: (error || findErr) ? 'alert' : undefined }, status),
              ),
            );
          };

          // List view: large title + "+" primary action, inset grouped rows
          // (status dot, name, cwd, close), designed empty/loading/error
          // states, and an iOS-style alert sheet for "New terminal".
          const StPanel = () => {
            const [state, setState] = React.useState(null); // null = loading
            const [selected, setSelected] = React.useState('');
            const [error, setError] = React.useState('');
            const [busy, setBusy] = React.useState(false);
            const [sheet, setSheet] = React.useState(false);
            const [draftName, setDraftName] = React.useState('');
            // All-terminals search (Host-side, every retained transcript)
            const [search, setSearch] = React.useState('');
            const [searchRes, setSearchRes] = React.useState(null);
            const [searchErr, setSearchErr] = React.useState('');
            const [jump, setJump] = React.useState(null); // { query, line } handed to the console
            const listRef = React.useRef(null);
            const mountedRef = React.useRef(true);
            const searchSeq = React.useRef(0);
            React.useEffect(() => () => { mountedRef.current = false; }, []);
            const refresh = React.useCallback(async () => {
              try {
                const r = await call('st.list', {});
                if (!mountedRef.current) return;
                if (r?.ok !== true) { setError(fmtStError(r?.error, t('stFailed'))); return; }
                setError('');
                const v = r.value ?? {};
                setState(v);
                const ids = (v.terminals ?? []).map((item) => item.id);
                if (listRef.current !== null) {
                  const gone = listRef.current.find((item) => !ids.includes(item));
                  if (gone === selected) setSelected(ids[0] ?? '');
                }
                listRef.current = ids;
              } catch (err) { if (mountedRef.current) setError(err?.message ?? String(err)); }
            }, [selected]);
            React.useEffect(() => {
              void refresh();
              // Slow list refresh (terminals opened/renamed/closed by the AI or
              // another window show up without a manual reload).
              const timer = typeof setInterval === 'function' ? setInterval(() => { void refresh(); }, 3000) : null;
              return () => { if (timer !== null) clearInterval(timer); };
            }, [refresh]);
            React.useEffect(() => {
              const q = search.trim();
              if (q === '') { setSearchRes(null); setSearchErr(''); return; }
              let alive = true;
              const seq = ++searchSeq.current;
              const timer = setTimeout(async () => {
                try {
                  const r = await call('st.search', { query: q, maxMatches: 50 });
                  if (!alive || seq !== searchSeq.current) return;
                  if (r?.ok !== true) { setSearchRes(null); setSearchErr(fmtStError(r?.error, t('stFailed'))); return; }
                  setSearchErr('');
                  setSearchRes(r.value ?? { results: [] });
                } catch (err) {
                  if (!alive || seq !== searchSeq.current) return;
                  setSearchRes(null); setSearchErr(err?.message ?? String(err));
                }
              }, 300);
              return () => { alive = false; clearTimeout(timer); };
            }, [search]);

            // New terminals start in the workspace the user is looking at
            // (main-view session cwd); the Host falls back to the home dir.
            const stNewPayload = (name) => {
              const payload = {};
              const trimmed = name.trim();
              if (trimmed !== '') payload.name = trimmed;
              const cwd = stMainViewCwd();
              if (cwd !== '') payload.cwd = cwd;
              return payload;
            };
            const create = async (name) => {
              setBusy(true); setError('');
              try {
                const r = await call('st.create', stNewPayload(name));
                if (r?.ok !== true) { setError(fmtStError(r?.error, t('stFailed'))); return; }
                setDraftName(''); setSheet(false);
                await refresh();
                if (r.value?.terminal?.id) setSelected(r.value.terminal.id);
              } catch (err) { setError(err?.message ?? String(err)); }
              finally { setBusy(false); }
            };
            const close = async (id) => {
              if (typeof window !== 'undefined' && typeof window.confirm === 'function'
                && !window.confirm(t('stCloseConfirm'))) return;
              setBusy(true);
              try {
                const r = await call('st.close', { id });
                if (r?.ok !== true) setError(fmtStError(r?.error, t('stFailed')));
                await refresh();
              } catch (err) { setError(err?.message ?? String(err)); }
              finally { setBusy(false); }
            };
            const openSheet = () => { setDraftName(''); setError(''); setSheet(true); };
            const openHit = (id, line) => { setJump({ query: search.trim(), line: line ?? null }); setSelected(id); };

            const terminals = state?.terminals ?? [];
            const current = terminals.find((item) => item.id === selected);
            if (current) {
              return React.createElement('div', { className: 'dsh-tools-st', style: { height: '100%' }, ref: stThemeRef },
                React.createElement(StConsole, { key: current.id, id: current.id, initialFind: jump, onBack: () => { setJump(null); setSelected(''); }, onClosed: () => setSelected('') }));
            }
            const max = Number.isInteger(state?.max) ? state.max : 8;
            const maxed = terminals.length >= max;
            const cwd = stMainViewCwd();
            const searching = search.trim() !== '';
            const hitGroups = (searchRes?.results ?? []).filter((group) => group.total > 0);
            let content;
            if (state === null) {
              content = [0, 1, 2].map((i) => React.createElement('div', { key: i, className: 'dsh-tools-stSkel', 'aria-hidden': 'true' }));
            } else if (searching) {
              content = searchRes === null
                ? [0, 1].map((i) => React.createElement('div', { key: i, className: 'dsh-tools-stSkel', 'aria-hidden': 'true' }))
                : hitGroups.length === 0
                  ? [React.createElement('div', { key: 'empty', className: 'dsh-tools-stEmpty', role: 'status' },
                    React.createElement('div', { className: 'dsh-tools-stEmptyIcon' }, React.createElement(StIcon, { name: 'search', size: 28 })),
                    React.createElement('div', { className: 'dsh-tools-stEmptyTitle' }, t('stFindNone')),
                    React.createElement('div', { className: 'dsh-tools-stEmptyText' }, t('stSearchNone')))]
                  : [
                    React.createElement('div', { key: 'label', className: 'dsh-tools-stSection' }, t('stFind')),
                    React.createElement('div', { key: 'group', className: 'dsh-tools-stGroup' },
                      hitGroups.map((group) => {
                        const running = group.state === 'running';
                        const dir = terminals.find((item) => item.id === group.id)?.cwd ?? '';
                        const shown = group.matches.slice(0, 5);
                        return React.createElement('div', { key: group.id, className: 'dsh-tools-stGroupItem' },
                          React.createElement('div', { className: 'dsh-tools-stItem', role: 'listitem', tabIndex: 0,
                            onClick: () => openHit(group.id, group.matches[0]?.line),
                            onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openHit(group.id, group.matches[0]?.line); } } },
                            React.createElement('span', { className: 'dsh-tools-stDot' + (running ? ' dsh-tools-stDotRun' : ''), 'aria-hidden': 'true' }),
                            React.createElement('div', { className: 'dsh-tools-stItemMain' },
                              React.createElement('span', { className: 'dsh-tools-stItemName' }, group.name),
                              React.createElement('span', { className: 'dsh-tools-stItemMeta', title: dir }, `${group.total}${group.truncated ? '+' : ''} ${t('stHitCount')} · ${dir}`))),
                          ...shown.map((m) => React.createElement('button', { key: `${group.id}:${m.line}:${m.col}`, className: 'dsh-tools-stResultLine', type: 'button', title: m.text,
                            onClick: () => openHit(group.id, m.line) }, stMarkMatch(m.text, m.textCol ?? m.col, m.length))),
                          group.total > shown.length ? React.createElement('div', { key: group.id + ':more', className: 'dsh-tools-stResultLast' }, `+${group.total - shown.length}`) : null);
                      })),
                  ];
            } else if (terminals.length === 0) {
              content = React.createElement('div', { className: 'dsh-tools-stEmpty', role: 'status' },
                React.createElement('div', { className: 'dsh-tools-stEmptyIcon' }, React.createElement(StIcon, { name: 'terminal', size: 28 })),
                React.createElement('div', { className: 'dsh-tools-stEmptyTitle' }, t('stEmptyTitle')),
                React.createElement('div', { className: 'dsh-tools-stEmptyText' }, t('stEmpty')));
            } else {
              content = [
                React.createElement('div', { key: 'label', className: 'dsh-tools-stSection' }, t('stAll')),
                React.createElement('div', { key: 'group', className: 'dsh-tools-stGroup', role: 'list' },
                  terminals.map((item) => {
                    const running = item.state === 'running';
                    const meta = (running ? '' : t('stExited') + stExitLabel(item) + ' · ') + item.cwd;
                    return React.createElement('div', { key: item.id, className: 'dsh-tools-stItem', role: 'listitem', tabIndex: 0,
                      onClick: () => setSelected(item.id),
                      onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(item.id); } } },
                      React.createElement('span', { className: 'dsh-tools-stDot' + (running ? ' dsh-tools-stDotRun' : ''), 'aria-hidden': 'true' }),
                      React.createElement('div', { className: 'dsh-tools-stItemMain' },
                        React.createElement('span', { className: 'dsh-tools-stItemName' }, item.name),
                        React.createElement('span', { className: 'dsh-tools-stItemMeta', title: item.cwd }, meta)),
                      React.createElement('button', { className: 'dsh-tools-stIconBtn dsh-tools-stIconBtnPlain dsh-tools-stItemClose', type: 'button', disabled: busy,
                        title: t('stClose'), 'aria-label': t('stClose') + ' ' + item.name,
                        onClick: (e) => { e.stopPropagation(); void close(item.id); } },
                        React.createElement(StIcon, { name: 'close', size: 14 })));
                  })),
              ];
            }
            const sheetNode = sheet ? React.createElement('div', { className: 'dsh-tools-stSheetWrap', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dsh-tools-st-sheet-title',
              onMouseDown: (e) => { if (e.target === e.currentTarget) setSheet(false); },
              onKeyDown: (e) => { if (e.key === 'Escape') setSheet(false); } },
              React.createElement('div', { className: 'dsh-tools-stSheet' },
                React.createElement('div', { className: 'dsh-tools-stSheetTitle', id: 'dsh-tools-st-sheet-title' }, t('stNew')),
                React.createElement('div', { className: 'dsh-tools-stSheetText' }, t('stNewHint'),
                  cwd ? React.createElement('span', { className: 'dsh-tools-stSheetCwd', title: cwd }, cwd) : null),
                React.createElement('input', { className: 'dsh-tools-stSheetInput', value: draftName, placeholder: t('stName'), 'aria-label': t('stName'), maxLength: 40, autoFocus: true, disabled: busy,
                  onChange: (e) => setDraftName(e.target.value),
                  onKeyDown: (e) => { if (e.key === 'Enter' && !e.nativeEvent?.isComposing) { e.preventDefault(); void create(draftName); } } }),
                React.createElement('div', { className: 'dsh-tools-stSheetBtns' },
                  React.createElement('button', { className: 'dsh-tools-stBtn dsh-tools-stBtnGhost', type: 'button', disabled: busy, onClick: () => setSheet(false) }, t('stCancel')),
                  React.createElement('button', { className: 'dsh-tools-stBtn dsh-tools-stBtnPri', type: 'button', disabled: busy || state?.available === false, onClick: () => void create(draftName) }, t('stCreate')))))
              : null;
            return React.createElement('div', { className: 'dsh-tools-st', ref: stThemeRef },
              React.createElement('div', { className: 'dsh-tools-stNav' },
                React.createElement('div', null,
                  React.createElement('div', { className: 'dsh-tools-stNavTitle' }, t('st')),
                  React.createElement('div', { className: 'dsh-tools-stNavSub' }, state && state.available !== false ? `${terminals.length} / ${max}` : ' ')),
                React.createElement('button', { className: 'dsh-tools-stIconBtn dsh-tools-stIconBtnPri', type: 'button', title: t('stNew'), 'aria-label': t('stNew'),
                  disabled: busy || state?.available === false || maxed, onClick: openSheet },
                  React.createElement(StIcon, { name: 'plus', size: 18 }))),
              state && state.available !== false ? React.createElement('div', { className: 'dsh-tools-stSearch', role: 'search' },
                React.createElement(StIcon, { name: 'search', size: 14 }),
                React.createElement('input', { className: 'dsh-tools-stSearchInput', value: search, placeholder: t('stSearchAll'), 'aria-label': t('stSearchAll'),
                  spellCheck: false, autoComplete: 'off',
                  onChange: (e) => setSearch(e.target.value),
                  onKeyDown: (e) => { if (e.key === 'Escape' && search !== '') { e.preventDefault(); setSearch(''); } } }),
                search !== '' ? React.createElement('button', { className: 'dsh-tools-stSearchClear', type: 'button', title: t('stClear'), 'aria-label': t('stClear'), onClick: () => setSearch('') },
                  React.createElement(StIcon, { name: 'close', size: 11 })) : null) : null,
              React.createElement('div', { className: 'dsh-tools-stScroll' },
                content,
                maxed ? React.createElement('div', { className: 'dsh-tools-stHint' }, t('stMaxed')) : null,
                state?.available === false ? React.createElement('div', { className: 'dsh-tools-stBanner', role: 'alert' }, t('stUnavailable')) : null,
                error || searchErr ? React.createElement('div', { className: 'dsh-tools-stBanner', role: 'alert' }, error || searchErr) : null,
                React.createElement('div', { className: 'dsh-tools-stHint' },
                  React.createElement('div', null, t('stAiHint')),
                  React.createElement('div', null,
                    React.createElement('code', null, 'shared_terminal_read { id }'), ' ',
                    React.createElement('code', null, 'shared_terminal_send { id, input, until }')))),
              sheetNode,
            );
          };

          // Tab type on the right-sidebar registry (same mechanism as 资源控制).
          let tabsService = null;
          let typeDispose = null;
          const syncType = () => {
            const want = featureFlags.st === true && tabsService !== null
              && typeof tabsService.register === 'function';
            if (want && typeDispose === null) {
              typeDispose = tabsService.register({
                id: ST_TAB_TYPE_ID,
                kind: ST_TAB_TYPE_ID,
                title: () => t('st'),
                guide: [{
                  id: 'st',
                  order: 6, // right below 资源控制(5)
                  title: () => t('st'),
                  description: () => t('stGuideDesc'),
                  icon: () => '>_',
                }],
              });
            } else if (!want && typeDispose !== null) {
              try { typeDispose(); } catch { /* registry already refreshed */ }
              typeDispose = null;
            }
          };
          stFlagsHook = syncType;
          disposers.push(ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
            { name: 'sidebar.right.pane.tab', key: ST_TAB_TYPE_ID },
            StPanel,
          )));
          try {
            const tabsFiber = ctx.inject(['sidebarRightTabs'], (scope) => {
              tabsService = scope?.sidebarRightTabs ?? null;
              syncType();
            });
            if (tabsFiber && typeof tabsFiber.dispose === 'function') {
              disposers.push(() => { try { tabsFiber.dispose(); } catch { /* already disposed */ } });
            }
          } catch { /* client runtime without callback inject */ }
          syncType();

          // Pop-out window: when the page URL names a terminal, render a
          // full-viewport kiosk console over the app chrome instead. Plain DOM
          // (no react-dom here): same nav bar / transcript / composer as the
          // sidebar console, driven by the same RPCs.
          const popupId = stPopupId();
          if (popupId !== null && typeof document !== 'undefined') {
            const kiosk = document.createElement('div');
            kiosk.className = 'dsh-tools-stKiosk';
            document.body.appendChild(kiosk);
            let alive = true;
            let timer = null;
            let since = null;
            let info = null;
            let follow = true;
            let busy = false;
            kiosk.innerHTML = [
              '<div class="dsh-tools-st">',
              '  <div class="dsh-tools-stNavBar">',
              '    <button type="button" class="dsh-tools-stIconBtn dsh-tools-stIconBtnPlain" data-act="back">' + stIconHtml('back', 20) + '</button>',
              '    <div class="dsh-tools-stNavBarMain"><div class="dsh-tools-stNavBarTitle"></div><div class="dsh-tools-stNavBarSub"></div></div>',
              '    <span class="dsh-tools-stBadge" role="status"><span class="dsh-tools-stBadgeDot"></span><span class="dsh-tools-stBadgeText"></span></span>',
              '  </div>',
              '  <div class="dsh-tools-stBody"><pre class="dsh-tools-stPre"></pre>',
              '    <button type="button" class="dsh-tools-stJump dsh-tools-stHidden" data-act="jump">' + stIconHtml('down', 14) + '<span class="dsh-tools-stJumpText"></span></button></div>',
              '  <div class="dsh-tools-stComposer"><input class="dsh-tools-stInput" />',
              '    <button type="button" class="dsh-tools-stIconBtn dsh-tools-stIconBtnPri dsh-tools-stSend" data-act="send">' + stIconHtml('send') + '</button></div>',
              '  <div class="dsh-tools-stActions"><button type="button" class="dsh-tools-stBtn dsh-tools-stBtnSm" data-act="interrupt"></button><span class="dsh-tools-stNote"></span></div>',
              '</div>',
            ].join('');
            stApplyTheme(kiosk.firstElementChild);
            const q = (sel) => kiosk.querySelector(sel);
            const $title = q('.dsh-tools-stNavBarTitle'); const $sub = q('.dsh-tools-stNavBarSub');
            const $dot = q('.dsh-tools-stBadgeDot'); const $badgeText = q('.dsh-tools-stBadgeText');
            const $input = q('input'); const $send = q('[data-act="send"]'); const $interrupt = q('[data-act="interrupt"]'); const $back = q('[data-act="back"]');
            const $jump = q('[data-act="jump"]'); const $jumpText = q('.dsh-tools-stJumpText');
            const $pre = q('pre'); const $note = q('.dsh-tools-stNote');
            $back.title = t('stBackApp'); $back.setAttribute('aria-label', t('stBackApp'));
            $send.title = t('stSend'); $send.setAttribute('aria-label', t('stSend'));
            $input.setAttribute('aria-label', t('stInputPlaceholder'));
            $interrupt.textContent = t('stInterrupt'); $interrupt.title = t('stInterruptHint');
            $jumpText.textContent = t('stLatest');
            $title.textContent = popupId;
            const showJump = (show) => { if (show) $jump.classList.remove('dsh-tools-stHidden'); else $jump.classList.add('dsh-tools-stHidden'); };
            const paint = () => {
              const running = info?.state === 'running';
              $title.textContent = info?.name ?? popupId;
              $sub.textContent = info?.cwd ?? '';
              $sub.title = info?.cwd ?? '';
              $badgeText.textContent = running ? t('stRunning') : t('stExited') + stExitLabel(info);
              $dot.className = 'dsh-tools-stBadgeDot' + (running ? ' dsh-tools-stBadgeDotRun' : '');
              $input.placeholder = running ? t('stInputPlaceholder') : t('stExited');
              $input.disabled = !running; $send.disabled = !running || busy; $interrupt.disabled = !running || busy;
              $note.className = 'dsh-tools-stNote' + ($note.dataset.err === '1' ? ' dsh-tools-stErr' : '');
              $note.textContent = info ? `${info.cols}×${info.rows} · ${info.endLine - info.startLine} ${t('stLines')}` : '';
            };
            const makeRow = (n, text) => {
              const div = document.createElement('div');
              div.dataset.n = String(n);
              if (stIsAiRow(text)) div.className = 'dsh-tools-stAi';
              div.textContent = text === '' ? ' ' : text;
              return div;
            };
            // The bulk first read replaces the pane; later polls re-read a
            // trailing window and REPLACE rows from `from` (the shell redraws
            // the prompt line in place while the person types), then trim the top.
            const appendRows = (from, lines, replace) => {
              if (replace) $pre.replaceChildren();
              const stale = [];
              for (const child of $pre.children) {
                const n = Number(child.dataset.n);
                if (!Number.isFinite(n) || n >= from) stale.push(child);
              }
              for (const child of stale) $pre.removeChild(child);
              const frag = document.createDocumentFragment();
              for (let i = 0; i < lines.length; i++) frag.appendChild(makeRow(from + i, lines[i]));
              $pre.appendChild(frag);
              while ($pre.children.length > ST_VIEW_LINES) $pre.removeChild($pre.firstChild);
            };
            const note = (message, isError) => {
              $note.dataset.err = isError ? '1' : '0';
              $note.textContent = message;
            };
            const step = async () => {
              const first = since === null;
              let delay = ST_POLL_MS;
              try {
                const r = await call('st.read', first ? { id: popupId } : { id: popupId, sinceLine: Math.max(0, since - ST_REREAD_LINES) });
                if (!alive) return;
                if (r?.ok !== true) { note(fmtStError(r?.error, t('stFailed')), true); delay = ST_POLL_EXITED_MS; }
                else {
                  const v = r.value ?? {};
                  since = v.toLine; info = v.terminal ?? null;
                  if (Array.isArray(v.lines) && v.lines.length) appendRows(v.from, v.lines, first);
                  if (info?.state !== 'running') delay = ST_POLL_EXITED_MS;
                }
              } catch (err) { if (!alive) return; note(err?.message ?? String(err), true); delay = ST_POLL_EXITED_MS; }
              paint();
              if (follow) $pre.scrollTop = $pre.scrollHeight;
              showJump(!follow && info?.state === 'running');
              timer = setTimeout(step, delay);
            };
            const act = async (fn) => {
              busy = true; paint();
              try { await fn(); } catch (err) { if (alive) note(err?.message ?? String(err), true); }
              finally { busy = false; if (alive) paint(); }
            };
            const send = () => {
              const text = $input.value.replace(/[\r\n]+$/, '');
              if (text === '' || busy) return;
              $input.value = ''; follow = true;
              void act(async () => {
                const r = await call('st.send', { id: popupId, input: text, source: 'user' });
                if (r?.ok !== true) note(fmtStError(r?.error, t('stFailed')), true);
              });
            };
            $send.addEventListener('click', send);
            $input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
            $interrupt.addEventListener('click', () => void act(async () => {
              const r = await call('st.signal', { id: popupId, signal: 'SIGINT' });
              if (r?.ok !== true) note(fmtStError(r?.error, t('stFailed')), true);
            }));
            $jump.addEventListener('click', () => { follow = true; $pre.scrollTop = $pre.scrollHeight; showJump(false); });
            $back.addEventListener('click', () => { try { window.close(); } catch { /* not script-opened */ } try { location.href = location.origin + location.pathname; } catch { /* ignore */ } });
            $pre.addEventListener('scroll', () => {
              follow = $pre.scrollHeight - $pre.scrollTop - $pre.clientHeight < 24;
              showJump(!follow && info?.state === 'running');
            });
            document.title = t('stPopupTitle') + ' · ' + popupId;
            paint();
            step();
            disposers.push(() => {
              alive = false;
              if (timer) clearTimeout(timer);
              kiosk.remove();
            });
          }

          return () => {
            if (stFlagsHook === syncType) stFlagsHook = null;
            if (typeDispose !== null) {
              try { typeDispose(); } catch { /* registry already refreshed */ }
              typeDispose = null;
            }
            for (const dispose of disposers.splice(0)) {
              try { dispose(); } catch { /* already gone */ }
            }
          };
        };

        // ---- source control (right sidebar: Start-guide entry + tab) ----
        // The guide card and the tab chrome come from the app itself: we
        // register a tab type with a guide entry on the sidebarRightTabs
        // registry — the same mechanism 工作区文件/新建终端/浏览网页 use — and
        // provide the pane body via the keyed sidebar.right.pane.tab slot.
        const SC_TAB_TYPE_ID = 'dsh-tools-sc';

        const registerScUi = () => {
          if (React === null || typeof ctx?.slots?.register !== 'function'
            || typeof ctx.slots.inject !== 'function') {
            return () => {};
          }
          ensureScStyles();

          // Live workspace root from the sessions store (the same source the
          // workspace UI uses): ONLY the main-view session's cwd — the
          // workspace the user is actually looking at. v0.6.5: hinting other
          // retained sessions' directories too made the panel list sibling
          // projects from unrelated workspaces (m03593: the reader workspace
          // showed the parent's other git projects).
          let sessionsService = null;
          try {
            const sessionsFiber = ctx.inject(['sessions'], (scope) => {
              sessionsService = scope?.sessions ?? null;
            });
            if (sessionsFiber && typeof sessionsFiber.dispose === 'function') {
              keep(() => { try { sessionsFiber.dispose(); } catch { /* already disposed */ } });
            }
          } catch { /* sessions unavailable → hints stay empty */ }
          const scClientRoots = () => {
            try {
              const rows = Object.values(
                sessionsService?.list?.getSnapshot?.()?.byId ?? {},
              );
              const mainView = rows.find((row) => (row?.retainedBy?.mainView ?? 0) > 0
                && typeof row?.cwd === 'string' && row.cwd.trim() !== '');
              return mainView ? [mainView.cwd.trim()] : [];
            } catch { return []; }
          };
          // The sessions capture fiber can land slightly after a hot reload;
          // wait briefly so the first sc.repos call still carries the
          // main-view root instead of scanning nothing (observed as
          // "roots=0" right after an in-place plugin swap).
          const waitForSessions = async (timeoutMs = 2000) => {
            const deadline = Date.now() + timeoutMs;
            while (sessionsService === null && Date.now() < deadline) {
              await new Promise((resolve) => { setTimeout(resolve, 50); });
            }
          };
          const subscribeSessions = (onChange) => {
            try {
              const list = sessionsService?.list;
              if (list && typeof list.subscribe === 'function') {
                const unsubscribe = list.subscribe(onChange);
                return typeof unsubscribe === 'function' ? unsubscribe : () => {};
              }
            } catch { /* fall through */ }
            return () => {};
          };
          const sessionsSnapshot = () => {
            try { return sessionsService?.list?.getSnapshot?.() ?? null; } catch { return null; }
          };

          const fmtError = (error, fallback) => {
            if (typeof error?.message === 'string' && error.message !== '') {
              return typeof error?.code === 'string' && error.code !== '' ? `[${error.code}] ${error.message}` : error.message;
            }
            return fallback ?? '';
          };
          // v0.7.8: wrapper defaults to a centered flex box (dsh-tools-scIco)
          // — raw inline <svg> rides the text baseline (descender space below
          // it), which made glyphs float high and misalign with labels.
          const icon = (glyph, className) => React.createElement('span', {
            className: className ?? 'dsh-tools-scIco',
            dangerouslySetInnerHTML: { __html: glyph },
          });
          const STATUS_DICT = { A: 'stA', M: 'stM', D: 'stD', R: 'stR' };

          // Guide card icon; the standard EntryBox calls it as a component
          // with {size, className} (size 22 without descriptions, else 26).
          const ScGuideArt = ({ size = 26, className }) => React.createElement('svg', {
            width: size,
            height: size,
            viewBox: '0 0 24 24',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 2,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
            className,
            'aria-hidden': 'true',
          },
          React.createElement('line', { x1: 6, y1: 3, x2: 6, y2: 15 }),
          React.createElement('circle', { cx: 18, cy: 6, r: 3 }),
          React.createElement('circle', { cx: 6, cy: 18, r: 3 }),
          React.createElement('path', { d: 'M18 9a9 9 0 0 1-9 9' }));

          // v0.7.9: diff layout toggle (用户需求：改动详情页切换 横向/纵向 比对).
          // Preference persists via localStorage when available (guarded —
          // the render-test sandbox has no DOM storage).
          const DIFF_STYLE_KEY = 'dsh-tools.scDiffStyle';
          // v0.8.1 process console: how often the client polls sc.procOutput.
          const SC_POLL_MS = 400;
          const readDiffStyle = () => {
            try {
              return globalThis.localStorage?.getItem(DIFF_STYLE_KEY) === 'split' ? 'split' : 'unified';
            } catch {
              return 'unified';
            }
          };
          const writeDiffStyle = (style) => {
            try {
              globalThis.localStorage?.setItem(DIFF_STYLE_KEY, style);
            } catch {
              /* persistence unavailable — keep session-only */
            }
          };

          // git diff preamble (diff --git / index / --- / +++ …) only ever
          // appears before the first @@ hunk header; skip it in both layouts
          // — the panel already names the file, and VSCode-style diff views
          // never render this metadata as content.
          const isDiffPreamble = (line) => /^(diff --git |new file mode |deleted file mode |old mode |new mode |index |similarity index |dissimilarity index |rename from |rename to |Binary file|--- |\+\+\+ )/.test(line);

          // Parse a unified diff into side-by-side rows: pair consecutive
          // -/+ runs index-by-index and pad the shorter side; context lines
          // pair with themselves and advance both counters. Hunk headers
          // carry their own start numbers; '\\ No newline' markers are
          // cosmetic and dropped. A body with no @@ at all (defensive — the
          // synthetic untracked diff gained one in v0.7.10) numbers from 1.
          const parseSplitRows = (text) => {
            const rows = [];
            let oldNo = 0;
            let newNo = 0;
            let inHunk = false;
            let numbered = false;
            let dels = [];
            let adds = [];
            const flush = () => {
              const pairs = Math.max(dels.length, adds.length);
              for (let i = 0; i < pairs; i += 1) {
                const del = dels[i];
                const add = adds[i];
                rows.push({
                  oldNo: del === undefined ? '' : del.no,
                  oldText: del === undefined ? '' : del.text,
                  oldCls: del === undefined ? '' : ' is-del',
                  newNo: add === undefined ? '' : add.no,
                  newText: add === undefined ? '' : add.text,
                  newCls: add === undefined ? '' : ' is-add',
                });
              }
              dels = [];
              adds = [];
            };
            String(text ?? '').split('\n').forEach((line) => {
              if (line === '') return;
              if (inHunk !== true && isDiffPreamble(line)) return;
              const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
              if (hunk !== null) {
                flush();
                oldNo = Number(hunk[1]);
                newNo = Number(hunk[2]);
                inHunk = true;
                rows.push({ hunk: line });
                return;
              }
              if (numbered !== true) {
                oldNo = 1;
                newNo = 1;
                numbered = true;
              }
              if (line.startsWith('-')) {
                dels.push({ no: String(oldNo), text: line.slice(1) });
                oldNo += 1;
                return;
              }
              if (line.startsWith('+')) {
                adds.push({ no: String(newNo), text: line.slice(1) });
                newNo += 1;
                return;
              }
              if (line.startsWith('\\')) return;
              flush();
              rows.push({
                oldNo: String(oldNo),
                oldText: line.slice(1),
                oldCls: '',
                newNo: String(newNo),
                newText: line.slice(1),
                newCls: '',
              });
              oldNo += 1;
              newNo += 1;
            });
            flush();
            return rows;
          };

          const DiffView = ({ text, split }) => {
            if (split !== true) {
              const kept = [];
              let inHunk = false;
              String(text ?? '').split('\n').forEach((line) => {
                if (inHunk !== true && isDiffPreamble(line)) return;
                if (line.startsWith('@@')) inHunk = true;
                kept.push(line);
              });
              return React.createElement('pre', { className: 'dsh-tools-scDiff' },
                kept.map((line, index) => {
                  let cls = 'dsh-tools-dl';
                  if (line.startsWith('+')) cls += ' is-add';
                  else if (line.startsWith('-')) cls += ' is-del';
                  else if (line.startsWith('@@')) cls += ' is-hunk';
                  return React.createElement('span', { className: cls, key: index }, line);
                }));
            }
            const cells = [];
            parseSplitRows(text).forEach((row, index) => {
              if (row.hunk !== undefined) {
                cells.push(React.createElement('div', { className: 'dsh-tools-dh', key: `h${index}` }, row.hunk));
                return;
              }
              cells.push(React.createElement('span', { className: 'dsh-tools-dno', key: `a${index}` }, row.oldNo));
              cells.push(React.createElement('span', { className: `dsh-tools-dc${row.oldCls}`, key: `b${index}` }, row.oldText));
              cells.push(React.createElement('span', { className: 'dsh-tools-dno is-new', key: `c${index}` }, row.newNo));
              cells.push(React.createElement('span', { className: `dsh-tools-dc${row.newCls}`, key: `d${index}` }, row.newText));
            });
            return React.createElement('div', { className: 'dsh-tools-scDiffSplit' }, cells);
          };

          // v0.12.1 picture previews (用户需求：图片格式需要支持预览，否则看不到内容不好判断要不要提交).
          // sc.image returns base64 for the working copy and, when the file is
          // tracked, its HEAD version; each side is turned into an object URL
          // once (data URL where the DOM API is missing, e.g. the render-test
          // sandbox). The same extension set as the Host's imageMimeFor().
          const SC_IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|ico|svg|avif)$/i;
          const isScImageFile = (path) => SC_IMAGE_EXT.test(String(path ?? ''));
          const fmtScBytes = (n) => {
            const bytes = Number(n);
            if (!Number.isFinite(bytes) || bytes < 0) return '';
            if (bytes < 1024) return `${bytes} B`;
            if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
            return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
          };
          const scImageUrls = new Set(); // object URLs to revoke when the panel unmounts
          const scImageUrlCache = new WeakMap();
          const scImageUrl = (side) => {
            const cached = scImageUrlCache.get(side);
            if (cached !== undefined) return cached;
            let url = `data:${side.mime};base64,${side.data}`;
            try {
              if (typeof Blob === 'function' && typeof URL.createObjectURL === 'function') {
                const binary = atob(side.data);
                const bytes = new Uint8Array(binary.length);
                for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
                url = URL.createObjectURL(new Blob([bytes], { type: side.mime }));
                scImageUrls.add(url);
              }
            } catch { /* data URL is good enough */ }
            scImageUrlCache.set(side, url);
            return url;
          };

          // Before/after cells: new file → working copy only; deleted → HEAD
          // only; modified → HEAD next to the working copy.
          const ScImageView = ({ image, file, t, onZoom }) => {
            const cell = (side, label) => React.createElement('div', { className: 'dsh-tools-scImageCell', key: label },
              React.createElement('div', { className: 'dsh-tools-scImageLabel' },
                React.createElement('span', null, label),
                React.createElement('span', null,
                  [Number.isInteger(side.width) && Number.isInteger(side.height) ? `${side.width} × ${side.height}` : '', fmtScBytes(side.size)]
                    .filter((part) => part !== '').join(' · '))),
              side.tooLarge === true
                ? React.createElement('div', { className: 'dsh-tools-scImageNote' }, t('scImageTooLarge'))
                : React.createElement('button', {
                  type: 'button',
                  className: 'dsh-tools-scImageBtn',
                  title: t('scImageOpen'),
                  'aria-label': `${t('scImageOpen')}: ${file}`,
                  onClick: () => onZoom(side, label),
                }, React.createElement('img', { className: 'dsh-tools-scImage', src: scImageUrl(side), alt: `${label} ${file}` })));
            const cells = [];
            if (image.head !== null && image.current !== null) cells.push(cell(image.head, t('scImageHead')));
            if (image.head !== null && image.current === null) cells.push(cell(image.head, t('scImageDeleted')));
            if (image.current !== null) cells.push(cell(image.current, image.head !== null ? t('scImageCurrent') : t('scImageNew')));
            if (cells.length === 0) return React.createElement('div', { className: 'dsh-tools-scImageNote' }, t('scImageNone'));
            return React.createElement('div', { className: 'dsh-tools-scImageView' }, cells);
          };

          // Full-window overlay: backdrop click / Esc closes, image click
          // toggles fit ↔ actual size.
          const ScZoomOverlay = ({ zoom, t, onClose }) => {
            React.useEffect(() => {
              if (typeof globalThis.addEventListener !== 'function') return () => {};
              const onKey = (event) => { if (event?.key === 'Escape') onClose(); };
              globalThis.addEventListener('keydown', onKey);
              return () => { globalThis.removeEventListener('keydown', onKey); };
            }, [onClose]);
            const toggle = () => zoom.onToggle();
            const overlay = React.createElement('div', {
              className: `dsh-tools-scZoom${zoom.actual ? ' is-actual' : ''}`,
              role: 'dialog',
              'aria-modal': 'true',
              'aria-label': zoom.label,
              onClick: onClose,
            },
            React.createElement('div', { className: 'dsh-tools-scZoomBar', onClick: (event) => event.stopPropagation() },
              React.createElement('span', null, zoom.label),
              React.createElement('button', { type: 'button', className: 'dsh-tools-scMini', onClick: toggle },
                zoom.actual ? t('scImageFit') : t('scImageActual')),
              React.createElement('button', { type: 'button', className: 'dsh-tools-scMini', onClick: onClose }, t('scImageClose'))),
            React.createElement('img', {
              className: 'dsh-tools-scZoomImg',
              src: zoom.src,
              alt: zoom.label,
              onClick: (event) => { event.stopPropagation(); toggle(); },
            }));
            try {
              if (scCreatePortal !== null && typeof document !== 'undefined' && document.body !== null) {
                return scCreatePortal(overlay, document.body);
              }
            } catch { /* fall through: render in place */ }
            return overlay;
          };

          const ScPanel = () => {
            const [repos, setRepos] = React.useState(null);      // null = loading
            const [reposError, setReposError] = React.useState('');
            const [rootsHint, setRootsHint] = React.useState([]); // roots actually scanned
            const [statusMap, setStatusMap] = React.useState({}); // repo.id -> {branch,files,truncated,error}
            const [expanded, setExpanded] = React.useState({});     // repo.id -> true; a fresh open seeds only the first repo (loadAll autoExpand)
            const [selected, setSelected] = React.useState({});   // repo.id -> Set<path>
            const [diffKey, setDiffKey] = React.useState(null);   // `${id}\u0001${path}`
            const [diffState, setDiffState] = React.useState({});
            const [msgMap, setMsgMap] = React.useState({});
            const [busy, setBusy] = React.useState({});           // repo.id -> {op,error,note}
            const [diffStyle, setDiffStyle] = React.useState(readDiffStyle); // 'unified' | 'split' (v0.7.9)
            const [zoom, setZoom] = React.useState(null); // v0.12.1 image zoom overlay
            // Object URLs made for previews die with the panel.
            React.useEffect(() => () => {
              for (const url of scImageUrls) {
                try { URL.revokeObjectURL(url); } catch { /* nothing to release */ }
              }
              scImageUrls.clear();
            }, []);
            const closeZoom = React.useCallback(() => setZoom(null), []);

            // opts.autoExpand (v0.9.3): a fresh open — mount or main-view
            // workspace switch — starts with the FIRST repository expanded and
            // every other group collapsed. The title-row refresh button passes
            // nothing, so a rescan keeps whatever the user opened/closed.
            const loadAll = React.useCallback(async (opts) => {
              setRepos(null);
              setReposError('');
              setBatchNote('');
              // v0.8.1: a rescan resets the panel — drop console sessions too
              // (running poll chains stop themselves on the sessionId check).
              consolesRef.current = {};
              syncConsole();
              // Let the sessions capture settle (hot-reload race) so the scan
              // targets the workspace the user is in, not nothing. Skipped
              // entirely (zero extra microtask) once the service is captured.
              if (sessionsService === null) await waitForSessions();
              let result;
              try {
                result = await call('sc.repos', { roots: scClientRoots() });
              } catch (error) {
                setRepos([]);
                setReposError(error?.message ?? String(error));
                return;
              }
              if (result?.ok !== true) {
                setRepos([]);
                setReposError(fmtError(result?.error, t('scFailed')));
                return;
              }
              const list = Array.isArray(result.value?.repos) ? result.value.repos : [];
              setRootsHint(Array.isArray(result.value?.roots) ? result.value.roots : []);
              setRepos(list);
              if (opts?.autoExpand === true) {
                // Replaces the map wholesale: ids from the previous workspace
                // are dropped along with it.
                setExpanded(list.length > 0 ? { [list[0].id]: true } : {});
              }
              const next = {};
              await Promise.all(list.map(async (repo) => {
                next[repo.id] = { branch: '', files: [], truncated: false, loading: true };
                try {
                  const r = await call('sc.status', { repo: repo.path });
                  next[repo.id] = r?.ok === true
                    ? {
                      branch: typeof r.value?.branch === 'string' ? r.value.branch : '',
                      files: Array.isArray(r.value?.files) ? r.value.files : [],
                      truncated: r.value?.truncated === true,
                    }
                    : { branch: '', files: [], truncated: false, error: fmtError(r?.error, t('scFailed')) };
                } catch (error) {
                  next[repo.id] = { branch: '', files: [], truncated: false, error: error?.message ?? String(error) };
                }
              }));
              setStatusMap(next);
            }, []);

            // The pane only mounts this body while our tab is active, so
            // mounting is exactly "the panel opened" — load immediately. It
            // also re-loads when the main-view session's cwd changes (the
            // user switched workspace/session in this window), via the same
            // sessions store the workspace UI reads.
            const sessionsStore = typeof React.useSyncExternalStore === 'function'
              ? React.useSyncExternalStore(subscribeSessions, sessionsSnapshot, sessionsSnapshot)
              : null;
            const mainViewCwd = React.useMemo(() => scClientRoots()[0] ?? '', [sessionsStore]);
            // v0.9.3: the fresh open described above expands the first repo.
            // Guarded once per workspace: React may re-run this effect with the
            // same cwd (StrictMode double-invoke, a hot re-apply) and that must
            // not re-open a group the user has since closed.
            const autoOpenedForRef = React.useRef(null);
            React.useEffect(() => {
              if (autoOpenedForRef.current === mainViewCwd) return;
              autoOpenedForRef.current = mainViewCwd;
              void loadAll({ autoExpand: true });
            }, [loadAll, mainViewCwd]);

            const refreshRepo = async (repo) => {
              try {
                const r = await call('sc.status', { repo: repo.path });
                setStatusMap((current) => ({
                  ...current,
                  [repo.id]: r?.ok === true
                    ? {
                      branch: typeof r.value?.branch === 'string' ? r.value.branch : '',
                      files: Array.isArray(r.value?.files) ? r.value.files : [],
                      truncated: r.value?.truncated === true,
                    }
                    : { branch: '', files: [], truncated: false, error: fmtError(r?.error, t('scFailed')) },
                }));
              } catch (error) {
                setStatusMap((current) => ({
                  ...current,
                  [repo.id]: { branch: '', files: [], truncated: false, error: error?.message ?? String(error) },
                }));
              }
            };

            const selectedSet = (id) => selected[id] ?? new Set();
            const toggleFile = (id, path) => setSelected((current) => {
              const set = new Set(current[id] ?? []);
              if (set.has(path)) set.delete(path); else set.add(path);
              return { ...current, [id]: set };
            });
            const selectAll = (id, files) => setSelected((current) => ({
              ...current, [id]: new Set(files.map((file) => file.path)),
            }));
            const clearSelection = (id) => setSelected((current) => ({ ...current, [id]: new Set() }));

            const setBusyState = (id, patch) => setBusy((current) => ({
              ...current, [id]: { op: null, error: '', note: '', ...(current[id] ?? {}), ...patch },
            }));

            const toggleDiff = async (repo, file) => {
              const key = `${repo.id}\u0001${file.path}`;
              if (diffKey === key) { setDiffKey(null); return; }
              setDiffKey(key);
              if (diffState[key] === undefined) {
                setDiffState((current) => ({ ...current, [key]: { loading: true } }));
                try {
                  const image = isScImageFile(file.path);
                  const untracked = file.status === 'A' && file.staged !== true;
                  const r = await call(image ? 'sc.image' : 'sc.diff', image
                    ? { repo: repo.path, file: file.path, untracked, deleted: file.status === 'D', orig: file.orig ?? null }
                    : { repo: repo.path, file: file.path, untracked });
                  if (image && r?.ok === true) {
                    for (const side of [r.value?.current, r.value?.head]) if (side) side.mime = r.value.mime;
                  }
                  setDiffState((current) => ({
                    ...current,
                    [key]: r?.ok !== true ? { error: fmtError(r?.error, t(image ? 'scImageFailed' : 'scDiffFailed')) }
                      : image ? { image: r.value ?? { current: null, head: null } }
                        : { text: typeof r.value?.diff === 'string' ? r.value.diff : '' },
                  }));
                } catch (error) {
                  setDiffState((current) => ({ ...current, [key]: { error: error?.message ?? String(error) } }));
                }
              }
            };

            const genMessage = async (repo) => {
              if (busy[repo.id]?.op) return;
              const files = [...selectedSet(repo.id)];
              if (files.length === 0) { setBusyState(repo.id, { error: t('scNoFiles') }); return; }
              setBusyState(repo.id, { op: 'msg', error: '', note: t('scGenMsging') });
              try {
                const r = await call('sc.commitMessage', { repo: repo.path, files, lang: lang === 'zh' ? 'zh' : 'en' });
                if (r?.ok === true && typeof r.value?.draft === 'string' && r.value.draft !== '') {
                  setMsgMap((current) => ({ ...current, [repo.id]: r.value.draft }));
                  setBusyState(repo.id, { op: null, note: '' });
                } else {
                  setBusyState(repo.id, { op: null, error: fmtError(r?.error, t('scFailed')) });
                }
              } catch (error) {
                setBusyState(repo.id, { op: null, error: error?.message ?? String(error) });
              }
            };

            const doCommit = async (repo, opts) => {
              // v0.8.3 提交并推送 — opts.push runs sc.push right after the
              // commit lands, so one click finishes both steps.
              const pushAfter = opts?.push === true;
              if (busy[repo.id]?.op) return;
              const files = [...selectedSet(repo.id)];
              const message = (msgMap[repo.id] ?? '').trim();
              if (files.length === 0) { setBusyState(repo.id, { error: t('scNoFiles') }); return; }
              if (message === '') { setBusyState(repo.id, { error: t('scNoMsg') }); return; }
              setBusyState(repo.id, { op: 'commit', error: '', note: t('scCommitting') });
              try {
                const r = await call('sc.commit', { repo: repo.path, files, message });
                if (r?.ok === true) {
                  const hash = typeof r.value?.commit === 'string' ? r.value.commit : '';
                  const base = `${t('scCommitted')} ${hash}`.trim();
                  clearSelection(repo.id);
                  setDiffKey(null);
                  if (!pushAfter) {
                    setBusyState(repo.id, { op: null, note: base });
                    void refreshRepo(repo);
                    return;
                  }
                  setBusyState(repo.id, { op: 'push', error: '', note: `${base} · ${t('scPushing')}` });
                  let pushed = false;
                  let pushError = '';
                  try {
                    const pr = await call('sc.push', { repo: repo.path });
                    pushed = pr?.ok === true;
                    if (!pushed) pushError = fmtError(pr?.error, t('scFailed'));
                  } catch (error) {
                    pushError = error?.message ?? String(error);
                  }
                  setBusyState(repo.id, pushed
                    ? { op: null, note: `${base} · ${t('scPushed')}` }
                    : { op: null, note: base, error: pushError });
                  void refreshRepo(repo);
                } else {
                  setBusyState(repo.id, { op: null, error: fmtError(r?.error, t('scFailed')) });
                }
              } catch (error) {
                setBusyState(repo.id, { op: null, error: error?.message ?? String(error) });
              }
            };

            // v0.8 撤销改动 — single file (row icon) or the current selection
            // (danger button in the commit bar). Both routes go through a
            // confirm dialog first: restoring is safe, but deleting a new
            // file cannot be undone, so the dialog spells out exactly which
            // files get which fate before anything runs.
            const [revertAsk, setRevertAsk] = React.useState(null); // {repo, files:[{path,status}]}
            React.useEffect(() => {
              if (revertAsk === null) return undefined;
              const onKey = (event) => { if (event.key === 'Escape') setRevertAsk(null); };
              window.addEventListener('keydown', onKey);
              return () => window.removeEventListener('keydown', onKey);
            }, [revertAsk]);
            const askRevert = (repo, files) => {
              if (busy[repo.id]?.op) return;
              setRevertAsk({ repo, files: files.map((f) => ({ path: f.path, status: f.status })) });
            };
            const doRevert = async (repo, paths) => {
              if (busy[repo.id]?.op) return;
              setRevertAsk(null);
              setBusyState(repo.id, { op: 'revert', error: '', note: t('scReverting') });
              try {
                const r = await call('sc.revert', { repo: repo.path, files: paths });
                if (r?.ok === true) {
                  const restored = Number(r.value?.restored ?? 0);
                  const deleted = Number(r.value?.deleted ?? 0);
                  const failed = Number(r.value?.failed ?? 0);
                  const parts = [t('scReverted')];
                  if (restored > 0) parts.push(`${t('scRevertRestored')} ${restored}`);
                  if (deleted > 0) parts.push(`${t('scRevertDeleted')} ${deleted}`);
                  const firstError = Array.isArray(r.value?.results)
                    ? r.value.results.find((row) => row?.ok !== true)
                    : null;
                  setBusyState(repo.id, failed > 0
                    ? { op: null, note: parts.join(' · '), error: `${t('scRevertFailed')} × ${failed}${firstError?.error ? `: ${firstError.error}` : ''}` }
                    : { op: null, note: parts.join(' · ') });
                  clearSelection(repo.id);
                  setDiffKey(null);
                  setDiffState((current) => {
                    const next = { ...current };
                    for (const p of paths) delete next[`${repo.id}\u0001${p}`];
                    return next;
                  });
                  void refreshRepo(repo);
                } else {
                  setBusyState(repo.id, { op: null, error: fmtError(r?.error, t('scFailed')) });
                }
              } catch (error) {
                setBusyState(repo.id, { op: null, error: error?.message ?? String(error) });
              }
            };

            const doPush = async (repo) => {
              if (busy[repo.id]?.op) return;
              setBusyState(repo.id, { op: 'push', error: '', note: t('scPushing') });
              try {
                const r = await call('sc.push', { repo: repo.path });
                if (r?.ok === true) {
                  setBusyState(repo.id, { op: null, note: t('scPushed') });
                  void refreshRepo(repo);
                } else {
                  setBusyState(repo.id, { op: null, error: fmtError(r?.error, t('scFailed')) });
                }
              } catch (error) {
                setBusyState(repo.id, { op: null, error: error?.message ?? String(error) });
              }
            };

            // v0.8.1 进程控制台 — 单仓「更新代码/更新数据库」不再一次性
            // fire-and-forget（Prisma data-loss 确认、rebase 冲突都只能手
            // 动开终端），改为 sc.run 交互会话：输出实时流式追加、可输入
            // stdin、可终止。consolesRef 持真值（轮询链同步读写），镜像
            // state 只触发渲染。批量 runBatch 复用同一入口逐仓顺序执行。
            const consolesRef = React.useRef({});
            const [consoleMap, setConsoleMap] = React.useState({});
            const syncConsole = () => setConsoleMap({ ...consolesRef.current });
            const patchConsole = (repoId, patch) => {
              const entry = consolesRef.current[repoId];
              if (entry === undefined) return;
              consolesRef.current[repoId] = { ...entry, ...patch };
              syncConsole();
            };

            // Poll chain (setTimeout 链而非 interval，面板卸载/刷新后
            // sessionId 比对失效即自动停). Resolves the final outcome.
            const pollSession = (repoId, sessionId) => new Promise((resolve) => {
              const step = async () => {
                const entry = consolesRef.current[repoId];
                if (entry === undefined || entry.sessionId !== sessionId) {
                  resolve({ ok: false, error: '' });
                  return;
                }
                let r;
                try {
                  r = await call('sc.procOutput', { sessionId, since: entry.output.length });
                } catch (error) {
                  resolve({ ok: false, error: error?.message ?? String(error) });
                  return;
                }
                if (r?.ok !== true) {
                  resolve({ ok: false, error: fmtError(r?.error, t('scFailed')) });
                  return;
                }
                const v = r.value ?? {};
                patchConsole(repoId, {
                  output: entry.output + String(v.output ?? ''),
                  done: v.done === true,
                  exitCode: v.exitCode ?? null,
                  error: v.error ?? null,
                  killReason: v.killReason ?? null,
                  command: typeof v.command === 'string' && v.command !== '' ? v.command : entry.command,
                  kind: typeof v.kind === 'string' && v.kind !== '' ? v.kind : entry.kind,
                });
                if (v.done === true) {
                  resolve({
                    ok: v.exitCode === 0,
                    exitCode: v.exitCode ?? null,
                    error: v.error ?? null,
                    killReason: v.killReason ?? null,
                  });
                  return;
                }
                globalThis.setTimeout(step, SC_POLL_MS);
              };
              void step();
            });

            const runRepoSession = async (repo, kind, options = {}) => {
              if (busy[repo.id]?.op) return { ok: false };
              const existing = consolesRef.current[repo.id];
              if (existing !== undefined && existing.done !== true) return { ok: false };
              setBusyState(repo.id, { op: kind, error: '', note: t(kind === 'pull' ? 'scPulling' : 'scDbRunning') });
              let r;
              try {
                r = await call('sc.run', {
                  repo: repo.path,
                  kind,
                  acceptDataLoss: options.acceptDataLoss === true,
                });
              } catch (error) {
                setBusyState(repo.id, { op: null, error: error?.message ?? String(error) });
                return { ok: false };
              }
              if (r?.ok !== true) {
                if (r?.error?.code === 'no-prisma-scripts') {
                  setBusyState(repo.id, { op: null, note: t('scNoPrisma') });
                  return { ok: false, skipped: true };
                }
                setBusyState(repo.id, { op: null, error: fmtError(r?.error, t('scFailed')) });
                return { ok: false };
              }
              consolesRef.current[repo.id] = {
                sessionId: r.value.sessionId,
                repo,
                kind: r.value.kind,
                command: r.value.command,
                output: '',
                done: false,
                exitCode: null,
                error: null,
                killReason: null,
                input: '',
              };
              syncConsole();
              const outcome = await pollSession(repo.id, r.value.sessionId);
              if (outcome.ok === true) {
                setBusyState(repo.id, { op: null, note: t(kind === 'pull' ? 'scPulled' : 'scDbDone') });
                void refreshRepo(repo);
              } else {
                let reason = outcome.error ?? '';
                if (outcome.killReason === 'user') reason = t('scConsoleKilled');
                else if (outcome.killReason === 'timeout') reason = t('scConsoleTimeout');
                else if (outcome.exitCode !== null && outcome.exitCode !== undefined) reason = `${t('scConsoleExit')} ${outcome.exitCode}`;
                setBusyState(repo.id, { op: null, error: reason === '' ? t('scFailed') : reason });
              }
              return outcome;
            };

            // v0.7.5 更新代码 / 更新数据库 — per-repo and (via runBatch) sweep-
            // all variants. v0.8.1: both now go through interactive sessions.
            // Outcomes resolve to {ok} / {skipped} so the batch loop can count
            // them; live output and failure details land in the group console.
            const doPull = (repo) => runRepoSession(repo, 'pull');
            const doPrisma = (repo) => runRepoSession(repo, 'prisma');

            // v0.8.1 console actions
            const doRetryDataLoss = (repo) => {
              const entry = consolesRef.current[repo.id];
              if (entry !== undefined && entry.done !== true) return;
              void runRepoSession(repo, 'prisma', { acceptDataLoss: true });
            };
            const doAbortRebase = async (repo) => {
              setBusyState(repo.id, { op: null, error: '', note: t('scConsoleRun') });
              try {
                const r = await call('sc.rebaseAbort', { repo: repo.path });
                if (r?.ok === true) {
                  setBusyState(repo.id, { op: null, note: t('scConsoleAbortDone') });
                  void refreshRepo(repo);
                } else {
                  setBusyState(repo.id, { op: null, error: fmtError(r?.error, t('scFailed')) });
                }
              } catch (error) {
                setBusyState(repo.id, { op: null, error: error?.message ?? String(error) });
              }
            };
            const doKillSession = async (repo) => {
              const entry = consolesRef.current[repo.id];
              if (entry === undefined || entry.done === true) return;
              try {
                await call('sc.procKill', { sessionId: entry.sessionId });
              } catch { /* the poll chain observes the exit */ }
            };
            const doSendInput = async (repo) => {
              const entry = consolesRef.current[repo.id];
              if (entry === undefined || entry.done === true) return;
              const line = entry.input.trim();
              if (line === '') return;
              try {
                await call('sc.procInput', { sessionId: entry.sessionId, line });
                patchConsole(repo.id, { input: '' });
              } catch { /* next poll surfaces the state */ }
            };
            const doCopyConsole = async (repo) => {
              const entry = consolesRef.current[repo.id];
              if (entry === undefined) return;
              const text = `$ ${entry.command}\n${entry.output}`;
              try {
                await globalThis.navigator?.clipboard?.writeText?.(text);
                patchConsole(repo.id, { copied: true });
                globalThis.setTimeout(() => {
                  if (consolesRef.current[repo.id]?.copied === true) {
                    patchConsole(repo.id, { copied: false });
                  }
                }, 1500);
              } catch { /* clipboard unavailable */ }
            };
            const doCloseConsole = (repo) => {
              const entry = consolesRef.current[repo.id];
              if (entry !== undefined && entry.done !== true) return;
              delete consolesRef.current[repo.id];
              syncConsole();
            };

            // Top-bar 更新代码/更新数据库 buttons sweep EVERY listed repo
            // sequentially (parallel git/pnpm across repos would race shared
            // remotes and stores); progress + the final ok/skipped/failed
            // summary show in the bar, per-repo outcomes in each group.
            const [batch, setBatch] = React.useState(null);   // {op,done,total}
            const [batchNote, setBatchNote] = React.useState('');
            const runBatch = async (op) => {
              if (batch !== null) return;
              const list = Array.isArray(repos) ? repos : [];
              if (list.length === 0) return;
              setBatch({ op, done: 0, total: list.length });
              let okCount = 0;
              let skipCount = 0;
              let failCount = 0;
              for (let index = 0; index < list.length; index += 1) {
                setBatch({ op, done: index + 1, total: list.length });
                setBatchNote(`${t(op === 'pull' ? 'scUpdateCode' : 'scUpdateDb')} ${index + 1}/${list.length}…`);
                const outcome = op === 'pull' ? await doPull(list[index]) : await doPrisma(list[index]);
                if (outcome.skipped === true) skipCount += 1;
                else if (outcome.ok === true) okCount += 1;
                else failCount += 1;
              }
              setBatchNote(`${t(op === 'pull' ? 'scPulled' : 'scDbDone')} ${okCount}`
                + (skipCount > 0 ? ` · ${t('scBatchSkipped')} ${skipCount}` : '')
                + (failCount > 0 ? ` · ${t('scBatchFailed')} ${failCount}` : ''));
              setBatch(null);
            };

            if (!featureFlags.sc) return null;

            const repoGroups = (repos ?? []).map((repo) => {
              const st = statusMap[repo.id] ?? { branch: '', files: [], truncated: false, loading: true };
              // Collapsed by default; the one automatic exception is the first
              // repo right after the panel opens or the workspace switches
              // (v0.9.3, user request 2026-12-02: "打开资源控制时，默认将第一个
              // 项目展开"). After that only repos the user expanded are open
              // (user request 2026-11-23: "默认所有栏目关闭状态").
              const isOpen = expanded[repo.id] === true;
              const sel = selectedSet(repo.id);
              const busyState = busy[repo.id] ?? { op: null, error: '', note: '' };
              const anyBusy = Boolean(busyState.op);
              return React.createElement('div', { className: 'dsh-tools-scGroup', key: repo.id },
                React.createElement('div', { className: 'dsh-tools-scGroupHead' },
                  React.createElement('button', {
                    type: 'button',
                    className: 'dsh-tools-scGroupHeadMain',
                    'aria-expanded': isOpen,
                    onClick: () => setExpanded((current) => ({ ...current, [repo.id]: !isOpen })),
                  },
                  icon(SC_CHEVRON_GLYPH, `dsh-tools-scChev${isOpen ? ' is-open' : ''}`),
                  React.createElement('span', { className: 'dsh-tools-scRepoName', title: repo.path }, repo.name),
                  st.branch !== '' ? React.createElement('span', { className: 'dsh-tools-scBranch' }, st.branch) : null,
                  React.createElement('span', { className: 'dsh-tools-scCount' }, String(st.files.length))),
                  st.files.length > 0 ? React.createElement('button', {
                    type: 'button',
                    className: 'dsh-tools-scMini',
                    onClick: () => selectAll(repo.id, st.files),
                  }, t('scSelectAll')) : null,
                  sel.size > 0 ? React.createElement('button', {
                    type: 'button',
                    className: 'dsh-tools-scMini',
                    onClick: () => clearSelection(repo.id),
                  }, t('scClear')) : null,
                  // v0.7.7 divider between the text controls and the icon
                  // cluster; only present when there is something to divide.
                  st.files.length > 0 || sel.size > 0
                    ? React.createElement('div', { className: 'dsh-tools-scVDiv', 'aria-hidden': 'true' }) : null,
                  React.createElement('button', {
                    type: 'button',
                    className: 'dsh-tools-scIconBtn',
                    title: t('scUpdateCodeTitle'),
                    'aria-label': t('scUpdateCodeTitle'),
                    disabled: anyBusy || batch !== null,
                    onClick: () => { void doPull(repo); },
                  }, icon(SC_PULL_GLYPH)),
                  React.createElement('button', {
                    type: 'button',
                    className: 'dsh-tools-scIconBtn',
                    title: t('scUpdateDbTitle'),
                    'aria-label': t('scUpdateDbTitle'),
                    disabled: anyBusy || batch !== null,
                    onClick: () => { void doPrisma(repo); },
                  }, icon(SC_DB_GLYPH)),
                  React.createElement('button', {
                    type: 'button',
                    className: 'dsh-tools-scIconBtn',
                    title: t('scPush'),
                    'aria-label': t('scPush'),
                    disabled: anyBusy || batch !== null,
                    onClick: () => { void doPush(repo); },
                  }, icon(SC_PUSH_GLYPH))),
                isOpen ? React.createElement('div', { className: 'dsh-tools-scFiles' },
                  // v0.8.1 process console (运行中或刚结束的 sc.run 会话)
                  consoleMap[repo.id] !== undefined ? (() => {
                    const cEntry = consoleMap[repo.id];
                    const cDone = cEntry.done === true;
                    const cOk = cDone && cEntry.exitCode === 0 && (cEntry.error ?? '') === '';
                    const wantDataLoss = cDone && !cOk && cEntry.kind === 'prisma'
                      && /--accept-data-loss/i.test(cEntry.output);
                    const wantAbort = cDone && !cOk && cEntry.kind === 'pull'
                      && /CONFLICT|could not apply|Merge conflict/i.test(cEntry.output);
                    const stateText = cDone
                      ? (cEntry.killReason === 'user' ? t('scConsoleKilled')
                        : cEntry.killReason === 'timeout' ? t('scConsoleTimeout')
                          : `${t('scConsoleExit')} ${cEntry.exitCode ?? '?'}`)
                      : t('scConsoleRun');
                    return React.createElement('div', { className: 'dsh-tools-scConsole' },
                      React.createElement('div', { className: 'dsh-tools-scConsoleHead' },
                        React.createElement('span', { className: 'dsh-tools-scConsoleCmd', title: cEntry.command }, `$ ${cEntry.command}`),
                        React.createElement('span', { className: `dsh-tools-scConsoleState${cDone ? (cOk ? ' is-ok' : ' is-err') : ' is-run'}` }, stateText),
                        cDone ? React.createElement('button', {
                          type: 'button',
                          className: 'dsh-tools-scIconBtn',
                          title: t('scConsoleClose'),
                          'aria-label': t('scConsoleClose'),
                          onClick: () => { doCloseConsole(repo); },
                        }, icon(SC_CLOSE_GLYPH))
                          : React.createElement('button', {
                            type: 'button',
                            className: 'dsh-tools-scIconBtn',
                            title: t('scConsoleKill'),
                            'aria-label': t('scConsoleKill'),
                            onClick: () => { void doKillSession(repo); },
                          }, icon(SC_STOP_GLYPH))),
                      React.createElement('pre', { className: 'dsh-tools-scConsoleOut', title: t('scConsoleOutputHint') },
                        cEntry.output === '' ? '…' : cEntry.output),
                      cDone !== true ? React.createElement('div', { className: 'dsh-tools-scConsoleInput' },
                        React.createElement('input', {
                          value: cEntry.input,
                          placeholder: t('scConsoleInputHint'),
                          'aria-label': t('scConsoleInputHint'),
                          onChange: (event) => { patchConsole(repo.id, { input: event?.target?.value ?? '' }); },
                          onKeyDown: (event) => { if (event?.key === 'Enter') { void doSendInput(repo); } },
                        }),
                        React.createElement('button', {
                          type: 'button',
                          className: 'dsh-tools-scMini',
                          onClick: () => { void doSendInput(repo); },
                        }, React.createElement('span', null, t('scConsoleSend')))) : null,
                      (wantDataLoss || wantAbort || cDone) ? React.createElement('div', { className: 'dsh-tools-scConsoleActions' },
                        wantDataLoss ? React.createElement('button', {
                          type: 'button',
                          className: 'dsh-tools-scMini is-danger',
                          title: t('scConsoleRetryDataLossTitle'),
                          onClick: () => { doRetryDataLoss(repo); },
                        }, icon(SC_DB_GLYPH), React.createElement('span', null, t('scConsoleRetryDataLoss'))) : null,
                        wantAbort ? React.createElement('button', {
                          type: 'button',
                          className: 'dsh-tools-scMini is-danger',
                          title: t('scConsoleAbortRebaseTitle'),
                          onClick: () => { void doAbortRebase(repo); },
                        }, icon(SC_REVERT_GLYPH), React.createElement('span', null, t('scConsoleAbortRebase'))) : null,
                        cDone ? React.createElement('button', {
                          type: 'button',
                          className: 'dsh-tools-scMini',
                          onClick: () => { void doCopyConsole(repo); },
                        }, React.createElement('span', null, cEntry.copied === true ? t('scConsoleCopied') : t('scConsoleCopy'))) : null) : null);
                  })() : null,
                  st.error !== undefined ? React.createElement('div', { className: 'dsh-tools-scNote is-error', style: { padding: '6px 12px' } }, st.error) : null,
                  st.error === undefined && st.loading ? React.createElement('div', { className: 'dsh-tools-scNote', style: { padding: '6px 12px' } }, '…') : null,
                  st.error === undefined && !st.loading && st.files.length === 0
                    ? React.createElement('div', { className: 'dsh-tools-scNote', style: { padding: '6px 12px' } }, t('scClean')) : null,
                  st.error === undefined && !st.loading ? st.files.map((file) => {
                    const key = `${repo.id}\u0001${file.path}`;
                    const isSel = sel.has(file.path);
                    const slash = file.path.lastIndexOf('/');
                    const dir = slash >= 0 ? file.path.slice(0, slash + 1) : '';
                    const name = slash >= 0 ? file.path.slice(slash + 1) : file.path;
                    const diffOpen = diffKey === key;
                    const ds = diffState[key];
                    return React.createElement(React.Fragment, { key: key },
                      React.createElement('div', { className: `dsh-tools-scFile${isSel ? ' is-selected' : ''}` },
                        React.createElement('input', {
                          type: 'checkbox',
                          checked: isSel,
                          title: t('scSelectHint'),
                          'aria-label': file.path,
                          onChange: () => toggleFile(repo.id, file.path),
                        }),
                        React.createElement('button', {
                          type: 'button',
                          className: 'dsh-tools-scFileMain',
                          title: file.path,
                          onClick: () => { void toggleDiff(repo, file); },
                        },
                        React.createElement('span', { className: 'dsh-tools-scFileName' }, name),
                        dir !== '' ? React.createElement('span', { className: 'dsh-tools-scFileDir' }, dir) : null),
                        React.createElement('span', {
                          className: `dsh-tools-scBadge is-${file.status}`,
                          title: t(STATUS_DICT[file.status] ?? 'stM'),
                        }, file.status),
                        React.createElement('button', {
                          type: 'button',
                          className: 'dsh-tools-scFileRevert',
                          title: t('scRevertHint'),
                          'aria-label': `${t('scRevert')}: ${file.path}`,
                          onClick: () => askRevert(repo, [file]),
                        }, icon(SC_REVERT_GLYPH))),
                      diffOpen ? React.createElement('div', null,
                        ds === undefined || ds.loading ? React.createElement('div', { className: 'dsh-tools-scNote', style: { padding: '6px 12px' } }, '…')
                          : (ds.error !== undefined ? React.createElement('div', { className: 'dsh-tools-scNote is-error', style: { padding: '6px 12px' } }, ds.error)
                            : (ds.image !== undefined
                              ? React.createElement(ScImageView, {
                                image: ds.image,
                                file: file.path,
                                t,
                                onZoom: (side, label) => setZoom({ src: scImageUrl(side), label: `${label} · ${name}`, actual: false, onToggle: () => setZoom((cur) => (cur === null ? cur : { ...cur, actual: !cur.actual })) }),
                              })
                              : React.createElement(React.Fragment, null,
                              React.createElement('div', { className: 'dsh-tools-scDiffBar' },
                                React.createElement('button', {
                                  type: 'button',
                                  className: 'dsh-tools-scMini',
                                  title: t('scDiffStyleTitle'),
                                  'aria-pressed': diffStyle === 'split' ? 'true' : 'false',
                                  onClick: () => {
                                    const next = diffStyle === 'split' ? 'unified' : 'split';
                                    setDiffStyle(next);
                                    writeDiffStyle(next);
                                  },
                                }, icon(diffStyle === 'split' ? SC_COLS_GLYPH : SC_ROWS_GLYPH),
                                React.createElement('span', null, diffStyle === 'split' ? t('scDiffSplit') : t('scDiffUnified')))),
                              React.createElement(DiffView, { text: ds.text, split: diffStyle === 'split' }))))) : null);
                  }) : null,
                  st.truncated ? React.createElement('div', { className: 'dsh-tools-scNote', style: { padding: '4px 12px' } }, t('scTruncated')) : null,
                  (busyState.error !== '' && busyState.error !== undefined) || (busyState.note !== '' && busyState.note !== undefined)
                    ? React.createElement('div', {
                      className: `dsh-tools-scNote${busyState.error ? ' is-error' : ' is-ok'}`,
                      style: { padding: '4px 12px' },
                    }, busyState.error || busyState.note) : null,
                  sel.size > 0 ? React.createElement('div', { className: 'dsh-tools-scCommitBar' },
                    React.createElement('div', { className: 'dsh-tools-scMsgRow' },
                      React.createElement('textarea', {
                        className: 'dsh-tools-scMsg',
                        rows: 2,
                        value: msgMap[repo.id] ?? '',
                        placeholder: t('scMessagePlaceholder'),
                        onChange: (event) => setMsgMap((current) => ({ ...current, [repo.id]: event.target.value })),
                      })),
                    React.createElement('div', { className: 'dsh-tools-scActions' },
                      // v0.8 撤销改动 — reverts every selected file in one
                      // shot (M/D restored, A deleted) after a confirm dialog.
                      React.createElement('button', {
                        type: 'button',
                        className: 'dsh-tools-scBtn is-danger',
                        disabled: anyBusy,
                        title: t('scRevertHint'),
                        onClick: () => { askRevert(repo, st.files.filter((f) => sel.has(f.path))); },
                      }, icon(SC_REVERT_SM_GLYPH), React.createElement('span', null, t('scRevert'))),
                      React.createElement('button', {
                        type: 'button',
                        className: 'dsh-tools-scBtn',
                        disabled: anyBusy,
                        onClick: () => { void genMessage(repo); },
                      }, icon(SC_SPARK_GLYPH), React.createElement('span', null, t('scGenMsg'))),
                      React.createElement('button', {
                        type: 'button',
                        className: 'dsh-tools-scBtn',
                        disabled: anyBusy,
                        onClick: () => { void doCommit(repo); },
                      }, icon(SC_COMMIT_GLYPH), React.createElement('span', null, t('scCommit'))),
                      // v0.8.3 提交并推送 — commit the selection, then push,
                      // one click instead of two.
                      React.createElement('button', {
                        type: 'button',
                        className: 'dsh-tools-scBtn is-primary',
                        disabled: anyBusy,
                        onClick: () => { void doCommit(repo, { push: true }); },
                      }, icon(SC_PUSH_GLYPH), React.createElement('span', null, t('scCommitPush'))))) : null) : null);
            });

            return React.createElement('div', {
              className: 'dsh-tools-scTab',
              role: 'complementary',
              'aria-label': t('sc'),
              'aria-busy': repos === null,
            },
            React.createElement('div', { className: 'dsh-tools-scHeader' },
              React.createElement('div', { className: 'dsh-tools-scHeaderTitle' },
                icon(SC_GLYPH),
                React.createElement('span', null, t('sc'))),
              // v0.7.6 the two batch buttons live in the header row, beside
              // the refresh button; they sweep EVERY repository listed below
              // (the per-group twins act on that repo alone).
              React.createElement('button', {
                type: 'button',
                className: 'dsh-tools-scMini',
                title: t('scUpdateCodeAllTitle'),
                disabled: batch !== null || !Array.isArray(repos) || repos.length === 0,
                onClick: () => { void runBatch('pull'); },
              }, icon(SC_PULL_GLYPH), React.createElement('span', null, t('scUpdateCode'))),
              React.createElement('button', {
                type: 'button',
                className: 'dsh-tools-scMini',
                title: t('scUpdateDbAllTitle'),
                disabled: batch !== null || !Array.isArray(repos) || repos.length === 0,
                onClick: () => { void runBatch('prisma'); },
              }, icon(SC_DB_GLYPH), React.createElement('span', null, t('scUpdateDb'))),
              // v0.7.7 thin divider groups the update pair apart from the
              // refresh control (visual grouping, review 2026-11-24).
              React.createElement('div', { className: 'dsh-tools-scVDiv', 'aria-hidden': 'true' }),
              React.createElement('button', {
                type: 'button',
                className: 'dsh-tools-scIconBtn',
                title: t('scRefresh'),
                'aria-label': t('scRefresh'),
                disabled: repos === null,
                onClick: () => { void loadAll(); },
              }, icon(SC_REFRESH_GLYPH))),
            // Batch progress / summary — a slim conditional row under the
            // header; hidden entirely while idle. role=status so assistive
            // tech announces progress and the final summary.
            batchNote !== '' ? React.createElement('div', { className: 'dsh-tools-scNoteRow', role: 'status' },
              React.createElement('span', {
                className: 'dsh-tools-scBatchNote',
                title: batchNote,
              }, batchNote)) : null,
            zoom !== null ? React.createElement(ScZoomOverlay, { zoom, t, onClose: closeZoom }) : null,
            React.createElement('div', { className: 'dsh-tools-scBody' },
              repos === null ? React.createElement('div', { className: 'dsh-tools-scState' }, t('scLoading')) : null,
              repos !== null && reposError !== '' ? React.createElement('div', { className: 'dsh-tools-scState' },
                React.createElement('span', { className: 'dsh-tools-scNote is-error' }, reposError),
                React.createElement('div', null,
                  React.createElement('button', {
                    type: 'button',
                    className: 'dsh-tools-scBtn',
                    onClick: () => { void loadAll(); },
                  }, t('scRefresh')))) : null,
              repos !== null && reposError === '' && repos.length === 0 ? React.createElement('div', { className: 'dsh-tools-scState' },
                React.createElement('span', { className: 'dsh-tools-scNote' }, t('scEmpty')),
                React.createElement('span', { className: 'dsh-tools-scNote' }, t('scEmptyHint')),
                rootsHint.length > 0 ? React.createElement('span', { className: 'dsh-tools-scNote is-dim' }, rootsHint.join(' · ')) : null) : null,
              repos !== null && reposError === '' ? repoGroups : null),
            // v0.8 撤销确认弹层 — the sc pane lives inside the sidebar, so a
            // fixed-position overlay is the only way to shade the whole app
            // like a system dialog. Two lists spell out the two fates
            // (restore vs delete-new) before anything runs.
            revertAsk !== null ? (() => {
              const restores = revertAsk.files.filter((f) => f.status !== 'A');
              const deletes = revertAsk.files.filter((f) => f.status === 'A');
              const renderAskList = (entries, danger) => {
                if (entries.length === 0) return null;
                const shown = entries.slice(0, 12);
                return React.createElement('div', null,
                  React.createElement('div', { className: `dsh-tools-scModalHead${danger ? ' is-del' : ''}` },
                    danger ? t('scRevertConfirmDelete') : t('scRevertConfirmRestore')),
                  React.createElement('div', { className: 'dsh-tools-scModalList' },
                    shown.map((entry) => React.createElement('span', {
                      key: entry.path,
                      className: danger ? 'is-del' : '',
                      title: entry.path,
                    }, entry.path)),
                    entries.length > shown.length
                      ? React.createElement('span', { className: 'is-dim' }, `… +${entries.length - shown.length}`)
                      : null));
              };
              return React.createElement('div', {
                className: 'dsh-tools-scModalWrap',
                role: 'dialog',
                'aria-modal': 'true',
                'aria-label': t('scRevertConfirmTitle'),
                onClick: () => setRevertAsk(null),
              },
              React.createElement('div', {
                className: 'dsh-tools-scModal',
                onClick: (event) => event.stopPropagation(),
              },
                React.createElement('div', { className: 'dsh-tools-scModalTitle' }, t('scRevertConfirmTitle')),
                renderAskList(restores, false),
                renderAskList(deletes, true),
                React.createElement('div', { className: 'dsh-tools-scModalActions' },
                  React.createElement('button', {
                    type: 'button',
                    className: 'dsh-tools-scBtn',
                    onClick: () => setRevertAsk(null),
                  }, t('scRevertConfirmCancel')),
                  React.createElement('button', {
                    type: 'button',
                    className: 'dsh-tools-scBtn is-danger',
                    autoFocus: true,
                    onClick: () => { void doRevert(revertAsk.repo, revertAsk.files.map((f) => f.path)); },
                  }, t('scRevertConfirmOk')))));
            })() : null);
          };

          // Register/unregister the tab type against the current flag. The
          // registry lives on the app's rightbar package; register() returns
          // its own disposer, so the guide entry vanishes when we unload or
          // the feature is toggled off in Tools settings.
          let tabsService = null;
          let typeDispose = null;
          const syncType = () => {
            const want = featureFlags.sc === true && tabsService !== null
              && typeof tabsService.register === 'function';
            if (want && typeDispose === null) {
              typeDispose = tabsService.register({
                id: SC_TAB_TYPE_ID,
                kind: SC_TAB_TYPE_ID,
                title: () => t('sc'),
                guide: [{
                  id: 'sc',
                  order: 5, // above 工作区文件(10)/新建终端(20)/浏览网页 — the requested spot
                  title: () => t('sc'),
                  description: () => t('scGuideDesc'),
                  icon: ScGuideArt,
                }],
              });
            } else if (!want && typeDispose !== null) {
              try { typeDispose(); } catch { /* registry already refreshed */ }
              typeDispose = null;
            }
          };
          scFlagsHook = syncType;

          const disposers = [];
          // Pane body for our tab type. The dock dispatches the keyed
          // sidebar.right.pane.tab slot with the ACTIVE type's id, so keying
          // on the type id is all that is needed to own the body.
          disposers.push(ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
            { name: 'sidebar.right.pane.tab', key: SC_TAB_TYPE_ID },
            ScPanel,
          )));
          // Runtime capture of the tabs registry (child fiber: when the
          // service is absent the fiber stays pending and the guide entry
          // simply never appears — nothing else breaks).
          try {
            const tabsFiber = ctx.inject(['sidebarRightTabs'], (scope) => {
              tabsService = scope?.sidebarRightTabs ?? null;
              syncType();
            });
            if (tabsFiber && typeof tabsFiber.dispose === 'function') {
              disposers.push(() => { try { tabsFiber.dispose(); } catch { /* already disposed */ } });
            }
          } catch { /* client runtime without callback inject */ }
          syncType();

          return () => {
            scFlagsHook = null;
            if (typeDispose !== null) { try { typeDispose(); } catch { /* already gone */ } typeDispose = null; }
            for (const dispose of disposers.splice(0)) { try { dispose(); } catch { /* already gone */ } }
          };
        };

        // ---- right sidebar: expanded by default on a new Session ----
        //
        // The app keeps the right sidebar per Session and every new Session
        // starts with the column collapsed (the Session restored at boot
        // gets its own persisted layout back). DSH has no setting for this,
        // so we watch the sidebar controller's `mounted` snapshot — the
        // Session on screen — and expand the column once for a Session the
        // user has just created:
        //   • "new" = blank (no prompt sent yet; New Session may reuse a
        //     blank of the same workspace), or absent from the session list
        //     when it first became ready and still younger than
        //     FRESH_WINDOW_MS;
        //   • the Session on screen when the controller arrives is left
        //     alone while it stays there, so its persisted state wins — and
        //     so is the Session DSH selects while starting up, as long as it
        //     has a prompt in it (the first `mounted` value after "nothing
        //     on screen" is that boot selection; a blank one is a new
        //     Session and opens);
        //   • each Session is handled once per run: collapsing it afterwards
        //     sticks, however often the user comes back to it.
        // `mounted` moves before React renders the selection and the
        // Session's sidebar store is only adopted in that render — the
        // controller throws "no session surface is mounted" until then, so
        // the expand retries briefly. The toggle also moves DOM focus into
        // the sidebar pane (app behaviour for the header button); a fresh
        // Session is there to be typed in, so focus goes back.
        const registerSidebarAutoOpen = () => {
          if (typeof ctx?.inject !== 'function') return () => {};

          const FRESH_WINDOW_MS = 10 * 60_000;
          const RETRY_DELAY_MS = 40;
          const RETRY_LIMIT = 25;
          const BOOT_BASELINE_FALLBACK_MS = 3000;
          const SIDEBAR_REGION = '[data-sidebar-right-session]';

          let sidebar = null;        // ctx.sidebarRight
          let sessions = null;       // ctx.sessions
          let disposed = false;
          let lastMounted;           // last value seen on sidebar.mounted
          let bootExempt = null;     // Session on screen when the controller arrived
          let bootPending = false;   // nothing on screen yet → the next one is DSH's boot selection
          let bootCaptured = false;
          let bootTimer = null;
          let attempt = null;        // in-flight expand: { id, timer, tries }
          const bootIds = new Set(); // listed when the session list first became ready
          const handled = new Set(); // Sessions already expanded (or given up on)
          const unwire = [];
          const disposers = [];

          const listSnapshot = () => {
            try { return sessions?.list?.getSnapshot?.() ?? null; } catch { return null; }
          };

          const captureBootIds = () => {
            const list = listSnapshot();
            if (list === null) return;
            const ids = Array.isArray(list.ids) ? list.ids : Object.keys(list.byId ?? {});
            for (const id of ids) bootIds.add(id);
            bootCaptured = true;
          };

          const rowOf = (id) => {
            const row = listSnapshot()?.byId?.[id];
            return row !== null && row !== undefined && typeof row === 'object' ? row : null;
          };

          const isNewSession = (id) => {
            if (id === bootExempt) return false;
            const row = rowOf(id);
            if (row === null) return false;
            // Subagent children are spawned, not created by the user.
            if (row.origin === 'subagent' || row.parentId !== undefined) return false;
            if (row.blank === true) return true;
            if (bootIds.has(id)) return false;
            const updatedAt = Number(row.updatedAt);
            return Number.isFinite(updatedAt) && Date.now() - updatedAt < FRESH_WINDOW_MS;
          };

          const insideSidebar = (node) => {
            try { return node?.closest?.(SIDEBAR_REGION) != null; } catch { return false; }
          };

          // Where focus goes back to: the element that had it (when still in
          // the document), else the main composer.
          const focusTarget = (previous) => {
            if (previous !== null && previous !== undefined
              && previous !== document.body && previous !== document.documentElement
              && previous.isConnected === true) {
              return previous;
            }
            try { return document.querySelector('[data-composer-card] [contenteditable="true"]') ?? null; } catch { return null; }
          };

          // Only acts while focus sits in the sidebar (or nowhere): when the
          // app moved it somewhere useful on its own, that stands.
          const restoreFocus = (target) => {
            if (target === null) return;
            const apply = () => {
              if (disposed || target.isConnected !== true) return;
              const active = document.activeElement;
              if (!insideSidebar(active) && active !== document.body) return;
              try { target.focus({ preventScroll: true }); } catch { /* not focusable */ }
            };
            apply();
            // A page that focuses itself after mount gets the same answer.
            setTimeout(apply, 0);
          };

          const cancelAttempt = () => {
            if (attempt !== null && attempt.timer !== 0) { try { clearTimeout(attempt.timer); } catch { /* gone */ } }
            attempt = null;
          };

          const expandSidebar = (id) => {
            if (attempt !== null && attempt.id === id) return;
            cancelAttempt();
            const token = { id, timer: 0, tries: 0 };
            attempt = token;
            const finish = (remember) => {
              if (remember) handled.add(id);
              if (attempt === token) attempt = null;
            };
            const schedule = (delay) => {
              token.timer = setTimeout(step, delay);
            };
            const step = () => {
              if (disposed || attempt !== token) return;
              // The user moved on before the sidebar could open: leave the
              // Session unhandled so coming back to it still opens it.
              let onScreen;
              try { onScreen = sidebar?.mounted?.getSnapshot?.(); } catch { onScreen = undefined; }
              if (onScreen !== id) { finish(false); return; }
              if (featureFlags.openSidebar !== true) { finish(false); return; }
              let expanded = false;
              try { expanded = sidebar.isExpanded() === true; } catch { expanded = false; }
              if (expanded) { finish(true); return; }
              const target = focusTarget(document.activeElement);
              try {
                sidebar.toggleExpanded();
                finish(true);
                restoreFocus(target);
                return;
              } catch (error) {
                if (!/no session surface is mounted/.test(String(error?.message ?? error))) {
                  finish(true); // not the adoption race: do not loop on it
                  return;
                }
              }
              token.tries += 1;
              if (token.tries >= RETRY_LIMIT) { finish(true); return; }
              schedule(RETRY_DELAY_MS);
            };
            // Always from a task of our own: the selection re-render that
            // adopts the store has committed by then, and the controller's
            // flushSync never runs inside the app's own store listeners.
            schedule(0);
          };

          const maybeOpen = () => {
            if (disposed || featureFlags.openSidebar !== true) return;
            if (typeof sidebar?.mounted?.getSnapshot !== 'function'
              || typeof sidebar.toggleExpanded !== 'function') return;
            const id = sidebar.mounted.getSnapshot();
            if (id === null || id === undefined || handled.has(id)) return;
            if (!isNewSession(id)) return;
            expandSidebar(id);
          };

          const onList = () => {
            if (disposed) return;
            // 'ready' = the first successful pull; before that the list may
            // still be filling up and must not become the baseline.
            if (!bootCaptured && listSnapshot()?.phase === 'ready') captureBootIds();
            // A Session listed after it came on screen (list and selection
            // race each other) is only classifiable now.
            maybeOpen();
          };

          const onMounted = (id) => {
            if (disposed || id === lastMounted) return;
            lastMounted = id;
            // DSH selecting its boot Session: the saved layout is the user's
            // own last state — unless it is a New Session nobody typed in.
            if (bootPending && id !== undefined) {
              bootPending = false;
              if (rowOf(id)?.blank !== true) { bootExempt = id; return; }
            }
            if (bootExempt !== null && bootExempt !== id) bootExempt = null;
            maybeOpen();
          };

          let fiber = null;
          try {
            fiber = ctx.inject(['sidebarRight', 'sessions'], (scope) => {
              if (disposed) return;
              sidebar = scope?.sidebarRight ?? null;
              sessions = scope?.sessions ?? null;
              if (typeof sidebar?.mounted?.getSnapshot === 'function') {
                lastMounted = sidebar.mounted.getSnapshot();
                bootPending = lastMounted === undefined;
                bootExempt = lastMounted ?? null;
                try {
                  if (typeof sidebar.mounted.subscribe === 'function') {
                    const off = sidebar.mounted.subscribe(onMounted);
                    unwire.push(typeof off === 'function' ? off : () => {});
                  }
                } catch { /* no subscription → only the list path fires */ }
              }
              try {
                if (typeof sessions?.list?.subscribe === 'function') {
                  const off = sessions.list.subscribe(onList);
                  unwire.push(typeof off === 'function' ? off : () => {});
                }
              } catch { /* no list → mounted-only detection */ }
              onList();
            });
          } catch { /* client runtime without callback inject */ }
          if (fiber !== null && typeof fiber.dispose === 'function') {
            disposers.push(() => { try { fiber.dispose(); } catch { /* already disposed */ } });
          }
          // Builds that never report 'ready': whatever is listed by now
          // predates anything the user does next.
          bootTimer = setTimeout(() => {
            bootTimer = null;
            if (!disposed && !bootCaptured) captureBootIds();
          }, BOOT_BASELINE_FALLBACK_MS);

          return () => {
            disposed = true;
            cancelAttempt();
            if (bootTimer !== null && bootTimer !== 0) { try { clearTimeout(bootTimer); } catch { /* gone */ } }
            bootTimer = null;
            for (const off of unwire.splice(0)) { try { off(); } catch { /* already gone */ } }
            for (const dispose of disposers.splice(0)) { try { dispose(); } catch { /* already gone */ } }
          };
        };

        // ---- today's usage chip (slot sidebar.footer.action) ----
        //
        // The sidebar footer renders list occupants side-by-side above the
        // settings/avatar row — exactly the empty bottom-left area. Expanded
        // sidebar shows icon+label+compact value; the 56px rail shows an
        // icon-only square. Click opens the detail popover.
        const registerUsageWidget = () => {
          beacon('usage-reg-entry', { hasReact: React !== null, canRegister: typeof ctx?.slots?.register === 'function', canInject: typeof ctx?.slots?.inject === 'function' });
          if (React === null || typeof ctx?.slots?.register !== 'function'
            || typeof ctx.slots.inject !== 'function') {
            return () => {};
          }
          ensureUsageStyles();
          usageCall = (method, payload) => call(method, payload);

          const UsageRow = (props) => {
            const wide = props?.wide !== false;
            const subscribe = (listener) => usageStore.subscribe(listener);
            const snap = typeof React.useSyncExternalStore === 'function'
              ? React.useSyncExternalStore(subscribe, usageStore.snapshot, usageStore.snapshot)
              : null;
            const [, forceState] = React.useState(0);
            React.useEffect(() => {
              if (snap !== null) return undefined;
              const rerender = () => forceState((value) => value + 1);
              const unsubscribe = usageStore.subscribe(rerender);
              return unsubscribe;
            }, [snap !== null]);
            const state = snap ?? usageStore.state;
            const rootRef = React.useRef(null);
            const [expanded, setExpanded] = React.useState(false);

            // SWR: load on mount, refresh when the tab becomes visible, poll
            // every 5 minutes while the chip lives.
            React.useEffect(() => {
              beacon('usage-mount', { wide });
              usageStore.ensure();
              const onVisible = () => { if (document.visibilityState === 'visible') usageStore.ensure(); };
              document.addEventListener('visibilitychange', onVisible);
              const timer = typeof window.setInterval === 'function'
                ? window.setInterval(() => { if (document.visibilityState === 'visible') usageStore.ensure(); }, 300_000)
                : 0;
              return () => {
                document.removeEventListener('visibilitychange', onVisible);
                if (timer !== 0 && typeof window.clearInterval === 'function') window.clearInterval(timer);
              };
            }, []);
            React.useEffect(() => () => { if (expanded) usagePopover.close(); }, [expanded]);

            if (featureFlags.usage !== true) return null;

            const today = state.data?.today;
            const valueClass = state.status === 'error' && state.data === null
              ? 'dsh-tools-usageChipValue is-error'
              : today !== undefined && (today.total ?? 0) === 0 && (today.requests ?? 0) === 0
                ? 'dsh-tools-usageChipValue is-empty'
                : 'dsh-tools-usageChipValue';
            const valueText = state.status === 'error' && state.data === null
              ? '—'
              : formatTokens(today?.total ?? 0);
            const iconClass = state.status === 'error' && state.data === null
              ? 'dsh-tools-usageChipIcon is-error'
              : 'dsh-tools-usageChipIcon';
            const titleText = state.status === 'error' && state.data === null
              ? t('usageError')
              : `${t('usageTitle')} · ${t('usageRequests')} ${today?.requests ?? 0}`;

            const toggle = (event) => {
              event.stopPropagation();
              const node = rootRef.current;
              if (node === null || node.isConnected !== true) return;
              if (expanded) {
                usagePopover.close();
                setExpanded(false);
              } else {
                usagePopover.open(node, { t, onClose: () => setExpanded(false) });
                usageStore.refresh(true);
                setExpanded(true);
              }
            };
            const onKeyDown = (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                toggle(event);
              }
            };

            const className = wide
              ? 'dsh-tools-usageChip'
              : 'dsh-tools-usageChip is-rail';
            const openClass = expanded ? ' is-open' : '';
            // Trailing dot (wide mode only), same visual language as the other
            // footer buttons: green = usage today, amber = fetch failed.
            const dotClass = state.status === 'error' && state.data === null
              ? 'dsh-tools-usageChipDot is-error'
              : (today?.total ?? 0) > 0
                ? 'dsh-tools-usageChipDot is-live'
                : 'dsh-tools-usageChipDot';
            return React.createElement(
              'button',
              {
                type: 'button',
                ref: rootRef,
                className: className + openClass,
                title: titleText,
                'aria-label': titleText,
                'aria-haspopup': 'dialog',
                'aria-expanded': expanded ? 'true' : 'false',
                onClick: toggle,
                onKeyDown,
              },
              React.createElement('span', { className: iconClass, dangerouslySetInnerHTML: { __html: USAGE_GLYPH } }),
              wide ? React.createElement('span', { className: 'dsh-tools-usageChipLabel' }, t('usageTodayLabel')) : null,
              wide ? React.createElement('span', { className: valueClass }, valueText) : null,
              wide ? React.createElement('span', { className: dotClass }) : null,
            );
          };

          // COLD-BOOT FIX (2026-11-23 "重启后不展示了"): registering directly
          // into 'sidebar.footer.action' throws on a fresh boot because the
          // sidebar shell (which declares the slot) has not loaded yet:
          //   slot "sidebar.footer.action" is not declared
          // ctx.slots.inject() waits for the declaration and re-runs the setup
          // when the slot (re)appears — the same pattern as the phrase bar,
          // composer buttons and settings panel, which all survive reboots.
          const effectBody = () => ctx.slots.inject('sidebar.footer.action', () => {
            const unregister = ctx.slots.register(
              { name: 'sidebar.footer.action', id: 'dsh-tools-usage', order: 5, label: () => t('usageTitle') },
              (props) => { beacon('usage-shell-render'); return React.createElement(UsageRow, props); },
            );
            beacon('usage-reg-ok');
            return () => {
              try { unregister(); } catch { /* already gone */ }
              usagePopover.close();
              // NOTE: deliberately NOT nulling `usageCall` here — see the binding
              // note at apply() entry (HMR dispose order races the new register).
            };
          });
          if (typeof ctx.effect === 'function') {
            return ctx.effect(effectBody, 'dsh-tools: usage widget');
          }
          return effectBody();
        };

        // ---- v0.13.0: mode switch (header chip + portaled menu) ----
        //
        // DSH locks a Session's agent preset once a turn has started under it:
        // the built-in picker then answers `agent-preset/locked` and the header
        // label is read-only. The Host's mode.switch recomposes the live Agent
        // between turns instead (see index.js), so this chip appears exactly
        // where the built-in one gives up: on started Sessions. Unstarted ones
        // keep the composer's own preset chip, so the chip hides there.
        //
        // Slot: conversation.session.header.actions (list, ascending order; the
        // built-in label sits at -10, so -9 puts the chip right after it). The
        // header clips overflow, so the menu portals to <body> and is placed
        // from the chip's bounding rect. ctx.slots.inject() waits for cold-boot
        // slot declarations, the same pattern the usage widget uses.
        const registerModeSwitch = () => {
          ensureModeStyles();
          const modeCall = (method, payload) => call(method, payload);
          const fmt = (key, name) => String(t(key)).replace('{name}', String(name));

          const fetchRoster = async (sessionId) => {
            const result = await modeCall('mode.list', { sessionId });
            if (result?.ok !== true) {
              return {
                ok: false,
                code: typeof result?.error?.code === 'string' ? result.error.code : 'error',
                message: typeof result?.error?.message === 'string' ? result.error.message : '',
              };
            }
            const value = result.value ?? {};
            return {
              ok: true,
              current: typeof value.current === 'string' ? value.current : null,
              running: value.running === true,
              presets: Array.isArray(value.presets) ? value.presets : [],
            };
          };

          const rectOf = (node) => {
            if (node === null || typeof node?.getBoundingClientRect !== 'function') return null;
            const rect = node.getBoundingClientRect();
            if (!Number.isFinite(rect.top) || !Number.isFinite(rect.left)) return null;
            return { top: rect.top, bottom: rect.bottom, left: rect.left, width: rect.width };
          };

          // Fixed-position anchor for the portaled menu / notice pill: measured
          // while active and re-measured on resize + scroll (capture) so it
          // keeps tracking the chip.
          const useAnchoredRect = (anchorRef, active) => {
            const [rect, setRect] = React.useState(null);
            React.useEffect(() => {
              if (active !== true) {
                setRect(null);
                return undefined;
              }
              const measure = () => setRect(rectOf(anchorRef.current));
              measure();
              window.addEventListener('resize', measure, true);
              window.addEventListener('scroll', measure, true);
              return () => {
                window.removeEventListener('resize', measure, true);
                window.removeEventListener('scroll', measure, true);
              };
            }, [active]);
            return rect;
          };

          // Below the chip, clamped into the viewport; flips above when the
          // chip sits near the bottom edge.
          const place = (rect, width, belowGap) => {
            const margin = 8;
            const left = Math.max(margin, Math.min(Math.round(rect.left), window.innerWidth - width - margin));
            const below = Math.round(rect.bottom) + belowGap;
            const estimated = 280;
            const top = below + estimated <= window.innerHeight || rect.top < window.innerHeight / 2
              ? below
              : Math.max(margin, Math.round(rect.top) - belowGap - estimated);
            return { left, top };
          };

          const ModeMenu = ({ rect, roster, busy, error, onPick, onRetry, onClose }) => {
            React.useEffect(() => {
              const onKey = (event) => {
                if (event.key !== 'Escape') return;
                event.stopPropagation();
                onClose();
              };
              const onPointer = (event) => {
                const target = event.target;
                if (typeof target?.closest === 'function'
                  && target.closest('.dsh-tools-modeMenu, .dsh-tools-modeChip') !== null) return;
                onClose();
              };
              window.addEventListener('keydown', onKey, true);
              window.addEventListener('pointerdown', onPointer, true);
              return () => {
                window.removeEventListener('keydown', onKey, true);
                window.removeEventListener('pointerdown', onPointer, true);
              };
            }, [onClose]);

            if (rect === null) return null;
            // Card width = the native picker's 280px row plus its 4px padding.
            const width = 288;
            const pos = place(rect, width, 4);
            const presets = roster?.ok ? roster.presets : [];
            const current = roster?.ok ? roster.current : null;
            const running = roster?.ok && roster.running === true;

            const rows = presets.map((preset) => {
              const isCurrent = preset.id === current;
              const broken = typeof preset.broken === 'string' && preset.broken !== '';
              const disabled = isCurrent || broken || busy;
              const text = presetDisplayText(preset);
              return React.createElement(
                'button',
                {
                  key: preset.id,
                  type: 'button',
                  className: `dsh-tools-modeOption${isCurrent ? ' is-current' : ''}${broken ? ' is-broken' : ''}`,
                  role: 'option',
                  'aria-selected': isCurrent ? 'true' : 'false',
                  disabled,
                  title: broken ? preset.broken : (text.description ?? text.name),
                  onClick: () => { if (disabled) return; onPick(preset); },
                },
                React.createElement('span', { className: 'dsh-tools-modeOptionBody' },
                  React.createElement('span', { className: 'dsh-tools-modeOptionName' }, text.name),
                  text.description
                    ? React.createElement('span', { className: 'dsh-tools-modeOptionDesc' }, text.description)
                    : null),
                broken ? React.createElement('span', { className: 'dsh-tools-modeTag is-warn' }, t('modeSwitchBroken')) : null,
                // Trailing check, the one mark of the current row.
                React.createElement('span', { className: 'dsh-tools-modeOptionCheck', dangerouslySetInnerHTML: { __html: MODE_CHECK } }),
              );
            });

            let stateNode = null;
            if (error !== '') {
              stateNode = React.createElement(
                'div',
                { className: 'dsh-tools-modeNote is-error', role: 'alert' },
                React.createElement('span', { style: { flex: '1', minWidth: '0' } }, error),
                onRetry ? React.createElement('button', { type: 'button', className: 'dsh-tools-modeRetry', onClick: onRetry }, t('modeSwitchRetry')) : null,
              );
            } else if (roster === null) {
              stateNode = React.createElement('div', { className: 'dsh-tools-modeState' }, t('modeSwitchLoading'));
            } else if (!roster.ok) {
              stateNode = React.createElement(
                'div',
                { className: 'dsh-tools-modeState' },
                React.createElement('span', null, t('modeSwitchListError')),
                onRetry ? React.createElement('button', { type: 'button', className: 'dsh-tools-modeRetry', onClick: onRetry }, t('modeSwitchRetry')) : null,
              );
            } else if (presets.length === 0) {
              stateNode = React.createElement('div', { className: 'dsh-tools-modeState' }, t('modeSwitchEmpty'));
            }

            const note = running
              ? React.createElement('div', { className: 'dsh-tools-modeNote is-warn' }, t('modeSwitchRunning'))
              : React.createElement('div', { className: 'dsh-tools-modeNote' }, t('modeSwitchHint'));
            const menu = React.createElement(
              'div',
              {
                className: 'dsh-tools-modeMenu',
                role: 'listbox',
                'aria-label': t('modeSwitchTitle'),
                style: { left: `${pos.left}px`, top: `${pos.top}px`, width: `${width}px` },
              },
              stateNode,
              rows.length > 0 ? React.createElement('div', { role: 'presentation' }, rows) : null,
              error === '' && roster?.ok && presets.length > 0 ? note : null,
            );
            try {
              if (scCreatePortal !== null && typeof document !== 'undefined' && document.body !== null) {
                return scCreatePortal(menu, document.body);
              }
            } catch { /* fall through: render in place */ }
            return menu;
          };

          const ModeChip = ({ sessionId, useSession, useSessions }) => {
            const anchorRef = React.useRef(null);
            const [open, setOpen] = React.useState(false);
            const [roster, setRoster] = React.useState(null); // null = not loaded yet
            const [error, setError] = React.useState('');
            const [busy, setBusy] = React.useState(false);
            const [notice, setNotice] = React.useState(null); // { kind, text }
            const liveRef = React.useRef(sessionId);
            liveRef.current = sessionId;

            // Only where the built-in picker is locked: a started Session
            // (agentPresetSelectable === false) that is not blank. The string
            // is the projected preset (fallback label for the current mode).
            const projected = typeof useSessions === 'function'
              ? useSessions((state) => {
                const values = state?.byId?.[sessionId]?.projectionValues;
                if (values?.sessionListMetadata?.blank === true) return null;
                if (values?.agentPresetSelectable === true) return null;
                return typeof values?.agentPreset === 'string' ? values.agentPreset : '';
              })
              : null;
            const running = typeof useSession === 'function'
              ? useSession((session) => session?.running === true)
              : false;
            const menuRect = useAnchoredRect(anchorRef, open);
            const noticeRect = useAnchoredRect(anchorRef, notice !== null);

            const load = async () => {
              const id = liveRef.current;
              if (typeof id !== 'string' || id === '') return;
              const next = await fetchRoster(id);
              if (liveRef.current !== id) return; // the Session changed meanwhile
              setRoster(next);
            };

            // Load once per Session so the chip can decide whether it has
            // anything to offer; the menu refreshes on open and after a switch.
            React.useEffect(() => { load(); }, [sessionId]);
            React.useEffect(() => { if (roster !== null) load(); }, [projected]);
            React.useEffect(() => () => setOpen(false), [sessionId]);
            React.useEffect(() => {
              if (notice === null) return undefined;
              const timer = window.setTimeout(() => setNotice(null), 2600);
              return () => window.clearTimeout(timer);
            }, [notice]);

            if (featureFlags.modeSwitch !== true) return null;
            if (typeof sessionId !== 'string' || sessionId === '' || projected === null) return null;
            if (roster !== null && !roster.ok && roster.code === 'session-not-live') return null;
            if (roster?.ok) {
              const others = roster.presets.filter((preset) => preset.id !== roster.current);
              if (others.length === 0) return null;
            }

            const currentRow = roster?.ok ? roster.presets.find((preset) => preset.id === roster.current) : undefined;
            const currentName = currentRow !== undefined ? presetDisplayText(currentRow).name : presetNameOf(projected || '');
            const title = `${t('modeSwitchTitle')} · ${t('modeSwitchCurrent')}：${currentName}`;

            const toggle = () => {
              if (busy) return;
              setOpen((value) => {
                const next = !value;
                if (next) {
                  setError('');
                  load();
                }
                return next;
              });
            };

            const pick = async (preset) => {
              if (busy) return;
              setBusy(true);
              setError('');
              const id = liveRef.current;
              const name = presetDisplayText(preset).name;
              try {
                const result = await modeCall('mode.switch', { sessionId: id, agentPreset: preset.id });
                if (liveRef.current !== id) return;
                if (result?.ok === true) {
                  const value = result.value ?? {};
                  setOpen(false);
                  setRoster((prev) => (prev?.ok ? { ...prev, current: value.to ?? prev.current } : prev));
                  setNotice({
                    kind: 'ok',
                    text: value.changed === false ? fmt('modeSwitchSame', name) : fmt('modeSwitchDone', name),
                  });
                  load();
                } else {
                  const code = typeof result?.error?.code === 'string' ? result.error.code : 'error';
                  const message = typeof result?.error?.message === 'string' ? result.error.message : '';
                  if (code === 'turn-running') {
                    setRoster((prev) => (prev?.ok ? { ...prev, running: true } : prev));
                  }
                  setError(message !== '' ? message : `${t('modeSwitchError')}（${code}）`);
                }
              } catch (caught) {
                setError(`${t('modeSwitchError')}：${String(caught?.message ?? caught)}`);
              } finally {
                setBusy(false);
              }
            };

            const chip = React.createElement(
              'button',
              {
                type: 'button',
                ref: anchorRef,
                className: `dsh-tools-modeChip${busy ? ' is-busy' : ''}`,
                title,
                'aria-label': title,
                'aria-haspopup': 'listbox',
                'aria-expanded': open ? 'true' : 'false',
                disabled: busy,
                onClick: toggle,
              },
              React.createElement('span', { className: 'dsh-tools-modeChipIcon', dangerouslySetInnerHTML: { __html: MODE_GLYPH } }),
              React.createElement('span', null, t('modeSwitchTitle')),
              React.createElement('span', { className: 'dsh-tools-modeChipChevron', dangerouslySetInnerHTML: { __html: MODE_CHEVRON } }),
            );

            let noticeNode = null;
            if (notice !== null && noticeRect !== null) {
              const pos = place(noticeRect, 260, 4);
              const pill = React.createElement(
                'div',
                {
                  className: `dsh-tools-modeNotice is-${notice.kind}`,
                  role: 'status',
                  style: { left: `${pos.left}px`, top: `${Math.round(noticeRect.bottom) + 4}px` },
                },
                notice.text,
              );
              try {
                if (scCreatePortal !== null && typeof document !== 'undefined' && document.body !== null) {
                  noticeNode = scCreatePortal(pill, document.body);
                } else {
                  noticeNode = pill;
                }
              } catch {
                noticeNode = pill;
              }
            }

            return React.createElement(
              React.Fragment,
              null,
              chip,
              open ? React.createElement(ModeMenu, {
                rect: menuRect, roster, busy, error,
                onPick: pick,
                onRetry: () => { setError(''); load(); },
                onClose: () => setOpen(false),
              }) : null,
              noticeNode,
            );
          };

          const effectBody = () => ctx.slots.inject('conversation.session.header.actions', () => {
            const unregister = ctx.slots.register(
              { name: 'conversation.session.header.actions', id: 'dsh-tools-mode-switch', order: -9, label: () => t('modeSwitchTitle') },
              (props) => React.createElement(ModeChip, props),
            );
            beacon('mode-reg-ok');
            return () => {
              try { unregister(); } catch { /* already gone */ }
            };
          });
          if (typeof ctx.effect === 'function') {
            return ctx.effect(effectBody, 'dsh-tools: mode switch');
          }
          return effectBody();
        };

        // ---- state ----
        // ---- state ----
        let menuHost = null;        // the [data-windows-menu] element we mounted into
        let styleEl = null;
        let moreButton = null;
        let menuEl = null;          // open dropdown element, inside the shadow
        let phase = 'idle';         // idle | busy | done | error
        let errorMessage = '';
        let menuMode = 'restart';   // which action busy/done/error reflect

        const closeMenu = () => {
          if (menuEl !== null) {
            menuEl.remove();
            menuEl = null;
          }
          phase = 'idle';
          errorMessage = '';
          if (moreButton !== null) moreButton.setAttribute('aria-expanded', 'false');
        };

        const clearMenu = () => { if (menuEl !== null) menuEl.textContent = ''; };

        const el = (tag, className, text) => {
          const node = document.createElement(tag);
          if (className) node.className = className;
          if (text !== undefined) node.textContent = text;
          return node;
        };

        const doRestart = async () => {
          menuMode = 'restart';
          phase = 'busy';
          renderMenu();
          try {
            const result = await call('restart', {});
            if (result?.ok === true) phase = 'done';
            else {
              phase = 'error';
              const err = result?.error;
              errorMessage = typeof err?.message === 'string' && err.message !== ''
                ? (typeof err?.code === 'string' && err.code !== '' ? `[${err.code}] ${err.message}` : err.message)
                : t('errorGeneric');
            }
          } catch (error) {
            phase = 'error';
            errorMessage = error?.message ?? String(error);
          }
          renderMenu();
        };

        // Reload BOTH halves of this plugin with one click. The Host re-runs
        // its hmr reconcile (plugin backend code) and then republishes this
        // browser bundle, so every open window remounts client.js with fresh
        // state — no F5 needed (the desktop shell offers none). Only when the
        // Host cannot hot-swap the bundle, or the swap never arrives, does the
        // page reload itself so the user is never left on stale code.
        let reloadNote = '';
        const reloadPageSoon = (delayMs, note) => {
          reloadNote = note;
          phase = 'done';
          renderMenu();
          setTimeout(() => { location.reload(); }, delayMs);
        };
        const doReload = async () => {
          menuMode = 'reload';
          reloadNote = '';
          phase = 'busy';
          renderMenu();
          try {
            const result = await call('dev.reload', {});
            if (result?.ok !== true) {
              const err = result?.error;
              throw new Error(typeof err?.message === 'string' && err.message !== ''
                ? (typeof err?.code === 'string' && err.code !== '' ? `[${err.code}] ${err.message}` : err.message)
                : t('errorGeneric'));
            }
            if (String(result?.value?.client ?? 'unavailable') !== 'scheduled') {
              reloadPageSoon(1500, t('reloadNoHot'));
              return;
            }
            phase = 'done';
            renderMenu();
            // The swap tears this plugin down within a second. Still running
            // after 4 s means the frame never arrived or the new bundle failed
            // to import: say so, then refresh the page instead.
            setTimeout(() => { reloadNote = t('reloadFallback'); renderMenu(); }, 4000);
            setTimeout(() => { location.reload(); }, 6000);
          } catch (error) {
            phase = 'error';
            errorMessage = error?.message ?? String(error);
          }
          renderMenu();
        };

        const renderMenu = () => {
          if (menuEl === null) return;
          clearMenu();
          if (phase === 'idle') {
            // One-click restart: the ⚠ warning in the hint replaces the old
            // confirmation dialog (user request 2026-11-19).
            const item = el('button', 'dsh-tools-item');
            item.type = 'button';
            item.setAttribute('role', 'menuitem');
            item.addEventListener('click', () => { void doReload(); });
            const glyph = el('span', 'dsh-tools-itemGlyph');
            glyph.innerHTML = SC_REFRESH_GLYPH;
            const main = el('span', 'dsh-tools-itemMain');
            main.append(el('span', 'dsh-tools-itemTitle', t('reload')));
            main.append(el('span', 'dsh-tools-itemHint dsh-tools-hintInfo', t('reloadHint')));
            item.append(glyph, main);
            menuEl.append(item);
            menuEl.append(el('div', 'dsh-tools-sep'));
            // One-click restart: the ⚠ warning in the hint replaces the old
            // confirmation dialog (user request 2026-11-19).
            const restartItem = el('button', 'dsh-tools-item');
            restartItem.type = 'button';
            restartItem.setAttribute('role', 'menuitem');
            restartItem.addEventListener('click', () => { void doRestart(); });
            const restartGlyph = el('span', 'dsh-tools-itemGlyph');
            restartGlyph.innerHTML = RESTART_GLYPH;
            const restartMain = el('span', 'dsh-tools-itemMain');
            restartMain.append(el('span', 'dsh-tools-itemTitle', t('restart')));
            restartMain.append(el('span', 'dsh-tools-itemHint', t('restartHint')));
            restartItem.append(restartGlyph, restartMain);
            menuEl.append(restartItem);
          } else if (phase === 'busy' || phase === 'done') {
            const reloadFlow = menuMode === 'reload';
            const status = el('div', 'dsh-tools-status');
            const title = el('div', 'dsh-tools-statusTitle');
            const glyph = el('span', 'dsh-tools-itemGlyph dsh-tools-spin');
            glyph.innerHTML = reloadFlow ? SC_REFRESH_GLYPH : RESTART_GLYPH;
            const busyText = reloadFlow ? t('reloadBusy') : t('scheduling');
            const doneText = reloadFlow ? t('reloadDone') : t('restarting');
            glyph.classList.toggle('dsh-tools-spin', !(reloadFlow && phase === 'done'));
            title.append(glyph, el('span', null, phase === 'busy' ? busyText : doneText));
            status.append(title);
            if (reloadFlow && phase === 'done') {
              status.append(el('div', 'dsh-tools-itemHint dsh-tools-hintInfo', reloadNote === '' ? t('reloadDoneHint') : reloadNote));
            }
            menuEl.append(status);
          } else if (phase === 'error') {
            const status = el('div', 'dsh-tools-status');
            status.append(el('div', 'dsh-tools-strong', menuMode === 'reload' ? t('actionFailed') : t('errorTitle')));
            status.append(el('div', 'dsh-tools-errorText', errorMessage || t('errorGeneric')));
            const actions = el('div', 'dsh-tools-actions');
            const close = el('button', 'dsh-tools-btn', t('close'));
            close.type = 'button';
            close.addEventListener('click', closeMenu);
            actions.append(close);
            status.append(actions);
            menuEl.append(status);
          }
        };

        const openMenu = () => {
          if (moreButton === null || menuHost === null) return;
          if (menuEl !== null) { closeMenu(); return; }
          const shadow = menuHost.shadowRoot;
          if (shadow === null) return;
          menuEl = el('div', 'dsh-tools-menu');
          menuEl.setAttribute('role', 'menu');
          const hostRect = menuHost.getBoundingClientRect();
          const buttonRect = moreButton.getBoundingClientRect();
          menuEl.style.left = `${Math.max(0, buttonRect.left - hostRect.left)}px`;
          shadow.append(menuEl);
          phase = 'idle';
          errorMessage = '';
          renderMenu();
          moreButton.setAttribute('aria-expanded', 'true');
        };

        // ---- outside/Escape close (capture-phase, on the window) ----
        const onPointerDown = (event) => {
          if (menuEl === null) return;
          const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
          if (path.includes(menuEl) || (moreButton !== null && path.includes(moreButton))) return;
          closeMenu();
        };
        const onKeyDown = (event) => {
          if (event.key === 'Escape' && menuEl !== null) closeMenu();
        };
        const onBlur = () => { if (menuEl !== null) closeMenu(); };
        window.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('keydown', onKeyDown, true);
        window.addEventListener('blur', onBlur);
        keep(() => {
          window.removeEventListener('pointerdown', onPointerDown, true);
          window.removeEventListener('keydown', onKeyDown, true);
          window.removeEventListener('blur', onBlur);
        });

        // ---- language follows <html lang> (same source as the caption labels) ----
        const updateButtonLabel = () => {
          if (moreButton !== null) moreButton.textContent = t('more');
          if (menuEl !== null) renderMenu();
        };
        const langObserver = new MutationObserver(() => {
          const next = detectLang();
          if (next !== lang) {
            lang = next;
            updateButtonLabel();
          }
        });
        langObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
        keep(() => langObserver.disconnect());

        // ---- mount into the caption menubar whenever it (re)appears ----
        const unmountButton = () => {
          closeMenu();
          if (styleEl !== null) { styleEl.remove(); styleEl = null; }
          if (moreButton !== null) { moreButton.remove(); moreButton = null; }
          menuHost = null;
        };

        const mountInto = (host) => {
          const shadow = host.shadowRoot;
          if (shadow === null) return;
          const bar = shadow.querySelector('[role="menubar"]');
          if (bar === null || bar.querySelector('[data-dsh-tools-more]') !== null) return;
          styleEl = document.createElement('style');
          styleEl.dataset.dshTools = '';
          styleEl.textContent = MENU_CSS;
          shadow.append(styleEl);

          moreButton = document.createElement('button');
          moreButton.type = 'button';
          moreButton.dataset.dshToolsMore = '';
          moreButton.setAttribute('role', 'menuitem');
          moreButton.setAttribute('aria-haspopup', 'menu');
          moreButton.setAttribute('aria-expanded', 'false');
          moreButton.tabIndex = -1;
          moreButton.addEventListener('pointerdown', (event) => event.preventDefault());
          moreButton.addEventListener('mousedown', (event) => event.preventDefault());
          moreButton.addEventListener('click', openMenu);
          moreButton.addEventListener('keydown', (event) => {
            if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              openMenu();
            }
          });
          updateButtonLabel();
          bar.append(moreButton);
          menuHost = host;
        };

        const ensureMounted = () => {
          if (!featureFlags.moreMenu) { unmountButton(); return; }
          const host = document.querySelector('[data-windows-menu]');
          if (host === menuHost) return;
          unmountButton();
          if (host !== null) mountInto(host);
        };

        // Flag changes coming back from the settings panel re-evaluate what
        // renders. Slot items and the history handler read featureFlags live;
        // the caption menu owns real DOM that must be (un)mounted here, and
        // the SC tab type is (un)registered on the sidebarRightTabs registry.
        runtime.applyFlags = () => {
          ensureMounted();
          if (scFlagsHook !== null) { try { scFlagsHook(); } catch { /* registry gone */ } }
          if (stFlagsHook !== null) { try { stFlagsHook(); } catch { /* registry gone */ } }
        };

        if (document.body !== null) {
          const bodyObserver = new MutationObserver(ensureMounted);
          bodyObserver.observe(document.body, { childList: true, subtree: true });
          keep(() => bodyObserver.disconnect());
        }
        ensureMounted();

        // Feature flags + model override from the Host settings; the defaults
        // above render until this resolves, then adjust quietly.
        (async () => {
          try {
            const result = await call('settings.get', {});
            if (result?.ok === true && result.value?.settings) {
              const settings = result.value.settings;
              if (settings.features) Object.assign(featureFlags, settings.features);
              if (settings.model) Object.assign(modelOverride, settings.model);
              if (Array.isArray(settings.phrases)) phraseStore.set(settings.phrases);
              runtime.applyFlags?.();
              beacon('client-flags', { usage: featureFlags.usage === true });
            }
          } catch { /* defaults stay in effect */ }
        })();

        // Composer assist buttons (degrade silently without React/slots).
        try {
          keep(registerComposerButtons());
        } catch (error) {
          console.warn('[dsh-tools] composer buttons unavailable:', error);
        }

        // Quick phrases floating above the composer.
        try {
          keep(registerPhrasesBar());
        } catch (error) {
          console.warn('[dsh-tools] phrases bar unavailable:', error);
        }

        // Auto suggested reply (grey ghost text, Tab accepts) in the composer.
        try {
          keep(registerAutoSuggest());
        } catch (error) {
          beacon('autoSuggest-reg-fail', { message: String(error?.message ?? error) });
          console.warn('[dsh-tools] auto suggested reply unavailable:', error);
        }

        // Settings section in the app settings page.
        try {
          keep(registerSettingsPanel());
        } catch (error) {
          console.warn('[dsh-tools] settings panel unavailable:', error);
        }

        // Source control: Start-guide entry + right-sidebar tab.
        try {
          keep(registerScUi());
        } catch (error) {
          console.warn('[dsh-tools] source control unavailable:', error);
        }

        // Shared terminals: right-sidebar tab + pop-out kiosk console.
        try {
          keep(registerStUi());
        } catch (error) {
          console.warn('[dsh-tools] shared terminals unavailable:', error);
        }

        // Right sidebar expanded by default on a new Session.
        try {
          keep(registerSidebarAutoOpen());
        } catch (error) {
          console.warn('[dsh-tools] sidebar auto-open unavailable:', error);
        }

        // Today's token usage chip in the sidebar footer.
        try {
          keep(registerUsageWidget());
        } catch (error) {
          beacon('usage-reg-throw', { message: String(error?.message ?? error) });
          console.warn('[dsh-tools] usage widget unavailable:', error);
        }

        // Terminal-style ↑/↓ input history (plain DOM, always on).
        try {
          keep(registerHistoryNavigation());
        } catch (error) {
          console.warn('[dsh-tools] input history unavailable:', error);
        }

        // v0.13.0: mode switch chip in the Session header (started Sessions).
        try {
          keep(registerModeSwitch());
        } catch (error) {
          beacon('mode-reg-throw', { message: String(error?.message ?? error) });
          console.warn('[dsh-tools] mode switch unavailable:', error);
        }

        return () => {
          beacon('client-cleanup', { disposers: disposers.length });
          runtime.applyFlags = null;
          unmountButton();
          for (const dispose of disposers.splice(0)) {
            try { dispose(); } catch { /* already gone */ }
          }
        };
      },
    };
  },
});
