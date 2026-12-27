import type { Metadata } from "next";
import { noindexMetadata } from "../../../lib/utils/seo";

// 本人だけの画面。検索結果には出さない（タブの名前で見分けられるよう、題だけ頁ごとに持つ）
export const metadata: Metadata = noindexMetadata("プロフィールの編集");

export default function Layout({ children }: { children: React.ReactNode }) {
    return children;
}
