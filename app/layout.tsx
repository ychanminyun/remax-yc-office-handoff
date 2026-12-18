import { OfficeSessionWatch } from "../workspace/office-session-watch";
import { OfficeThemeProvider } from "./office-theme";
import type { Metadata } from "next";
import "./globals.css";
import "./button-corners.css";
import "./office.css";
import "./office-refine.css";
import "./office-dark.css";
import { COMPANY } from "../company.config";

export const metadata: Metadata = {
  title: COMPANY.pageTitle,
  description: COMPANY.description,
  openGraph: {
    title: COMPANY.name,
    description: "AI가 일하고, 대표가 결정하는 회사",
    images: [{ url: "/og.png", width: 1672, height: 935, alt: `${COMPANY.name} 픽셀 사무실` }],
  },
  twitter: {
    card: "summary_large_image",
    title: COMPANY.name,
    description: "AI가 일하고, 대표가 결정하는 회사",
    images: ["/og.png"],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <head>
        <link rel="preload" href="/fonts/PretendardVariable.woff2" as="font" type="font/woff2" crossOrigin="anonymous"/>
        <link rel="stylesheet" href="/fonts/pretendard.css" />
        <link rel="stylesheet" href="/brand/office.css" />
      </head>
      <body><OfficeThemeProvider><OfficeSessionWatch/>{children}</OfficeThemeProvider></body>
    </html>
  );
}
