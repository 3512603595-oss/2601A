# PaperMaker 面试题四个任务修复设计

日期：2026-12-22
基线 commit：`7e49a93 chore: 初始基线提交`

## 1. 背景与意图

本项目是从「AI 批改系统」提取出来的答题卡制作模块（PaperMaker），作为全栈面试题使用。仓库预置了 3 份高三答题卡数据（张老师 2 份私密卷、李老师 1 份公开英语模板，满分均为 150 分）和多教师测试身份切换栏（`X-User-Id` 请求头）。需要按 README 完成 4 个任务：

1. 打通工程启动、数据加载与分值统计；
2. 修复含作文试卷（一栏日语卷）的自动分页与页底留白异常；
3. 把内存 `Map` 改造为本地文件持久化，并在保存接口实现乐观锁（409）；
4. 实现多教师权限隔离（mine / scope / 403）与服务端输入防御校验（400）。

交付要求（用户确认）：先建基线 commit（已完成），按 4 个任务拆分为独立 commit，完成后 `pnpm type-check` 通过。

## 2. 目标 / 非目标 / 反目标

### 目标

- 任务 1：访问列表页不再崩溃；打开任意预置答题卡能看到完整题目；三份卷「分数汇总」总分均为 150，且小数累加无浮点误差。
- 任务 2：一栏日语卷自动分页收敛为紧凑页数（2 页），作文最后一行贴近页脚安全区；点击「保存」通过 `validateLayout`；数学、英语卷无回归。
- 任务 3：新建、编辑、删除、公开状态、复用、导入的结果在 `pnpm dev` 重启后仍保留；`PUT` 在 `baseVersion` 与服务端 `version` 不一致时返回 409 且不写入任何数据；并发保存不会静默覆盖；写入过程崩溃/失败不留下半截文件。
- 任务 4：列表/详情的 `mine` 按当前请求身份动态计算；`scope=mine|public` 过滤正确；对他人答题卡的越权操作返回 403；新建/复用/导入的归属绑定为当前教师；非法 JSON、非法题号范围、全卷重复题号返回 400 及明确错误信息，不再 500。

### 非目标

- 不改动任何界面样式、交互布局与 Ant Design 组件结构。
- 不引入任何新依赖（无 SQLite / lowdb / zod 等），只用 Node 内置 `fs` 与现有依赖。
- 不实现真实登录鉴权，仅解析已有的 `X-User-Id` + `findMockTeacher`。
- 不新增 `/generate`、`/generation` 等 README 未涉及的接口。
- 不重写编辑器的富文本、拖拽、导出逻辑。

### 反目标（即使技术上可行也不做）

- 不能通过减少 / 截断作文行数、硬编码日语卷特判、压缩标准字格高度、调大 `PAPER_INNER` 或放宽 `validateLayout` 来「修好」分页。
- 不能信任请求体里的 `creatorId` / `creator` 作为归属依据，也不能让 `PUT` 请求体改写归属或公开状态。
- 不能只在内存里比对版本号而不落盘，或先返回成功再异步写文件。
- 不能通过吞掉异常把 400/409/403 伪装成 200。

## 3. 约束

- 运行环境：Next.js 15 App Router、React 18、TypeScript strict、Ant Design 5、Tailwind v4、pnpm；Node ≥ 18.18。
- 接口响应统一 `{ code, message, data }`；错误响应的 HTTP 状态码必须与 `code` 一致（400 / 403 / 404 / 409 / 500），这样前端 `utils/request.ts` 的拦截器与 `errorStatus(error)` 才能识别（409 依赖 `error.response.status`）。
- 前端协议不改：`src/services/answerSheet.ts` 的 multipart 保存格式（`baseVersion`、`content`、`layout`、`pages`）保持不变。
- 数据文件为 `data/answer_sheet_export.jsonl`，每行一条 `RawSheetRecord`（`sheetId`、`version`、`deleted`、`contentJson`、`layoutJson?`、`genResultJson?`、`updateTime?`）。
- Git 提交约定：基线 commit 已建；设计文档单独提交；实现按任务 1→4 拆成 4 个 commit，每个 commit 只包含该任务的改动且 `pnpm type-check` 可通过；手工验证会改写 `data/answer_sheet_export.jsonl`，提交前须 `git checkout <基线> -- data/answer_sheet_export.jsonl` 恢复种子数据。
- 每个任务 commit 内不得依赖后续任务才引入的符号（例如任务 1 的 `toSummaryVO` 仍保持单参数 `mine: true`，任务 4 再改签名）。

