"use client";

import React from "react";
import { BookOutlined, PlusOutlined, SearchOutlined } from "@ant-design/icons";

export const IconCommonPlus: React.FC<{ className?: string }> = ({ className }) => (
  <PlusOutlined className={className} />
);

export const IconSearchCom: React.FC<{ className?: string }> = ({ className }) => (
  <SearchOutlined className={className} />
);

export const IconWorkbook: React.FC<{ className?: string }> = ({ className }) => (
  <BookOutlined className={className} />
);
