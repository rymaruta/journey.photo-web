"use client";

import { useCallback, useEffect, useEffectEvent, useState } from "react";

/** これだけ足りないときに大きい版へ替える。スマホ（幅 390・3 倍）は 9% 足りないので、そこも入る線にする */
const SHORT_BY = 1.05;

/** 画面に描かれている幅（端末の画素）。`object-fit` で余白や切り抜きが出るぶんを数える */
export function drawnPixels(img: HTMLImageElement): number {
    const { width, height } = img.getBoundingClientRect();
    const byHeight = height * (img.naturalWidth / img.naturalHeight);
    const w = getComputedStyle(img).objectFit === "cover" ? Math.max(width, byHeight) : Math.min(width, byHeight);
    return w * (window.devicePixelRatio || 1);
}

/**
 * **大きく見せる写真を、あとから細かい版に替える**（2026-12-28 owner「写真の解像度が低い」の残り）。
 *
 * 代表写真はサイトに置いた横 960px の版で、PC の細かい画面では要る画素の 7 割ほどしか無い。最初から大きい版にすると
 * 頁のいちばん大きな写真が出るのが遅れるので、**先に今の版を出し、頁が落ち着いてから、足りない画面だけ**
 * 同じ写真の大きい版（Wikimedia Commons の横 1280px）を裏で読む。読めなければ今の版のまま。通信の節約の設定では替えない。
 *
 * 返すのは、いま `<img>` に出す場所と、替えた版が読めなかったときに元へ戻す関数（戻したら true）
 */
export function useSharperPhoto(getImg: () => HTMLImageElement | null | undefined, src: string, large: string | undefined): [string, () => boolean] {
    const [sharp, setSharp] = useState<{ of: string; url: string } | null>(null);
    const find = useEffectEvent(getImg);
    useEffect(() => {
        if (!large) return;
        let alive = true;
        let waiting: HTMLImageElement | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const upgrade = () => {
            const img = find();
            if (!alive || !img) return;
            // まだ届いていない（頁の中の移動では、頁の load はもう済んでいる）。届いてから見る
            if (!img.complete) { waiting = img; img.addEventListener("load", later, { once: true }); return; }
            if (!img.naturalWidth) return;
            if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
            if (drawnPixels(img) <= img.naturalWidth * SHORT_BY) return;
            const next = new Image();
            next.fetchPriority = "low";
            next.src = large;
            next.decode().then(() => { if (alive) setSharp({ of: src, url: large }); }, () => undefined);
        };
        const later = () => { timer = setTimeout(upgrade, 300); };
        if (document.readyState === "complete") later();
        else window.addEventListener("load", later, { once: true });
        return () => { alive = false; clearTimeout(timer); window.removeEventListener("load", later); waiting?.removeEventListener("load", later); };
    }, [src, large]);
    const used = sharp?.of === src;
    const revert = useCallback(() => { if (used) setSharp(null); return used; }, [used]);
    return [used ? sharp.url : src, revert];
}
