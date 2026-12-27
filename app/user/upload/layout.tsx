import type { Metadata } from "next";
import { noindexMetadata } from "../../../lib/utils/seo";

// 親の `/user` の題（「マイページ」）のままだと、タブや履歴で投稿の頁だと分からない
export const metadata: Metadata = noindexMetadata("写真を投稿");

export default function Layout({ children }: { children: React.ReactNode }) {
    return children;
}
