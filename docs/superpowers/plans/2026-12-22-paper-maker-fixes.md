# PaperMaker 四任务修复 实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 subagent-driven-development（推荐）或 executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 按 README 修复 PaperMaker 的 4 类问题：启动/加载/计分故障、日语卷自动分页、文件持久化与乐观锁 409、多教师权限隔离与输入校验 400。

**架构：** 前端只做最小修复（SSR 安全、分值整数化、盒模型测量与重排收敛）；后端以 `src/lib/sheetStore.ts` 为单一数据层，补上原子文件持久化、统一身份解析（`X-User-Id`）、题号校验模块与统一错误响应。4 个任务对应 4 个独立 commit。

**技术栈：** Next.js 15 App Router、React 18、TypeScript strict、Node 20 内置 `fs`/`fetch`/`FormData`；浏览器验证用仓库外临时目录安装的 `puppeteer-core` + 本机 Chrome。

**规格：** `docs/superpowers/specs/2026-12-22-paper-maker-fixes-design.md`（两份都要读，本计划是其实现拆解）

## 全局约束

- 不向项目 `package.json` 增加任何依赖；验证工具（puppeteer-core）只装在仓库外 `../pm-verify`。
- 接口响应统一 `{ code, message, data }`；错误 HTTP 状态码与 `code` 一致：400 / 403 / 404 / 409 / 500。
- 不改前端协议：`services/answerSheet.ts` 的 multipart 字段名保持 `baseVersion` / `content` / `layout` / `pages`。
- 修分页禁止：删减作文行数、压缩字格高度、改 `PAPER_INNER` / `CN_ROW_H` / `EN_LINE_H` / `SECTION_FRAME` 常量、试卷特判、放宽 `validateLayout`。
- 不信任请求体里的 `creatorId` / `creator` / `isPublic` 作为权限依据。
- 本机 PATH 没有 `pnpm`：统一用 `npx -y pnpm@10 <cmd>`（若你的环境有 pnpm 可替换）。开发服务器固定端口 **3100**，`BASE=http://localhost:3100`。
- 验证脚本全部放在仓库外的 `../pm-verify`（即 `E:/Users/52253/Desktop/pm-verify`），不提交进仓库。
- 每个任务 commit 前必须 `npx -y pnpm@10 type-check` 通过；测试会改写 `data/answer_sheet_export.jsonl`，commit 前必须 `git checkout 7e49a93 -- data/answer_sheet_export.jsonl` 还原种子数据（并重启 dev server，清掉内存 Map）。
- Git 提交信息结尾附空行 + `Co-Authored-By: Claude Code <noreply@anthropic.com>`。
- 基线 commit：`7e49a93`；设计文档 commit：`9354e98`；实现计划文档单独一个 docs commit。最终提交历史应为：基线 → 设计文档 → 实现计划 → 任务 1 → 任务 2 → 任务 3 → 任务 4。

## 文件结构

- 修改 `src/components/PaperMaker/storage.ts`：删除模块顶层 `window.localStorage` 访问，改导出 `countLegacySheets()`。
- 修改 `src/components/PaperMaker/PaperMakerList.tsx`：`legacyCount` 改为客户端 effect 中读取。
- 修改 `src/lib/sheetStore.ts`：详情 VO 字段修正；原子文件持久化 `persistStore` / `mutateStore` / `createNewRecords`；`ownerIdOf`；VO 带 `userId` 计算 `mine`。
- 修改 `src/components/PaperMaker/utils.ts`：`sectionScore` / `sheetTotalScore` 改为整数百分位运算。
- 修改 `src/components/PaperMaker/Editor/ScoreSummaryModal.tsx`：合计按百分位取整。
- 修改 `src/components/PaperMaker/Editor/SheetCanvas.tsx`：`sheetMeta` 用 `sheetTotalScore`；`contentBoxOf` 修正；重排 `reserve` 双向收敛 + 震荡保护。
- 新增 `src/lib/apiResponse.ts`：`apiError(status, message)`。
- 新增 `src/lib/requestUser.ts`：`getRequestUser(request)`。
- 新增 `src/lib/sheetValidation.ts`：`validateSheetContent(content)`。
- 修改路由：`src/app/api/v1/answer-sheets/route.ts`、`[id]/route.ts`、`[id]/public/route.ts`、`[id]/clone/route.ts`、`import/route.ts`。
- 验证脚本（不提交，位于 `../pm-verify/`）：`score-check.cjs`、`layout-check.cjs`、`persistence-check.cjs`、`auth-validation-check.cjs`。

## 审查重点（Review Focus）

1. 同一 `baseVersion` 的两个并发 PUT：期望恰好一个 200、一个 409，最终内容等于成功者，不能静默覆盖 → `persistence-check.cjs phase2`。
2. 一栏日语卷分页：期望 2 页、6+16 行都在第 2 页、末页最后内容距内容区底边 0~40px、任何页无内容溢出 → `layout-check.cjs` 日语断言。
3. 他人私有卡 `GET` / 他人任意卡 `PUT`/`DELETE`/`PATCH public` / 他人未公开卡 `clone`：期望 403 且数据不变；公开他人卡可读可复用 → `auth-validation-check.cjs` B/C/D。
4. `POST`/`PUT`/`PATCH`/`import` 收到非法 JSON 或异常 formData：期望 400（不是 500）且不落库 → `auth-validation-check.cjs` G。
5. 题号校验边界：跨大题重复、同大题重复、作文题号重复或为 0、`tmStart>tmEnd`、0/非整数、超长区间：期望 400 且 message 指明题号/大题 → `auth-validation-check.cjs` H。

---

## 准备（只做一次，不提交）

- [ ] **安装依赖**（不生成 lockfile，避免脏文件）：

  在项目根目录 `E:/Users/52253/Desktop/paper-maker-interview`：
  ```bash
  npx -y pnpm@10 install --lockfile=false
  ```
  若该参数不被接受，改用 `npx -y pnpm@10 install` 并在之后 `rm -f pnpm-lock.yaml`。
  预期：退出码 0，出现 `node_modules/`。

- [ ] **创建仓库外验证目录**：
  ```bash
  mkdir -p ../pm-verify
  ```

- [ ] **启动开发服务器（后台运行，端口 3100）**：
  ```bash
  npx -y pnpm@10 exec next dev -p 3100
  ```
  预期日志出现 `Ready` / `Local: http://localhost:3100`。后续步骤若需重启：先终止旧进程再执行同一命令。

---

### 任务 1：修复启动崩溃、编辑器空白与分值统计

**文件：**
- 修改：`src/components/PaperMaker/storage.ts:121-126`
- 修改：`src/components/PaperMaker/PaperMakerList.tsx:17-28, 88, 95-97`
- 修改：`src/lib/sheetStore.ts:89-98`
- 修改：`src/components/PaperMaker/utils.ts:82-98`
- 修改：`src/components/PaperMaker/Editor/ScoreSummaryModal.tsx:88`
- 修改：`src/components/PaperMaker/Editor/SheetCanvas.tsx:1722-1725`
- 测试：`../pm-verify/score-check.cjs`

- [ ] **步骤 1：复现启动崩溃**

  运行：
  ```bash
  curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3100/aiCorrectService/paperMaker
  ```
  预期：`500`（服务端渲染时 `window is not defined`）。若首次编译较慢可重试一次。

