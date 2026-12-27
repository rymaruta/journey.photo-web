"use client";

import React, { useCallback, useEffect, useState } from "react";
import SheetFrame from "../components/SheetFrame";
import { RetryButton } from "../components/StateViews";
import { BTN_LINE } from "../components/buttonStyles";

/**
 * プロフィールの QR コード（目の前の人に見せる）。窓はほかの確認と同じ黒い地で、読み取れるよう QR の所だけ白にする。
 * QR を作る部品は、開いたときだけ読む
 */
export default function ProfileQrSheet({ url, name, username, locale, onClose, openerRef }: {
    url: string; name: string; username?: string; locale: "ja" | "en";
    onClose: () => void; openerRef: React.RefObject<HTMLElement | null>;
}) {
    const en = locale === "en";
    const [src, setSrc] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);
    const make = useCallback(async () => {
        setFailed(false);
        try {
            const QRCode = await import("qrcode");
            setSrc(await QRCode.toDataURL(url, { width: 512, margin: 1 }));
        } catch {
            setFailed(true);
        }
    }, [url]);
    useEffect(() => { void make(); }, [make]);

    return (
        <SheetFrame label={en ? "Profile QR code" : "プロフィールのQRコード"} onClose={onClose} openerRef={openerRef} desktopWidth="lg:max-w-[340px]" testId="profile-qr">
            <div className="text-center">
                {failed ? (
                    <div className="mx-auto flex aspect-square w-full max-w-[240px] flex-col items-center justify-center gap-3 rounded-xl ring-1 ring-inset ring-line">
                        <p role="alert" className="m-0 text-base text-white">{en ? "Couldn't make the QR code" : "QRコードを作れませんでした"}</p>
                        <RetryButton onRetry={() => void make()} locale={locale} />
                    </div>
                ) : src ? (
                    <div className="mx-auto w-full max-w-[240px] rounded-xl bg-white p-3">
                        {/* 名前は窓と下の字が言うので、画像は飾りにする（同じことを二度読ませない） */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={src} alt="" className="block w-full" />
                    </div>
                ) : (
                    <div role="status" aria-label={en ? "Loading" : "読み込んでいます"} className="mx-auto aspect-square w-full max-w-[240px] rounded-xl bg-surface-7 motion-safe:animate-pulse" />
                )}
                <p className="m-0 mt-4 truncate text-lg font-semibold text-white">{name}</p>
                {username && <p className="m-0 truncate text-sm text-text-3">@{username}</p>}
                <p className="m-0 mt-2 text-sm text-text-2">{en ? "Scan to open this profile" : "スキャンしてプロフィールを開く"}</p>
                <button type="button" onClick={onClose}
                        className={`mt-5 flex w-full items-center justify-center hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent ${BTN_LINE}`}
                        style={{ minHeight: "50px", touchAction: "manipulation" }}>
                    {en ? "Close" : "閉じる"}
                </button>
            </div>
        </SheetFrame>
    );
}
