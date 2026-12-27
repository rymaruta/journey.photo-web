"use client";

import { SEARCH_FIELD, SEARCH_FIELD_STYLE, SEARCH_ICON, SEARCH_ICON_STYLE } from "../components/fieldStyles";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isImeKey } from "../../lib/utils/ime";
import debounce from "lodash.debounce";
import {
    MagnifyingGlassIcon, XMarkIcon, MapIcon, ListBulletIcon,
} from "@heroicons/react/24/outline";
import { getLabels } from "../i18n/labels";
import { categoryDisplayName } from "../../lib/utils/collections";
import { CHIP_HIT, CHIP_OFF, CHIP_ON, CHIP_SIZE } from "../components/chipStyles";
import type { MapCategory } from "../../lib/utils/mapFilter";

/** 地図と一覧のどちらを見ているか（スマホだけの切り替え。PC は両方出す） */
export type MapView = "map" | "list";

/**
 * 撮影地マップの検索と絞り込み（板 Map_main）。地図と一覧の切り替えは `MapViewSwitch`（スマホの題の横）。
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

    const chips: { slug: string; label: string }[] = [
        { slug: "all", label: en ? "All" : "すべて" },
        ...categories.map((c) => ({
            slug: c.slug,
            // 表示名は集約ページ・写真ページと同じ表で引く（`architecture` → 建築）。
            // 表に無いカテゴリ（別名表に載っていない自由入力）は生のスラッグ
            label: names[c.slug] ?? categoryDisplayName(c.slug) ?? c.slug,
        })),
    ];

    return (
        <div data-testid="map-controls">
            <div className="relative">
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
                    placeholder={en ? "Search places, spots and titles" : "撮影地、観光スポット、写真の題で検索"}
                    aria-label={en ? "Search places, spots and titles" : "撮影地、観光スポット、写真の題で検索"}
                    // この頁の主役の欄なので 48・字 16（板 Map_main。ほかの頁の検索欄は 44・15）
                    className={SEARCH_FIELD}
                    style={{ ...SEARCH_FIELD_STYLE, height: "48px", fontSize: "16px", paddingRight: local ? "44px" : "14px" }}
                    data-testid="map-search-input"
                />
                {local && (
                    <button
                        type="button" onClick={clear}
                        aria-label={en ? "Clear search" : "検索を消す"}
                        className="absolute right-0 top-[2px] flex items-center justify-center text-white/60 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-full"
                        style={{ width: "44px", height: "44px", touchAction: "manipulation" }}
                    >
                        <XMarkIcon aria-hidden="true" style={{ width: "20px", height: "20px" }} />
                    </button>
                )}
            </div>

            {/* 絞り込みのチップ。スマホは横に送り（右端まで）、PC は折り返して全部見せる。
                `role="switch"` と押し直しで外れる形は `FilterBar` と揃える */}
            {categories.length > 0 && (
                <div
                    className="flex gap-1.5 -mx-4 px-4 mt-2 py-1 overflow-x-auto no-scrollbar sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 lg:mt-3 lg:py-0 lg:flex-wrap lg:gap-y-2.5 lg:overflow-visible"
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
                                onClick={() => onCategoryChange(on && c.slug !== "all" ? "all" : c.slug)}
                                className={`flex-shrink-0 rounded-full whitespace-nowrap transition-colors ${CHIP_HIT} ${on ? CHIP_ON : CHIP_OFF}`}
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

/** 地図と一覧の切り替え（スマホだけ。PC は左に一覧、右に地図で両方見える） */
export function MapViewSwitch({ view, onChange, locale, className = "" }: {
    view: MapView;
    onChange: (next: MapView) => void;
    locale: "ja" | "en";
    className?: string;
}) {
    const en = locale === "en";
    return (
        <div role="group" aria-label={en ? "Map or list" : "地図と一覧の切り替え"}
             className={`inline-flex flex-none rounded-full bg-surface-2 p-[3px] ring-1 ring-inset ring-line ${className}`}>
            {([["map", en ? "Map" : "地図", MapIcon], ["list", en ? "List" : "一覧", ListBulletIcon]] as const).map(([v, label, Icon]) => {
                const on = view === v;
                return (
                    <button
                        key={v}
                        type="button"
                        aria-pressed={on}
                        onClick={() => onChange(v)}
                        className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[72px] px-4 rounded-full font-semibold transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent ${
                            on ? "bg-[#2c2c2e] text-accent" : "text-text-2 hover:text-white"
                        }`}
                        style={{ fontSize: "13px", lineHeight: "18px", touchAction: "manipulation" }}
                        data-testid={`map-view-${v}`}
                    >
                        <Icon aria-hidden="true" style={{ width: "16px", height: "16px" }} />
                        {label}
                    </button>
                );
            })}
        </div>
    );
}
