import type { Metadata } from "next";
import { appPageMetadata } from "../../lib/utils/seo";

export const metadata: Metadata = appPageMetadata("/login", "ログイン");

// 写真は頁の側（`AuthPhotoBand` と `AuthPhotoGrid`）が描く。ここにも同じ帯を敷いていたが、頁の `main` が黒で塗るので
// 一度も見えず、写真 12 枚を余分に落とすだけだった（2026-12-23）。登録の頁（`app/signup/layout.tsx`）と同じ形
export default function Layout({ children }: { children: React.ReactNode }) {
    return children;
}
