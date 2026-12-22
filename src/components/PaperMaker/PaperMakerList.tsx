"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Input, Modal, Popconfirm, Space, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { CloudUploadOutlined, LoadingOutlined, ReloadOutlined, RobotOutlined, UploadOutlined } from "@ant-design/icons";
import { useAuth } from "@/components/AuthProvider";
import { ButCom, CorrectListStateView, TabCom } from "@/components/common";
import { IconCommonPlus, IconSearchCom, IconWorkbook } from "@/assets";
import { WorkbenchCrumb } from "@/components/Correct/CorrectBox/CorrectPage/CorrectContent/ModuleHeader";
import { STATUS_STYLE_MAP } from "@/components/Correct/CorrectBox/CorrectPage/CorrectContent/common/StatusBadge/constants";
import { AI_CORRECT_BASE_PATH, PAPER_MAKER_EDITOR_PATH } from "@/components/Correct/Workbench/constant";
import type { AnswerSheetGenerationVO, AnswerSheetScope, AnswerSheetSummaryVO } from "@/types/api/answerSheet";
import { genStageLabel } from "./constants";
import {
  INITIAL_LEGACY_COUNT,
  clearLegacySheets,
  cloneSheet,
  createSheet,
  deleteSheet,
  importLegacySheets,
  importSheetsFromJson,
  listSheets,
  readLegacySheets,
  retryGeneration,
  togglePublic,
} from "./storage";
import { useGenerationPolling } from "./useGenerationPolling";
import GenerateSheetModal from "./GenerateSheetModal";
import { PM_BTN_PRIMARY, PM_BTN_SECONDARY, PaperMakerTheme } from "./theme";

const PAGE_SIZE = 10;

/** JSON 导入、旧版本地答题卡导入只在开发/测试环境开放 */
// JSON 导入（含旧版本地答题卡导入）只用于开发调试，不对用户开放；需要时改为 true
const ENABLE_JSON_IMPORT = false;

const SCOPE_TABS: { key: AnswerSheetScope; title: string }[] = [
  { key: "mine", title: "我的答题卡" },
  { key: "public", title: "公开答题卡" },
];

/** 列表状态标签：与试卷批改列表的 StatusBadge 同款样式与配色 */
const BADGE_TONE = {
  running: STATUS_STYLE_MAP.running,
  failed: STATUS_STYLE_MAP.failed,
  completed: STATUS_STYLE_MAP.completed,
  muted: { bg: "#F5F5F5", text: "#999999" },
};

const SheetBadge: React.FC<React.PropsWithChildren<{ tone: { bg: string; text: string } }>> = ({ tone, children }) => (
  <span
    className="inline-flex items-center gap-[4px] px-[8px] py-[2px] text-[12px] leading-[18px] font-[400] rounded-[4px] whitespace-nowrap"
    style={{ backgroundColor: tone.bg, color: tone.text }}
  >
    {children}
  </span>
);

/** 表头与试卷批改列表一致：无底色、灰色小字、去掉列分隔线 */
const TABLE_CLASS = [
  "custom-table-wrapper",
  "[&_.ant-table-thead>tr>th]:!bg-transparent",
  "[&_.ant-table-thead>tr>th]:!text-[#9A9999]",
  "[&_.ant-table-thead>tr>th]:!text-[12px]",
  "[&_.ant-table-thead>tr>th]:!font-[400]",
  "[&_.ant-table-thead>tr>th::before]:!hidden",
  "[&_.ant-table-tbody>tr>td]:!text-[14px]",
].join(" ");

