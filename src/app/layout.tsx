import { AuthProvider } from "@/components/AuthProvider";
import "../styles/globals.css";
import "katex/dist/katex.min.css";
import "antd/dist/reset.css";
import type { Metadata } from "next";
import StyledComponentsRegistry from "../styles/AntdRegistry";

export const metadata: Metadata = {
  title: "答题卡制作 - 教学助手",
  description: "AI 批改答题卡在线制作与排版系统",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>
        <StyledComponentsRegistry>
          <AuthProvider>{children}</AuthProvider>
        </StyledComponentsRegistry>
      </body>
    </html>
  );
}
