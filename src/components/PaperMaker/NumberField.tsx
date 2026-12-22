"use client";

import React, { useRef } from "react";
import { App, InputNumber } from "antd";
import type { InputNumberProps } from "antd";

type Props = InputNumberProps<number> & {
  /** 出现在提示语里的字段名，例如“起始题号”“每题分数” */
  label: string;
  /** 选填项，清空不算非法 */
  optional?: boolean;
};

const NUMBER_RE = /^-?\d+(\.\d+)?$/;

/** 只能填数字的输入框，填了非法内容会 toast 提示并还原成原值 */
const NumberField: React.FC<Props> = ({ label, optional, min, max, onInput, onBlur, ...rest }) => {
  const { message } = App.useApp();
  // 记录用户实际键入的文本，失焦时才校验，避免每敲一个字都弹提示
  const typed = useRef<string | null>(null);

  const warn = (content: string) => message.warning({ content, key: "pm-number-field" });

  return (
    <InputNumber
      {...rest}
      min={min}
      max={max}
      onInput={(text) => {
        typed.current = text;
        onInput?.(text);
      }}
      onBlur={(e) => {
        const raw = typed.current;
        typed.current = null;
        if (raw !== null) {
          const text = raw.trim();
          if (text === "") {
            if (!optional) warn(`${label}不能为空`);
          } else if (!NUMBER_RE.test(text)) {
            warn(`${label}只能填写数字`);
          } else if (min !== undefined && Number(text) < Number(min)) {
            warn(`${label}不能小于 ${min}`);
          } else if (max !== undefined && Number(text) > Number(max)) {
            warn(`${label}不能大于 ${max}`);
          }
        }
        onBlur?.(e);
      }}
    />
  );
};

export default NumberField;
