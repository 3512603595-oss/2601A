"use client";

import React, { useEffect, useState } from "react";
import { LeftOutlined } from "@ant-design/icons";
// App：恢复手阅模式入口（查看手阅说明）时加回
import { Button, Input, Radio, Tag, Tooltip } from "antd";
import { formatInfoFields, parseInfoFields, type AnswerSheet, type ColumnCount, type SectionType } from "../types";
import { SECTION_LABEL } from "../constants";
import { sectionQuestionIds, sheetTotalScore, trimScore } from "../utils";
import { targetDiffText } from "./ScoreSummaryModal";

type Props = {
  sheet: AnswerSheet;
  readonly?: boolean;
  onBack: () => void;
  onChange: (patch: Partial<AnswerSheet["settings"]>) => void;
  onAdd: (type: SectionType) => void;
  onOpenStructure: () => void;
  onOpenScoreSummary: () => void;
  onPreview: () => void;
  onSave: () => void;
  onDownload: () => void;
  /** 保存中（渲染页图 + 上传） */
  saving?: boolean;
  /** 正在生成 PDF */
  downloading?: boolean;
  /** 不能下载的原因（未保存过 / 有未保存的修改），为空表示可以下载 */
  downloadBlockedReason?: string;
};

const COLUMNS: { value: ColumnCount; label: string; tip: string }[] = [
  { value: 1, label: "一栏", tip: "一栏适用于A4、B5、16K纸张" },
  { value: 2, label: "两栏", tip: "两栏适用于A3、B4、8K纸张" },
  { value: 3, label: "三栏", tip: "三栏适用于A3、B4、8K纸张" },
];

const ADD_TYPES: SectionType[] = ["objective", "fill", "solve", "cnEssay", "enEssay", "optional"];

