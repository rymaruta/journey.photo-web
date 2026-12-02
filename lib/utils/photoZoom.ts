"use client";

import { flushSync } from "react-dom";

/**
 * **写真を開く動き**（格子の写真が、その場所から広がって開く・閉じると元の場所へ縮んで戻る）。
 *
 * 2026-12-02 判断（owner「写真を開く動きも推奨で」・案の模型の「5 写真を開く動き」）。
 * iOS の拡大の移り（`navigationTransition(.zoom)`）と同じ動きを、Web は View Transitions で出す。
 *
 * 道は3つあり、どれもこの部品で動かす（写しを作らない）:
 *
 *   1. **格子から写真の頁へ移る**（`<Link href="/photo/<id>">`）。押した札の絵と位置を預け、写真の頁の写真が
 *      描けた瞬間（同じ描画の中）に、その札の写しを元の位置に置いて「写し → 頁の写真」と広げる
 *   2. **写真の頁から戻るで格子へ帰る**。頁の写真が消える瞬間に絵と位置を預け、格子の札が描けた瞬間に
 *      「写し → 押した札」と縮める
 *   3. **その場で開く窓**（`GalleryModal`。静的頁の無い新着写真と、観光スポットの頁の写真）。
 *      開く・閉じるの状態の更新を `runPhotoZoom` で包む（ブラウザが今の画面を写してから更新する）
 *
 * React の `<ViewTransition>` は使わない（2026-12-02 に Chromium で試して外した）。
 *   - 戻る（popstate）では React が動かさない。Next は戻るの描画を、急ぎの更新（`useOptimistic` の印）と
 *     いっしょに描くので、React の「移り変わりだけの描画」にならない（lanes が Sync を含む）
 *   - `<ViewTransition>` の入った札が移り変わりの中で描かれると、名前が無くても React が頁全体の
 *     切り替え（250ms の重ね）を始める。札のある頁へのすべての移動と、窓の開閉の途中の URL の書き換えで
 *     起き、こちらの動きを途中で打ち切った
 *
 * 対応しないブラウザと「視差効果を減らす」（`prefers-reduced-motion: reduce`）では何もしない＝今までどおりすぐ切り替わる。
 */

/** `::view-transition-group(.photo-zoom)` の動きの長さと曲線は `app/globals.css` に置く */
export const PHOTO_ZOOM_CLASS = "photo-zoom";

/**
 * 写真の id から `view-transition-name` を作る。**1つの頁の中で重ならない**よう、写真ごとに1つ
 * （名前は動きの間だけ、動かす2つの箱にだけ付ける）。
 *
 * 名前は CSS の識別子なので、英数字と `-` 以外（`_` も）は `_<16進>_` に置き換える
 * （id は UUID だが、古い写真や手で入れた写真に何が来ても名前が壊れない・別の id と同じ名前にならない）。
 */
export function photoZoomName(photoId: string): string {
    const safe = Array.from(photoId)
        .map((ch) => (/^[A-Za-z0-9-]$/.test(ch) ? ch : `_${ch.codePointAt(0)!.toString(16)}_`))
        .join("");
    return `photo-zoom-${safe}`;
}

type ViewTransitionLike = { finished: Promise<unknown> };
type DocWithVT = Document & { startViewTransition?: (update: () => void | Promise<void>) => ViewTransitionLike };

/** このブラウザが View Transitions を持っているか */
export function photoZoomSupported(doc: Document | undefined = typeof document === "undefined" ? undefined : document): boolean {
    return !!doc && typeof (doc as DocWithVT).startViewTransition === "function";
}

const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";

/** 「視差効果を減らす」が入っているか（`matchMedia` の無い環境では入っていないと読む） */
export function prefersReducedMotion(win: Window | undefined = typeof window === "undefined" ? undefined : window): boolean {
    try {
        return !!win?.matchMedia?.(REDUCE_QUERY).matches;
    } catch {
        return false;
    }
}

