import type { Metadata } from "next";
import { Akatab, Geist_Mono } from "next/font/google";
import NextTopLoader from "nextjs-toploader";
import "./globals.css";
import { WorkspaceFrame } from "@/components/workspace-frame";

const akatab = Akatab({
  variable: "--font-akatab",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800", "900"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "EXMO One | Unified Event Management Platform",
  description: "University-wide event planning and coordination for EXMO.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${akatab.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans">
        <NextTopLoader
          color="#0f766e"
          height={3}
          showSpinner={true}
          shadow="0 0 10px #0f766e,0 0 5px #0f766e"
        />
        <WorkspaceFrame>{children}</WorkspaceFrame>
      </body>
    </html>
  );
}
