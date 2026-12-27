import type { Metadata } from "next";
import { noindexMetadata } from "../../../lib/utils/seo";

// 親の `/user` の題（「マイページ」）のままだと、タブや履歴で写真の編集だと分からない
export const metadata: Metadata = noindexMetadata("写真を編集");

export default function Layout({ children }: { children: React.ReactNode }) {
    return children;
}