- [ ] **步骤 2：复现详情编辑空白**

  运行：
  ```bash
  curl -s http://localhost:3100/api/v1/answer-sheets/3hudfvaegi6luxyj5407f90m | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s); console.log('hasContent=', Boolean(j.data&&j.data.content), 'sections=', j.data?.content?.sections?.length)})"
  ```
  预期：`hasContent= false sections= undefined`（后端返回的是 `contentJson`）。

- [ ] **步骤 3：修复启动崩溃（`storage.ts` + `PaperMakerList.tsx`）**

  在 `src/components/PaperMaker/storage.ts`，把顶层立即执行导出 `INITIAL_LEGACY_COUNT` 整体替换为：
  ```ts
  /** 旧版 localStorage 里保存的答题卡数量；服务端渲染时返回 0 */
  export function countLegacySheets(): number {
    return readLegacySheets().length;
  }
  ```
  在 `src/components/PaperMaker/PaperMakerList.tsx`：
  - import 里去掉 `INITIAL_LEGACY_COUNT` 和不再使用的 `readLegacySheets`，加入 `countLegacySheets`；
  - `const [legacyCount, setLegacyCount] = useState(INITIAL_LEGACY_COUNT);` 改为 `useState(0)`；
  - 原 `useEffect(() => { if (ENABLE_JSON_IMPORT) setLegacyCount(readLegacySheets().length); }, []);` 改为：
    ```ts
    useEffect(() => {
      setLegacyCount(countLegacySheets());
    }, []);
    ```

- [ ] **步骤 4：验证启动恢复 + 类型检查**

  运行（dev server 会热更新，必要时等它输出 compiled）：
  ```bash
  curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3100/aiCorrectService/paperMaker
  npx -y pnpm@10 type-check
  ```
  预期：`200`；type-check 无错误。

- [ ] **步骤 5：修复详情 VO 字段（`src/lib/sheetStore.ts`）**

  `toDetailVO` 改为（去掉 `contentJson` 字段与 `as unknown as` 强转）：
  ```ts
  export function toDetailVO(record: RawSheetRecord): AnswerSheetDetailVO {
    return {
      ...toSummaryVO(record),
      content: record.contentJson,
      layout: record.layoutJson ?? null,
      pages: [],
      genWarnings: [],
      bindings: [],
    };
  }
  ```

- [ ] **步骤 6：验证详情数据**

  运行：
  ```bash
  node -e "(async()=>{const ids={'3hudfvaegi6luxyj5407f90m':6,'rh5b5gthuihd2nq8qiw6t5g5':4,'k9m2p4q7r8s1t3u5v6w8x0yz':4};for(const [id,n] of Object.entries(ids)){const j=await (await fetch('http://localhost:3100/api/v1/answer-sheets/'+id)).json(); if(j.data?.content?.sections?.length!==n) throw new Error(id+' sections='+j.data?.content?.sections?.length); console.log(id,'ok',j.data.title)} })()"
  ```
  预期：三份卷分别打印 `ok` 与标题，退出码 0。

- [ ] **步骤 7：编写分数测试并确认失败（TDD 红）**

  创建 `../pm-verify/score-check.cjs`：
  ```js
  const assert = require("node:assert/strict");
  const fs = require("node:fs");
  const path = require("node:path");
  const utils = require(path.join(__dirname, "score", "utils.js"));

  const file = path.join(__dirname, "..", "paper-maker-interview", "data", "answer_sheet_export.jsonl");
  const records = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  const totals = records.map((r) => utils.sheetTotalScore(r.contentJson));
  assert.deepEqual(totals, [150, 150, 150], `三份卷总分应为 150，实际 ${JSON.stringify(totals)}`);

  // 小数累加精度：10 个 0.1 分的小题应为 1 分，而非 0.9999999999999999
  const sec = {
    id: "s", type: "objective", title: "t", indexName: "一", showDetailScore: false, halfScore: false,
    stages: [{ topicId: 11, tmStart: 1, tmEnd: 10, optionsNum: 4, score: 0.1 }],
  };
  assert.equal(utils.sectionScore(sec), 1);
  assert.equal(utils.sheetTotalScore({ sections: [sec] }), 1);
  console.log("score-check PASS", totals);
  ```

  编译并运行：
  ```bash
  npx -y pnpm@10 exec tsc src/components/PaperMaker/utils.ts --outDir ../pm-verify/score --module commonjs --target es2020 --moduleResolution node --skipLibCheck --esModuleInterop
  node ../pm-verify/score-check.cjs
  ```
  预期：FAIL，AssertionError 显示实际为 `[120,150,125]`（`parseInt` 截断了 1.5 / 2.5）。