## 4. 实现方案与取舍

### 任务 1：无分支，只有唯一合理路径

- 启动崩溃：模块顶层访问 `window` → 改为函数并在客户端 effect 中读取。
- 编辑空白：后端 VO 字段名 `contentJson` 改为前端约定的 `content`。
- 总分偏差：`parseInt` 截断小数 → 数值解析 + 百分位整数运算。

### 任务 2：两种方案，用户选择 A

- **A（选定）**：修 `contentBoxOf()` 的盒模型测量（只扣一次 padding）+ 改造重排 `reserve` 收敛逻辑（可增可减、带震荡保护）。
- B：只修 `contentBoxOf()`，保留 `reserve` 只增不减的棘轮逻辑。可以消除日语卷症状，但重排仍可能因一次瞬时溢出永久浪费一截容量，属于隐患未除。放弃。

### 任务 3：两种持久化方案，用户选择 A

- **A（选定）**：直接把 `data/answer_sheet_export.jsonl` 作为唯一数据文件，每次变更整表重写（临时文件 + fsync + rename 原子替换），JSONL 格式不变。重启后自然恢复；测试重置该文件即重置数据。
- B：种子文件不动，另建 `data/answer_sheets_store.json` 覆盖层合并。种子更干净，但存在两份数据、重置语义绕，且重置种子文件无法清掉持久化状态。放弃。
- 其它备选（SQLite / 第三方存储）需要新依赖，放弃。

### 任务 4：无大分支，细节决策如下

- 他人未公开答题卡的 `GET` 详情：README 允许 403 或 404，选择 **403**（与 PUT/DELETE/PATCH 的越权语义一致）。
- `baseVersion` 缺失 / 非整数 / 负数：**400**（非法请求）；`baseVersion` 合法但与服务端版本不一致：**409**。
- 不存在的资源：`GET` / `PUT` / `DELETE` / `PATCH /public` / `clone` 统一 **404**（已软删除的也视为不存在）。
- 校验放在新模块 `src/lib/sheetValidation.ts`，通过返回 `null`、失败返回中文错误信息，由路由转成 400。

## 5. 详细设计

### 5.1 任务 1：启动、数据加载与分值统计

#### 1) 启动崩溃

- 文件：`src/components/PaperMaker/storage.ts`、`src/components/PaperMaker/PaperMakerList.tsx`
- 删除顶层导出 `INITIAL_LEGACY_COUNT`（模块加载时立即执行 `window.localStorage.getItem`，服务端预渲染时 `window` 未定义导致 `ReferenceError`）。
- 新增 `export function countLegacySheets(): number { return readLegacySheets().length; }`（`readLegacySheets` 已有 `typeof window === "undefined"` 守卫和 `try/catch`，直接复用）。
- `PaperMakerList`：`const [legacyCount, setLegacyCount] = useState(0);`，挂载后在 `useEffect` 里 `setLegacyCount(countLegacySheets())`（服务端与客户端首次渲染一致，无 hydration 差异）。删除 `INITIAL_LEGACY_COUNT` 导入。

#### 2) 编辑空白

- 文件：`src/lib/sheetStore.ts`
- `toDetailVO(record)` 改为返回真正的 `AnswerSheetDetailVO`：
  ```ts
  {
    ...toSummaryVO(record),
    content: record.contentJson,
    layout: record.layoutJson ?? null,
    pages: [],
    genWarnings: [],
    bindings: [],
  }
  ```
- 去掉 `contentJson` 字段和 `as unknown as AnswerSheetDetailVO` 强转。前端 `normalizeContent()`（`storage.ts`）读 `detail.content`，即可恢复完整题目。

