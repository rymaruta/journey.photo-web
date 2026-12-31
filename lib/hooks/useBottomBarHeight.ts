import { useCallback, useEffect, useState } from "react";

/** 要素の高さ（＋ `extraPx`）を CSS 変数に出し続ける。返す関数で片付ける（変数ごと消す） */
function publishHeight(el: HTMLElement, varName: string, extraPx: number): () => void {
    const root = document.documentElement;
    const publish = () => root.style.setProperty(varName, `${el.offsetHeight + extraPx}px`);
    publish();
    // `ResizeObserver` が無い環境では、1回だけ測る（0 のままより、その高さのぶん逃がせる方がまし）
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(publish) : null;
    observer?.observe(el);
    return () => {
        observer?.disconnect();
        // **必ず消す。** 残すと、バーの無いページでミニプレイヤーが宙に浮いたままになる
        root.style.removeProperty(varName);
    };
}

/**
 * 画面下に固定したバーの**実際の高さ**を CSS 変数 `--bottom-bar-h` に出す。
 * **決め打ちしない**——幅320px ではボタンのラベルが折り返して高くなり、再生バーと重なった
 */
export function useBottomBarHeight(ref: React.RefObject<HTMLElement | null>): void {
    useEffect(() => (ref.current ? publishHeight(ref.current, "--bottom-bar-h", 0) : undefined), [ref]);
}

/**
 * **画面ごとの下の帯**（「保存」「削除」「投稿する」）の高さを `--page-bar-h` に出す。
 * `body` がそのぶんも下に空ける（`globals.css`）——空けないと、帯がフッターの最後の行を覆って押せなくなる。
 *
 * 🔴 **`--bottom-bar-h` とは別の変数にする。** 1つの変数に2人が書くと、あとから描いた方の高さで再生バーが浮く。
 *
 * **ref ではなく「付いた瞬間に呼ばれる関数」を返す。** この帯は読み込みが済んでから描かれるので、
 * マウント時の effect では `ref.current` が null のままになる（`BottomNav` は常に描かれるので ref で足りる）
 */
export function usePageBarHeight(): (el: HTMLElement | null) => void {
    return usePublishedHeightCallback("--page-bar-h", 0);
}

/**
 * **再生バー（`MiniPlayer`）が下の案内の上に占める高さ**を `--mini-player-h` に出す
 * （バーの高さ＋案内との間の 12px。出ていない・デスクトップで動かした間は変数ごと消す）。
 *
 * 読み手は、下の案内のすぐ上に貼る帯（写真のコメントの入力欄・旅の一冊の「この一冊を送る」）。
 * `bottom: calc(var(--bottom-bar-h) + var(--mini-player-h, 0px))` で、**再生バーが出ている間だけ
 * そのぶん上がる**（2026-10-21 判断）。バーは曲を選ぶまで描かれないので、`usePageBarHeight` と
 * 同じ「付いた瞬間に呼ばれる関数」の形にする。
 *
 * 🔴 `--page-bar-h` には書かない。あちらは `body` とフッターが下を空ける量で、再生バーは
 * 浮いているだけ（空けると、再生を止めたあとも下に黒い帯が残る形になる）。
 */
export const MINI_PLAYER_GAP_PX = 12;
export function useMiniPlayerHeight(): (el: HTMLElement | null) => void {
    return usePublishedHeightCallback("--mini-player-h", MINI_PLAYER_GAP_PX);
}

function usePublishedHeightCallback(varName: string, extraPx: number): (el: HTMLElement | null) => void {
    const [el, setEl] = useState<HTMLElement | null>(null);
    useEffect(() => (el ? publishHeight(el, varName, extraPx) : undefined), [el, varName, extraPx]);
    return useCallback((node: HTMLElement | null) => setEl(node), []);
}
