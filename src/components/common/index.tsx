"use client";

import React, { type ReactNode } from "react";
import { Button, Empty, Result, Spin } from "antd";
import clsx from "clsx";

interface ButComProps extends React.HTMLAttributes<HTMLDivElement> {
  disabled?: boolean | string;
  isText?: boolean;
}

export const ButCom: React.FC<ButComProps> = ({
  className = "",
  children,
  disabled = false,
  isText = false,
  onClick,
  ...rest
}) => {
  const isDisabled = typeof disabled === "boolean" ? disabled : false;
  return (
    <div
      className={clsx("flex items-center justify-center rounded-[12px]", className, {
        "py-[7px]": !isText,
        "cursor-pointer": !isDisabled,
        "select-none touch-none cursor-not-allowed bg-[#CFCFCF]": isDisabled,
      })}
      onClick={isDisabled ? undefined : onClick}
      {...rest}
    >
      {children}
    </div>
  );
};

type TabItem = {
  key: string | number;
  title: ReactNode;
};

type TabComProps = {
  className?: string;
  currentValue?: string | number;
  items: TabItem[];
  onChange?: (key: TabItem["key"], item: TabItem) => void;
};

export const TabCom: React.FC<TabComProps> = ({
  className = "",
  currentValue = "",
  items = [],
  onChange = () => {},
}) => {
  return (
    <div className={`flex-1 flex gap-[12px] ${className}`}>
      {items.map((item, index) => (
        <div
          key={index}
          className={clsx(
            "py-[9px] px-[11px] text-[14px] leading-[18px] text-[#626269] hover:text-[#232324] rounded-[8px] cursor-pointer hover:bg-[#F6F6F6]",
            {
              "text-[#232324] bg-[#F6F6F6] font-[500]": currentValue == item.key,
              "text-[#999999] font-[400]": currentValue != item.key,
            },
          )}
          onClick={() => onChange(item.key, item)}
        >
          {item.title}
        </div>
      ))}
    </div>
  );
};

export const SpinLoadingCom: React.FC = () => {
  return (
    <div className="w-screen h-screen flex flex-col items-center justify-center gap-[20px] z-[9999]">
      <Spin size="large" />
      <div className="text-[#666666]">加载中...</div>
    </div>
  );
};

export const CorrectListStateView: React.FC<{
  status: "empty" | "error";
  emptyDescription?: string;
  actionText?: string;
  onAction?: () => void;
  onRetry?: () => void;
}> = ({ status, emptyDescription = "暂无数据", actionText, onAction, onRetry }) => {
  if (status === "error") {
    return (
      <Result
        status="error"
        title="加载失败"
        extra={
          onRetry && (
            <Button type="primary" onClick={onRetry}>
              重试
            </Button>
          )
        }
      />
    );
  }
  return (
    <div className="py-[64px] flex flex-col items-center justify-center">
      <Empty description={emptyDescription}>
        {actionText && onAction && (
          <Button type="primary" onClick={onAction}>
            {actionText}
          </Button>
        )}
      </Empty>
    </div>
  );
};