const SettingsPanel: React.FC<Props> = ({
  sheet,
  readonly,
  onBack,
  onChange,
  onAdd,
  onOpenStructure,
  onOpenScoreSummary,
  onPreview,
  onSave,
  onDownload,
  saving,
  downloading,
  downloadBlockedReason,
}) => {
  // 手阅模式入口注释后暂不使用（恢复「查看手阅说明」时取消注释）
  // const { modal } = App.useApp();
  const s = sheet.settings;
  const disabled = Boolean(readonly);
  const total = sheetTotalScore(sheet);
  const questionCount = sheet.sections.reduce((n, section) => n + sectionQuestionIds(section).length, 0);
  const diff = targetDiffText(total, s.targetScore);
  // 考生信息栏按文本编辑：保留老师正在输入的原文（末尾的空格、空行），只把解析结果写回设置；
  // 外部换卡或撤销导致设置变化、且与当前文本解析结果不同时才覆盖文本
  const [infoText, setInfoText] = useState(() => formatInfoFields(s.infoFields));
  const infoKey = JSON.stringify(s.infoFields);
  useEffect(() => {
    setInfoText((text) => (JSON.stringify(parseInfoFields(text)) === infoKey ? text : formatInfoFields(s.infoFields)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只随字段内容变化
  }, [infoKey]);

  return (
    <aside className="pm-side">
      <div className="pm-side-head">
        <span
          role="button"
          tabIndex={0}
          className="pm-side-back"
          onClick={onBack}
          onKeyDown={(e) => {
            if (e.key === "Enter") onBack();
          }}
        >
          <LeftOutlined style={{ fontSize: 12 }} />
          返回列表
        </span>
        <span className="pm-side-id" title={sheet.id}>
          题卡ID {sheet.id}
        </span>
      </div>

      <div className="pm-side-title">注意事项</div>
      <div className="pm-side-body pm-warn">
        <div>1.为了保证您获取最佳的访问效果，请您使用 chrome浏览器</div>
        <div>2.请务必将浏览器缩放还原为100%（快捷键Ctrl+0）</div>
      </div>

      {/* 手阅模式暂不对用户开放：只保留网阅，入口整栏注释；模式字段与手阅分值上限等功能代码保留，按后续需求恢复。
      <div className="pm-side-title">答题卡模式</div>
      <div className="pm-side-body">
        <Radio.Group disabled={disabled} value={s.mode} onChange={(e) => onChange({ mode: e.target.value })}>
          <Radio value="online">网阅卡</Radio>
          <Radio value="manual">手阅卡</Radio>
        </Radio.Group>
        <a
          className="pm-side-link"
          style={{ marginLeft: 8 }}
          onClick={() =>
            modal.info({
              title: "手阅说明",
              content:
                "手阅卡适用于教师线下批改。三栏手阅时主观题总分不得超过 69.5 分，网阅卡不得超过 99.5 分。请使用 Chrome 并将缩放设为 100% 后下载打印。",
            })
          }
        >
          查看手阅说明
        </a>
      </div>
      */}

      <div className="pm-side-title">答题卡布局</div>
      <div className="pm-side-body">
        <div className="pm-col-list">
          {COLUMNS.map((col) => (
            <div
              key={col.value}
              className={`pm-col-item${s.columns === col.value ? " active" : ""}${disabled ? " is-disabled" : ""}`}
              onClick={() => !disabled && onChange({ columns: col.value })}
            >
              <div className="pm-col-thumb">
                {Array.from({ length: col.value }).map((_, i) => (
                  <span
                    key={i}
                    style={{
                      left: 4 + i * (40 / col.value),
                      width: 40 / col.value - 2,
                    }}
                  />
                ))}
              </div>
              <div>{col.label}</div>
            </div>
          ))}
        </div>
        <div className="pm-side-tip">{COLUMNS.find((c) => c.value === s.columns)?.tip}</div>
      </div>

      <div className="pm-side-title">考号版式</div>
      <div className="pm-side-body">
        <Radio.Group
          disabled={disabled}
          value={s.examNoType}
          onChange={(e) => onChange({ examNoType: e.target.value })}
        >
          <Radio value="ticket">准考证号</Radio>
          <Radio value="barcode">条形码</Radio>
        </Radio.Group>
      </div>

      <div className="pm-side-title">考生信息</div>
      <div className="pm-side-body">
        <Input.TextArea
          disabled={disabled}
          value={infoText}
          autoSize={{ minRows: 2, maxRows: 6 }}
          placeholder="每行一组，字段用空格或逗号分隔"
          onChange={(e) => {
            setInfoText(e.target.value);
            onChange({ infoFields: parseInfoFields(e.target.value) });
          }}
        />
        <div className="pm-side-tip">按回车换行；如「年级 班级 姓名」换行后写「考场号 座位号」。清空则不显示考生信息栏。</div>
      </div>

      <div className="pm-side-title">其他设置</div>
      <div className="pm-side-body">
        <div className="pm-setup-row">
          <div className="pm-setup-label">密封线</div>
          <Radio.Group
            disabled={disabled}
            value={s.showSeal ? "show" : "hide"}
            onChange={(e) => onChange({ showSeal: e.target.value === "show" })}
          >
            <Radio value="show">显示</Radio>
            <Radio value="hide">隐藏</Radio>
          </Radio.Group>
        </div>
        <div className="pm-setup-row">
          <div className="pm-setup-label">注意事项</div>
          <Radio.Group
            disabled={disabled}
            value={s.showNotice ? "show" : "hide"}
            onChange={(e) => onChange({ showNotice: e.target.value === "show" })}
          >
            <Radio value="show">显示</Radio>
            <Radio value="hide">隐藏</Radio>
          </Radio.Group>
        </div>
        <div className="pm-setup-row">
          {/* 缺考、作弊标记都画在注意事项里，注意事项隐藏时不可设置 */}
          <div className="pm-setup-label">作弊标记</div>
          <Radio.Group
            disabled={disabled || !s.showNotice}
            value={s.showCheatMark ? "show" : "hide"}
            onChange={(e) => onChange({ showCheatMark: e.target.value === "show" })}
          >
            <Radio value="show">显示</Radio>
            <Radio value="hide">隐藏</Radio>
          </Radio.Group>
        </div>
        <div className="pm-setup-row">
          <div className="pm-setup-label">页码</div>
          <Radio.Group
            disabled={disabled}
            value={s.showPageNum ? "show" : "hide"}
            onChange={(e) => onChange({ showPageNum: e.target.value === "show" })}
          >
            <Radio value="show">显示</Radio>
            <Radio value="hide">隐藏</Radio>
          </Radio.Group>
        </div>
        <div className="pm-setup-row">
          <div className="pm-setup-label">判断题类型</div>
          <Radio.Group disabled={disabled} value={s.tfType} onChange={(e) => onChange({ tfType: e.target.value })}>
            <Radio value="tf">T/F</Radio>
            <Radio value="ab">A/B</Radio>
          </Radio.Group>
        </div>
        <div className="pm-setup-row">
          <div className="pm-setup-label">客观题排列</div>
          <Radio.Group
            disabled={disabled}
            value={s.objArrange}
            onChange={(e) => onChange({ objArrange: e.target.value })}
          >
            <Radio value="horizontal">横排</Radio>
            <Radio value="vertical">竖排</Radio>
          </Radio.Group>
        </div>
        <div className="pm-setup-row">
          <div className="pm-setup-label">大题分数</div>
          <Radio.Group
            disabled={disabled}
            value={s.showSectionScore ? "show" : "hide"}
            onChange={(e) => onChange({ showSectionScore: e.target.value === "show" })}
          >
            <Radio value="show">显示</Radio>
            <Radio value="hide">隐藏</Radio>
          </Radio.Group>
        </div>
      </div>

      <div className="pm-side-title">
        分数汇总
        <span className="pm-side-link" role="button" tabIndex={0} onClick={onOpenScoreSummary}>
          查看明细
        </span>
      </div>
      <div className="pm-side-body">
        <div className="pm-score-total">
          总分 <b>{trimScore(total)}</b> 分<span className="pm-score-count">共 {questionCount} 题</span>
        </div>
        {diff ? (
          <Tag className="pm-score-diff" color={diff.color}>
            目标 {trimScore(s.targetScore || 0)} 分，{diff.text}
          </Tag>
        ) : (
          <div className="pm-side-tip">可在明细中设置目标总分，核对分数分配。</div>
        )}
      </div>

      <div className="pm-side-title">
        题目添加
        <span className="pm-side-link" role="button" tabIndex={0} onClick={onOpenStructure}>
          结构查看
        </span>
      </div>
      <div className="pm-side-body pm-add-grid">
        {ADD_TYPES.map((type) => (
          <Button key={type} className="pm-add-btn" disabled={disabled} onClick={() => onAdd(type)}>
            {SECTION_LABEL[type]}
          </Button>
        ))}
      </div>

      {/* 底部操作栏：预览 / 保存 / 下载，固定在面板底部 */}
      <div className="pm-side-actions">
        <Button onClick={onPreview}>预览</Button>
        <Button type="primary" disabled={disabled || downloading} loading={saving} onClick={onSave}>
          保存
        </Button>
        <Tooltip title={downloadBlockedReason}>
          <Button
            type="primary"
            disabled={Boolean(downloadBlockedReason) || saving}
            loading={downloading}
            onClick={onDownload}
          >
            下载
          </Button>
        </Tooltip>
      </div>
    </aside>
  );
};

export default SettingsPanel;
