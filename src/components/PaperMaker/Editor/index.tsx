"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert, App, Button, Checkbox, Modal, Result, Space, Spin, Steps } from "antd";
import "../sheet.css";
import type { AnswerSheetDetailVO, AnswerSheetGenerationVO } from "@/types/api/answerSheet";
import { PAPER_MAKER_PATH } from "@/components/Correct/Workbench/constant";
import type { AnswerSheet, RichBlock, SectionType, SheetSection } from "../types";
import { DEFAULT_SETTINGS } from "../types";
import { GEN_STAGE_LABEL, genStageLabel, isSheetId } from "../constants";
import { getSheet, normalizeContent, retryGeneration, saveSheet } from "../storage";
import { useGenerationPolling } from "../useGenerationPolling";
import {
  defaultSolveHeight,
  estimateBlocksHeight,
  formatSectionHeading,
  isOptionalStage,
  keepNumber,
  parseSelectRule,
  removeQuestionFromStages,
  sectionQuestionIds,
  sectionScore,
  richPlainText,
  setQuestionScoreInStages,
  trimScore,
} from "../utils";
import NumberField from "../NumberField";
import SheetCanvas from "./SheetCanvas";
import SettingsPanel from "./SettingsPanel";
import AddQuestionModal from "./AddQuestionModal";
import ScoreSummaryModal from "./ScoreSummaryModal";
import { buildPdf, measureLayout, renderPages, validateLayout, waitForPrintRows } from "./sheetExport";
import { PaperMakerTheme } from "../theme";

type LoadState = "loading" | "ready" | "error";

/** 进度条展示的阶段（不含 finished） */
const STAGE_STEPS = Object.keys(GEN_STAGE_LABEL).filter((key) => key !== "finished");

/** 手建卡 content 异常为空时给一张空白卡兜底 */
function emptySheet(detail: AnswerSheetDetailVO): AnswerSheet {
  return {
    id: detail.id,
    title: detail.title,
    creator: detail.creatorName,
    creatorId: detail.creatorId,
    createdAt: detail.createTime?.slice(0, 10) || "",
    isPublic: detail.isPublic,
    settings: { ...DEFAULT_SETTINGS },
    sections: [],
  };
}

function errorStatus(error: unknown): number | undefined {
  return (error as { response?: { status?: number } })?.response?.status;
}

