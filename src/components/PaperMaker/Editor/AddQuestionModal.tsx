"use client";

import React, { useEffect, useMemo, useState } from "react";
import { App, Checkbox, Modal, Select, Space } from "antd";
import { MinusCircleOutlined, PlusCircleOutlined } from "@ant-design/icons";
import NumberField from "../NumberField";
import { OBJECTIVE_TOPICS, SECTION_LABEL } from "../constants";
import type {
  AnswerSheet,
  EssayConfig,
  FillStage,
  ObjectiveStage,
  ObjectiveTopicId,
  OptionalStage,
  SectionType,
  SheetSection,
  SolveStage,
} from "../types";
import {
  createId,
  defaultSectionTitle,
  keepNumber,
  nextQuestionStart,
  nextSectionIndexName,
  optionalRulesForCount,
  parseSelectRule,
  scoreLimit,
  sectionScore,
  syncFillItemContents,
  validateQuestionRange,
} from "../utils";

type Props = {
  open: boolean;
  type: SectionType | null;
  sheet: AnswerSheet;
  editing?: SheetSection | null;
  onCancel: () => void;
  onOk: (section: SheetSection) => void;
};

type ObjRow = ObjectiveStage;
type FillRow = FillStage;
type SolveRow = SolveStage;
type OptRow = OptionalStage;

