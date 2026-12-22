"use client";

import React, { useRef, useState } from "react";
import { App, Button, Input, Modal, Radio } from "antd";
import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, InboxOutlined, PaperClipOutlined } from "@ant-design/icons";
import type { ColumnCount, SheetMode } from "./types";
import { generateSheet } from "./storage";

type Props = {
  open: boolean;
  onCancel: () => void;
  onSubmitted: (id: string) => void;
};

const MAX_FILE_SIZE = 30 * 1024 * 1024;
const MAX_IMAGES = 50;
const DOC_EXT = ["pdf", "docx", "doc"];
const IMAGE_EXT = ["png", "jpg", "jpeg", "webp", "bmp"];

function extOf(name: string) {
  const index = name.lastIndexOf(".");
  return index >= 0 ? name.slice(index + 1).toLowerCase() : "";
}

function baseName(name: string) {
  const index = name.lastIndexOf(".");
  return index > 0 ? name.slice(0, index) : name;
}

function isImage(file: File) {
  return IMAGE_EXT.includes(extOf(file.name)) || file.type.startsWith("image/");
}

/** 多张图片按当前顺序改名为 page_001.png、page_002.jpg…（保留原扩展名），后端按文件名排序 */
function renameImages(files: File[]): File[] {
  return files.map((file, index) => {
    const ext = extOf(file.name) || file.type.split("/")[1] || "png";
    return new File([file], `page_${String(index + 1).padStart(3, "0")}.${ext}`, { type: file.type });
  });
}

