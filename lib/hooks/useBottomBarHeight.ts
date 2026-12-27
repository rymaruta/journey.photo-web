import { useCallback, useEffect, useState } from "react";

/**
 * 画面下に固定したバーの**実際の高さ**を CSS 変数 `--bottom-bar-h` に出す。
 *
 * **決め打ちの 80px が合っていなかった。** `MiniPlayer` は
 * 「`p-4` + ボタン44px + 枠線 ≒ 80px」と見積もった定数で自分を持ち上げて
 * いたが、幅320px ではボタンのラベルが折り返してバーが 95px になり、
 * **3px 重なる**（同じ z-40 でミニプレイヤーが後に描かれるので、
 * 「公開」を押したつもりでプレイヤーのボタンが反応する）。
 *
 * 見積もりをやめて測る。あわせて `PAGES_WITH_BOTTOM_BAR` というページ名の
 * 一覧も要らなくなる——**バーがあるページかどうかは、バー自身が知っている**。
 * 二重管理が1つ減る（一覧に足し忘れると、静かに重なる）。
 *
 * `ResizeObserver` が無い環境（古いブラウザ・jsdom）では、マウント時に
 * 1回だけ測る。0 のままより、その高さのぶん逃がせる方がまし。
 *
 * **一度これを汎用化して `--mini-player-h` も出していたが、戻した。**
 * 読み手は画面右下に浮いていた「＋」だけで、それを撤去したので
 * 参照0になった（`c1361795` の次のコミット）。読み手の無い変数と、
 * 呼び手が1つしか無い汎用版は、次に読む人に嘘をつく。
 * **2026-10-21 判断: 読み手が2つできたので戻した**（写真のコメントの入力欄と、
 * 旅の一冊の「この一冊を送る」。どちらも下の案内のすぐ上に貼る帯で、
 * 再生バーと同じ所に重なっていた）。下の `useMiniPlayerHeight`。
 */
function usePublishedHeight(ref: React.RefObject<HTMLElement | null>, varName: string): void {
    useEffect(() => {
        const el = ref.current;
        if (!el || typeof document === "undefined") return;
        const root = document.documentElement;
        const publish = () => {
            root.style.setProperty(varName, `${el.offsetHeight}px`);
        };
        publish();
        const RO = typeof ResizeObserver !== "undefined" ? ResizeObserver : null;
        const ro = RO ? new RO(publish) : null;
        ro?.observe(el);
        return () => {
            ro?.disconnect();
            // **必ず消す。** 残すと、バーの無いページでミニプレイヤーが
            // 宙に浮いたままになる
            root.style.removeProperty(varName);
        };
    }, [ref, varName]);
}

export function useBottomBarHeight(ref: React.RefObject<HTMLElement | null>): void {
    usePublishedHeight(ref, "--bottom-bar-h");
}

/**
 * **再生バー（`MiniPlayer`）が下の案内の上に占める高さ**を `--mini-player-h` に出す
 * （バーの高さ＋案内との間の 12px。出ていない・デスクトップで動かした間は変数ごと消す）。
 *
 * 読み手は、下の案内のすぐ上に貼る帯（写真のコメントの入力欄・旅の一冊の「この一冊を送る」）。
 * `bottom: calc(var(--bottom-bar-h) + var(--mini-player-h, 0px))` で、**再生バーが出ている間だけ
 * そのぶん上がる**（2026-10-21 判断）。バーは曲を選ぶまで描かれないので、ref ではなく
 * 「付いた瞬間に呼ばれる関数」を返す（ref だとマウントのときに `null` で、変数が一度も出ない）。
 * `body` の下の余白には足さない（再生を止めたあとも下に黒い帯が残る形になる）。
 */
export const MINI_PLAYER_GAP_PX = 12;
export function useMiniPlayerHeight(): (el: HTMLElement | null) => void {
    return usePublishedHeightCallback("--mini-player-h", MINI_PLAYER_GAP_PX);
}

/**
 * **下から出るシート（`SheetFrame`）の高さ**を `--sheet-h` に出す。読み手はお知らせ（`Toast`）——
 * 開いたままのシートで「もう一度『削除する』を押してください」と言う回に、そのボタンの上へ重ならないようにする
 */
export function useSheetHeight(ref: React.RefObject<HTMLElement | null>): void {
    usePublishedHeight(ref, "--sheet-h");
}

function usePublishedHeightCallback(varName: string, extraPx: number): (el: HTMLElement | null) => void {
    const [el, setEl] = useState<HTMLElement | null>(null);
    useEffect(() => {
        if (!el || typeof document === "undefined") return;
        const root = document.documentElement;
        const publish = () => { root.style.setProperty(varName, `${el.offsetHeight + extraPx}px`); };
        publish();
        const RO = typeof ResizeObserver !== "undefined" ? ResizeObserver : null;
        const ro = RO ? new RO(publish) : null;
        ro?.observe(el);
        return () => {
            ro?.disconnect();
            root.style.removeProperty(varName);
        };
    }, [el, varName, extraPx]);
    return useCallback((node: HTMLElement | null) => setEl(node), []);
}
