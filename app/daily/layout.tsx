import type { Metadata } from "next";
import { noindexMetadata } from "../../lib/utils/seo";

// 日常の写真の頁。**検索結果に出さない**（2026-12-31 owner）。robots.txt では止めない——止めると noindex が読まれない
export const metadata: Metadata = noindexMetadata("写真");

export default function Layout({ children }: { children: React.ReactNode }) {
    return children;
}