const AddQuestionModal: React.FC<Props> = ({ open, type, sheet, editing, onCancel, onOk }) => {
  const { message } = App.useApp();
  const start = nextQuestionStart(sheet);
  const [objRows, setObjRows] = useState<ObjRow[]>([]);
  const [fillRows, setFillRows] = useState<FillRow[]>([]);
  const [solveRows, setSolveRows] = useState<SolveRow[]>([]);
  const [optRows, setOptRows] = useState<OptRow[]>([]);
  const [groupNum, setGroupNum] = useState(5);
  const [rowCount, setRowCount] = useState(1);
  const [showDetailScore, setShowDetailScore] = useState(false);
  const [needUnderline, setNeedUnderline] = useState(false);
  const [underlineRows, setUnderlineRows] = useState(6);
  const [essay, setEssay] = useState<EssayConfig>({ tmId: start, score: 60, wordCount: 800, rowCount: 15 });

  useEffect(() => {
    if (!open || !type) return;
    const next = editing
      ? nextQuestionStart({ ...sheet, sections: sheet.sections.filter((s) => s.id !== editing.id) })
      : start;

    if (editing) {
      setShowDetailScore(editing.showDetailScore);
      setNeedUnderline(Boolean(editing.needUnderline));
      setUnderlineRows(editing.underlineRows || 6);
      setGroupNum(editing.groupNum || 5);
      setRowCount(editing.rowCount || 1);
      if (editing.essay) setEssay({ ...editing.essay });
      if (type === "objective") setObjRows((editing.stages as ObjRow[]) || []);
      if (type === "fill") setFillRows((editing.stages as FillRow[]) || []);
      if (type === "solve") setSolveRows((editing.stages as SolveRow[]) || []);
      if (type === "optional") setOptRows((editing.stages as OptRow[]) || []);
      return;
    }

    setShowDetailScore(false);
    setNeedUnderline(false);
    setUnderlineRows(6);
    setGroupNum(5);
    setRowCount(1);
    setEssay({ tmId: next, score: type === "cnEssay" ? 60 : 15, wordCount: 800, rowCount: 15 });
    setObjRows([{ topicId: 11, tmStart: next, tmEnd: next + 4, optionsNum: 4, score: 2 }]);
    setFillRows([{ tmStart: next, tmEnd: next, score: 2, spaceNum: 1 }]);
    setSolveRows([{ tmStart: next, tmEnd: next, score: 8 }]);
    setOptRows([{ tmStart: next, tmEnd: next + 2, score: 10, selectRule: "3选1", fillingType: 1 }]);
  }, [open, type, editing, sheet, start]);

  const title = useMemo(() => {
    if (!type) return "添加题目";
    return editing ? `编辑${SECTION_LABEL[type]}` : `添加${SECTION_LABEL[type]}`;
  }, [type, editing]);

  const buildSection = (): SheetSection | null => {
    if (!type) return null;
    const base: SheetSection = {
      id: editing?.id || createId(),
      type,
      title: editing?.title || defaultSectionTitle(type),
      indexName: editing?.indexName || nextSectionIndexName(sheet.sections.filter((s) => s.id !== editing?.id)),
      showDetailScore,
      halfScore: editing?.halfScore || false,
      groupNum,
      rowCount,
      needUnderline,
      underlineRows,
      itemHeights: editing?.itemHeights,
      itemContents: editing?.itemContents,
    };

    const exclude = editing?.id;
    const checkRange = (rows: Array<{ tmStart: number; tmEnd: number }>) => {
      for (const row of rows) {
        const err = validateQuestionRange(sheet, row.tmStart, row.tmEnd, exclude);
        if (err) return err;
      }
      const seen = new Set<number>();
      for (const row of rows) {
        for (let i = row.tmStart; i <= row.tmEnd; i += 1) {
          if (seen.has(i)) return `题号 ${i} 在本次添加中重复`;
          seen.add(i);
        }
      }
      return null;
    };

    if (type === "objective") {
      const err = checkRange(objRows);
      if (err) {
        message.warning(err);
        return null;
      }
      for (const row of objRows) {
        if (row.topicId !== 10 && (!Number.isInteger(row.optionsNum) || row.optionsNum < 1 || row.optionsNum > 26)) {
          message.warning("选项个数须为 1～26 的整数");
          return null;
        }
      }
      base.stages = objRows.map((r) => ({
        ...r,
        optionsNum: r.topicId === 10 ? 2 : Math.floor(r.optionsNum),
      }));
    } else if (type === "fill") {
      const err = checkRange(fillRows);
      if (err) {
        message.warning(err);
        return null;
      }
      base.stages = fillRows;
      base.itemContents = syncFillItemContents(editing?.itemContents, fillRows);
    } else if (type === "solve") {
      const err = checkRange(solveRows);
      if (err) {
        message.warning(err);
        return null;
      }
      base.stages = solveRows;
    } else if (type === "optional") {
      const err = checkRange(optRows);
      if (err) {
        message.warning(err);
        return null;
      }
      for (const row of optRows) {
        const count = Math.max(0, row.tmEnd - row.tmStart + 1);
        if (count < 2) {
          message.warning("选做题至少需要 2 道题");
          return null;
        }
        const parsed = parseSelectRule(row.selectRule);
        if (parsed.total !== count) {
          message.warning(`选做规则须与题量一致，当前为 ${count} 题，请选择「${count}选N」`);
          return null;
        }
        if (parsed.pick >= count) {
          message.warning("选做题选择数量必须小于题目总数");
          return null;
        }
      }
      base.stages = optRows;
    } else {
      const err = validateQuestionRange(sheet, essay.tmId, essay.tmId, exclude);
      if (err) {
        message.warning(err);
        return null;
      }
      base.essay = { ...essay };
      if (type === "enEssay" && editing?.essay && editing.essay.tmId !== essay.tmId && editing.itemContents?.[editing.essay.tmId]) {
        const itemContents = { ...editing.itemContents };
        itemContents[essay.tmId] = itemContents[editing.essay.tmId];
        delete itemContents[editing.essay.tmId];
        base.itemContents = itemContents;
      }
    }

    const draft: AnswerSheet = {
      ...sheet,
      sections: [...sheet.sections.filter((s) => s.id !== base.id), base],
    };
    if (sectionScore(base) > scoreLimit(draft) && (type === "solve" || type === "fill" || type === "optional" || type === "cnEssay" || type === "enEssay")) {
      message.warning(`添加的题目总分不得超过${scoreLimit(draft)}分`);
      return null;
    }
    return base;
  };

  const handleOk = () => {
    const section = buildSection();
    if (!section) return;
    onOk(section);
  };

  const tip = (
    <div style={{ marginBottom: 12, lineHeight: 1.7 }}>
      {type === "objective" && (
        <>
          <div>1. 客观题包括单选题、多选题、判断题</div>
          <div>2. 添加题目时需要保证题号不重复，同时需要进行题目分数的设置</div>
          <div>
            3. 客观题默认一组{" "}
            <Select
              size="small"
              style={{ width: 88 }}
              value={groupNum}
              onChange={setGroupNum}
              options={Array.from({ length: 10 }, (_, i) => ({ label: `${i + 1} 题`, value: i + 1 }))}
            />
            ，可进行自行调整
          </div>
        </>
      )}
      {type === "fill" && (
        <>
          <div>1. 添加题目时需要保证题号不重复，同时需要进行题目分数的设置</div>
          <div>
            3. 填空题默认一行{" "}
            <Select
              size="small"
              style={{ width: 88 }}
              value={rowCount}
              onChange={setRowCount}
              options={[1, 2, 3, 4, 5].map((n) => ({ label: `${n} 题`, value: n }))}
            />
            ，可进行自行调整
          </div>
        </>
      )}
      {(type === "solve" || type === "cnEssay" || type === "enEssay") && (
        <div>1. 添加题目时需要保证题号不重复，同时需要进行题目分数的设置</div>
      )}
      {type === "optional" && (
        <>
          <div>1. 添加题目时需要保证题号不重复，同时需要进行题目分数的设置</div>
          <div>2. 选做规则须与题号范围一致，例如 1～3 题对应「3选1 / 3选2」；大题总分按实际选做数量计算</div>
        </>
      )}
      <div style={{ color: "#cf1322", fontSize: 12, marginTop: 4 }}>
        注：新增时大题题号进行自动排列，若需要在同个大题下进行题目添加，请在已添加题目内进行编辑
        {type !== "objective" && (
          <div>添加的题目总分不得超过{scoreLimit(sheet)}分</div>
        )}
      </div>
    </div>
  );

  return (
    <Modal title={title} open={open} onCancel={onCancel} onOk={handleOk} width={820} destroyOnHidden>
      {tip}

      {type === "objective" &&
        objRows.map((row, idx) => (
          <Space key={idx} style={{ display: "flex", marginBottom: 8 }} wrap>
            <Select
              style={{ width: 100 }}
              value={row.topicId}
              options={OBJECTIVE_TOPICS.map((t) => ({ value: t.topicId, label: t.topicName }))}
              onChange={(topicId: ObjectiveTopicId) => {
                const next = [...objRows];
                next[idx] = { ...row, topicId, optionsNum: topicId === 10 ? 2 : row.optionsNum };
                setObjRows(next);
              }}
            />
            <span>从</span>
            <NumberField label="起始题号" min={1} value={row.tmStart} onChange={(v) => {
              const next = [...objRows];
              next[idx] = { ...row, tmStart: keepNumber(v, row.tmStart) };
              setObjRows(next);
            }} />
            <span>到</span>
            <NumberField label="结束题号" min={1} value={row.tmEnd} onChange={(v) => {
              const next = [...objRows];
              next[idx] = { ...row, tmEnd: keepNumber(v, row.tmEnd) };
              setObjRows(next);
            }} />
            <span>题，选项</span>
            <NumberField
              label="选项个数"
              min={1}
              disabled={row.topicId === 10}
              value={row.optionsNum}
              onChange={(v) => {
                const next = [...objRows];
                next[idx] = { ...row, optionsNum: keepNumber(v, row.optionsNum) };
                setObjRows(next);
              }}
            />
            <span>个，每题</span>
            <NumberField label="每题分数" min={0.5} step={0.5} value={row.score} onChange={(v) => {
              const next = [...objRows];
              next[idx] = { ...row, score: keepNumber(v, row.score) };
              setObjRows(next);
            }} />
            <span>分</span>
            <PlusCircleOutlined onClick={() => setObjRows([...objRows, { ...row, tmStart: row.tmEnd + 1, tmEnd: row.tmEnd + 1 }])} />
            {idx > 0 && <MinusCircleOutlined onClick={() => setObjRows(objRows.filter((_, i) => i !== idx))} />}
          </Space>
        ))}

      {type === "fill" &&
        fillRows.map((row, idx) => (
          <Space key={idx} style={{ display: "flex", marginBottom: 8 }} wrap>
            <span>从</span>
            <NumberField label="起始题号" min={1} value={row.tmStart} onChange={(v) => {
              const next = [...fillRows];
              next[idx] = { ...row, tmStart: keepNumber(v, row.tmStart) };
              setFillRows(next);
            }} />
            <span>到</span>
            <NumberField label="结束题号" min={1} value={row.tmEnd} onChange={(v) => {
              const next = [...fillRows];
              next[idx] = { ...row, tmEnd: keepNumber(v, row.tmEnd) };
              setFillRows(next);
            }} />
            <span>题，每题</span>
            <NumberField label="每题分数" min={0.5} step={0.5} value={row.score} onChange={(v) => {
              const next = [...fillRows];
              next[idx] = { ...row, score: keepNumber(v, row.score) };
              setFillRows(next);
            }} />
            <span>分，每题</span>
            <NumberField label="每题空数" min={1} value={row.spaceNum} onChange={(v) => {
              const next = [...fillRows];
              next[idx] = { ...row, spaceNum: keepNumber(v, row.spaceNum) };
              setFillRows(next);
            }} />
            <span>空</span>
            <PlusCircleOutlined onClick={() => setFillRows([...fillRows, { ...row, tmStart: row.tmEnd + 1, tmEnd: row.tmEnd + 1 }])} />
            {idx > 0 && <MinusCircleOutlined onClick={() => setFillRows(fillRows.filter((_, i) => i !== idx))} />}
          </Space>
        ))}

      {type === "solve" &&
        solveRows.map((row, idx) => (
          <Space key={idx} style={{ display: "flex", marginBottom: 8 }} wrap>
            <span>从</span>
            <NumberField label="起始题号" min={1} value={row.tmStart} onChange={(v) => {
              const next = [...solveRows];
              next[idx] = { ...row, tmStart: keepNumber(v, row.tmStart) };
              setSolveRows(next);
            }} />
            <span>到</span>
            <NumberField label="结束题号" min={1} value={row.tmEnd} onChange={(v) => {
              const next = [...solveRows];
              next[idx] = { ...row, tmEnd: keepNumber(v, row.tmEnd) };
              setSolveRows(next);
            }} />
            <span>题，每题</span>
            <NumberField label="每题分数" min={0.5} step={0.5} value={row.score} onChange={(v) => {
              const next = [...solveRows];
              next[idx] = { ...row, score: keepNumber(v, row.score) };
              setSolveRows(next);
            }} />
            <span>分</span>
            <PlusCircleOutlined onClick={() => setSolveRows([...solveRows, { ...row, tmStart: row.tmEnd + 1, tmEnd: row.tmEnd + 1 }])} />
            {idx > 0 && <MinusCircleOutlined onClick={() => setSolveRows(solveRows.filter((_, i) => i !== idx))} />}
          </Space>
        ))}

      {type === "optional" &&
        optRows.map((row, idx) => (
          <Space key={idx} style={{ display: "flex", marginBottom: 8 }} wrap>
            <span>从</span>
            <NumberField label="起始题号" min={1} value={row.tmStart} onChange={(v) => {
              const next = [...optRows];
              const tmStart = keepNumber(v, row.tmStart);
              const count = Math.max(2, row.tmEnd - tmStart + 1);
              const rules = optionalRulesForCount(count);
              next[idx] = { ...row, tmStart, selectRule: rules.includes(row.selectRule) ? row.selectRule : rules[0] };
              setOptRows(next);
            }} />
            <span>到</span>
            <NumberField label="结束题号" min={1} value={row.tmEnd} onChange={(v) => {
              const next = [...optRows];
              const tmEnd = keepNumber(v, row.tmEnd);
              const count = Math.max(2, tmEnd - row.tmStart + 1);
              const rules = optionalRulesForCount(count);
              next[idx] = { ...row, tmEnd, selectRule: rules.includes(row.selectRule) ? row.selectRule : rules[0] };
              setOptRows(next);
            }} />
            <span>题，每题</span>
            <NumberField label="每题分数" min={0.5} step={0.5} value={row.score} onChange={(v) => {
              const next = [...optRows];
              next[idx] = { ...row, score: keepNumber(v, row.score) };
              setOptRows(next);
            }} />
            <span>分，选做规则</span>
            <Select
              style={{ width: 90 }}
              value={row.selectRule}
              options={optionalRulesForCount(Math.max(2, row.tmEnd - row.tmStart + 1)).map((r) => ({ value: r, label: r }))}
              onChange={(selectRule) => {
                const next = [...optRows];
                next[idx] = { ...row, selectRule };
                setOptRows(next);
              }}
            />
            <span>填涂区域</span>
            <Select
              style={{ width: 130 }}
              value={row.fillingType}
              options={[
                { value: 1, label: "单填涂区" },
                { value: 2, label: "多填涂区" },
                { value: 3, label: "每题独立填涂" },
              ]}
              onChange={(fillingType) => {
                const next = [...optRows];
                next[idx] = { ...row, fillingType };
                setOptRows(next);
              }}
            />
            <PlusCircleOutlined onClick={() => setOptRows([...optRows, { ...row, tmStart: row.tmEnd + 1, tmEnd: row.tmEnd + 1 }])} />
            {idx > 0 && <MinusCircleOutlined onClick={() => setOptRows(optRows.filter((_, i) => i !== idx))} />}
          </Space>
        ))}

      {type === "cnEssay" && (
        <div>
          <Space wrap>
            <span>作文为第</span>
            <NumberField label="作文题号" min={1} value={essay.tmId} onChange={(v) => setEssay({ ...essay, tmId: keepNumber(v, essay.tmId) })} />
            <span>题，总字数为</span>
            <NumberField label="作文总字数" min={100} step={50} value={essay.wordCount} onChange={(v) => setEssay({ ...essay, wordCount: keepNumber(v, essay.wordCount || 800) })} />
            <span>字，满分为</span>
            <NumberField label="作文满分" min={0.5} step={0.5} value={essay.score} onChange={(v) => setEssay({ ...essay, score: keepNumber(v, essay.score) })} />
            <span>分</span>
          </Space>
          <div style={{ marginTop: 12 }}>
            <Space wrap>
              <span>选填：字数标记每</span>
              <NumberField label="字数标记间隔" optional min={0} value={essay.markCount} onChange={(v) => setEssay({ ...essay, markCount: Number(v) || undefined })} />
              <span>个字显示一个，最少字数显示</span>
              <NumberField label="最少字数" optional min={0} value={essay.minCount} onChange={(v) => setEssay({ ...essay, minCount: Number(v) || undefined })} />
              <span>字</span>
            </Space>
          </div>
          <div style={{ marginTop: 12 }}>
            <Checkbox checked={essay.isOptional} onChange={(e) => setEssay({ ...essay, isOptional: e.target.checked })}>
              是否选做
            </Checkbox>
            {essay.isOptional && (
              <Space>
                <NumberField label="选做题数" min={2} value={essay.xzNum || 2} onChange={(v) => setEssay({ ...essay, xzNum: keepNumber(v, essay.xzNum || 2) })} />
                <span>选1</span>
              </Space>
            )}
          </div>
        </div>
      )}

      {type === "enEssay" && (
        <div>
          <Space wrap>
            <span>作文为第</span>
            <NumberField label="作文题号" min={1} value={essay.tmId} onChange={(v) => setEssay({ ...essay, tmId: keepNumber(v, essay.tmId) })} />
            <span>题，总行数为</span>
            <NumberField label="作文总行数" min={4} value={essay.rowCount} onChange={(v) => setEssay({ ...essay, rowCount: keepNumber(v, essay.rowCount || 12) })} />
            <span>行，满分为</span>
            <NumberField label="作文满分" min={0.5} step={0.5} value={essay.score} onChange={(v) => setEssay({ ...essay, score: keepNumber(v, essay.score) })} />
            <span>分</span>
          </Space>
          <div style={{ marginTop: 12 }}>
            <Checkbox checked={essay.isOptional} onChange={(e) => setEssay({ ...essay, isOptional: e.target.checked })}>
              是否选做
            </Checkbox>
            {essay.isOptional && (
              <Space>
                <NumberField label="选做题数" min={2} value={essay.xzNum || 2} onChange={(v) => setEssay({ ...essay, xzNum: keepNumber(v, essay.xzNum || 2) })} />
                <span>选1</span>
              </Space>
            )}
          </div>
        </div>
      )}

      {/* 客观题卡面同样按 showDetailScore 在题后显示「(n分)」，所以所有题型都要能开关 */}
      {type && (
        <div style={{ marginTop: 16 }}>
          <Checkbox checked={showDetailScore} onChange={(e) => setShowDetailScore(e.target.checked)}>
            显示小题分数
          </Checkbox>
          {(type === "solve" || type === "optional") && (
            <>
              <Checkbox checked={needUnderline} onChange={(e) => setNeedUnderline(e.target.checked)}>
                生成解答题横线
              </Checkbox>
              {needUnderline && (
                <Space>
                  <NumberField label="横线行数" min={1} value={underlineRows} onChange={(v) => setUnderlineRows(keepNumber(v, underlineRows))} />
                  <span>行</span>
                </Space>
              )}
            </>
          )}
        </div>
      )}
    </Modal>
  );
};

export default AddQuestionModal;
