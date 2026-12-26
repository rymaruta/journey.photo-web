/**
 * 押せるチップ（絞り込み・タグ・県・機材）の色。
 *
 *   選んでいない  白7%（`bg-chip`）＋ 白8%の縁（`ring-line`）＋ `#D4D4D4`（`text-chip-text`）
 *   選んでいる    真鍮の塗り（`bg-accent`）＋ 墨（`text-ink`）・600
 *
 * **2026-12-26 の板（Common 26）**: 「選んでいる物は真鍮、白は写真の画面の主ボタンだけ」に揃えた。以前は白の塗り＋✓。
 * どれも1つだけ選ぶチップなので ✓ は外した（塗りと太字で分かり、選び直しても幅がほとんど動かない）。
 * **iOS の `PillChip` は白＋✓ のままなので、ここは形がずれる**（板で承知の上）
 *
 * 以前は画面ごとに書いていて、絞り込み（`FilterBar`）だけ旧い「白7%・縁なし・白70%」、
 * スポットの一覧などは色だけ合って縁が無い、とばらばらだった。
 *
 * **寸法は `CHIP_SIZE`**（高さ 36・字 13・左右 14）。一覧の中の小さなタグ
 * （写真ページ・タイムライン）は画面ごとの寸法のまま——`CHIP_OFF`/`CHIP_ON` は色だけを持つ。
 * 縁は `ring-inset` で内側に描く（外に描くと並びの隙間が 1px ずつ詰まる）。
 * **キーボードの輪も定数が持つ**（画面ごとに書くと、選択中と非選択で色を分けられない）。
 * どちらも**内側の 2px**——外側に描くと、横スクロールの行（縦の余白なし）で上下が切れる
 * （選択中の輪が左右の端しか見えなかった・レビューの実測）。
 *   非選択  真鍮（チップの地 白7%＝黒の上で #121212 に対して 8.16:1）
 *   選択中  墨（真鍮の地に対して 8:1 以上。真鍮の輪だと地に溶ける）
 * **ブラウザ既定の輪（outline）は消す**。消さない画面では外に白・内に真鍮の二重の輪になっていた
 * （タイムライン・写真ページ・探すの機材・スポット一覧）。
 * 🔴 **`outline-none` ではなく `outline-hidden`。** 輪は box-shadow なので、Windows のハイコントラスト
 * （forced-colors）では描かれない。`outline-none` だとフォーカスの印が何も残らない。
 * `outline-hidden` は普段は同じく消え、forced-colors のときだけ透明の outline を系統色で描く。
 * その outline は既定で外側（offset 2px）なので、横スクロールの行（縦の余白なし）で上下が切れる
 * ——`-outline-offset-2` で内側に寄せる（生成順で outline-hidden より後に並ぶので勝つ）。
 * ⚠️ **使う側で `focus:outline-none` を足さない。** 後に並ぶので forced-colors の outline を消す
 * （`chipStyles.test.ts` が、定数と別名 `CHIP_CLASS` を使う行の前後3行を見ている。
 *  `focus-visible:outline-none`・`outline-0`・offset の上書きも同じく落とす）
 *
 * **カーソルを乗せたら `bg-white/15`。** 以前の `hover:bg-surface-2` は `bg-chip` と同じ値
 * で何も変わっていなかった（v1 で `globals.css` の2つのトークンが同じ値だった）。
 *
 * ⚠️ **`CHIP_ON` は明るい塗り（`bg-accent`）のままにする。** `app/__tests__/textContrast.test.ts` が
 * `CHIP_ON` を「明るい塗り」として数え、その上に白い文字が無いかを見ている。
 */
export const CHIP_OFF = "bg-chip text-chip-text ring-1 ring-inset ring-line hover:bg-white/15 hover:text-white focus:outline-hidden focus:-outline-offset-2 focus-visible:ring-2 focus-visible:ring-accent";
export const CHIP_ON = "bg-accent text-ink font-semibold ring-inset focus:outline-hidden focus:-outline-offset-2 focus-visible:ring-2 focus-visible:ring-ink";

/**
 * **押せるチップの寸法（板 `.chip`: 高さ 36・字 13・左右 14。2026-12-26 に 34 から）。**
 * **style で渡す**——以前は 640px 未満の root が 14px で、rem の `h-*`・`text-sm` が縮んでいた（2026-10-30 束 0a で外した）。
 * 件数の小さな字も 12px 以上（本文系の最小）。
 */
export const CHIP_SIZE = { fontSize: "13px", lineHeight: "18px", padding: "8px 14px", minHeight: "36px", minWidth: "44px" } as const;

/**
 * 当たりの擬似要素だけ（2026-12-21）。**もう `absolute` で置いてある要素**にはこちらを付ける——`relative` を足すと
 * 置き場所が崩れる。`absolute` の要素も擬似要素の基準になるので、当たりは同じく中心から 44
 */
export const HIT_44_AREA = "before:absolute before:left-1/2 before:top-1/2 before:-translate-x-1/2 before:-translate-y-1/2 before:w-[max(100%,44px)] before:h-[max(100%,44px)] before:content-['']";
/**
 * **見た目の大きさを変えずに、押せる当たりだけを 44x44 にする**（2026-11-15・札 journey.photo-ios#625 の続き）。
 * 中心から上下左右に広げる。`overflow: hidden` の要素（`truncate` など）では擬似要素が切られるので使わない
 */
export const HIT_44 = `relative ${HIT_44_AREA}`;
/**
 * **押せるチップの当たり**。見た目は 36px のまま、**上下 4px ずつ外へ当たりを広げて 44px**。並びの縦の隙間は
 * 8px 以上（`CHIP_ROW` は 10）にして、となりの行の当たりと重ねない。**横に流す並び（overflow-x）では、並びに
 * 上下 4px 以上の余白を持たせる**（無いと当たりがはみ出して縦に揺れる・`FilterBar` の `WRAPPING_ROW`）
 */
export const CHIP_HIT = "relative before:absolute before:inset-x-0 before:-inset-y-[4px] before:content-['']";
/** 折り返すチップの並び（横 6・縦 10＝当たり 44 が重ならない） */
export const CHIP_ROW = "flex flex-wrap gap-x-1.5 gap-y-2.5 m-0 p-0";
