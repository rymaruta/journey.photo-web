"use client";

import { useCallback, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import {
    SITE_CSS_PATH,
    appendSiteCss,
    appliedSiteCssVersion,
    shouldCheckSiteCss,
    siteCssVersionOf,
} from "../../lib/utils/siteCss";

/**
 * 開いたままのタブで、頁を切り替えるときにサイトの CSS が新しくなっていたら足す（2026-11-29 判断・`lib/utils/siteCss.ts`）。
 *
 * - 最初の表示では何もしない（HTML と一緒に今の CSS を読んでいる）
 * - **頁の中のリンクを押し始めた時点（pointerdown）で確かめる。** 押してから新しい頁の txt が届いて描かれるまでの間に
 *   新しい CSS を取りに行けるので、新しい class が当たらない一瞬をなるべく出さない。
 *   リンクを使わない切り替え（戻る・進む、`router.push`）は、URL が変わったあとに確かめる（このときは一瞬出うる）
 * - 前に確かめてから 60 秒以上たっていれば `/styles/site.css` を確かめる
 *   （`no-cache` なので、変わっていなければ 304 で中身は送られない）
 * - 版の印が違えば、新しい CSS を足す
 * - 読み込んである CSS に印が無い（開発中）なら何もしない
 */
export default function SiteCssRefresh() {
    const pathname = usePathname();
    const first = useRef(true);
    const lastCheckedAt = useRef(0);

    const check = useCallback(() => {
        const now = Date.now();
        if (!shouldCheckSiteCss(lastCheckedAt.current, now)) return;
        lastCheckedAt.current = now;
        const applied = appliedSiteCssVersion(document);
        if (!applied) return;
        fetch(SITE_CSS_PATH, { cache: "no-cache" })
            .then((res) => (res.ok ? res.text() : ""))
            .then((text) => {
                const latest = siteCssVersionOf(text);
                if (!latest || latest === applied) return;
                appendSiteCss(document, latest);
            })
            .catch(() => undefined); // 確かめられなくても、今の CSS のまま使える
    }, []);

    // 頁の中のリンクを押し始めたとき（別の頁へ行くリンクだけ）
    useEffect(() => {
        const onPointerDown = (e: PointerEvent) => {
            const a = (e.target as Element | null)?.closest?.("a[href]");
            if (!(a instanceof HTMLAnchorElement)) return;
            const url = new URL(a.href, location.href);
            if (url.origin !== location.origin || url.pathname === location.pathname) return;
            check();
        };
        document.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
        return () => document.removeEventListener("pointerdown", onPointerDown, { capture: true });
    }, [check]);

    // URL が変わったあと（リンクを使わない切り替えの分）
    useEffect(() => {
        if (first.current) {
            first.current = false;
            lastCheckedAt.current = Date.now();
            return;
        }
        check();
    }, [pathname, check]);

    return null;
}
