"use client";

import React from "react";

const ContentLayout: React.FC<React.PropsWithChildren> = ({ children }) => {
  return <main className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</main>;
};

export default ContentLayout;