const PaperMakerListInner: React.FC = () => {
  const { message, modal } = App.useApp();
  const router = useRouter();
  const { user } = useAuth();
  const [scope, setScope] = useState<AnswerSheetScope>("mine");
  const [keywordInput, setKeywordInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [pageNum, setPageNum] = useState(1);
  const [records, setRecords] = useState<AnswerSheetSummaryVO[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [generateOpen, setGenerateOpen] = useState(false);
  const [legacyCount, setLegacyCount] = useState(INITIAL_LEGACY_COUNT);
  const fileRef = useRef<HTMLInputElement>(null);
  const requestSeq = useRef(0);

  const creatorMeta = () => ({ creator: user?.nickName || user?.username || "我", creatorId: user?.userId });
  const reload = useCallback(() => setReloadTick((n) => n + 1), []);

  useEffect(() => {
    if (ENABLE_JSON_IMPORT) setLegacyCount(readLegacySheets().length);
  }, []);

  // 关键词输入防抖
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setKeyword(keywordInput.trim());
      setPageNum(1);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [keywordInput]);

  useEffect(() => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setLoadError(false);
    listSheets({ scope, keyword: keyword || undefined, pageNum, pageSize: PAGE_SIZE })
      .then((page) => {
        if (seq !== requestSeq.current) return;
        setRecords(page?.records ?? []);
        setTotal(page?.pageInfo?.total ?? 0);
      })
      .catch(() => {
        if (seq !== requestSeq.current) return;
        setRecords([]);
        setLoadError(true);
      })
      .finally(() => {
        if (seq === requestSeq.current) setLoading(false);
      });
  }, [scope, keyword, pageNum, reloadTick]);

  // 生成中的卡每 3 秒刷新一次进度
  const generatingIds = records.filter((item) => item.genStatus === 1).map((item) => item.id);
  const handleGenerationUpdate = useCallback(
    (vo: AnswerSheetGenerationVO) => {
      setRecords((prev) =>
        prev.map((item) =>
          item.id === vo.id ? { ...item, genStatus: vo.genStatus, genStage: vo.genStage, genError: vo.genError } : item,
        ),
      );
      // 生成成功后重新拉一次列表，拿到标题、更新时间等最新字段
      if (vo.genStatus === 2) reload();
    },
    [reload],
  );
  useGenerationPolling(generatingIds, handleGenerationUpdate);

  const goEditor = (id: string, view = false) => {
    router.push(view ? `${PAPER_MAKER_EDITOR_PATH}?id=${id}&view=1` : `${PAPER_MAKER_EDITOR_PATH}?id=${id}`);
  };

  const handleCreate = async () => {
    try {
      const sheet = await createSheet(creatorMeta());
      if (sheet?.id) goEditor(sheet.id);
    } catch {
      /* 拦截器已提示 */
    }
  };

  const resetImport = () => {
    setImportOpen(false);
    setImportText("");
    if (fileRef.current) fileRef.current.value = "";
  };

  const handlePickFile = async (file?: File) => {
    if (!file) return;
    setImportText(await file.text());
  };

  const handleImport = async () => {
    if (!importText.trim()) {
      message.warning("请先选择 JSON 文件或粘贴答题卡内容");
      return;
    }
    try {
      const result = await importSheetsFromJson(importText, creatorMeta());
      message.success(`已导入 ${result?.imported ?? 0} 份答题卡`);
      resetImport();
      if (result?.ids?.length === 1) goEditor(result.ids[0]);
      else reload();
    } catch (error) {
      // 业务异常拦截器已提示；这里只补 JSON 解析错误
      if (!(error as { response?: unknown })?.response) {
        message.error(error instanceof Error ? error.message : "导入失败");
      }
    }
  };

  const handleImportLegacy = () => {
    modal.confirm({
      title: "导入本地答题卡",
      content: `检测到本浏览器里保存的 ${legacyCount} 份旧答题卡，导入后会保存到「我的答题卡」。`,
      okText: "导入",
      cancelText: "取消",
      onOk: async () => {
        try {
          const result = await importLegacySheets(creatorMeta());
          message.success(`已导入 ${result?.imported ?? 0} 份答题卡`);
          setScope("mine");
          setPageNum(1);
          reload();
          modal.confirm({
            title: "清除本地旧数据？",
            content: "旧答题卡已经导入到服务端，可以清除本浏览器里的副本，避免重复导入。",
            okText: "清除",
            cancelText: "保留",
            onOk: () => {
              clearLegacySheets();
              setLegacyCount(0);
            },
          });
        } catch {
          /* 拦截器已提示 */
        }
      },
    });
  };

  const handleClone = async (record: AnswerSheetSummaryVO) => {
    try {
      const copy = await cloneSheet(record.id);
      message.success("已复用到我的答题卡，请保存后再下载或关联考试");
      if (copy?.id) goEditor(copy.id);
    } catch {
      /* 拦截器已提示 */
    }
  };

  const handleTogglePublic = async (record: AnswerSheetSummaryVO) => {
    try {
      const next = await togglePublic(record.id, !record.isPublic);
      setRecords((prev) =>
        prev.map((item) => (item.id === record.id ? { ...item, isPublic: next?.isPublic ?? !record.isPublic } : item)),
      );
      message.success(record.isPublic ? "已取消公开" : "已公开");
    } catch {
      /* 拦截器已提示 */
    }
  };

  const handleDelete = async (record: AnswerSheetSummaryVO) => {
    try {
      await deleteSheet(record.id);
      message.success("已删除");
      if (records.length === 1 && pageNum > 1) setPageNum(pageNum - 1);
      else reload();
    } catch {
      /* 拦截器已提示 */
    }
  };

  const handleRetry = async (record: AnswerSheetSummaryVO) => {
    try {
      const vo = await retryGeneration(record.id);
      if (vo) handleGenerationUpdate({ ...vo, id: record.id });
      message.success("已重新提交生成");
    } catch {
      /* 拦截器已提示 */
    }
  };

  const renderStatus = (record: AnswerSheetSummaryVO) => {
    if (record.genStatus === 1) {
      return (
        <SheetBadge tone={BADGE_TONE.running}>
          <LoadingOutlined />
          {genStageLabel(record.genStage)}
        </SheetBadge>
      );
    }
    if (record.genStatus === 3) {
      return (
        <Tooltip title={record.genError || "未知错误"}>
          <span className="inline-flex cursor-help">
            <SheetBadge tone={BADGE_TONE.failed}>生成失败</SheetBadge>
          </span>
        </Tooltip>
      );
    }
    return null;
  };

  const columns: ColumnsType<AnswerSheetSummaryVO> = [
    {
      title: "序号",
      width: 70,
      render: (_v, _r, index) => <span className="text-[#626269]">{(pageNum - 1) * PAGE_SIZE + index + 1}</span>,
    },
    {
      title: "答题卡名称",
      dataIndex: "title",
      render: (title: string, record) => (
        <div className="flex items-center flex-wrap gap-[8px]">
          <span className="flex items-center text-[#525EE4]">
            <IconWorkbook />
          </span>
          <span className="text-[#1F1F1F] font-[500] break-all">{title}</span>
          {record.mine && !record.isPublic && <SheetBadge tone={BADGE_TONE.muted}>未公开</SheetBadge>}
          {record.mine && record.isPublic && <SheetBadge tone={BADGE_TONE.running}>已公开</SheetBadge>}
          {renderStatus(record)}
          {record.bindingCount > 0 && (
            <SheetBadge tone={BADGE_TONE.completed}>已关联 {record.bindingCount} 场考试</SheetBadge>
          )}
        </div>
      ),
    },
    {
      title: "题卡ID",
      dataIndex: "id",
      width: 230,
      render: (value: string) => <span className="text-[#626269]">{value}</span>,
    },
    {
      title: "创建人",
      dataIndex: "creatorName",
      width: 120,
      render: (value: string) => <span className="text-[#626269]">{value || "-"}</span>,
    },
    {
      title: "版本",
      dataIndex: "version",
      width: 90,
      render: (version: number) =>
        version > 0 ? <span className="text-[#626269]">V{version}</span> : <span className="text-[#999999]">未保存</span>,
    },
    {
      title: "更新时间",
      dataIndex: "updateTime",
      width: 170,
      render: (value: string) => <span className="text-[#626269]">{value || "-"}</span>,
    },
    {
      title: "操作",
      width: 340,
      render: (_, record) => {
        const generating = record.genStatus === 1;
        const failed = record.genStatus === 3;
        const noContent = generating || failed;
        return (
          <Space size={0} wrap>
            {record.mine && (
              <Tooltip title={generating ? "答题卡生成中" : undefined}>
                <Button type="link" size="small" disabled={noContent} onClick={() => goEditor(record.id)}>
                  编辑
                </Button>
              </Tooltip>
            )}
            {failed && record.mine && (
              <Button type="link" size="small" onClick={() => handleRetry(record)}>
                重试
              </Button>
            )}
            <Button type="link" size="small" disabled={noContent} onClick={() => goEditor(record.id, true)}>
              查看
            </Button>
            <Tooltip title={record.version <= 0 ? "请先在编辑器中保存" : undefined}>
              <Button
                type="link"
                size="small"
                disabled={record.version <= 0 || noContent}
                onClick={() => router.push(`${PAPER_MAKER_EDITOR_PATH}?id=${record.id}&view=1&print=1`)}
              >
                下载
              </Button>
            </Tooltip>
            <Button type="link" size="small" disabled={noContent} onClick={() => handleClone(record)}>
              复用
            </Button>
            {record.mine && (
              <Button type="link" size="small" danger={record.isPublic} onClick={() => handleTogglePublic(record)}>
                {record.isPublic ? "取消公开" : "公开"}
              </Button>
            )}
            {record.mine && (
              <Popconfirm title="确认删除该答题卡？" onConfirm={() => handleDelete(record)}>
                <Button type="link" size="small" danger>
                  删除
                </Button>
              </Popconfirm>
            )}
          </Space>
        );
      },
    },
  ];

  const openGenerate = () => setGenerateOpen(true);

  const renderBody = () => {
    if (loadError) return <CorrectListStateView status="error" onRetry={reload} />;
    if (!loading && records.length === 0) {
      if (keyword) return <CorrectListStateView status="empty" emptyDescription="没有找到匹配的答题卡，换个名称试试" />;
      if (scope === "public") return <CorrectListStateView status="empty" emptyDescription="还没有老师公开答题卡" />;
      return (
        <CorrectListStateView
          status="empty"
          emptyDescription="上传原卷，AI 帮你生成一份答题卡"
          actionText="AI 生成答题卡"
          onAction={openGenerate}
        />
      );
    }
    return (
      <Table
        rowKey="id"
        className={TABLE_CLASS}
        columns={columns}
        dataSource={records}
        loading={loading}
        // 只有加载中才会以空数据渲染表格（加载完为空时走上面的空态），这里留白即可
        locale={{ emptyText: <div className="h-[200px]" /> }}
        pagination={{
          current: pageNum,
          pageSize: PAGE_SIZE,
          total,
          showSizeChanger: false,
          onChange: (page) => setPageNum(page),
        }}
      />
    );
  };

  return (
    <div className="flex-1 h-full min-w-[721px] flex flex-col py-[28px] gap-[24px] bg-[#FFFFFF] overflow-hidden">
      {/* 顶栏：与批改模块 ModuleHeader 同款，左侧面包屑，右侧操作按钮 */}
      <div className="w-full flex items-center justify-between gap-[12px] px-[26px]">
        <WorkbenchCrumb title="答题卡制作" onBack={() => router.push(AI_CORRECT_BASE_PATH)} />
        <div className="flex items-center gap-[10px] flex-wrap justify-end">
          {ENABLE_JSON_IMPORT && legacyCount > 0 && (
            <ButCom className={PM_BTN_SECONDARY} onClick={handleImportLegacy}>
              <CloudUploadOutlined />
              导入本地答题卡（{legacyCount}）
            </ButCom>
          )}
          {ENABLE_JSON_IMPORT && (
            <ButCom className={PM_BTN_SECONDARY} onClick={() => setImportOpen(true)}>
              <UploadOutlined />
              JSON导入
            </ButCom>
          )}
          <ButCom className={PM_BTN_SECONDARY} onClick={handleCreate}>
            <IconCommonPlus />
            创建答题卡
          </ButCom>
          <ButCom className={PM_BTN_PRIMARY} onClick={openGenerate}>
            <RobotOutlined />
            AI 生成答题卡
          </ButCom>
        </div>
      </div>

      {/* 筛选栏：与试卷批改列表的筛选栏同款（页签 + 灰底搜索框 + 刷新） */}
      <div className="flex items-center gap-[16px] px-[26px]">
        <TabCom
          className="ml-[10px]"
          currentValue={scope}
          items={SCOPE_TABS}
          onChange={(key) => {
            setScope(key as AnswerSheetScope);
            setPageNum(1);
          }}
        />
        <Input
          allowClear
          style={{ border: "none", background: "#F6F6F6", padding: "8px 12px", borderRadius: "8px" }}
          className="placeholder:text-[#999999] !w-[240px]"
          placeholder="搜索答题卡名称"
          prefix={
            <div className="flex items-center text-[#999999] mr-[8px]">
              <IconSearchCom />
            </div>
          }
          value={keywordInput}
          onChange={(e) => setKeywordInput(e.target.value)}
        />
        <div
          role="button"
          tabIndex={0}
          title="刷新列表"
          className="h-[40px] w-[40px] flex-none flex items-center justify-center border border-[#EFEFEF] rounded-[10px] text-[#1F1F1F] hover:bg-[#F6F6F6] cursor-pointer transition-colors"
          onClick={reload}
          onKeyDown={(e) => {
            if (e.key === "Enter") reload();
          }}
        >
          <ReloadOutlined className="text-[16px]" />
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-[26px]">{renderBody()}</div>

      {ENABLE_JSON_IMPORT && (
        <>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json,text/plain"
            className="hidden"
            onChange={(e) => {
              void handlePickFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <Modal
            title="通过 JSON 导入答题卡"
            open={importOpen}
            onCancel={resetImport}
            onOk={handleImport}
            okText="导入"
            cancelText="取消"
            width={720}
            centered
            destroyOnHidden
          >
            <div className="mb-[12px] text-[13px] leading-[20px] text-[#999999]">
              粘贴或上传《答题卡存储结构》中的 AnswerSheet JSON，导入后由服务端分配题卡 ID。
            </div>
            <div className="mb-[12px]">
              <Button icon={<UploadOutlined />} onClick={() => fileRef.current?.click()}>
                选择 JSON 文件
              </Button>
            </div>
            <Input.TextArea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder='{"id":0,"title":"示例答题卡","settings":{...},"sections":[...]}'
              rows={14}
              style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" }}
            />
          </Modal>
        </>
      )}

      <GenerateSheetModal
        open={generateOpen}
        onCancel={() => setGenerateOpen(false)}
        onSubmitted={() => {
          setGenerateOpen(false);
          setScope("mine");
          setKeywordInput("");
          setPageNum(1);
          reload();
        }}
      />
    </div>
  );
};

const PaperMakerList: React.FC = () => (
  <PaperMakerTheme>
    <PaperMakerListInner />
  </PaperMakerTheme>
);

export default PaperMakerList;
