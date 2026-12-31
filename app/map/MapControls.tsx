"use client";

import { SEARCH_FIELD, SEARCH_FIELD_STYLE, SEARCH_ICON, SEARCH_ICON_STYLE } from "../components/fieldStyles";
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { isImeKey } from "../../lib/utils/ime";
import debounce from "lodash.debounce";
import { MagnifyingGlassIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { getLabels } from "../i18n/labels";
import { categoryDisplayName } from "../../lib/utils/collections";
import { CHIP_HIT, CHIP_OFF, CHIP_ON, CHIP_SIZE } from "../components/chipStyles";
import type { MapCategory } from "../../lib/utils/mapFilter";

/** 欄の中の「建築 ×」の字の幅の上限 */
const CHOSEN_MAX = 104;

/** 字のだいたいの幅（13px。和文は1字ぶん、欧文は8） */
const textWidth = (s: string) => [...s].reduce((w, c) => w + (c.charCodeAt(0) > 0x2e7f ? 13 : 8), 0);

/**
 * 撮影地マップの検索と絞り込み。
 *
 * スマホ（1024px 未満）は iOS の地図と同じ形で、地図の上に欄と種類の丸 44 だけを浮かせる。チップの段は丸を押した時だけ出し、
 * 選んだら閉じて欄の中に「建築 ×」を出す。PC はチップをいつも見せる（板 Map_main）。
 *
 * **チップは決め打ちで並べない。** 実データに無い種別を出すと、押しても0件になる。ここに来るのは
 * `mapCategories()` が数えた「いま地図に在るカテゴリ」だけ
 */
export default function MapControls({
    query, onQueryChange, categories, category, onCategoryChange, locale,
}: {
    query: string;
    onQueryChange: (next: string) => void;
    categories: readonly MapCategory[];
    category: string;
    onCategoryChange: (slug: string) => void;
    locale: "ja" | "en";
}) {
    const en = locale === "en";
    const labels = useMemo(() => getLabels(en ? "en" : "ja"), [en]);
    const names = labels.category.names ?? {};

    // 入力欄の値は自分で持ち、確定した値だけ 250ms 後に親へ渡す。
    // **親から来た値で上書きするのは「外で変わったとき」だけ。** 毎回上書きすると、
    // 入力してから親に反映されるまでの間に欄が空へ戻り、日本語の変換中の文字まで
    // 消える（`FilterBar` が実際に踏んだ形）
    const [local, setLocal] = useState(query);
    const appliedRef = useRef(query);
    useEffect(() => {
        if (query !== appliedRef.current) {
            appliedRef.current = query;
            setLocal(query);
        }
    }, [query]);

    const composingRef = useRef(false);
    // **待たせた関数の中で ref を書かない。** 描画中に作る関数へ ref を
    // 渡すと lint が止める（`react-hooks/refs`）し、実際「いつ書かれるか」が
    // 描画の外からは見えない。親が値を反映したのを上の effect が見て控える
    // ——`FilterBar` と同じ形
    const apply = useMemo(() => debounce((q: string) => onQueryChange(q), 250), [onQueryChange]);
    useEffect(() => () => apply.cancel(), [apply]);

    const onInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const v = e.target.value;
        setLocal(v);
        // 日本語入力の変換中は確定させない（候補の途中で絞り込みが走らないように）
        if (!composingRef.current) apply(v);
    }, [apply]);

    const clear = useCallback(() => {
        apply.cancel();
        setLocal("");
        appliedRef.current = "";
        onQueryChange("");
    }, [apply, onQueryChange]);

    // チップの段を開いているか（スマホだけ。PC はいつも見せる）
    const [open, setOpen] = useState(false);
    const chipsId = useId();
    const filterRef = useRef<HTMLButtonElement>(null);
    const pick = (slug: string) => {
        onCategoryChange(slug);
        if (!open) return;
        setOpen(false);
        // 押したチップは段ごと消えるので、フォーカスを丸へ返す
        filterRef.current?.focus({ preventScroll: true });
    };

    const chips: { slug: string; label: string }[] = [
        { slug: "all", label: en ? "All" : "すべて" },
        ...categories.map((c) => ({
            slug: c.slug,
            // 表示名は集約ページ・写真ページと同じ表で引く（`architecture` → 建築）。
            // 表に無いカテゴリ（別名表に載っていない自由入力）は生のスラッグ
            label: names[c.slug] ?? categoryDisplayName(c.slug) ?? c.slug,
        })),
    ];

    const chosen = category === "all" ? null : chips.find((c) => c.slug === category)?.label ?? categoryDisplayName(category) ?? category;
    // 欄の右に置く物（✕、「建築 ×」）のぶん、字を左で止める
    const chosenWidth = chosen ? Math.min(textWidth(chosen), CHOSEN_MAX) + 50 : 0;
    const trail = (local ? 44 : 14) + chosenWidth;

    return (
        <div data-testid="map-controls">
            <div className="flex gap-2">
            <div className="relative flex-1 min-w-0">
                <MagnifyingGlassIcon aria-hidden="true" className={SEARCH_ICON} style={SEARCH_ICON_STYLE} />
                <input
                    type="search"
                    value={local}
                    onChange={onInput}
                    onCompositionStart={() => { composingRef.current = true; }}
                    onCompositionEnd={(e) => {
                        composingRef.current = false;
                        apply(e.currentTarget.value);
                    }}
                    onKeyDown={(e) => {
                        // 確定キー（iPhone では「検索」）でキーボードを閉じる。結果は打つたびに
                        // 出ているので、閉じないとキーボードが結果を隠したまま残る。
                        // 変換の確定の Enter は除く
                        if (e.key === "Enter" && !isImeKey(e.nativeEvent)) e.currentTarget.blur();
                    }}
                    enterKeyHint="search"
                    placeholder={en ? "Search places and spots" : "場所や観光スポットを探す"}
                    aria-label={en ? "Search places, spots and titles" : "撮影地、観光スポット、写真の題で検索"}
                    // スマホは地図の上に浮かせるカプセル 44（地図の絵が透けない地）。PC は 48（板 Map_main）
                    className={`${SEARCH_FIELD} h-[44px] lg:h-[48px] max-lg:rounded-full max-lg:bg-surface-5 max-lg:ring-line-strong pr-[var(--trail)] lg:pr-[var(--trail-lg)]`}
                    style={{ minHeight: SEARCH_FIELD_STYLE.minHeight, paddingLeft: SEARCH_FIELD_STYLE.paddingLeft, fontSize: "16px",
                             "--trail": `${trail}px`, "--trail-lg": local ? "44px" : "14px" } as React.CSSProperties}
                    data-testid="map-search-input"
                />
                <div className="absolute right-0 inset-y-0 flex items-center">
                {local && (
                    <button
                        type="button" onClick={clear}
                        aria-label={en ? "Clear search" : "検索を消す"}
                        className="flex flex-none items-center justify-center text-white/60 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-full"
                        style={{ width: "44px", height: "44px", touchAction: "manipulation" }}
                    >
                        <XMarkIcon aria-hidden="true" style={{ width: "20px", height: "20px" }} />
                    </button>
                )}
                {/* 選んでいる種類（スマホだけ。PC は下のチップが言う）。見た目 30、当たり 44 */}
                {chosen && (
                    <button type="button" onClick={() => { onCategoryChange("all"); filterRef.current?.focus({ preventScroll: true }); }} data-testid="map-category-clear"
                            aria-label={en ? `Clear ${chosen}` : `「${chosen}」の絞り込みを外す`}
                            className="lg:hidden flex flex-none items-center min-h-[44px] min-w-[44px] pl-1 pr-[7px] rounded-full focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                            style={{ fontSize: "13px", lineHeight: "18px", touchAction: "manipulation" }}>
                        <span className="flex items-center gap-1 h-[30px] px-2.5 rounded-full bg-white/12 text-white font-semibold">
                            <span className="truncate" style={{ maxWidth: CHOSEN_MAX }}>{chosen}</span>
                            <XMarkIcon aria-hidden="true" className="flex-none w-[14px] h-[14px]" />
                        </span>
                    </button>
                )}
                </div>
            </div>
            {/* 種類の丸（スマホだけ）。絞っている間は白の点。欄の「建築 ×」でも言う */}
            {categories.length > 0 && (
                <button ref={filterRef} type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={chipsId}
                        aria-label={en ? "Filter by category" : "種類で絞る"} data-testid="map-filter"
                        className="lg:hidden relative flex-none flex items-center justify-center w-[44px] h-[44px] rounded-full bg-surface-5 text-white ring-1 ring-inset ring-line-strong hover:bg-surface-3 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                        style={{ touchAction: "manipulation" }}>
                    <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
                        <path d="M4 7h16M7 12h10M10 17h4" />
                    </svg>
                    {chosen && <span aria-hidden="true" className="absolute top-[8px] right-[8px] w-[8px] h-[8px] rounded-full bg-white" />}
                </button>
            )}
            </div>

            {/* 絞り込みのチップ。スマホは丸を押した時だけ出して横に送り（右端まで）、PC は折り返して全部見せる。
                `role="switch"` と押し直しで外れる形は `FilterBar` と揃える */}
            {categories.length > 0 && (
                <div
                    id={chipsId}
                    className={`${open ? "" : "max-lg:hidden"} flex gap-1.5 -mx-4 px-4 mt-2 py-1 overflow-x-auto no-scrollbar sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 lg:mt-3 lg:py-0 lg:flex-wrap lg:gap-y-2.5 lg:overflow-visible`}
                    data-testid="map-category-chips"
                >
                    {chips.map((c) => {
                        const on = category === c.slug;
                        return (
                            <button
                                key={c.slug}
                                type="button"
                                role="switch"
                                aria-checked={on}
                                onClick={() => pick(on && c.slug !== "all" ? "all" : c.slug)}
                                className={`flex-shrink-0 rounded-full whitespace-nowrap transition-colors ${CHIP_HIT} ${on ? CHIP_ON : `${CHIP_OFF} max-lg:bg-surface-5`}`}
                                style={{ ...CHIP_SIZE, touchAction: "manipulation" }}
                            >
                                {c.label}
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