#### 3) 总分偏差

- 文件：`src/components/PaperMaker/utils.ts`
- 引入整数百分位单位（`SCORE_SCALE = 100`）：
  ```ts
  function toScoreUnits(value: unknown): number {
    const n = Number(value);
    return Number.isFinite(n) ? Math.round(n * SCORE_SCALE) : 0;
  }
  function sectionScoreUnits(section: SheetSection): number {
    if (section.essay) return toScoreUnits(section.essay.score);
    const rawUnits = (section.stages ?? []).reduce((sum, stage) => {
      const count = expandStageIds(stage.tmStart, stage.tmEnd).length;
      return sum + count * toScoreUnits(stage.score);
    }, 0);
    if (section.type !== "optional") return rawUnits;
    const ids = sectionQuestionIds(section);
    if (!ids.length) return 0;
    const first = section.stages?.find(isOptionalStage);
    const pick = Math.max(1, Math.min(ids.length, parseSelectRule(first?.selectRule).pick || 1));
    return Math.round((rawUnits * pick) / ids.length);
  }
  export function sectionScore(section: SheetSection): number {
    return sectionScoreUnits(section) / SCORE_SCALE;
  }
  export function sheetTotalScore(sheet: AnswerSheet): number {
    return sheet.sections.reduce((sum, section) => sum + sectionScoreUnits(section), 0) / SCORE_SCALE;
  }
  ```
- 关键点：不再用 `parseInt(String(stage.score), 10)`；累加与选做题折算都在整数单位内完成，只在最后除回 100，避免 `0.1 + 0.2` 类误差。
- `ScoreSummaryModal.tsx` 的 `sum` 改为 `list.reduce((s, r) => s + Math.round(pick(r) * 100), 0) / 100`（客观题合计、主观题合计）。
- `SheetCanvas.tsx` 末尾 `sheetMeta.totalScore` 改用 `sheetTotalScore(sheet)`（与主口径一致）。
- 验收数值：日语：听力 30 + 阅读 50 + 语言应用 15 + 填空 15 + 作文 10 + 30 = **150**；英语：客观 30 + 50 + 15 + 填空 15 + 作文 15 + 25 = **150**；数学 = **150**。

### 5.2 任务 2：分页与页底留白

文件：`src/components/PaperMaker/Editor/SheetCanvas.tsx`

#### 1) 修正 `contentBoxOf(paper)`

- 现状：`paper.querySelector(".pm-paper-body")` 的矩形本身就是 `.pm-paper` 的内容盒（`.pm-paper` 是 `box-sizing: border-box`，高 1188、padding `28px 50px 100px`；`.pm-paper-body { height: 100% }`，高 1060，从 y=28 到 y=1088）。函数却又在 body 矩形上 `+ paddingLeft / - paddingRight / - paddingBottom`，把可用底边算成 988，比真实底边高 100px，左右也各偏 50px。
- 改为：
  ```ts
  function contentBoxOf(paper: HTMLElement) {
    const body = paper.querySelector<HTMLElement>(".pm-paper-body");
    if (body) {
      const rect = body.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    }
    // 兜底：从纸面 border-box 扣一次 padding
    const style = window.getComputedStyle(paper);
    const rect = paper.getBoundingClientRect();
    return {
      left: rect.left + (parseFloat(style.paddingLeft) || 0),
      right: rect.right - (parseFloat(style.paddingRight) || 0),
      top: rect.top + (parseFloat(style.paddingTop) || 0),
      bottom: rect.bottom - (parseFloat(style.paddingBottom) || 0),
    };
  }
  ```
- 该函数同时被重排测量（`useIsoLayoutEffect`）、`heightToPaperBottom`（一键到底）、`remainOfPage` / `measureCrossHint`（拖拽提示）使用，改一处全部纠正。

#### 2) 重排 `reserve` 改为双向收敛

