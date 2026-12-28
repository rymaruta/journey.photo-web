"use client";

import React, { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { spotCardSrcSet } from "@/lib/utils/spotThumbPath";

/**
 * 写真（遅延読み込み）。`onFail` は読めなかったときに呼ぶ（`usePhotoFailed` の関数を渡す＝写真ごとに同じ関数）。
 *
 * 🔴 **代替文は空（飾り）が既定。** 札のリンクは名前と件数を文字で持つので、写真の代替文を足すと読み上げが
 * 「阿寒湖 北海道 120」（北海道の札の写真が阿寒湖）や「阿寒湖 阿寒湖」になる（2026-11-10 確かめ役の指摘）。
 * 画像検索への影響（2026-11-10 事実）: 札の写真は小さい版（`/images/spots/thumb/…`）で、代替文は全 3,121 件が
 * スポットの名前そのもの（`topicCardCover` が `alt || name`）。スポットの頁の大きい写真（`/images/spots/…`）は
 * 代替文を持ったまま（例: `akanko.jpg` の `alt="阿寒湖"`）なので、落ちるのは小さい版の名前だけ
 *
 * 🔴 **水和の前に読み損ねた写真も拾う。** 静的 HTML の `<img>` は React が付く前に読み込みを始めるので、
 * そのあいだに失敗すると `onError` は届かない（React は付いたあとの出来事しか聞かない）。
 * 付いた時点で `complete`（読み終えたか壊れた）なのに `naturalWidth` が 0 なら、もう1回読んで確かめ、読めなければ失敗とする。
 * 遅延でまだ読みに行っていない写真は `complete` が偽なので、ここでは拾わない（あとで `onError` が来る）
 * ——2026-11-10 実測（`next build` の書き出し・Playwright の Chromium と WebKit・電話 390 と PC 1280・/spots と北海道）:
 * まだ読んでいない写真は両方とも `complete` が偽（例: WebKit の電話の /spots で 40 枚すべて）、確かめの読み直しは 0 回
 * （開いて 3 秒で読みに行った写真は、電話の /spots で Chromium 66/66・WebKit 26/66。同じ写真を2回読んだものは無い）
 *
 * **`sizes`（札の幅）と `cell`（札の 幅 ÷ 高さ）を必ず渡す**（2026-12-26 owner「写真の解像度が低くなりすぎてる気がする」）。
 * 小さい版は短い辺 240px で、2倍・3倍の細かさの画面では引き伸ばしになっていた。渡すと、ブラウザが札用の版
 * （短い辺 480px）と選び分ける。札用の版はビルドが作る物でコミットしていないので、**読めなければ小さい版に戻してから**、
 * それも駄目なら `onFail`（作れなかった1枚や、AVIF を読めない古いブラウザのために写真ごと消さない）
 */
export default function SpotPhoto({ src, sizes, cell, tile, onFail, alt = "", className = "absolute inset-0 w-full h-full object-cover" }: {
    src: string; sizes: string; cell: number; tile?: boolean; onFail: () => void; alt?: string; className?: string;
}) {
    const ref = useRef<HTMLImageElement>(null);
    const [noCard, setNoCard] = useState<string | null>(null);
    const srcSet = noCard === src ? undefined : spotCardSrcSet(src, cell, tile);
    const failed = useEffectEvent(() => { if (srcSet) setNoCard(src); else onFail(); });
    useEffect(() => {
        const img = ref.current;
        if (!img || !img.complete || img.naturalWidth !== 0) return;
        // 壊れて見えるときだけ、同じ場所をもう1回読んで確かめる（読めたら札はそのまま）。
        // 「付いた時点で complete かつ幅 0」だけで決めないのは、試験の DOM（happy-dom）が読み込まない写真を
        // 最初からその形で返すため——本物のブラウザでも、確かめてから替える方が取り違えが無い
        let alive = true;
        const probe = new Image();
        probe.onerror = () => { if (alive) failed(); };
        probe.src = img.currentSrc || img.src;
        return () => { alive = false; probe.onerror = null; };
    }, [src, srcSet]);
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img ref={ref} src={src} srcSet={srcSet} sizes={srcSet ? sizes : undefined} alt={alt} loading="lazy" decoding="async"
             onError={() => { if (srcSet) setNoCard(src); else onFail(); }}
             className={className} data-testid="spot-photo" />
    );
}

/** 写真が読めなかったか（`SpotPhoto` の `onFail` で立てる）。src が変われば戻す */
export function usePhotoFailed(src: string | undefined): [boolean, () => void] {
    const [failed, setFailed] = useState<string | null>(null);
    // 同じ写真のあいだは同じ関数（`SpotPhoto` の確かめを描くたびにやり直さない）
    const fail = useCallback(() => { if (src) setFailed(src); }, [src]);
    return [!!src && failed === src, fail];
}