- [ ] **步骤 8：实现百分位整数计分（`src/components/PaperMaker/utils.ts`）**

  把 `sectionScore` / `sheetTotalScore` 替换为（`SCORE_SCALE = 100`，`sectionScoreUnits` 为模块内私有函数）：
  ```ts
  const SCORE_SCALE = 100;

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

- [ ] **步骤 9：统一合计口径**

  - `src/components/PaperMaker/Editor/ScoreSummaryModal.tsx` 的 `sum` 改为：
    ```ts
    const sum = (list: Row[], pick: (r: Row) => number) => list.reduce((s, r) => s + Math.round(pick(r) * 100), 0) / 100;
    ```
  - `src/components/PaperMaker/Editor/SheetCanvas.tsx`：import 里加入 `sheetTotalScore`，末尾改为：
    ```ts
    export const sheetMeta = (sheet: AnswerSheet) => ({
      totalScore: sheetTotalScore(sheet),
      questionCount: sheet.sections.reduce((s, sec) => s + sectionQuestionIds(sec).length, 0),
    });
    ```

- [ ] **步骤 10：验证分数测试通过 + 类型检查**

  重新编译并运行（同步骤 7 的两条命令），再运行 `npx -y pnpm@10 type-check`。
  预期：`score-check PASS [150,150,150]`；type-check 无错误。

- [ ] **步骤 11：Commit（任务 1）**

  ```bash
  git status --short   # 确认 data/answer_sheet_export.jsonl 未被改动
  git add src/components/PaperMaker/storage.ts src/components/PaperMaker/PaperMakerList.tsx src/lib/sheetStore.ts src/components/PaperMaker/utils.ts src/components/PaperMaker/Editor/ScoreSummaryModal.tsx src/components/PaperMaker/Editor/SheetCanvas.tsx
  git commit -m "fix: 修复启动崩溃、编辑器空白与小数分值统计（任务1）

  Co-Authored-By: Claude Code <noreply@anthropic.com>"
  ```

---

### 任务 2：修复自动分页与页底留白

**文件：**
- 修改：`src/components/PaperMaker/Editor/SheetCanvas.tsx:875-884, 1541-1588`
- 测试：`../pm-verify/layout-check.cjs`（浏览器验证）

- [ ] **步骤 1：准备浏览器验证环境**

  ```bash
  cd ../pm-verify && npm init -y && npm i puppeteer-core && cd -
  ```
  预期：`../pm-verify/node_modules/puppeteer-core` 存在；项目 `package.json` 未变化。

- [ ] **步骤 2：编写分页验证脚本并确认失败（TDD 红）**

  创建 `../pm-verify/layout-check.cjs`：
  ```js
  const assert = require("node:assert/strict");
  const puppeteer = require("puppeteer-core");

  const BASE = process.env.PM_BASE || "http://localhost:3100";
  const CHROME = process.env.PM_CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
  const CASES = [
    { name: "日语", id: "3hudfvaegi6luxyj5407f90m", tmCount: 62, mockUser: null, expectPages: 2, expectRowsPerPage: [0, 22], maxLastGap: 40 },
    { name: "数学", id: "rh5b5gthuihd2nq8qiw6t5g5", tmCount: 19, mockUser: null },
    { name: "英语", id: "k9m2p4q7r8s1t3u5v6w8x0yz", tmCount: 67, mockUser: "1002" },
  ];

  (async () => {
    const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--window-size=1600,1200"] });
    try {
      for (const c of CASES) {
        const page = await browser.newPage();
        await page.setViewport({ width: 1600, height: 1200 });
        await page.evaluateOnNewDocument((uid) => {
          if (uid) localStorage.setItem("pm_interview_mock_user_id", uid);
          else localStorage.removeItem("pm_interview_mock_user_id");
        }, c.mockUser);
        await page.goto(`${BASE}/aiCorrectService/paperMaker/editor?id=${c.id}`, { waitUntil: "domcontentloaded", timeout: 120000 });
        await page.waitForSelector(".pm-canvas-wrap .pm-paper", { timeout: 120000 });
        // 等重排稳定：连续两次 500ms 采样一致
        await page.waitForFunction(() => {
          const sig = [...document.querySelectorAll(".pm-canvas-wrap .pm-paper")]
            .map((p) => `${p.querySelectorAll(".pm-section").length}:${p.querySelectorAll(".pm-cell-row").length}`)
            .join("|");
          if (window.__pmSig === sig) return true;
          window.__pmSig = sig;
          return false;
        }, { polling: 500, timeout: 30000 });
        const m = await page.evaluate(() => {
          const papers = [...document.querySelectorAll(".pm-canvas-wrap .pm-paper")];
          const tms = [...new Set([...document.querySelectorAll('.pm-canvas-wrap [data-region="question"][data-tm]')].map((el) => Number(el.dataset.tm)))].sort((a, b) => a - b);
          const rowsPerPage = papers.map((p) => p.querySelectorAll(".pm-cell-row").length);
          const gaps = papers.map((p) => {
            const body = p.querySelector(".pm-paper-body");
            const blocks = [...p.querySelectorAll(".pm-paper-body > *")];
            const last = blocks[blocks.length - 1];
            return body && last ? Math.round(body.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom) : 0;
          });
          return { pages: papers.length, rowsPerPage, gaps, tms };
        });
        console.log(c.name, JSON.stringify(m));
        assert.equal(m.tms.length, c.tmCount, `${c.name} 应有 ${c.tmCount} 个题号`);
        assert.equal(m.tms[0], 1);
        assert.equal(m.tms[m.tms.length - 1], c.tmCount);
        assert.ok(m.gaps.every((g) => g >= -1), `${c.name} 有内容溢出内容区: ${m.gaps}`);
        if (c.expectPages !== undefined) assert.equal(m.pages, c.expectPages, `${c.name} 页数`);
        if (c.expectRowsPerPage) assert.deepEqual(m.rowsPerPage, c.expectRowsPerPage, `${c.name} 每页作文行数`);
        if (c.maxLastGap !== undefined) {
          const gap = m.gaps[m.gaps.length - 1];
          assert.ok(gap >= 0 && gap <= c.maxLastGap, `${c.name} 末页底部留白 ${gap}px 应在 0~${c.maxLastGap}px`);
        }
        const clicked = await page.evaluate(() => {
          const btn = [...document.querySelectorAll(".pm-side-actions button")].find((b) => b.textContent.trim() === "保存");
          if (!btn || btn.disabled) return false;
          btn.click();
          return true;
        });
        assert.ok(clicked, `${c.name} 保存按钮不可点`);
        await page.waitForFunction(() => document.body.innerText.includes("保存成功"), { timeout: 120000 });
        await page.close();
      }
      console.log("layout-check PASS");
    } finally {
      await browser.close();
    }
  })().catch((error) => { console.error(error); process.exit(1); });
  ```

  运行：
  ```bash
  node ../pm-verify/layout-check.cjs
  ```
  预期：FAIL，日语 `pages` 为 `3`（断言 `3 !== 2`），`rowsPerPage` 类似 `[0,20,2]`（`contentBoxOf` 多扣 100px padding + reserve 只增不减所致）。

- [ ] **步骤 3：修正 `contentBoxOf`（`SheetCanvas.tsx`）**

  把 `contentBoxOf` 替换为：
  ```ts
  /** 纸张内容区（视口坐标）。.pm-paper-body 的高度 100% 即 .pm-paper 的内容盒，直接用它的矩形，不能再扣一次 padding */
  function contentBoxOf(paper: HTMLElement) {
    const body = paper.querySelector<HTMLElement>(".pm-paper-body");
    if (body) {
      const rect = body.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    }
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

- [ ] **步骤 4：重排 `reserve` 改为双向收敛 + 震荡保护（`SheetCanvas.tsx`）**

  在 `SheetCanvas` 组件里 `passRef` 声明之后新增：
  ```ts
  const seenReserveRef = useRef<Set<string>>(new Set([""]));
  ```
  把 `useIsoLayoutEffect`（约 1558-1588 行）整体替换为：
  ```ts
  useIsoLayoutEffect(() => {
    if (sheetRef.current !== sheet) {
      sheetRef.current = sheet;
      passRef.current = 0;
      seenReserveRef.current = new Set([""]);
    }
    if (passRef.current >= MAX_REFLOW_PASS) return;
    const papers = Array.from(rootRef.current?.querySelectorAll<HTMLElement>(".pm-paper") ?? []);
    if (!papers.length) return;

    // 页眉高度与分页结果无关，量出来直接用，不会来回抖
    const headerEl = papers[0].querySelector<HTMLElement>(".pm-paper-body > *");
    const header = headerEl ? Math.round(headerEl.getBoundingClientRect().height) : null;
    if (header !== null && header !== layout.header) {
      passRef.current += 1;
      seenReserveRef.current = new Set([""]);
      setLayout({ header, reserve: [] });
      return;
    }

    // 实测溢出（>1px）缩小该页容量，实测有富余（<-1px）归还容量；约 1px 内视为已收敛
    const reserve = papers.map((paper, i) => {
      const blocks = paper.querySelectorAll<HTMLElement>(".pm-paper-body > *");
      const last = blocks[blocks.length - 1];
      const base = layout.reserve[i] || 0;
      if (!last) return 0;
      const over = last.getBoundingClientRect().bottom - contentBoxOf(paper).bottom;
      if (over > 1 || (over < -1 && base > 0)) return Math.max(0, Math.round(base + over));
      return base;
    });
    const currentSig = layout.reserve.join(",");
    const nextSig = reserve.join(",");
    if (nextSig === currentSig) return;
    // 估算随内容离散跳变时两种排版会来回震荡：停在当前已渲染的状态
    if (seenReserveRef.current.has(nextSig)) return;
    seenReserveRef.current.add(currentSig);
    seenReserveRef.current.add(nextSig);
    passRef.current += 1;
    setLayout({ header, reserve });
  });
  ```

- [ ] **步骤 5：验证分页修复（TDD 绿）+ 保存校验**

  等 dev server 热更新后运行：
  ```bash
  node ../pm-verify/layout-check.cjs
  ```
  预期输出（数值可有 ±2px 出入）：
  ```
  日语 {"pages":2,"rowsPerPage":[0,22],"gaps":[126,18],...}
  数学 {...}
  英语 {...}
  layout-check PASS
  ```
  即日语 2 页、第 2 页含 22 行（6+16）、末页留白 ≤ 40px；三份卷点「保存」都出现「保存成功」（`validateLayout` 通过）。

- [ ] **步骤 6：类型检查 + Commit（任务 2）**

  ```bash
  npx -y pnpm@10 type-check
  git status --short   # 只应有 SheetCanvas.tsx 被修改（此时 data 文件尚未持久化，不会变）
  git add src/components/PaperMaker/Editor/SheetCanvas.tsx
  git commit -m "fix: 修正内容区盒模型测量与分页重排收敛（任务2）

  Co-Authored-By: Claude Code <noreply@anthropic.com>"
  ```
  预期：type-check 无错误。

  之后**重启 dev server**（清掉保存测试改动的内存版本），进入任务 3。

---

### 任务 3：文件持久化与乐观锁 409

**文件：**
- 修改：`src/lib/sheetStore.ts`
- 创建：`src/lib/apiResponse.ts`
- 修改：`src/app/api/v1/answer-sheets/route.ts`、`[id]/route.ts`、`[id]/public/route.ts`、`[id]/clone/route.ts`、`import/route.ts`
- 测试：`../pm-verify/persistence-check.cjs`

- [ ] **步骤 1：确保从干净种子开始**

  ```bash
  git checkout 7e49a93 -- data/answer_sheet_export.jsonl
  ```
  然后重启 dev server（同准备步骤的命令），保证内存 Map 是 3 条种子记录。

- [ ] **步骤 2：编写持久化/乐观锁测试并确认失败（TDD 红）**

  创建 `../pm-verify/persistence-check.cjs`：
  ```js
  const assert = require("node:assert/strict");
  const fs = require("node:fs");
  const path = require("node:path");

  const BASE = "http://localhost:3100";
  const DATA = path.resolve(__dirname, "..", "paper-maker-interview", "data", "answer_sheet_export.jsonl");
  const STATE = path.resolve(__dirname, "persistence-state.json");

  async function api(url, init = {}) {
    const res = await fetch(BASE + url, init);
    const body = await res.json().catch(() => null);
    return { status: res.status, body };
  }
  const postJson = (url, uid, obj) =>
    api(url, { method: "POST", headers: { "Content-Type": "application/json", ...(uid ? { "X-User-Id": String(uid) } : {}) }, body: JSON.stringify(obj) });
  const patchJson = (url, uid, obj) =>
    api(url, { method: "PATCH", headers: { "Content-Type": "application/json", ...(uid ? { "X-User-Id": String(uid) } : {}) }, body: JSON.stringify(obj) });
  function saveForm(uid, baseVersion, content, layout) {
    const fd = new FormData();
    if (baseVersion !== undefined) fd.append("baseVersion", String(baseVersion));
    fd.append("content", typeof content === "string" ? content : JSON.stringify(content));
    fd.append("layout", JSON.stringify(layout ?? { schema: "axon.answer_sheet.layout/v1", version: 1, scale: 2, pages: [], anchors: [], qrcodes: [], questions: [] }));
    return { method: "PUT", headers: uid ? { "X-User-Id": String(uid) } : {}, body: fd };
  }
  const newSheet = (title) => ({ title, content: { id: "", title, creator: "张老师", creatorId: 1001, createdAt: "2026-12-22", isPublic: false, settings: {}, sections: [] } });

  async function phase1() {
    const created = await postJson("/api/v1/answer-sheets", null, newSheet("持久化测试卷"));
    assert.equal(created.status, 200);
    const id = created.body.data.id;
    assert.equal(created.body.data.version, 0);

    const edited = { ...created.body.data.content, title: "持久化测试卷-已编辑" };
    const saved = await api(`/api/v1/answer-sheets/${id}`, saveForm(null, 0, edited));
    assert.equal(saved.status, 200);
    assert.equal(saved.body.data.version, 1);

    // 过期版本必须 409 且不覆盖
    const stale = await api(`/api/v1/answer-sheets/${id}`, saveForm(null, 0, { ...edited, title: "不应写入" }));
    assert.equal(stale.status, 409, `过期 baseVersion 应返回 409，实际 ${stale.status}`);
    assert.equal(stale.body.code, 409);
    const detail = await api(`/api/v1/answer-sheets/${id}`);
    assert.equal(detail.body.data.version, 1);
    assert.equal(detail.body.data.content.title, "持久化测试卷-已编辑");

    const pub = await patchJson(`/api/v1/answer-sheets/${id}/public`, null, { isPublic: true });
    assert.equal(pub.status, 200);
    assert.equal(pub.body.data.isPublic, true);

    const second = await postJson("/api/v1/answer-sheets", null, newSheet("待删除卷"));
    const delId = second.body.data.id;
    assert.equal((await api(`/api/v1/answer-sheets/${delId}`, { method: "DELETE" })).status, 200);
    assert.equal((await api(`/api/v1/answer-sheets/${delId}`)).status, 404);

    const records = fs.readFileSync(DATA, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
    const stored = records.find((r) => r.sheetId === id);
    assert.ok(stored, "新建/编辑的记录应写入 data/answer_sheet_export.jsonl");
    assert.equal(stored.version, 1);
    assert.equal(stored.contentJson.title, "持久化测试卷-已编辑");
    assert.equal(stored.contentJson.isPublic, true);
    assert.equal(records.find((r) => r.sheetId === delId).deleted, 1);
    assert.equal(fs.readdirSync(path.dirname(DATA)).filter((f) => f.endsWith(".tmp")).length, 0);

    fs.writeFileSync(STATE, JSON.stringify({ id, delId }));
    console.log("persistence phase1 PASS", { id, delId });
  }

  async function phase2() {
    const { id, delId } = JSON.parse(fs.readFileSync(STATE, "utf8"));
    const detail = await api(`/api/v1/answer-sheets/${id}`);
    assert.equal(detail.status, 200, "重启后记录应仍存在");
    assert.equal(detail.body.data.version, 1);
    assert.equal(detail.body.data.title, "持久化测试卷-已编辑");
    assert.equal(detail.body.data.isPublic, true);
    assert.equal((await api(`/api/v1/answer-sheets/${delId}`)).status, 404, "重启后删除状态应保留");

    const content = detail.body.data.content;
    const [a, b] = await Promise.all([
      api(`/api/v1/answer-sheets/${id}`, saveForm(null, 1, { ...content, title: "并发A" })),
      api(`/api/v1/answer-sheets/${id}`, saveForm(null, 1, { ...content, title: "并发B" })),
    ]);
    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [200, 409], `并发保存应恰好一个 200 一个 409，实际 ${statuses}`);
    const after = await api(`/api/v1/answer-sheets/${id}`);
    assert.equal(after.body.data.version, 2);
    assert.equal(after.body.data.content.title, a.status === 200 ? "并发A" : "并发B");
    console.log("persistence phase2 PASS", { statuses });
  }

  (process.argv[2] === "phase2" ? phase2() : phase1()).catch((error) => { console.error(error); process.exit(1); });
  ```

  运行：
  ```bash
  node ../pm-verify/persistence-check.cjs phase1
  ```
  预期：FAIL 在「过期 baseVersion 应返回 409，实际 200」（当前实现直接按 baseVersion+1 覆盖）。

- [ ] **步骤 3：新增统一错误响应 `src/lib/apiResponse.ts`**

  ```ts
  import { NextResponse } from "next/server";

  /** 统一错误响应：HTTP 状态码与业务 code 一致 */
  export function apiError(status: number, message: string) {
    return NextResponse.json({ code: status, message, data: null }, { status });
  }
  ```

- [ ] **步骤 4：在 `src/lib/sheetStore.ts` 实现原子持久化与统一写入口**

  新增（放在 `updateRecordTime` 之前/之后均可，导出 `mutateStore`、`createNewRecords`）：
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
      if (fd !== null) {
        try { fs.closeSync(fd); } catch { /* ignore */ }
      }
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
      throw error;
    }
  }

  /**
   * 所有写操作的唯一入口：变更 → 原子写盘；写盘失败回滚内存，保证内存与磁盘一致。
   * 约定：已在 Map 中的 record 对象不可原地修改，必须构造新对象再 store.set(id, next)。
   */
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

  export function createNewRecords(items: Array<{ title: string; content: AnswerSheet }>): RawSheetRecord[] {
    const created: RawSheetRecord[] = [];
    mutateStore((store) => {
      items.forEach(({ title, content }) => {
        const sheetId = randomSheetId();
        const nextContent: AnswerSheet = { ...content, id: sheetId, title: title || content.title || "未命名答题卡" };
        const record: RawSheetRecord = {
          sheetId,
          version: 0,
          deleted: 0,
          contentJson: nextContent,
          updateTime: nowTimeStr(),
        };
        store.set(sheetId, record);
        created.push(record);
      });
    });
    return created;
  }

  export function createNewRecord(title: string, content: AnswerSheet): RawSheetRecord {
    return createNewRecords([{ title, content }])[0];
  }
  ```
  删除原有的 `createNewRecord` 实现（由上面替换）。

- [ ] **步骤 5：改 `PUT`/`DELETE` 路由（`src/app/api/v1/answer-sheets/[id]/route.ts`）**

  `PUT` 的检查与更新顺序：
  1. `record` 不存在或 `record.deleted === 1` → 404 `答题卡不存在`。
  2. `const formData = await request.formData();`
  3. baseVersion 校验（同步，紧跟 formData 之后）：
     ```ts
     const baseVersionRaw = formData.get("baseVersion");
     if (typeof baseVersionRaw !== "string" || baseVersionRaw.trim() === "") {
       return apiError(400, "缺少 baseVersion");
     }
     const baseVersion = Number(baseVersionRaw);
     if (!Number.isInteger(baseVersion) || baseVersion < 0) {
       return apiError(400, "baseVersion 不合法");
     }
     if (baseVersion !== record.version) {
       return NextResponse.json({ code: 409, message: "答题卡已在别处修改，请重新加载后再试", data: null }, { status: 409 });
     }
     ```
  4. 解析 `content` / `layout`（本任务保持现有 `JSON.parse` 写法；任务 4 加 try/catch）。
  5. 用不可变更新 + `mutateStore` 替换原地的 `record.version = ...` 等：
     ```ts
     const nextRecord: RawSheetRecord = {
       ...record,
       version: record.version + 1,
       contentJson: content,
       layoutJson: layout,
       updateTime: updateRecordTime(),
     };
     try {
       mutateStore((store) => store.set(id, nextRecord));
     } catch {
       return apiError(500, "保存失败，请稍后重试");
     }
     return NextResponse.json({ code: 200, message: "ok", data: toDetailVO(nextRecord) });
     ```
  `DELETE`：找到记录时改为：
  ```ts
  try {
    mutateStore((store) => store.set(id, { ...record, deleted: 1 }));
  } catch {
    return apiError(500, "保存失败，请稍后重试");
  }
  ```
  （`record` 已存在才写；不存在保持原行为返回 200 true，任务 4 再统一 404。）

- [ ] **步骤 6：其余写路由统一走 `mutateStore` / `createNewRecord(s)`**

  - `PATCH [id]/public`：把 `record.contentJson.isPublic = ...; record.updateTime = ...;` 改为
    ```ts
    if (!record.contentJson) return apiError(404, "答题卡不存在");
    const nextRecord: RawSheetRecord = {
      ...record,
      contentJson: { ...record.contentJson, isPublic: Boolean(body.isPublic) },
      updateTime: updateRecordTime(),
    };
    try {
      mutateStore((store) => store.set(id, nextRecord));
    } catch {
      return apiError(500, "保存失败，请稍后重试");
    }
    return NextResponse.json({ code: 200, message: "ok", data: toSummaryVO(nextRecord) });
    ```
    （原 `!record || !record.contentJson` 的 404 保留。）
  - `POST /api/v1/answer-sheets`：`createNewRecord(...)` 已自带持久化；包 try/catch 失败返回 `apiError(500, "保存失败，请稍后重试")`。
  - `POST [id]/clone`：`createNewRecord` 已自带持久化；包 try/catch。
  - `POST /import`：改用 `createNewRecords(sheets.map((sheet) => ({ title: sheet.title, content: sheet })))`，ids 取 `created.map(r => r.sheetId)`；包 try/catch。
  - 各路由补 `import { apiError } from "@/lib/apiResponse";` 和 `import { mutateStore } from "@/lib/sheetStore";` 等所需导入（`RawSheetRecord` 类型也按需导入）。

- [ ] **步骤 7：运行 phase1 验证通过（TDD 绿）**

  ```bash
  node ../pm-verify/persistence-check.cjs phase1
  ```
  预期：`persistence phase1 PASS { id: ..., delId: ... }`。

- [ ] **步骤 8：重启 dev server 后运行 phase2（重启持久化 + 并发 409）**

  终止并重新启动 dev server（**不要**重置数据文件，模拟进程重启），然后：
  ```bash
  node ../pm-verify/persistence-check.cjs phase2
  ```
  预期：`persistence phase2 PASS { statuses: [ 200, 409 ] }`。

- [ ] **步骤 9：还原种子数据 + 重启 + 类型检查 + Commit（任务 3）**

  ```bash
  git checkout 7e49a93 -- data/answer_sheet_export.jsonl
  npx -y pnpm@10 type-check
  git status --short   # 只应有本任务的源码文件修改
  git add src/lib/sheetStore.ts src/lib/apiResponse.ts src/app/api/v1/answer-sheets/route.ts src/app/api/v1/answer-sheets/[id]/route.ts src/app/api/v1/answer-sheets/[id]/public/route.ts src/app/api/v1/answer-sheets/[id]/clone/route.ts src/app/api/v1/answer-sheets/import/route.ts
  git commit -m "feat: 数据改为本地文件原子持久化并实现保存乐观锁 409（任务3）

  Co-Authored-By: Claude Code <noreply@anthropic.com>"
  ```
  预期：type-check 无错误。提交后**重启 dev server**（内存回到种子状态）。

---

### 任务 4：多教师权限隔离与输入防御校验

**文件：**
- 创建：`src/lib/requestUser.ts`
- 创建：`src/lib/sheetValidation.ts`
- 修改：`src/lib/sheetStore.ts`
- 修改：`src/app/api/v1/answer-sheets/route.ts`、`[id]/route.ts`、`[id]/public/route.ts`、`[id]/clone/route.ts`、`import/route.ts`
- 测试：`../pm-verify/auth-validation-check.cjs`

- [ ] **步骤 1：确认干净种子 + 重启 dev server**

  ```bash
  git checkout 7e49a93 -- data/answer_sheet_export.jsonl
  ```
  重启 dev server。

- [ ] **步骤 2：编写权限与校验测试并确认失败（TDD 红）**

  创建 `../pm-verify/auth-validation-check.cjs`（`JP`/`MATH` 为张老师 1001 私密卷，`EN` 为李老师 1002 公开卷）：
  ```js
  const assert = require("node:assert/strict");

  const BASE = process.env.PM_BASE || "http://localhost:3100";
  const JP = "3hudfvaegi6luxyj5407f90m";
  const MATH = "rh5b5gthuihd2nq8qiw6t5g5";
  const EN = "k9m2p4q7r8s1t3u5v6w8x0yz";

  const as = (uid) => ({ "X-User-Id": String(uid) });
  async function api(path, init = {}) {
    const res = await fetch(BASE + path, init);
    const body = await res.json().catch(() => null);
    return { status: res.status, body };
  }
  const jsonReq = (method, uid, body) => ({
    method,
    headers: { "Content-Type": "application/json", ...as(uid) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const LAYOUT = { schema: "axon.answer_sheet.layout/v1", version: 1, scale: 2, pages: [], anchors: [], qrcodes: [], questions: [] };
  function form(uid, baseVersion, content) {
    const fd = new FormData();
    if (baseVersion !== undefined) fd.append("baseVersion", String(baseVersion));
    fd.append("content", typeof content === "string" ? content : JSON.stringify(content));
    fd.append("layout", JSON.stringify(LAYOUT));
    return { method: "PUT", headers: as(uid), body: fd };
  }
  const SETTINGS = { mode: "online", columns: 3, examNoType: "barcode", showNotice: true, showPageNum: true, tfType: "tf", objArrange: "horizontal", showSectionScore: true, showSeal: false, showCheatMark: false, infoFields: [["年级", "班级", "姓名"]] };
  const sheetContent = (sections, extra = {}) => ({ id: "", title: "校验测试卷", creator: "张老师", creatorId: 1001, createdAt: "2026-12-22", isPublic: false, settings: SETTINGS, sections, ...extra });
  let n = 0;
  const sec = (type, stages) => ({ id: `sec-${++n}`, type, title: `大题${n}`, indexName: "一", showDetailScore: false, halfScore: false, stages });
  const essay = (type, tmId) => ({ id: `sec-${++n}`, type, title: `作文${n}`, indexName: "二", showDetailScore: false, halfScore: false, essay: { tmId, score: 10 } });
  const post = (uid, content) => api("/api/v1/answer-sheets", jsonReq("POST", uid, { title: content.title, content }));
  const cleanup = (uid, id) => api(`/api/v1/answer-sheets/${id}`, { method: "DELETE", headers: as(uid) });

  (async () => {
    // A. 列表过滤与 mine
    const list = async (uid, scope) => (await api(`/api/v1/answer-sheets?scope=${scope}&pageSize=50`, { headers: as(uid) })).body.data.records;
    let r = await list(1001, "mine");
    assert.deepEqual(r.map((x) => x.id).sort(), [JP, MATH].sort());
    assert.ok(r.every((x) => x.mine === true));
    r = await list(1001, "public");
    assert.deepEqual(r.map((x) => x.id), [EN]);
    assert.equal(r[0].mine, false);
    r = await list(1002, "mine");
    assert.deepEqual(r.map((x) => x.id), [EN]);
    assert.equal(r[0].mine, true);
    r = await list(1002, "public");
    assert.deepEqual(r.map((x) => x.id), [EN]);
    console.log("A 列表过滤与 mine PASS");

    // B. 详情权限
    assert.equal((await api(`/api/v1/answer-sheets/${JP}`, { headers: as(1002) })).status, 403);
    let d = await api(`/api/v1/answer-sheets/${JP}`, { headers: as(1001) });
    assert.equal(d.status, 200);
    assert.equal(d.body.data.mine, true);
    assert.equal(d.body.data.content.sections.length, 6);
    d = await api(`/api/v1/answer-sheets/${EN}`, { headers: as(1001) });
    assert.equal(d.status, 200);
    assert.equal(d.body.data.mine, false);
    assert.equal(d.body.data.content.sections.length, 4);
    console.log("B 详情权限 PASS");

    // C. 越权写 403，且数据不变
    const jp = (await api(`/api/v1/answer-sheets/${JP}`, { headers: as(1001) })).body.data;
    assert.equal((await api(`/api/v1/answer-sheets/${JP}`, { method: "DELETE", headers: as(1002) })).status, 403);
    assert.equal((await api(`/api/v1/answer-sheets/${JP}/public`, jsonReq("PATCH", 1002, { isPublic: true }))).status, 403);
    assert.equal((await api(`/api/v1/answer-sheets/${JP}/clone`, { method: "POST", headers: as(1002) })).status, 403);
    assert.equal((await api(`/api/v1/answer-sheets/${JP}`, form(1002, 2, jp.content))).status, 403);
    const jpAfter = (await api(`/api/v1/answer-sheets/${JP}`, { headers: as(1001) })).body.data;
    assert.equal(jpAfter.version, 2);
    assert.equal(jpAfter.isPublic, false);
    assert.equal(jpAfter.content.sections.length, 6);
    console.log("C 越权写 403 PASS");

    // D. 复用：他人公开卡/本人卡可复用并绑定当前教师
    let c = await api(`/api/v1/answer-sheets/${EN}/clone`, { method: "POST", headers: as(1001) });
    assert.equal(c.status, 200);
    assert.equal(c.body.data.creatorId, 1001);
    assert.equal(c.body.data.creatorName, "张老师");
    assert.equal(c.body.data.mine, true);
    assert.equal(c.body.data.isPublic, false);
    assert.equal(c.body.data.version, 0);
    assert.ok(c.body.data.title.endsWith("（副本）"));
    assert.equal(c.body.data.content.sections.length, 4);
    await cleanup(1001, c.body.data.id);
    c = await api(`/api/v1/answer-sheets/${JP}/clone`, { method: "POST", headers: as(1001) });
    assert.equal(c.status, 200);
    await cleanup(1001, c.body.data.id);
    console.log("D 复用归属 PASS");

    // E. 新建归属 + PUT 防篡改归属/公开状态
    const created = await post(1002, sheetContent([], { title: "李老师的卷", creator: "张老师", creatorId: 1001 }));
    assert.equal(created.status, 200);
    assert.equal(created.body.data.creatorId, 1002);
    assert.equal(created.body.data.creatorName, "李老师");
    assert.equal(created.body.data.mine, true);
    const newId = created.body.data.id;
    assert.equal((await api(`/api/v1/answer-sheets/${newId}`, { headers: as(1001) })).status, 403);
    const tampered = { ...created.body.data.content, title: "改名", creator: "张老师", creatorId: 1001, isPublic: true };
    const saved = await api(`/api/v1/answer-sheets/${newId}`, form(1002, 0, tampered));
    assert.equal(saved.status, 200);
    assert.equal(saved.body.data.version, 1);
    assert.equal(saved.body.data.creatorId, 1002);
    assert.equal(saved.body.data.creatorName, "李老师");
    assert.equal(saved.body.data.isPublic, false);
    assert.equal(saved.body.data.title, "改名");
    console.log("E 新建归属与防篡改 PASS");

    // F. baseVersion 校验
    assert.equal((await api(`/api/v1/answer-sheets/${JP}`, form(1001, undefined, jp.content))).status, 400);
    assert.equal((await api(`/api/v1/answer-sheets/${JP}`, form(1001, "abc", jp.content))).status, 400);
    const stale = await api(`/api/v1/answer-sheets/${JP}`, form(1001, 1, jp.content));
    assert.equal(stale.status, 409);
    assert.equal(stale.body.code, 409);
    console.log("F baseVersion 校验 PASS");

    // G. 非法 JSON → 400，不落库
    assert.equal((await api("/api/v1/answer-sheets", jsonReq("POST", 1001, "{bad"))).status, 400);
    assert.equal((await api(`/api/v1/answer-sheets/${JP}`, form(1001, 2, "{bad"))).status, 400);
    assert.equal((await api(`/api/v1/answer-sheets/${JP}/public`, jsonReq("PATCH", 1001, "{bad"))).status, 400);
    assert.equal((await api("/api/v1/answer-sheets/import", jsonReq("POST", 1001, "{bad"))).status, 400);
    const jpNow = (await api(`/api/v1/answer-sheets/${JP}`, { headers: as(1001) })).body.data;
    assert.equal(jpNow.version, 2);
    assert.equal(jpNow.isPublic, false);
    console.log("G 非法 JSON 400 PASS");

    // H. 题号校验 400
    const expect400 = async (sections, keyword) => {
      const res = await post(1001, sheetContent(sections));
      assert.equal(res.status, 400, `应 400，实际 ${res.status}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body.code, 400);
      assert.ok(res.body.message.includes(keyword), `message「${res.body.message}」应包含「${keyword}」`);
    };
    await expect400([sec("objective", [{ topicId: 11, tmStart: 1, tmEnd: 3, optionsNum: 4, score: 2 }]), sec("fill", [{ tmStart: 3, tmEnd: 4, score: 2, spaceNum: 1 }])], "题号 3");
    await expect400([sec("objective", [{ topicId: 11, tmStart: 1, tmEnd: 3, optionsNum: 4, score: 2 }, { topicId: 11, tmStart: 2, tmEnd: 4, optionsNum: 4, score: 2 }])], "题号 2");
    await expect400([sec("solve", [{ tmStart: 5, tmEnd: 3, score: 10 }])], "题号范围不合法");
    await expect400([sec("solve", [{ tmStart: 0, tmEnd: 3, score: 10 }])], "题号范围不合法");
    await expect400([sec("solve", [{ tmStart: 1.5, tmEnd: 3, score: 10 }])], "题号范围不合法");
    await expect400([sec("objective", [{ topicId: 11, tmStart: 1, tmEnd: 5, optionsNum: 4, score: 2 }]), essay("cnEssay", 5)], "题号 5");
    await expect400([essay("cnEssay", 0)], "作文题号不合法");
    await expect400([sec("solve", [{ tmStart: 1, tmEnd: 20000, score: 10 }])], "范围过大");
    const valid = await post(1001, sheetContent([sec("objective", [{ topicId: 11, tmStart: 1, tmEnd: 5, optionsNum: 4, score: 2 }]), essay("cnEssay", 6)]));
    assert.equal(valid.status, 200);
    await cleanup(1001, valid.body.data.id);
    const badPut = await api(`/api/v1/answer-sheets/${JP}`, form(1001, 2, { ...jp.content, sections: [sec("objective", [{ topicId: 11, tmStart: 1, tmEnd: 3, optionsNum: 4, score: 2 }, { topicId: 11, tmStart: 2, tmEnd: 4, optionsNum: 4, score: 2 }])] }));
    assert.equal(badPut.status, 400);
    const jpFinal = (await api(`/api/v1/answer-sheets/${JP}`, { headers: as(1001) })).body.data;
    assert.equal(jpFinal.version, 2);
    assert.equal(jpFinal.content.sections.length, 6);
    console.log("H 题号校验 PASS");

    // I. 导入归属与校验
    const imp = await api("/api/v1/answer-sheets/import", jsonReq("POST", 1002, { sheets: [sheetContent([], { title: "导入卷" })] }));
    assert.equal(imp.status, 200);
    assert.equal(imp.body.data.imported, 1);
    const impId = imp.body.data.ids[0];
    const impDetail = await api(`/api/v1/answer-sheets/${impId}`, { headers: as(1002) });
    assert.equal(impDetail.status, 200);
    assert.equal(impDetail.body.data.creatorId, 1002);
    assert.equal(impDetail.body.data.mine, true);
    assert.equal((await api(`/api/v1/answer-sheets/${impId}`, { headers: as(1001) })).status, 403);
    const badImp = await api("/api/v1/answer-sheets/import", jsonReq("POST", 1002, { sheets: [sheetContent([sec("solve", [{ tmStart: 3, tmEnd: 1, score: 10 }])])] }));
    assert.equal(badImp.status, 400);
    await cleanup(1002, impId);
    console.log("I 导入归属与校验 PASS");

    console.log("auth-validation-check PASS");
  })().catch((error) => { console.error(error); process.exit(1); });
  ```

  运行：
  ```bash
  node ../pm-verify/auth-validation-check.cjs
  ```
  预期：FAIL 在 A（`scope=mine` 返回了 3 条，含英语）。

- [ ] **步骤 3：新增 `src/lib/requestUser.ts`**

  ```ts
  import { MOCK_USER_HEADER, findMockTeacher, type MockTeacherAccount } from "@/lib/mockAuth";

  /** 从 X-User-Id 解析当前教师；缺省/未知回落为张老师（1001），与前端一致 */
  export function getRequestUser(request: Request): MockTeacherAccount {
    return findMockTeacher(request.headers.get(MOCK_USER_HEADER));
  }
  ```

- [ ] **步骤 4：新增 `src/lib/sheetValidation.ts`**

  导出 `export function validateSheetContent(content: unknown): string | null`（合法返回 `null`，否则返回错误信息）。规则与**确切文案**：
  - `content` 不是非数组对象 → `"content 格式不正确"`；`content.sections` 不是数组 → `"content.sections 必须是数组"`。
  - 每个 section（索引 `i`）不是对象 → `` `第 ${i + 1} 个大题格式不正确` ``；提示名 `title = typeof section.title === "string" && section.title.trim() ? section.title.trim() : \`第 ${i + 1} 个大题\``。
  - 有非空 `essay` 对象：`essay.tmId` 必须是 `typeof === "number" && Number.isInteger && >= 1`，否则 `` `大题「${title}」作文题号不合法` ``，题号集合为该 `tmId`。
  - 否则必须有非空 `stages` 数组：没有时，`type` 为 `cnEssay`/`enEssay` → `` `大题「${title}」缺少作文配置（essay）` ``，其余 → `` `大题「${title}」缺少题号区段（stages）` ``。
  - 每个 stage（索引 `j`）必须是对象；`tmStart`、`tmEnd` 必须满足 `typeof === "number" && Number.isInteger && >= 1` 且 `tmStart <= tmEnd`，否则 `` `大题「${title}」第 ${j + 1} 段题号范围不合法：${tmStart}~${tmEnd}` ``（非法时用 `String(stage.tmStart)` 之类输出原值即可）；`tmEnd - tmStart + 1 > 10000` → `` `大题「${title}」题号范围过大` ``（先判区间长度再展开）。
  - 用 `Map<number, string>`（题号 → 大题名）记录全卷已见题号：重复时 `seen.get(tm) === title` → `` `题号 ${tm} 在「${title}」中重复` ``，否则 → `` `题号 ${tm} 重复（「${seen.get(tm)}」与「${title}」）` ``。
  - `sections: []` 合法。

- [ ] **步骤 5：`sheetStore.ts` 增加归属与 `mine` 计算**

  ```ts
  export function ownerIdOf(record: RawSheetRecord): number {
    const id = record.contentJson?.creatorId;
    return typeof id === "number" ? id : 1001;
  }
  ```
  `toSummaryVO` 签名改为 `toSummaryVO(record: RawSheetRecord, userId: number)`，`mine: ownerIdOf(record) === userId`；
  `toDetailVO` 签名改为 `toDetailVO(record: RawSheetRecord, userId: number)`，内部 `...toSummaryVO(record, userId)`。
  所有路由调用点传 `user.userId`。

- [ ] **步骤 6：逐路由实现权限与校验（所有路由开头 `const user = getRequestUser(request);`）**

  **`GET /api/v1/answer-sheets`**：`scope === "public"` 过滤 `isPublic`；否则（`mine`）过滤 `ownerIdOf(record) === user.userId`；映射 `toSummaryVO(record, user.userId)`。

  **`POST /api/v1/answer-sheets`**：
  1. `let body; try { body = await request.json(); } catch { return apiError(400, "请求体不是合法的 JSON"); }`
  2. body 不是非数组对象 → `apiError(400, "请求体格式不正确")`
  3. `const invalid = validateSheetContent(body.content); if (invalid) return apiError(400, invalid);`
  4. `const content: AnswerSheet = { ...body.content, creator: user.nickName, creatorId: user.userId };`
  5. `createNewRecord(body.title || content.title || "未命名答题卡", content)`，失败 `apiError(500, "保存失败，请稍后重试")`；返回 `toDetailVO(record, user.userId)`。

  **`GET /api/v1/answer-sheets/[id]`**：不存在或已删除 → 404；`const mine = ownerIdOf(record) === user.userId; if (!mine && !record.contentJson?.isPublic) return apiError(403, "无权查看该答题卡");` 返回 `toDetailVO(record, user.userId)`。

  **`PUT /api/v1/answer-sheets/[id]`** 检查顺序：
  1. `!record || record.deleted === 1 || !record.contentJson` → 404 `答题卡不存在`。
  2. `ownerIdOf(record) !== user.userId` → `apiError(403, "无权修改他人的答题卡")`。
  3. `request.formData()` 包 try/catch → `apiError(400, "请求体格式不正确")`。
  4. baseVersion 校验（任务 3 已实现：缺/非法 400，不一致 409）。
  5. 解析 content/layout：
     ```ts
     const contentRaw = formData.get("content");
     if (typeof contentRaw !== "string" || contentRaw === "") return apiError(400, "缺少 content");
     let content: AnswerSheet;
     try { content = JSON.parse(contentRaw) as AnswerSheet; } catch { return apiError(400, "content 不是合法的 JSON"); }
     const layoutRaw = formData.get("layout");
     let layout: AnswerSheetLayout | null = null;
     if (typeof layoutRaw === "string" && layoutRaw !== "") {
       try { layout = JSON.parse(layoutRaw) as AnswerSheetLayout; } catch { return apiError(400, "layout 不是合法的 JSON"); }
     }
     ```
  6. `const invalid = validateSheetContent(content); if (invalid) return apiError(400, invalid);`
  7. 防篡改（以当前记录为准）：
     ```ts
     content = {
       ...content,
       id,
       creator: record.contentJson.creator,
       creatorId: ownerIdOf(record),
       isPublic: record.contentJson.isPublic,
     };
     ```
  8. 不可变更新 `version: record.version + 1` + `mutateStore`（任务 3 已写），失败 500；返回 `toDetailVO(nextRecord, user.userId)`。

  **`DELETE /api/v1/answer-sheets/[id]`**：`!record || record.deleted === 1` → 404 `答题卡不存在`；非本人 → `apiError(403, "无权删除他人的答题卡")`；`mutateStore` 置 `deleted: 1`（失败 500）；返回 `{ code: 200, message: "ok", data: true }`。

  **`PATCH /api/v1/answer-sheets/[id]/public`**：`!record || record.deleted === 1 || !record.contentJson` → 404；非本人 → `apiError(403, "无权修改他人答题卡的公开状态")`；`request.json()` try/catch → `apiError(400, "请求体不是合法的 JSON")`；body 非对象 → `apiError(400, "请求体格式不正确")`；其余同任务 3（返回 `toSummaryVO(nextRecord, user.userId)`）。

  **`POST /api/v1/answer-sheets/[id]/clone`**：不存在/已删/contentJson 空 → 404；`const mine = ownerIdOf(record) === user.userId; if (!mine && !record.contentJson.isPublic) return apiError(403, "无权复用未公开的答题卡");`；深拷贝 `const copy = JSON.parse(JSON.stringify(record.contentJson)) as AnswerSheet;`；`const title = `${record.contentJson.title || "未命名答题卡"}（副本）`;`；`const clonedContent: AnswerSheet = { ...copy, title, isPublic: false, creator: user.nickName, creatorId: user.userId };`；`createNewRecord(title, clonedContent)`；返回 `toDetailVO(cloned, user.userId)`。

  **`POST /api/v1/answer-sheets/import`**：`request.json()` try/catch → 400；body 非对象或 `!Array.isArray(body.sheets)` → `apiError(400, "sheets 必须是数组")`；逐份 `validateSheetContent(sheet)`，失败 → `apiError(400, \`第 ${i + 1} 份：${invalid}\`)`；每份 `{ ...sheet, creator: user.nickName, creatorId: user.userId }`；`createNewRecords(items)`（失败 500）；返回 `{ imported, ids }`。

- [ ] **步骤 7：运行权限与校验测试（TDD 绿）**

  ```bash
  node ../pm-verify/auth-validation-check.cjs
  ```
  预期依次出现 `A … PASS` 到 `I … PASS` 与 `auth-validation-check PASS`。

- [ ] **步骤 8：回归验证（分页 + 持久化）**

  先重置种子并重启 dev server：
  ```bash
  git checkout 7e49a93 -- data/answer_sheet_export.jsonl
  ```
  然后依次运行：
  ```bash
  node ../pm-verify/layout-check.cjs                 # 验证任务 4 后 张老师/李老师 各自可保存，分页仍为 2 页
  node ../pm-verify/persistence-check.cjs phase1
  ```
  重启 dev server 后：
  ```bash
  node ../pm-verify/persistence-check.cjs phase2
  ```
  预期：`layout-check PASS`（英语用 `mockUser: 1002` 保存成功）；`persistence phase1 PASS`、`phase2 PASS`（无请求头默认张老师，409 并发仍成立）。

- [ ] **步骤 9：收尾还原 + 类型检查 + Commit（任务 4）**

  ```bash
  git checkout 7e49a93 -- data/answer_sheet_export.jsonl
  npx -y pnpm@10 type-check
  git status --short   # 只应有本任务的源码文件改动
  git add src/lib/requestUser.ts src/lib/sheetValidation.ts src/lib/sheetStore.ts src/app/api/v1/answer-sheets/route.ts src/app/api/v1/answer-sheets/[id]/route.ts src/app/api/v1/answer-sheets/[id]/public/route.ts src/app/api/v1/answer-sheets/[id]/clone/route.ts src/app/api/v1/answer-sheets/import/route.ts
  git commit -m "feat: 多教师权限隔离与输入防御校验（任务4）

  Co-Authored-By: Claude Code <noreply@anthropic.com>"
  ```
  预期：type-check 无错误。

---

## 收尾验证（不新增 commit）

- [ ] 关闭正在运行的 dev server。
- [ ] `git status --short` 输出为空；`data/answer_sheet_export.jsonl` 与基线一致（`git diff 7e49a93 -- data/answer_sheet_export.jsonl` 无输出）。
- [ ] `git log --oneline` 应为 7 条：基线 → 设计文档 → 实现计划 → 任务1 → 任务2 → 任务3 → 任务4。
- [ ] 最终 `npx -y pnpm@10 type-check` 退出码 0。
- [ ] 若需要再演示：重置种子后重启 dev server，按 README 的四个任务手工走查一遍（列表 3 份卷可见、编辑有题目、分数汇总 150、日语 2 页可保存、重启数据保留、切李老师看/复用/403 行为）。
