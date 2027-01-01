import type { Metadata } from "next";
import { appPageMetadata } from "../../../lib/utils/seo";

// 旅の一冊（`/users/trip?id=<userId>&p=<写真の id>`、人に送ったリンクは印の `&t=` が付く）。中身はその人の公開写真から
// 画面でまとめるので、ページは1枚だけ建てる（静的書き出し）。検索結果には出さない
// ——同じ写真は写真ページと撮影地ページが既に載せている。リンクは辿らせる
//
// 印（`t`）は URL に残す（外すと、写真を見て戻ったときに開けない）。その代わり、次の頁へ渡す参照元は生成元だけにする
// ——写真を新しいタブで開くと、印つきの URL が参照元として解析（GA4）へ渡るため
export const metadata: Metadata = { ...appPageMetadata("/users/trip", "旅の一冊"), referrer: "strict-origin" };

export default function Layout({ children }: { children: React.ReactNode }) {
    return children;
}