const EditorInner: React.FC = () => {
  const { message, modal } = App.useApp();
  const router = useRouter();
  const searchParams = useSearchParams();
  // 非法或缺失的 id 视为空串，按「答题卡不存在」处理
  const rawId = searchParams.get("id") ?? "";
  const id = isSheetId(rawId) ? rawId : "";
  const viewOnly = searchParams.get("view") === "1";
  const autoPrint = searchParams.get("print") === "1";
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [detail, setDetail] = useState<AnswerSheetDetailVO | null>(null);
  const [generation, setGeneration] = useState<AnswerSheetGenerationVO | null>(null);
  const [sheet, setSheet] = useState<AnswerSheet | null>(null);
  /** 服务端当前版本（保存成功后更新） */
  const [version, setVersion] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [warningsClosed, setWarningsClosed] = useState(false);
  const [addType, setAddType] = useState<SectionType | null>(null);
  const [editing, setEditing] = useState<SheetSection | null>(null);
  const [structureOpen, setStructureOpen] = useState(false);
  const [scoreSummaryOpen, setScoreSummaryOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<{
    sectionId: string;
    tmId: number;
    score: number;
    showDetailScore: boolean;
  } | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [previewZoom, setPreviewZoom] = useState(1);
  /** 隐藏合并画布上二维码编码的版本；为 null 时不渲染该画布 */
  const [printVersion, setPrintVersion] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const busy = useRef(false);
  const sheetRef = useRef<AnswerSheet | null>(null);
  sheetRef.current = sheet;
  const autoPrinted = useRef(false);

  const readonly = viewOnly || !detail?.mine;

  const applyDetail = useCallback((data: AnswerSheetDetailVO) => {
    const pendingOrFailed = data.genStatus === 1 || data.genStatus === 3;
    const content = normalizeContent(data);
    setDetail(data);
    setVersion(data.version || 0);
    setSheet(content ?? (pendingOrFailed ? null : emptySheet(data)));
    setGeneration(
      pendingOrFailed
        ? {
            id: data.id,
            genStatus: data.genStatus,
            genStage: data.genStage,
            genError: data.genError,
            genWarnings: data.genWarnings ?? [],
          }
        : null,
    );
    setWarningsClosed(false);
    setDirty(false);
  }, []);

  const load = useCallback(async () => {
    if (!id) {
      message.error("答题卡不存在");
      router.replace(PAPER_MAKER_PATH);
      return;
    }
    setLoadState("loading");
    try {
      applyDetail(await getSheet(id));
      setLoadState("ready");
    } catch (error) {
      if (errorStatus(error) === 404) {
        router.replace(PAPER_MAKER_PATH);
        return;
      }
      setLoadState("error");
    }
  }, [id, applyDetail, message, router]);

  useEffect(() => {
    void load();
  }, [load]);

  // 生成中：每 3 秒查一次进度，进入终态后重新拉详情
  const generating = !sheet && generation?.genStatus === 1;
  useGenerationPolling(generating ? [id] : [], (vo) => {
    setGeneration(vo);
    if (vo.genStatus !== 1) void load();
  });

  const handleRetry = async () => {
    setRetrying(true);
    try {
      setGeneration(await retryGeneration(id));
    } catch {
      /* 拦截器已提示 */
    } finally {
      setRetrying(false);
    }
  };

  // 有未保存的修改时，关闭/刷新页面前提示
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  /**
   * 渲染隐藏的合并画布（二维码编码 codeVersion），等排版、图片稳定后逐张纸截成 PNG。
   * 调用方负责结束后 setPrintVersion(null) 收起画布。
   */
  const renderSheetPages = useCallback(async (codeVersion: number) => {
    setPrintVersion(codeVersion);
    const rows = await waitForPrintRows();
    const stale = rows.some(
      (row) => row.querySelector<HTMLElement>('[data-region="qr"]')?.dataset.code?.split("|")[2] !== String(codeVersion),
    );
    if (stale) throw new Error("页面还没渲染完成，请重试");
    const pages = await renderPages(rows);
    return { rows, pages };
  }, []);

  const handleSave = async () => {
    if (!sheet || readonly || busy.current) return;
    busy.current = true;
    setSaving(true);
    const closeTip = message.loading("正在保存…", 0);
    const snapshot: AnswerSheet = { ...sheet, id };
    const baseVersion = version;
    const nextVersion = baseVersion + 1;
    try {
      const { rows, pages } = await renderSheetPages(nextVersion);
      const layout = measureLayout(rows, pages, nextVersion);
      const errors = validateLayout(snapshot, layout);
      if (errors.length) {
        message.error(`保存失败：${errors.join("；")}`);
        return;
      }
      const saved = await saveSheet(id, {
        baseVersion,
        content: snapshot,
        layout,
        pages: pages.map((page) => page.blob),
      });
      setVersion(saved?.version || nextVersion);
      if (saved) setDetail(saved);
      // 保存期间又改过的话仍然算未保存
      if (sheetRef.current === sheet) setDirty(false);
      message.success("保存成功");
    } catch (error) {
      if (errorStatus(error) === 409) {
        modal.confirm({
          title: "答题卡已在别处修改",
          content: "当前版本已过期，重新加载后可继续编辑（本页未保存的修改会丢失）。",
          okText: "重新加载",
          cancelText: "暂不",
          onOk: () => load(),
        });
      } else {
        message.error(error instanceof Error && error.message ? error.message : "保存失败，请重试");
      }
    } finally {
      closeTip();
      setPrintVersion(null);
      setSaving(false);
      busy.current = false;
    }
  };

  const downloadBlockedReason =
    version <= 0 ? "请先在编辑器中保存" : dirty ? "有未保存的修改，请先保存" : undefined;

  // 直接生成 PDF，而不是调浏览器打印：浏览器打印会自带网址、日期等页眉页脚，且无法用 CSS 去掉
  const handleDownload = useCallback(async () => {
    const target = sheetRef.current;
    if (!target || busy.current) return;
    if (downloadBlockedReason) {
      message.warning(downloadBlockedReason);
      return;
    }
    busy.current = true;
    setDownloading(true);
    const closeTip = message.loading("正在生成 PDF…", 0);
    try {
      const { pages } = await renderSheetPages(version);
      await buildPdf(pages, target.settings.columns, target.title);
      message.success("已生成 PDF");
    } catch {
      message.error("生成 PDF 失败，请重试");
    } finally {
      closeTip();
      setPrintVersion(null);
      setDownloading(false);
      busy.current = false;
    }
  }, [downloadBlockedReason, message, renderSheetPages, version]);

  // 列表页「下载」带 ?print=1 打开，加载完自动导出一次
  useEffect(() => {
    if (!autoPrint || autoPrinted.current || loadState !== "ready" || !sheet) return;
    const timer = window.setTimeout(() => {
      autoPrinted.current = true;
      void handleDownload();
    }, 400);
    return () => window.clearTimeout(timer);
  }, [autoPrint, loadState, sheet, handleDownload]);

  const patchSheet = useCallback((updater: (prev: AnswerSheet) => AnswerSheet) => {
    setSheet((prev) => (prev ? updater(prev) : prev));
    setDirty(true);
  }, []);

  const handleBack = () => {
    if (!dirty) {
      router.push(PAPER_MAKER_PATH);
      return;
    }
    modal.confirm({
      title: "有未保存的修改",
      content: "离开后本次修改将丢失，确定返回列表？",
      okText: "离开",
      cancelText: "继续编辑",
      onOk: () => router.push(PAPER_MAKER_PATH),
    });
  };

  const handleAddSection = (section: SheetSection) => {
    patchSheet((prev) => {
      const exists = prev.sections.some((s) => s.id === section.id);
      const sections = exists
        ? prev.sections.map((s) => (s.id === section.id ? section : s))
        : [...prev.sections, section];
      return { ...prev, sections };
    });
    setAddType(null);
    setEditing(null);
  };

  const handleResizeQuestion = useCallback(
    (sectionId: string, tmId: number, height: number) => {
      patchSheet((prev) => ({
        ...prev,
        sections: prev.sections.map((s) =>
          s.id === sectionId ? { ...s, itemHeights: { ...s.itemHeights, [tmId]: height } } : s,
        ),
      }));
    },
    [patchSheet],
  );

  const handleChangeItemContent = useCallback(
    (sectionId: string, tmId: number, blocks: RichBlock[]) => {
      patchSheet((prev) => ({
        ...prev,
        sections: prev.sections.map((s) => {
          if (s.id !== sectionId) return s;
          const prevBlocks = s.itemContents?.[tmId] ?? [];
          const next: SheetSection = { ...s, itemContents: { ...s.itemContents, [tmId]: blocks } };
          if (s.type === "solve" || s.type === "optional") {
            const delta = estimateBlocksHeight(blocks) - estimateBlocksHeight(prevBlocks);
            if (delta > 0) {
              const base = s.itemHeights?.[tmId] ?? defaultSolveHeight(s);
              next.itemHeights = { ...s.itemHeights, [tmId]: base + delta };
            }
          }
          return next;
        }),
      }));
    },
    [patchSheet],
  );

  const handleDeleteQuestion = useCallback(
    (sectionId: string, tmId: number) => {
      patchSheet((prev) => {
        const sections: SheetSection[] = [];
        prev.sections.forEach((s) => {
          if (s.id !== sectionId) {
            sections.push(s);
            return;
          }
          const stages = removeQuestionFromStages(s.stages, tmId);
          const itemHeights = { ...s.itemHeights };
          const itemContents = { ...s.itemContents };
          delete itemHeights[tmId];
          delete itemContents[tmId];
          const next: SheetSection = { ...s, stages, itemHeights, itemContents };
          const rest = sectionQuestionIds(next);
          // 选做题少于两题就没有“选做”可言了，整个大题一起去掉
          if (!rest.length || (next.type === "optional" && rest.length < 2)) return;
          if (next.type === "optional") {
            const pick = Math.min(
              Math.max(1, parseSelectRule(s.stages?.find(isOptionalStage)?.selectRule).pick),
              rest.length - 1,
            );
            next.stages = stages.map((stage) =>
              isOptionalStage(stage) ? { ...stage, selectRule: `${rest.length}选${pick}` } : stage,
            );
          }
          sections.push(next);
        });
        return { ...prev, sections };
      });
    },
    [patchSheet],
  );

  const structure = useMemo(() => {
    if (!sheet) return [];
    return sheet.sections.map((section) => ({
      id: section.id,
      text: `${formatSectionHeading(section, true)}　共 ${sectionQuestionIds(section).length} 题　共 ${trimScore(sectionScore(section))} 分`,
    }));
  }, [sheet]);

  // 合并后的整张纸固定为 840（一栏）或 1680（两栏 2×840、三栏 3×560），弹窗放不下时整体缩小
  useEffect(() => {
    if (!previewOpen) return;
    const update = () => {
      const avail = previewRef.current?.clientWidth;
      if (!avail) return;
      const paperWidth = sheet?.settings.columns === 1 ? 840 : 1680;
      setPreviewZoom(Math.min(1, avail / paperWidth));
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [previewOpen, sheet?.settings.columns]);

  if (loadState === "loading" && !sheet) {
    return (
      <div className="pm-editor items-center justify-center">
        <Spin />
      </div>
    );
  }

  if (loadState === "error") {
    return (
      <div className="pm-editor items-center justify-center">
        <Result
          status="error"
          title="答题卡加载失败"
          extra={
            <Space>
              <Button onClick={() => router.push(PAPER_MAKER_PATH)}>返回列表</Button>
              <Button type="primary" onClick={() => void load()}>
                重试
              </Button>
            </Space>
          }
        />
      </div>
    );
  }

  // 生成中 / 生成失败：content 为空，没法进编辑器
  if (!sheet) {
    const failed = generation?.genStatus === 3;
    const current = Math.max(0, STAGE_STEPS.indexOf(generation?.genStage || "queued"));
    return (
      <div className="pm-editor items-center justify-center">
        <div className="bg-[#FFFFFF] border border-[#EFEFEF] rounded-[12px] p-[32px] w-[720px] max-w-[92vw]">
          {failed ? (
            <Result
              status="error"
              title="答题卡生成失败"
              subTitle={generation?.genError || "未知错误"}
              extra={
                <Space>
                  <Button onClick={() => router.push(PAPER_MAKER_PATH)}>返回列表</Button>
                  {detail?.mine && (
                    <Button type="primary" loading={retrying} onClick={handleRetry}>
                      重试
                    </Button>
                  )}
                </Space>
              }
            />
          ) : (
            <>
              <div className="mb-[24px] text-[16px] leading-[24px] font-[600] text-[#1F1F1F]">
                <Spin size="small" className="mr-[8px]" />
                AI 正在生成「{detail?.title}」：{genStageLabel(generation?.genStage)}
              </div>
              <Steps
                size="small"
                current={current}
                items={STAGE_STEPS.map((key) => ({ title: GEN_STAGE_LABEL[key] }))}
              />
              <div className="mt-[24px] text-[13px] leading-[20px] text-[#999999]">
                生成完成后会自动打开编辑器，也可以先返回列表稍后再来。
              </div>
              <div className="mt-[16px] text-right">
                <Button onClick={() => router.push(PAPER_MAKER_PATH)}>返回列表</Button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  const warnings = detail?.genWarnings ?? [];
  const qrVersion = version + 1;

  return (
    <div className="pm-editor">
      <div className="pm-canvas-wrap">
        {warnings.length > 0 && !warningsClosed && (
          <Alert
            type="warning"
            showIcon
            closable
            onClose={() => setWarningsClosed(true)}
            message="AI 生成时有以下提示，请核对后再保存"
            description={
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {warnings.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            }
            style={{ maxWidth: 960, margin: "0 auto 12px" }}
          />
        )}
        {readonly && !viewOnly && (
          <Alert
            type="info"
            showIcon
            message="这是其他老师公开的答题卡，只能查看；如需修改请在列表中「复用」一份"
            style={{ maxWidth: 960, margin: "0 auto 12px" }}
          />
        )}
        <SheetCanvas
          sheet={sheet}
          readonly={readonly}
          qr={{ sheetId: id, version: qrVersion }}
          onTitleChange={(titleBlocks) =>
            patchSheet((prev) => ({ ...prev, titleBlocks, title: richPlainText(titleBlocks) }))
          }
          onBarcodeChange={(patch) => patchSheet((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }))}
          onSectionTitleChange={(sectionId, title) =>
            patchSheet((prev) => ({
              ...prev,
              sections: prev.sections.map((s) => (s.id === sectionId ? { ...s, title } : s)),
            }))
          }
          onEditSection={(sectionId) => {
            const section = sheet.sections.find((s) => s.id === sectionId);
            if (!section) return;
            setEditing(section);
            setAddType(section.type);
          }}
          onDeleteSection={(sectionId) => {
            modal.confirm({
              title: "确认删除该大题？",
              okText: "确定",
              cancelText: "取消",
              onOk: () =>
                patchSheet((prev) => ({
                  ...prev,
                  sections: prev.sections.filter((s) => s.id !== sectionId),
                })),
            });
          }}
          onResizeQuestion={handleResizeQuestion}
          onChangeItemContent={handleChangeItemContent}
          onEditQuestion={(sectionId, tmId) => {
            const section = sheet.sections.find((s) => s.id === sectionId);
            const stage = section?.stages?.find((s) => tmId >= s.tmStart && tmId <= s.tmEnd);
            if (!section || !stage) return;
            setEditingQuestion({ sectionId, tmId, score: stage.score, showDetailScore: section.showDetailScore });
          }}
          onDeleteQuestion={(sectionId, tmId) => {
            modal.confirm({
              title: `确认删除第 ${tmId} 小题？`,
              okText: "确定",
              cancelText: "取消",
              onOk: () => handleDeleteQuestion(sectionId, tmId),
            });
          }}
        />
      </div>

      {printVersion !== null && (
        <>
          {/* 一栏是 A4 纵向，两栏/三栏拼起来正好是 A3 横向 */}
          <style>{`@page { size: ${sheet.settings.columns === 1 ? "A4 portrait" : "A3 landscape"}; margin: 0; }`}</style>
          <div className="pm-print-sheet">
            <SheetCanvas sheet={sheet} readonly merged qr={{ sheetId: id, version: printVersion }} />
          </div>
        </>
      )}

      <SettingsPanel
        sheet={sheet}
        readonly={readonly}
        onBack={handleBack}
        onChange={(settings) => patchSheet((prev) => ({ ...prev, settings: { ...prev.settings, ...settings } }))}
        onAdd={(type) => {
          setEditing(null);
          setAddType(type);
        }}
        onOpenStructure={() => setStructureOpen(true)}
        onOpenScoreSummary={() => setScoreSummaryOpen(true)}
        onPreview={() => setPreviewOpen(true)}
        onSave={handleSave}
        onDownload={() => void handleDownload()}
        saving={saving}
        downloading={downloading}
        downloadBlockedReason={downloadBlockedReason}
      />

      <AddQuestionModal
        open={Boolean(addType)}
        type={addType}
        sheet={sheet}
        editing={editing}
        onCancel={() => {
          setAddType(null);
          setEditing(null);
        }}
        onOk={handleAddSection}
      />

      <Modal
        title={editingQuestion ? `修改第 ${editingQuestion.tmId} 小题` : "修改小题"}
        open={Boolean(editingQuestion)}
        okText="确定"
        cancelText="取消"
        onCancel={() => setEditingQuestion(null)}
        onOk={() => {
          if (!editingQuestion) return;
          const { sectionId, tmId, score, showDetailScore } = editingQuestion;
          patchSheet((prev) => ({
            ...prev,
            sections: prev.sections.map((s) =>
              s.id === sectionId
                ? { ...s, showDetailScore, stages: setQuestionScoreInStages(s.stages, tmId, score) }
                : s,
            ),
          }));
          setEditingQuestion(null);
        }}
      >
        <Space>
          <span>本小题分值</span>
          <NumberField
            label="本小题分值"
            min={0.5}
            step={0.5}
            value={editingQuestion?.score}
            onChange={(v) =>
              setEditingQuestion((prev) => (prev ? { ...prev, score: keepNumber(v, prev.score) } : prev))
            }
          />
          <span>分</span>
        </Space>
        {/* showDetailScore 按大题存，这里改的是整道大题，与大题编辑弹窗里的「显示小题分数」是同一个开关 */}
        <div className="mt-[12px]">
          <Checkbox
            checked={editingQuestion?.showDetailScore}
            onChange={(e) =>
              setEditingQuestion((prev) => (prev ? { ...prev, showDetailScore: e.target.checked } : prev))
            }
          >
            显示小题分数（本大题所有小题同时生效）
          </Checkbox>
        </div>
        <div className="mt-[10px] text-[13px] text-[#999999]">答题框高度可以直接拖动框内右下角的手柄调整。</div>
      </Modal>

      <ScoreSummaryModal
        open={scoreSummaryOpen}
        sheet={sheet}
        readonly={readonly}
        onClose={() => setScoreSummaryOpen(false)}
        onTargetChange={(targetScore) =>
          patchSheet((prev) => ({ ...prev, settings: { ...prev.settings, targetScore } }))
        }
        onEditSection={(sectionId) => {
          const section = sheet.sections.find((s) => s.id === sectionId);
          if (!section) return;
          // 关掉汇总再开大题编辑，改完回到卡面；侧栏总分实时可见
          setScoreSummaryOpen(false);
          setEditing(section);
          setAddType(section.type);
        }}
      />

      <Modal
        title="结构查看"
        open={structureOpen}
        onCancel={() => setStructureOpen(false)}
        footer={null}
        styles={{ body: { maxHeight: "72vh", overflowY: "auto" } }}
      >
        {structure.length === 0 ? (
          <div className="py-[8px] text-[14px] text-[#999999]">暂未添加题目</div>
        ) : (
          structure.map((item) => (
            <div
              key={item.id}
              className="py-[10px] text-[14px] leading-[22px] text-[#1F1F1F] border-b border-[#EFEFEF] last:border-b-0"
            >
              {item.text}
            </div>
          ))
        )}
      </Modal>

      <Modal
        className="pm-preview-modal"
        title="预览"
        open={previewOpen}
        onCancel={() => setPreviewOpen(false)}
        footer={null}
        width="96vw"
        styles={{ body: { height: "78vh", overflow: "auto", background: "#F2F3F5" } }}
      >
        <div className="pm-preview-root" ref={previewRef}>
          <div style={{ zoom: previewZoom }}>
            <SheetCanvas sheet={sheet} readonly merged qr={{ sheetId: id, version: qrVersion }} />
          </div>
        </div>
      </Modal>
    </div>
  );
};

const Editor: React.FC = () => (
  <PaperMakerTheme>
    <EditorInner />
  </PaperMakerTheme>
);

export default Editor;