- 现状（约 1577–1584 行）：`over > 1 ? Math.round(base + over) : i === 0 ? 0 : base`——后续页的 `base` 只增不减；第 0 页溢出时才归零。叠加 100px 假溢出后 `reserve` 永久卡住约 100px。
- 新逻辑（在 `useIsoLayoutEffect` 内）：
  - 新增 `const seenReserveRef = useRef<Set<string>>(new Set([""]))`；`sheet` 引用变化时重置 `passRef = 0` 与 `seenReserveRef = new Set([""])`。
  - 页眉高度变化时：`passRef += 1`、重置 `seenReserveRef`、`setLayout({ header, reserve: [] })`（与原逻辑一致）。
  - 逐页计算：
    ```ts
    const over = last.getBoundingClientRect().bottom - contentBoxOf(paper).bottom;
    if (over > 1 || (over < -1 && base > 0)) return Math.max(0, Math.round(base + over));
    return base;
    ```
    （无 `last` 的页直接返回 0。）
  - 用 `reserve.join(",")` 作为签名与当前 `layout.reserve.join(",")` 比较：相同则不动；若新签名已在 `seenReserveRef` 中（说明会来回震荡）则停止不动，保留当前布局；否则把当前与新签名都加入 `seen`，`passRef += 1`，`setLayout({ header, reserve })`。
  - `MAX_REFLOW_PASS = 6` 兜底保持不变。
- 效果：估算偏小（溢出）时缩小容量，估算偏大（有富余）时把容量还回去，收敛到实测误差；离散跳变导致震荡时停在当前已渲染的状态。

#### 3) 其它

- 不改 `PAPER_INNER`、`CN_ROW_H`、`EN_LINE_H`、`SECTION_FRAME` 等常量，不改 `essayRowCount` / `ChineseEssayBody` / `EnglishEssayBody` 的行数与字格尺寸，不做任何试卷特判。
- 预期：日语卷 2 页；第 2 页第二节最后一行底部距内容区底边约 18px（距页脚安全区约 30px）；保存时 `validateLayout` 通过。

### 5.3 任务 3：文件持久化与乐观锁

文件：`src/lib/sheetStore.ts`、`src/app/api/v1/answer-sheets/**`

#### 1) 持久化（方案 A）