/** 動かしてよいか。**対応していて、動きを減らす設定でない**ときだけ */
export function canPhotoZoom(): boolean {
    return photoZoomSupported() && !prefersReducedMotion();
}

/** 札と、開いた先の写真の箱に付ける印（`data-*`）。動きはこれで箱を探す */
export const SOURCE_ATTR = "data-photo-zoom-source";
export const TARGET_ATTR = "data-photo-zoom-target";

/** 開いた先の写真の箱に付ける印（写真の頁の `PhotoZoomTarget` と、その場で開く窓の写真の箱） */
export function photoZoomTargetProps(photoId: string): Record<string, string> {
    return { [TARGET_ATTR]: photoId };
}

const escapeAttr = (v: string) => (typeof CSS !== "undefined" && CSS.escape ? CSS.escape(v) : v.replace(/["\\]/g, "\\$&"));

// 文書が無いとき（頁を離れたあと・試験の片付けのあと）は何も無いと答える。窓の写真を待つ間（`OPEN_WAIT_MS`）に
// 文書が消えると、ここで ReferenceError になっていた（2026-12-02、CI の試験の片付けのあとに走った）
function sourcesOf(photoId: string): HTMLElement[] {
    if (typeof document === "undefined") return [];
    return Array.from(document.querySelectorAll<HTMLElement>(`[${SOURCE_ATTR}="${escapeAttr(photoId)}"]`));
}
function findTargetElement(photoId: string): HTMLElement | null {
    if (typeof document === "undefined") return null;
    return document.querySelector<HTMLElement>(`[${TARGET_ATTR}="${escapeAttr(photoId)}"]`);
}

/**
 * 札が画面に半分以上見えているか。縮んで戻る先がほとんど画面の外だと、写真が画面の端へ飛んで消える動きになり、
 * どこへ戻ったか分からない（人のページは戻ったあとに上の段が後から入り、札が一度画面の上へ外れる）。
 * そのときは動かさない（今までどおり）
 */
function inViewport(el: Element): boolean {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const visibleH = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
    const visibleW = Math.min(r.right, window.innerWidth) - Math.max(r.left, 0);
    return visibleH >= r.height / 2 && visibleW >= r.width / 2;
}

function setName(el: HTMLElement, name: string): void {
    el.style.setProperty("view-transition-name", name);
    el.style.setProperty("view-transition-class", PHOTO_ZOOM_CLASS);
}
function clearName(el: HTMLElement | null): void {
    el?.style.removeProperty("view-transition-name");
    el?.style.removeProperty("view-transition-class");
}

/* ── どの札を押したか ─────────────────────────────────────────────────
 * 同じ写真が1つの頁に2回出ることがある（探すの「おすすめ」の列と結果の格子、観光スポットの頁の
 * 大きい1枚と写真の帯）。押した札そのものと、「その写真の札のうち上から何番目か」を覚える。
 * 頁を移って戻ると札は作り直されるので、戻ったときは番目で同じ札を探す。 */

type Pressed = { photoId: string; el: HTMLElement; ordinal: number; at: number };
let pressed: Pressed | null = null;
let pressedGhost: { photoId: string; ghost: HTMLElement } | null = null;

/** 押してから開くまでの間。これより古い覚えは「押して開いた」と読まない（通知・共有リンク・遅い回線） */
const FRESH_PRESS_MS = 4000;

/**
 * 押した場所から、札を探す。札の中を押したとき（指・マウス）と、札を包むリンクに
 * フォーカスして Enter を押したとき（押した先がリンクそのもの）の両方を拾う。
 */
export function sourceFromEventTarget(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof Element)) return null;
    const inside = target.closest<HTMLElement>(`[${SOURCE_ATTR}]`);
    if (inside) return inside;
    const link = target.closest("a,button");
    return link?.querySelector<HTMLElement>(`[${SOURCE_ATTR}]`) ?? null;
}

/** 押した札を覚える（document に1つだけ付ける聞き手。`PhotoZoomSource` が付ける） */
export function rememberPressedSource(e: Event): void {
    const el = sourceFromEventTarget(e.target);
    const photoId = el?.getAttribute(SOURCE_ATTR);
    if (!el || !photoId) return;
    pressed = { photoId, el, ordinal: Math.max(0, sourcesOf(photoId).indexOf(el)), at: Date.now() };
    // 写真の頁へ移るときのために、押した瞬間の絵と位置を写しておく（頁が移る描画では、札はもう DOM から
    // 外れていて測れない）。絵の要素を写すだけで、画像は取り直さない
    const ghost = canPhotoZoom() ? makeGhost(el) : null;
    pressedGhost = ghost ? { photoId, ghost } : null;
}

function freshPress(photoId: string): Pressed | null {
    return pressed && pressed.photoId === photoId && Date.now() - pressed.at < FRESH_PRESS_MS ? pressed : null;
}

/** 試験用: 覚えを消す */
export function resetPhotoZoomState(): void {
    pressed = null;
    pressedGhost = null;
    held = null;
    viewerSource = null;
    if (scrollPause) {
        clearTimeout(scrollPause.timer);
        document.documentElement.style.scrollBehavior = scrollPause.behavior;
        document.documentElement.style.overflowAnchor = scrollPause.anchor;
        scrollPause = null;
    }
}

/* ── 写しから広げる・縮める（道 1 と 2） ──────────────────────────────── */

/** 消える箱の写しを、今の画面の位置に固定して作る（まだ置かない）。押せない・読み上げない飾り */
function makeGhost(from: HTMLElement): HTMLElement | null {
    const r = from.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || r.bottom <= 0 || r.top >= window.innerHeight) return null;
    const ghost = from.cloneNode(true) as HTMLElement;
    ghost.removeAttribute(SOURCE_ATTR);
    ghost.removeAttribute(TARGET_ATTR);
    ghost.setAttribute("aria-hidden", "true");
    ghost.setAttribute("data-photo-zoom-ghost", "");
    Object.assign(ghost.style, {
        position: "fixed", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`,
        right: "auto", bottom: "auto", margin: "0", zIndex: "2147483000", pointerEvents: "none", overflow: "hidden",
    });
    return ghost;
}

/**
 * 新しい頁が描けた瞬間（同じ描画の中）に、写しを元の位置に置き、次のコマで「写し → 着いた箱」と動かす。
 *
 * 写しはすぐ置く（次に描かれる絵から、写真が元の位置に在る）。着いた箱は動き始めるまで隠す
 * （隠さないと、動き始めの絵に着いた先の写真が先に写り、同じ写真が2枚見える）。
 * 動かすのは次のコマ——この描画の時点では、ブラウザが見ていた位置（スクロール）をまだ戻していない
 * （Chromium で確かめた: ここでは 0、次のコマで 500 に戻る）。今始めると、行き先がずれる
 */
function zoomFromGhost(photoId: string, ghost: HTMLElement, to: HTMLElement): void {
    const name = photoZoomName(photoId);
    document.body.appendChild(ghost);
    to.style.setProperty("visibility", "hidden");
    requestAnimationFrame(() => {
        const reveal = () => to.style.removeProperty("visibility");
        if (!ghost.isConnected || !to.isConnected) { ghost.remove(); reveal(); return; }
        setName(ghost, name);
        const restore = () => { ghost.remove(); reveal(); clearName(to); };
        let vt: ViewTransitionLike;
        try {
            vt = (document as DocWithVT).startViewTransition!(() => {
                ghost.remove();
                reveal();
                // 行き先が見えていれば動かす。見えていなければ写しが消えるだけ
                if (inViewport(to)) setName(to, name);
            });
        } catch {
            // 始められなかった（文書が隠れている・ほかの移り変わりの途中など）。動かさずに元へ戻す
            restore();
            return;
        }
        vt.finished.catch(() => {}).finally(restore);
    });
}

/**
 * 道 1: 写真の頁の写真が描けた（`PhotoZoomTarget` の layout の効果・頁を移った描画の中）。
 * 格子で押してすぐの札が同じ写真なら、その札の写しから広げる。直に開いた頁（検索・共有リンク）では何もしない。
 */
export function arriveAtPhotoPage(photoId: string, target: HTMLElement): void {
    const p = freshPress(photoId);
    const ghost = p && !p.el.isConnected && pressedGhost?.photoId === photoId ? pressedGhost.ghost : null;
    pressedGhost = null;
    if (!ghost || !canPhotoZoom()) return;
    zoomFromGhost(photoId, ghost, target);
}

/** なめらかなスクロールと錨を止めている間の、元の書き方と、戻すタイマー */
let scrollPause: { behavior: string; anchor: string; timer: ReturnType<typeof setTimeout> } | null = null;
const SCROLL_PAUSE_MS = 1000;

function pauseSmoothScroll(): void {
    const html = document.documentElement;
    if (scrollPause) {
        clearTimeout(scrollPause.timer);
    } else {
        scrollPause = { behavior: html.style.scrollBehavior, anchor: html.style.overflowAnchor, timer: 0 as unknown as ReturnType<typeof setTimeout> };
        html.style.scrollBehavior = "auto";
        html.style.overflowAnchor = "none";
    }
    scrollPause.timer = setTimeout(() => {
        if (!scrollPause) return;
        html.style.scrollBehavior = scrollPause.behavior;
        html.style.overflowAnchor = scrollPause.anchor;
        scrollPause = null;
    }, SCROLL_PAUSE_MS);
}

type Held = { photoId: string; ghost: HTMLElement; ordinal: number };
let held: Held | null = null;

/**
 * 道 2: 写真の頁を戻るで離れる（`PhotoZoomTarget` の layout の片付け・DOM が外される前）。頁の写真の写しを預ける。
 * 写しにも `<img>` の保存止め（`draggable=false`・長押しのメニューを出さない）がそのまま付いていて、保存の道は増えない。
 */
export function holdPhotoZoomReturn(photoId: string, target: HTMLElement): void {
    held = null;
    if (!canPhotoZoom()) return;
    const ghost = makeGhost(target);
    if (!ghost) return;
    const mine: Held = { photoId, ghost, ordinal: pressed?.photoId === photoId ? pressed.ordinal : 0 };
    held = mine;
    // 戻った位置（スクロール）を、なめらかにではなく一度で戻させる。`html { scroll-behavior: smooth }`
    // （`app/globals.css`）のままだと、ブラウザが戻す位置が約450ms かけて流れ（Chromium で 0 → 500 を実測）、
    // 札の行き先が動いている間に縮める形になる。
    // いっしょにスクロールの錨（`overflow-anchor`）も止める。一度で戻したあとに上の段が後から読み込まれると
    // （人のページの旅の記録）、錨がその分だけ位置を押し下げ、見ていた位置からずれた（500 → 804 を実測）。
    // なめらかに戻していた今までは、流れ終わりの位置が 500 に決まっていたので、ずれなかった。
    // 1秒たったら元の書き方に戻す（今までの流れる長さより長く取る）
    // 1秒以内にもう一度戻ったときは、元の書き方を取り直さない（取り直すと上書きした値を「元」と覚え、ずっと残る）。
    // 戻すまでの時間だけ延ばす
    pauseSmoothScroll();
    // 同じ描画の中で札が受け取らなければ捨てる（札の layout の効果は、この片付けと同じ描画の中で走る）
    queueMicrotask(() => { if (held === mine) held = null; });
}

/**
 * 道 2 の続き: 戻った先の頁で札が描けた（`PhotoZoomSource` の layout の効果）。押した番目の札なら、写しから縮める。
 * 同じ描画の札の効果はすべて DOM が揃ったあとに走るので、番目は DOM の並びで数えられる。
 */
export function returnToSource(photoId: string, source: HTMLElement): void {
    if (!held || held.photoId !== photoId) return;
    const all = sourcesOf(photoId);
    const chosen = all[held.ordinal] ?? all[0];
    if (chosen !== source) return;
    const { ghost } = held;
    held = null;
    if (!canPhotoZoom()) return;
    pressed = { photoId, el: source, ordinal: all.indexOf(source), at: 0 };
    zoomFromGhost(photoId, ghost, source);
}

/* ── その場で開く窓（道 3） ─────────────────────────────────────────── */

/** 窓の写真が出るまで待つ長さ（後から読み込む窓の初回）。これを過ぎたら待たずに切り替える */
const OPEN_WAIT_MS = 400;

/** 窓を開いた札（閉じるとき、同じ写真の札が2つあっても押した方へ戻る） */
let viewerSource: HTMLElement | null = null;

/**
 * 窓を閉じたときに縮んで戻る札。窓を開いた札がまだ在ればそれ、無ければ画面に見えている同じ写真の札
 * （窓の中で次の写真へ送ったあとは、その写真の札へ戻る）。見えていなければ動かさない。
 */
function findVisibleSource(photoId: string): HTMLElement | null {
    const all = sourcesOf(photoId);
    const preferred = all.find((el) => el === viewerSource);
    if (preferred && inViewport(preferred)) return preferred;
    return all.find(inViewport) ?? null;
}

/**
 * **その場で開く窓**の開く・閉じるを、写真が広がる・縮む動きで包む。
 *
 * - `open`: 格子で押した札（押してすぐのものだけ）→ 窓の写真
 * - `close`: 窓の写真 → 画面に見えている同じ写真の札
 *
 * 動かせないとき（対応しない・動きを減らす・元か先が無い）は `update` をその場で呼ぶ＝今までどおり。
 * 動かすときは、ブラウザが今の画面を写したあとに `update` を呼ぶ（1コマ遅れる）ので、
 * 呼ぶ側は `update` の結果を同期で当てにしない。
 */
export function runPhotoZoom(photoId: string, direction: "open" | "close", update: () => void): void {
    if (!canPhotoZoom()) { update(); return; }
    let from: HTMLElement | null;
    if (direction === "open") {
        const p = freshPress(photoId);
        from = p && p.el.isConnected && inViewport(p.el) ? p.el : null;
        pressed = null;
        pressedGhost = null;
    } else {
        from = findTargetElement(photoId);
        // 戻る先の札が見えていなければ動かさない
        if (from && !findVisibleSource(photoId)) from = null;
    }
    if (!from) { update(); return; }
    if (direction === "open") viewerSource = from;

    const name = photoZoomName(photoId);
    setName(from, name);
    let to: HTMLElement | null = null;
    const findTo = () => (direction === "open" ? findTargetElement(photoId) : findVisibleSource(photoId));
    let updated = false;
    const runUpdate = () => { if (!updated) { updated = true; flushSync(update); } };
    let vt: ViewTransitionLike;
    try {
        vt = (document as DocWithVT).startViewTransition!(async () => {
            clearName(from);
            runUpdate();
            // 窓は後から読み込む部品のことがある（観光スポットの頁の `dynamic(() => import("./GalleryModal"))`）。
            // 初めて開くときは、窓の写真が出るまで少しだけ待つ（待つ間は前の絵のまま止まる）
            to = findTo();
            for (let waited = 0; !to && waited < OPEN_WAIT_MS && typeof document !== "undefined"; waited += 16) {
                await new Promise((r) => setTimeout(r, 16));
                to = findTo();
            }
            if (to) setName(to, name);
        });
    } catch {
        // 始められなかった。名前を外して、動かさずに開く・閉じる（状態の更新は必ず1回）
        clearName(from);
        clearName(to);
        if (!updated) { updated = true; update(); }
        return;
    }
    vt.finished.catch(() => {}).finally(() => { clearName(from); clearName(to); });
}
