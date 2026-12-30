// lib/utils/appFallbackScript.ts
//
// サーバーの部品（`app/layout.tsx`）からも読む定数なので、"use client" のファイルに置かない（`androidHide.ts` と同じ）。

/** App Store の頁。`AppInstallCard` の `APP_STORE_URL` と同じ値（食い違いは試験が見る） */
const STORE_URL = "https://apps.apple.com/jp/app/id6814335283";

/**
 * **「アプリで開く」を押したが、アプリが入っていない iPhone の人を、描く前に App Store へ移す**（2026-12-29 判断）。
 *
 * 入っていない人には、同じ頁がもう一方のホストで `?app=save` 付きで開く（`openInApp.ts`）。移すのは部品が動き出してからで、
 * 4Mbps で約 2.2 秒、同じ頁をもう一度見せていた。`<head>` で移せば、HTML が届いた時点で済む。
 * 印の無い頁と iPhone 以外では何もしない。`useAppFallback` は控えとして残す（iPhone 以外の印消しもそちら）
 */
export const APP_FALLBACK_SCRIPT =
    `try{if(/iPhone|iPod/.test(navigator.userAgent)&&new URLSearchParams(location.search).get("app")==="save")location.replace("${STORE_URL}")}catch(e){}`;
