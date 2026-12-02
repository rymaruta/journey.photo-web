"use client";

import React from "react";
import { SignalSlashIcon } from "@heroicons/react/24/outline";

const subscribeOnline = (fn: () => void) => {
    window.addEventListener("online", fn);
    window.addEventListener("offline", fn);
    return () => { window.removeEventListener("online", fn); window.removeEventListener("offline", fn); };
};

/**
 * **電波が届かないときの帯**（板 Components 06「OFFLINE 電波なし: 上に帯で出す。画面は閉じない」・札 journey.photo-ios#796）。
 *
 * ホームの写真の一覧を取りに行って駄目だった回に、上に出す。下には前に見た写真（ビルド時の控えと Service Worker の控え）を
 * そのまま出す（空にしない）。その場で「もう一度」を押せる（`usePhotos` の `retry`）。
 * 形は案内の帯（真鍮 8% の地・真鍮の印と字。板 05）。端末が圏外と言っているときは「電波が届いていません」、
 * つながっているのに取れなかったときは「写真を読み込めませんでした」と言い分ける（何が起きたかを書く）
 */
export default function OfflineBand({ locale, onRetry }: { locale: "ja" | "en"; onRetry: () => void }) {
    const en = locale === "en";
    // 描いたあとだけ読む（静的な HTML と最初の描画は「つながっている」）
    const offline = React.useSyncExternalStore(subscribeOnline, () => navigator.onLine === false, () => false);
    return (
        <div role="status" data-testid="home-offline" className="flex items-center gap-3 rounded-xl bg-accent-soft px-4 py-3 mb-4">
            <SignalSlashIcon aria-hidden="true" className="flex-shrink-0 text-accent" style={{ width: 20, height: 20, strokeWidth: 1.8 }} />
            <span className="flex-1 min-w-0 flex flex-col">
                <span className="font-semibold text-accent" style={{ fontSize: "14px", lineHeight: "20px" }}>
                    {offline ? (en ? "No connection" : "電波が届いていません") : (en ? "Couldn't load photos" : "写真を読み込めませんでした")}
                </span>
                <span className="text-text-2" style={{ fontSize: "12px", lineHeight: "16px" }}>
                    {en ? "Showing photos you've seen before" : "前に見た写真を出しています"}
                </span>
            </span>
            <button type="button" onClick={onRetry} data-testid="home-offline-retry"
                    className="flex-shrink-0 inline-flex items-center justify-center rounded-full border border-line-strong text-white px-4 font-semibold focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                    style={{ minHeight: 44, fontSize: "13px", touchAction: "manipulation" }}>
                {en ? "Try again" : "もう一度"}
            </button>
        </div>
    );
}