/** 上传原卷（单个 PDF/DOCX/DOC 或多张图片），提交 AI 生成答题卡 */
const GenerateSheetModal: React.FC<Props> = ({ open, onCancel, onSubmitted }) => {
  const { message } = App.useApp();
  const [files, setFiles] = useState<File[]>([]);
  const [title, setTitle] = useState("");
  const [columns, setColumns] = useState<ColumnCount>(3);
  const [mode, setMode] = useState<SheetMode>("online");
  const [submitting, setSubmitting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setFiles([]);
    setTitle("");
    setColumns(3);
    setMode("online");
    setSubmitting(false);
  };

  const addFiles = (picked: File[]) => {
    if (!picked.length) return;
    const oversize = picked.find((file) => file.size > MAX_FILE_SIZE);
    if (oversize) {
      message.error(`「${oversize.name}」超过 30MB`);
      return;
    }
    const docs = picked.filter((file) => DOC_EXT.includes(extOf(file.name)));
    const images = picked.filter((file) => !docs.includes(file) && isImage(file));
    if (docs.length + images.length < picked.length) {
      message.error("只支持 PDF、Word（DOCX/DOC）或图片");
      return;
    }
    let next: File[];
    if (docs.length) {
      if (docs.length > 1 || images.length || files.length) {
        message.warning("文档只能单独上传一个，已替换为最新选择的文档");
      }
      next = [docs[docs.length - 1]];
    } else {
      // 之前选的是文档则整体替换为图片；否则按选择顺序追加
      const kept = files.every(isImage) ? files : [];
      next = [...kept, ...images];
      if (next.length > MAX_IMAGES) {
        message.error(`最多上传 ${MAX_IMAGES} 张图片`);
        return;
      }
    }
    setFiles(next);
    if (!title.trim()) setTitle(baseName(next[0].name));
  };

  const move = (index: number, delta: number) => {
    setFiles((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const handleOk = async () => {
    if (!files.length) {
      message.warning("请上传原卷");
      return;
    }
    if (!title.trim()) {
      message.warning("请输入答题卡名称");
      return;
    }
    setSubmitting(true);
    try {
      const upload = files.every(isImage) ? renameImages(files) : files;
      const vo = await generateSheet({ files: upload, title: title.trim(), columns, mode });
      message.success("已提交 AI 生成，完成后可在列表中编辑");
      reset();
      onSubmitted(vo?.id);
    } catch {
      setSubmitting(false);
    }
  };

  const imageMode = files.length > 0 && files.every(isImage);

  return (
    <Modal
      title="AI 生成答题卡"
      open={open}
      onCancel={() => {
        if (submitting) return;
        reset();
        onCancel();
      }}
      onOk={handleOk}
      okText="开始生成"
      cancelText="取消"
      confirmLoading={submitting}
      width={640}
      centered
      destroyOnHidden
    >
      <div className="mb-[12px] text-[13px] leading-[20px] text-[#999999]">
        上传原卷：单个 PDF / Word 文档，或按页顺序上传多张图片（最多 {MAX_IMAGES} 张，单个文件不超过 30MB）。
      </div>
      {/* 上传区：与试卷批改「上传答卷」同一套配色（主色 #165DFF、浅灰底、#EFEFEF 描边） */}
      <div
        role="button"
        tabIndex={0}
        className={`border border-dashed rounded-[12px] py-[24px] text-center cursor-pointer transition-colors ${
          dragging ? "border-[#165DFF] bg-[#165DFF0D]" : "border-[#DCDFE6] bg-[#FAFBFC] hover:border-[#165DFF]"
        }`}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter") inputRef.current?.click();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addFiles(Array.from(e.dataTransfer.files));
        }}
      >
        <InboxOutlined style={{ fontSize: 36, color: "#165DFF" }} />
        <div className="mt-[8px] text-[14px] leading-[20px] font-[500] text-[#1F1F1F]">点击或拖拽文件到这里</div>
        <div className="mt-[4px] text-[12px] leading-[18px] text-[#999999]">支持 PDF、DOCX、DOC、PNG、JPG</div>
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".pdf,.docx,.doc,image/*"
        className="hidden"
        onChange={(e) => {
          addFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />

      {/* 文件列表：与试卷批改上传区的文件行同款 */}
      {files.length > 0 && (
        <div className="mt-[12px] max-h-[220px] overflow-auto flex flex-col gap-[4px]">
          {files.map((file, index) => (
            <div
              key={`${file.name}-${index}`}
              className="flex items-center gap-[8px] px-[8px] py-[4px] rounded-[6px] bg-[#F7F8FA]"
            >
              <PaperClipOutlined className="text-[14px] text-[#165DFF]" />
              {imageMode && <span className="w-[56px] flex-none text-[13px] text-[#999999]">第 {index + 1} 页</span>}
              <span className="flex-1 text-[13px] text-[#333333] truncate" title={file.name}>
                {file.name}
              </span>
              {imageMode && (
                <>
                  <Button
                    type="text"
                    size="small"
                    icon={<ArrowUpOutlined />}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  />
                  <Button
                    type="text"
                    size="small"
                    icon={<ArrowDownOutlined />}
                    disabled={index === files.length - 1}
                    onClick={() => move(index, 1)}
                  />
                </>
              )}
              <Button
                type="text"
                size="small"
                className="!text-[#999999] hover:!text-[#EB6161]"
                icon={<DeleteOutlined />}
                onClick={() => setFiles((prev) => prev.filter((_, i) => i !== index))}
              />
            </div>
          ))}
        </div>
      )}

      <div className="mt-[20px] flex flex-col gap-[16px] text-[14px] text-[#1F1F1F]">
        <div className="flex items-center gap-[12px]">
          <span className="w-[84px] flex-none text-right">
            <span className="text-[#EB6161] mr-[4px]">*</span>答题卡名称
          </span>
          <Input value={title} maxLength={100} placeholder="请输入答题卡名称" onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="flex items-center gap-[12px]">
          <span className="w-[84px] flex-none text-right">栏数</span>
          <Radio.Group
            value={columns}
            onChange={(e) => setColumns(e.target.value)}
            options={[
              { value: 1, label: "一栏" },
              { value: 2, label: "两栏" },
              { value: 3, label: "三栏" },
            ]}
          />
        </div>
        {/* 手阅模式暂不对用户开放：生成时固定按网阅（mode 默认 online）；按后续需求恢复此行。
        <div className="flex items-center gap-[12px]">
          <span className="w-[84px] flex-none text-right">答题卡模式</span>
          <Radio.Group
            value={mode}
            onChange={(e) => setMode(e.target.value)}
            options={[
              { value: "online", label: "网阅" },
              { value: "manual", label: "手阅" },
            ]}
          />
        </div>
        */}
      </div>
    </Modal>
  );
};

export default GenerateSheetModal;