- `DATA_FILE` 仍为 `path.join(process.cwd(), "data", "answer_sheet_export.jsonl")`。
- 新增：
  ```ts
  function persistStore(): void {
    const content = Array.from(getStore().values())
      .map((record) => JSON.stringify(record))
      .join("\n") + "\n";
    const tmp = `${DATA_FILE}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    let fd: number | null = null;
    try {
      fd = fs.openSync(tmp, "w");
      fs.writeFileSync(fd, content, "utf-8");
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = null;
      fs.renameSync(tmp, DATA_FILE);
    } catch (error) {
      if (fd !== null) { try { fs.closeSync(fd); } catch { /* ignore */ } }
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
      throw error;
    }
  }

  /** 所有写操作统一入口：变更 → 原子写盘；写盘失败回滚内存，保持内存与磁盘一致 */
  export function mutateStore(mutator: (store: Map<string, RawSheetRecord>) => void): void {
    const store = getStore();
    const backup = new Map(store);
    mutator(store);
    try {
      persistStore();
    } catch (error) {
      store.clear();
      backup.forEach((value, key) => store.set(key, value));
      throw error;
    }
  }
  ```
- 不变量：**已在 Map 中的 record 对象不可原地修改**，必须构造新对象再 `store.set(id, nextRecord)`（备份是浅拷贝，靠不可变更新保证回滚有效）。
- `createNewRecord(title, content)` 改为构造记录后调用 `mutateStore((store) => store.set(sheetId, record))` 再返回；新增 `createNewRecords(items)` 一次写入多条（供 `/import` 使用），只落盘一次。
- 各写接口用新对象更新：
  - `PUT`：`store.set(id, { ...record, version: record.version + 1, contentJson, layoutJson, updateTime: nowTimeStr() })`
  - `DELETE`：`store.set(id, { ...record, deleted: 1 })`
  - `PATCH /public`：`store.set(id, { ...record, contentJson: { ...record.contentJson, isPublic }, updateTime: nowTimeStr() })`
- 路由捕获 `mutateStore` 抛出的异常 → 返回 HTTP 500 `{ code: 500, message: "保存失败，请稍后重试", data: null }`（此时内存已回滚）。
- 写操作在 `await request.formData()/json()` 之后全部为同步代码（校验、改 Map、写盘），Node 单进程内不会与其他请求穿插，天然串行；不需要额外锁。
- 重启恢复：新进程首次 `getStore()` 重新解析该 JSONL（坏行忽略逻辑保留），新建 / 编辑 / 删除 / 公开状态全部恢复。

#### 2) 乐观锁（`PUT /api/v1/answer-sheets/[id]`）

- 现状：`const baseVersion = Number(formData.get("baseVersion") ?? record.version)`，缺省用服务端版本；从不比较；`record.version = baseVersion + 1` 直接覆盖。
- 新顺序（`await request.formData()` 之后的同步段内）：
  1. 记录不存在或 `deleted === 1` → 404；
  2. 归属校验（任务 4 加入）→ 403；
  3. `baseVersionRaw = formData.get("baseVersion")`：不是字符串、为空、`Number` 后不是非负整数 → 400 `baseVersion 缺失或不合法`；
  4. `baseVersion !== record.version` → **HTTP 409** `{ code: 409, message: "答题卡已在别处修改，请重新加载后再试", data: null }`，不改任何数据；
  5. 解析 `content` / `layout`（任务 4 加 try/catch，返回 400）；
  6. 校验题号（任务 4 加入）→ 400；
  7. 新记录 `version = record.version + 1`（即 `baseVersion + 1`），`contentJson`、`layoutJson`、`updateTime` 更新，`mutateStore` 落盘；返回 `toDetailVO`。
- `create` / `clone` / `import` 新建记录 `version = 0`；`PATCH /public` 不递增版本（沿用现有协议与前端行为）。
- 前端无需改动：`Editor.handleSave` 已有 `errorStatus(error) === 409` 分支（弹「答题卡已在别处修改」→ 重新加载）。

### 5.4 任务 4：权限隔离与输入校验

#### 1) 请求身份

- 新文件 `src/lib/requestUser.ts`：
  ```ts
  import { MOCK_USER_HEADER, findMockTeacher, type MockTeacherAccount } from "@/lib/mockAuth";

  export function getRequestUser(request: Request): MockTeacherAccount {
    return findMockTeacher(request.headers.get(MOCK_USER_HEADER));
  }
  ```
- 缺省或未知 `X-User-Id` 按 `findMockTeacher` 的既有规则回落到张老师（1001），与前端一致。

#### 2) `mine` 与归属

- `src/lib/sheetStore.ts`：
  - `export function ownerIdOf(record: RawSheetRecord): number`：`record.contentJson?.creatorId` 为数字则返回之，否则回落 `1001`（与现有展示字段 `creatorId ?? 1001` 一致）。
  - `toSummaryVO(record, userId: number)` → `mine: ownerIdOf(record) === userId`。
  - `toDetailVO(record, userId: number)` 透传 `mine`。
  - 所有调用点（各路由）都传入 `getRequestUser(request).userId`。

#### 3) 权限矩阵

对**非本人**创建的答题卡：

| 操作 | 公开（isPublic=true） | 未公开 |
|---|---|---|
| `GET /` 列表 | 仅出现在 `scope=public` | 不出现 |
| `GET /[id]` 详情 | 200，`mine: false` | 403 |
| `POST /[id]/clone` | 200，副本归当前教师 | 403 |
| `PUT /[id]` | 403 | 403 |
| `DELETE /[id]` | 403 | 403 |
| `PATCH /[id]/public` | 403 | 403 |

实现要点（均在路由内、`getRequestUser(request)` 之后）：

- `GET /api/v1/answer-sheets`：`scope === "public"` 过滤 `isPublic`；否则（`mine`）过滤 `ownerIdOf(record) === user.userId`；两种 scope 都基于「未删除且 `contentJson` 非空」的列表，再按当前用户映射 `toSummaryVO(record, user.userId)`。
- `GET /[id]`：404 检查 → `!mine && !content.isPublic` → 403 `无权查看该答题卡`；否则 `toDetailVO(record, user.userId)`。
- `PUT /[id]`：404 → `ownerIdOf(record) !== user.userId` → 403 `无权修改他人的答题卡` → 其余流程（见 5.3）。
- `DELETE /[id]`：记录不存在或已删除 → 404；非本人 → 403 `无权删除他人的答题卡`；`mutateStore` 置 `deleted = 1`。
- `PATCH /[id]/public`：404（含已删除 / contentJson 为空）→ 非本人 → 403 `无权修改他人答题卡的公开状态` → 解析 JSON → 更新。
- `POST /[id]/clone`：404 → `!mine && !content.isPublic` → 403 `无权复用未公开的答题卡` → 深拷贝 content（`JSON.parse(JSON.stringify(...))`）；`title = 原标题 + "（副本）"`，`isPublic = false`，`creator = user.nickName`，`creatorId = user.userId`；`createNewRecord` 重新生成 id、version=0；返回 `toDetailVO(cloned, user.userId)`。
- `POST /api/v1/answer-sheets`（新建）：`content` 强制写 `creator = user.nickName`、`creatorId = user.userId`（忽略请求体里的归属字段）；`title` 取 `body.title || content.title || "未命名答题卡"`。
- `POST /api/v1/answer-sheets/import`：每份 sheet 同样强制当前教师归属后创建，只落盘一次。

#### 4) 输入防御校验（400）

- 新增 `src/lib/apiResponse.ts`：`apiError(status: number, message: string)` 返回 `NextResponse.json({ code: status, message, data: null }, { status })`；各路由统一使用。
- JSON 解析一律 try/catch，非法返回 400：
  - `POST /`：`request.json()` 失败 → 400 `请求体不是合法的 JSON`；body 非对象 → 400 `请求体格式不正确`；
  - `PUT /[id]`：`request.formData()` 失败 → 400 `请求体格式不正确`；`content` 缺失/空 → 400 `缺少 content`；`content` 解析失败 → 400 `content 不是合法的 JSON`；`layout` 非空且解析失败 → 400 `layout 不是合法的 JSON`；
  - `PATCH /[id]/public`、`POST /import`：`request.json()` 失败 → 400 `请求体不是合法的 JSON`；body/`sheets` 类型不符 → 400。
- 新增 `src/lib/sheetValidation.ts`，导出 `validateSheetContent(content: unknown): string | null`（返回错误信息或 `null`）：
  - `content` 必须是非数组对象，否则 `content 格式不正确`；
  - `content.sections` 必须是数组，否则 `content.sections 必须是数组`；
  - 遍历每个 section（`title` 取 `section.title` 非空文本，否则用 `第 N 个大题` 作为提示名）：
    - section 必须是对象，否则 `第 N 个大题格式不正确`；
    - 有 `essay`（非空对象）的按作文处理：`essay.tmId` 必须是 ≥ 1 的整数（`typeof number && Number.isInteger`），否则 `大题「X」作文题号不合法`；
    - 否则按 `stages` 处理：`stages` 必须为非空数组，否则对 `cnEssay`/`enEssay` 报 `大题「X」缺少作文配置（essay）`，其余报 `大题「X」缺少题号区段（stages）`；每个 stage 必须是对象，`tmStart`、`tmEnd` 必须是 ≥ 1 的整数且 `tmStart <= tmEnd`，否则 `大题「X」第 j 段题号范围不合法：a~b`；单段区间长度上限 10000（防超长循环），超出报 `大题「X」题号范围过大`；
    - 把该大题的每个题号展开进全局 `Map<number, string>`（题号 → 所属大题名）：重复时同大题内报 `题号 n 在「X」中重复`，跨大题报 `题号 n 重复（「A」与「B」）`。
  - 空 `sections: []` 合法（新建空白答题卡会走到这里）。
  - 题号字段严格按 JSON 数字校验（不接受字符串数字）。
- 应用位置：`POST /`（新建）、`PUT /[id]`（保存）、`POST /import`（每份，错误信息前加 `第 i 份：`）。`clone` 的数据来自已通过校验的库内记录，不再重复校验。
- `PUT` 落库前强制服务端拥有的字段（以当前记录为准）：`content = { ...content, id, creator: record.contentJson.creator, creatorId: ownerIdOf(record), isPublic: record.contentJson.isPublic }`，防止通过保存篡改归属或公开状态。`title`、`settings`、`sections` 等仍以请求体为准。

#### 5) 无需改动的前端

- `PaperMakerList` 按钮已按 `record.mine` 显隐；`Editor` 已有 `readonly = viewOnly || !detail?.mine` 与 409 弹窗重新加载流程；`request.ts` 自动附带 `X-User-Id`。任务 4 只改服务端。

## 6. 验证方案

1. `pnpm type-check` 全程通过（每个任务 commit 后各跑一次，最终再跑一次）。
2. 启动 `pnpm dev`，用 `curl` / 浏览器验证：
   - **任务 1**：GET 列表页 HTML 200 无报错；`GET /api/v1/answer-sheets/<日语id>` 返回 `content.sections` 非空；编辑器打开三份卷题目可见；分数汇总三份均 150（英语客观题小计 95、填空 15、作文 40）。
   - **任务 2**：打开日语卷，`.pm-paper` 数量为 2，第二节 16 行全部存在，第 2 页最后一个 `.pm-section` 底边距内容区底边 ≤ 30px；点击保存通过 `validateLayout` 且返回 200；数学、英语打开可见、保存通过、页数与内容无回归；抽查「一键到底」贴到内容区底边。
   - **任务 3**：新建 → 保存（带正确 baseVersion）→ 停掉并重启 `pnpm dev` → 列表/详情数据仍在；带旧 `baseVersion` 的 PUT 返回 HTTP 409 且服务端内容未变；删除 / 公开状态重启后保留；`data/answer_sheet_export.jsonl` 为合法 JSONL（每行可 `JSON.parse`），无 `.tmp` 残留。
   - **任务 4**：`X-User-Id: 1001` / `1002` 分别请求列表：1001 `scope=mine` 返回日语+数学，1002 `scope=mine` 返回英语；1002 `scope=public` 返回英语；1002 访问日语详情 403；1002 对日语 PUT/DELETE/PATCH public 均 403；1002 clone 日语 403，clone 英语 200 且返回 `mine: true`、`creatorId: 1002`；1002 POST 新建（请求体伪造 `creatorId: 1001`）落库为 1002；非法 JSON POST/PUT 400；POST/PUT 构造跨大题重复题号、同大题重复题号、`tmStart > tmEnd`、`tmStart = 0` 均 400 且 `message` 指出题号/大题；非法请求后数据未被修改。
3. 手工验证会改写 `data/answer_sheet_export.jsonl`：提交任务 commit 前用 `git checkout 7e49a93 -- data/answer_sheet_export.jsonl` 还原种子数据。
4. Git：设计文档单独 commit；任务 1–4 各一个 commit；最后确认 `git status` 干净、`pnpm type-check` 通过。

## 7. 风险与回滚

- 重排改动同时影响三份卷的分页（尤其三栏数学卷的大题切开位置）：实施时逐份打开并保存验证；若有回归可用 `git revert` 单独回滚任务 2 提交。
- 持久化会把运行期数据写回种子文件：已通过基线 commit 保证可恢复；提交前还原。
- `PUT` 强制保留归属 / 公开字段：若前端保存时本就带着一致的字段，无行为变化。
- 所有改动按任务拆分提交，可单任务回滚。

## 8. 留给建造者决定的部分

- 辅助模块的最终拆分与命名（`requestUser.ts`、`sheetValidation.ts`、`apiResponse.ts` 可按需合并）。
- 错误文案的具体措辞（须明确到题号 / 大题 / 字段），以及 409 响应的 `data` 是否附带 `{ currentVersion }`（前端不依赖）。
- 临时文件名规则、校验区间上限的具体数值（建议 10000）。
- 每个任务 commit 的具体 commit message 文案。
- 手工验证用的脚本 / curl 组织方式。
