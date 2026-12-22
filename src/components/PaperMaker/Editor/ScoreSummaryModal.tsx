"use client";

import React, { useMemo } from "react";
import { Button, Modal, Table, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import NumberField from "../NumberField";
import { OBJECTIVE_TOPICS, SECTION_LABEL } from "../constants";
import type { AnswerSheet, SheetSection } from "../types";
import {
  formatSectionHeading,
  isObjectiveStage,
  isOptionalStage,
  parseSelectRule,
  sectionQuestionIds,
  sectionScore,
  sheetTotalScore,
  trimScore,
} from "../utils";

type Row = {
  key: string;
  section: SheetSection;
  heading: string;
  /** 每个题号段一行说明，如「1-5 单选题 每题 2 分」 */
  details: string[];
  count: number;
  score: number;
};

function rangeText(tmStart: number, tmEnd: number) {
  return tmStart === tmEnd ? `第 ${tmStart} 题` : `第 ${tmStart}-${tmEnd} 题`;
}

function sectionDetails(section: SheetSection): string[] {
  if (section.essay) return [`第 ${section.essay.tmId} 题 满分 ${trimScore(Number(section.essay.score) || 0)} 分`];
  const lines = (section.stages ?? []).map((stage) => {
    const topic = isObjectiveStage(stage)
      ? ` ${OBJECTIVE_TOPICS.find((t) => t.topicId === stage.topicId)?.topicName || ""}`
      : "";
    return `${rangeText(stage.tmStart, stage.tmEnd)}${topic} 每题 ${trimScore(Number(stage.score) || 0)} 分`;
  });
  if (section.type === "optional") {
    const ids = sectionQuestionIds(section);
    const rule = section.stages?.find(isOptionalStage)?.selectRule;
    const pick = Math.max(1, Math.min(ids.length || 1, parseSelectRule(rule).pick || 1));
    lines.push(`${rule || `${ids.length}选${pick}`}，按 ${pick} 题计分`);
  }
  return lines;
}

/** 与目标总分的比较结果；没设目标时为空 */
export function targetDiffText(total: number, target?: number): { color: string; text: string } | null {
  if (!target) return null;
  const diff = Math.round((total - target) * 10) / 10;
  if (diff === 0) return { color: "success", text: "与目标总分一致" };
  return diff < 0
    ? { color: "warning", text: `比目标总分少 ${trimScore(-diff)} 分` }
    : { color: "error", text: `比目标总分多 ${trimScore(diff)} 分` };
}

type Props = {
  open: boolean;
  sheet: AnswerSheet;
  readonly?: boolean;
  onClose: () => void;
  onTargetChange: (target: number | undefined) => void;
  onEditSection: (sectionId: string) => void;
};

/** 分数汇总：逐大题核对题号段、分值和小计，并与目标总分比对，用于确认分数分配 */
const ScoreSummaryModal: React.FC<Props> = ({ open, sheet, readonly, onClose, onTargetChange, onEditSection }) => {
  const rows = useMemo<Row[]>(
    () =>
      sheet.sections.map((section) => ({
        key: section.id,
        section,
        heading: formatSectionHeading(section, false),
        details: sectionDetails(section),
        count: sectionQuestionIds(section).length,
        score: sectionScore(section),
      })),
    [sheet.sections],
  );

  const total = sheetTotalScore(sheet);
  const objective = rows.filter((r) => r.section.type === "objective");
  const subjective = rows.filter((r) => r.section.type !== "objective");
  const sum = (list: Row[], pick: (r: Row) => number) =>
    list.reduce((s, r) => s + Math.round(pick(r) * 100), 0) / 100;
  const target = sheet.settings.targetScore;
  const diff = targetDiffText(total, target);

  const columns: ColumnsType<Row> = [
    {
      title: "大题",
      dataIndex: "heading",
      width: 200,
      render: (heading: string, row) => (
        <div>
          <div>{heading}</div>
          <div className="text-[12px] text-[#999999]">{SECTION_LABEL[row.section.type]}</div>
        </div>
      ),
    },
    {
      title: "分值明细",
      dataIndex: "details",
      render: (details: string[]) => (
        <div className="leading-[22px]">
          {details.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>
      ),
    },
    { title: "题数", dataIndex: "count", width: 64, align: "right" },
    {
      title: "小计",
      dataIndex: "score",
      width: 80,
      align: "right",
      render: (score: number) => <span className="font-semibold">{trimScore(score)} 分</span>,
    },
  ];
  if (!readonly) {
    columns.push({
      title: "",
      key: "action",
      width: 64,
      align: "center",
      render: (_, row) => (
        <Button type="link" size="small" onClick={() => onEditSection(row.section.id)}>
          修改
        </Button>
      ),
    });
  }

  return (
    <Modal
      title="分数汇总"
      open={open}
      onCancel={onClose}
      footer={null}
      width={760}
      // 全局样式把 .ant-modal-wrap 设成 overflow: visible，弹窗整体滚不动，只能让内容区自己滚
      styles={{ body: { maxHeight: "72vh", overflowY: "auto" } }}
    >
      <div className="flex flex-wrap items-center gap-x-[24px] gap-y-[8px] mb-[12px] text-[14px] text-[#1F1F1F]">
        <span>
          试卷总分 <span className="text-[20px] font-semibold text-[#165DFF]">{trimScore(total)}</span> 分
        </span>
        <span className="flex items-center gap-[6px]">
          目标总分
          <NumberField
            label="目标总分"
            optional
            min={0}
            step={0.5}
            style={{ width: 100 }}
            disabled={readonly}
            value={target ?? null}
            placeholder="不设置"
            onChange={(v) => onTargetChange(typeof v === "number" && v > 0 ? v : undefined)}
          />
          分
        </span>
        {diff && <Tag color={diff.color}>{diff.text}</Tag>}
      </div>

      {rows.length === 0 ? (
        <div className="py-[8px] text-[14px] text-[#999999]">暂未添加题目</div>
      ) : (
        <Table<Row>
          size="small"
          bordered
          pagination={false}
          columns={columns}
          dataSource={rows}
          summary={() => (
            <>
              <Table.Summary.Row>
                <Table.Summary.Cell index={0} colSpan={2}>
                  客观题合计
                </Table.Summary.Cell>
                <Table.Summary.Cell index={2} align="right">
                  {sum(objective, (r) => r.count)}
                </Table.Summary.Cell>
                <Table.Summary.Cell index={3} align="right">
                  {trimScore(sum(objective, (r) => r.score))} 分
                </Table.Summary.Cell>
                {!readonly && <Table.Summary.Cell index={4} />}
              </Table.Summary.Row>
              <Table.Summary.Row>
                <Table.Summary.Cell index={0} colSpan={2}>
                  主观题合计
                </Table.Summary.Cell>
                <Table.Summary.Cell index={2} align="right">
                  {sum(subjective, (r) => r.count)}
                </Table.Summary.Cell>
                <Table.Summary.Cell index={3} align="right">
                  {trimScore(sum(subjective, (r) => r.score))} 分
                </Table.Summary.Cell>
                {!readonly && <Table.Summary.Cell index={4} />}
              </Table.Summary.Row>
              <Table.Summary.Row>
                <Table.Summary.Cell index={0} colSpan={2}>
                  <span className="font-semibold">总分</span>
                </Table.Summary.Cell>
                <Table.Summary.Cell index={2} align="right">
                  {sum(rows, (r) => r.count)}
                </Table.Summary.Cell>
                <Table.Summary.Cell index={3} align="right">
                  <span className="font-semibold">{trimScore(total)} 分</span>
                </Table.Summary.Cell>
                {!readonly && <Table.Summary.Cell index={4} />}
              </Table.Summary.Row>
            </>
          )}
        />
      )}
      <div className="mt-[10px] text-[12px] text-[#999999]">
        题数为卡面上的题目数；选做题小计只按需作答的题数计分。
      </div>
    </Modal>
  );
};

export default ScoreSummaryModal;
