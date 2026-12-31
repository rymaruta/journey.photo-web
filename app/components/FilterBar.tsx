"use client";

import { SEARCH_FIELD, SEARCH_FIELD_STYLE, SEARCH_ICON, SEARCH_ICON_STYLE } from "./fieldStyles";
import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    useTransition,
    memo,
    useSyncExternalStore,
} from "react";
import debounce from "lodash.debounce";
import { isImeKey } from "../../lib/utils/ime";
import { CheckIcon, ChevronDownIcon, MagnifyingGlassIcon, Squares2X2Icon, XMarkIcon } from "@heroicons/react/24/outline";
import { createPortal } from "react-dom";
import { getLabels } from "../i18n/labels";
import type { FilterValues } from "../../lib/types/gallery";
import { tagKey } from "../../lib/utils/collections";
import type { Photo } from "../../lib/data/photos";
import ChipRow from "./ChipRow";
import ChipCheck from "./ChipCheck";
import Thumb from "./Thumb";
import { CHIP_ON, CHIP_OFF, CHIP_SIZE, CHIP_HIT } from "./chipStyles";

const noopSubscribe = () => () => {};

type TagInfo = { label: string; desc?: string };

type Props = {
    categories: string[];
    tags: string[]; // keys
    values: FilterValues;
    onChange: (next: Partial<FilterValues>) => void;
    className?: string;
    locale?: string;
    categoryDisplayMap?: Record<string, string>;
    tagDisplayMap?: Record<string, TagInfo>;
    tagCounts?: Record<string, number>;
    /**
     * 検索欄の下に置く対象のチップ（すべて、写真、人、タグ、撮影地）。並びは
     *
     *     検索欄 → 対象 →［探している間だけ］カテゴリ → タグ
     *
     * で、並べ替えは写真の見出しの右（`#search-sort-slot` へ描く）
     */
    scopeRow?: React.ReactNode;
    /** カテゴリのチップを出すか */
    showCategories?: boolean;
    /** タグのチップを出すか。探している間だけ */
    showTags?: boolean;
    /** カテゴリの丸の写真（その分類でいいねの多い1枚）。無い分類は印だけ */
    categoryCovers?: Record<string, Photo>;
    /** 検索欄を押した、字を打った、↓ を押した（候補を出す）。Tab で通り抜けただけでは呼ばない */
    onOpenSearch?: () => void;
    /** 確定キーで語を送った（候補を閉じて結果へ） */
    onSubmitSearch?: (query: string) => void;
    /** あるときだけ「キャンセル」を欄の右に出す（語を消して、探す前へ戻る） */
    onCancelSearch?: () => void;
};

/** カテゴリの丸（iOS の `CategoryCircle`）: 直径 56、下に名前 12。選んだものは白い輪 */
const CIRCLE = "group flex-none flex flex-col items-center gap-1.5 min-w-[68px] pt-1 rounded-lg text-center transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const CIRCLE_NAME = { fontSize: "12px", lineHeight: "16px", touchAction: "manipulation", WebkitTapHighlightColor: "transparent" } as const;

function CategoryCircle({ name, active, onClick, cover, all = false }: { name: string; active: boolean; onClick: () => void; cover?: Photo; all?: boolean }) {
    return (
        <button type="button" onClick={onClick} aria-pressed={active} aria-label={name}
                className={`${CIRCLE} ${active ? "text-white font-semibold" : "text-text-2 hover:text-white"}`} style={CIRCLE_NAME}>
            {/* 輪は写真の外（写真の上に線を重ねない） */}
            <span aria-hidden="true" data-testid="category-circle"
                  className={`relative block w-[56px] h-[56px] rounded-full overflow-hidden ${active ? "ring-[2.5px] ring-white ring-offset-2 ring-offset-bg" : "ring-1 ring-line-strong"} ${all && active ? "bg-white text-ink" : "bg-surface-2 text-text-2"}`}>
                {all ? <Squares2X2Icon className="absolute inset-0 m-auto" style={{ width: 22, height: 22 }} />
                    : cover && <Thumb photo={cover} alt="" sizes="56px" cellAspect={1} />}
            </span>
            <span className="block max-w-[160px] truncate">{name}</span>
        </button>
    );
}

function FilterBarInner({
    categories,
    tags,
    values,
    onChange,
    className = "",
    locale = "ja",
    categoryDisplayMap,
    tagDisplayMap = {},
    tagCounts = {},
    scopeRow,
    showCategories = true,
    showTags = true,
    categoryCovers,
    onOpenSearch,
    onSubmitSearch,
    onCancelSearch,
}: Props) {
    // 並べ替えを描く先（結果の見出しの右・`GalleryPageClient`）。載ってから探す（静的 HTML には無い操作）
    // 静的書き出し・水和の最初の回は null（サーバーと同じ）、載ったあとは描く先の要素
    const sortSlot = useSyncExternalStore(
        noopSubscribe,
        () => document.getElementById("search-sort-slot"),
        () => null,
    );
    const safeLocale = locale === "en" ? "en" : "ja";
    const labels = useMemo(() => getLabels(safeLocale), [safeLocale]);

    const actionLabels = labels.actions;

    const clearLabel = actionLabels.clearTags;

    // 入力欄の値は自分で持ち、確定した値だけ 300ms 後に親へ渡す。
    const [localQuery, setLocalQuery] = useState(() => values.query || "");

    // 親から来た値を入力欄に反映するのは「外部で変わったとき」だけにする。
    // 以前は localQuery !== values.query なら常に上書きしていたため、
    // 入力してから親に反映されるまでの300msの間に入力欄が空へ戻され、
    // 日本語の変換中の文字まで消えていた（1文字ずつしか入らない原因）。
    const appliedQueryRef = useRef(values.query || "");
    useEffect(() => {
        const next = values.query || "";
        if (next !== appliedQueryRef.current) {
            appliedQueryRef.current = next;
            setLocalQuery(next);
        }
    }, [values.query]);

    // 日本語入力の変換中は確定させない（変換候補の途中で検索が走らないように）
    const composingRef = useRef(false);

    const debouncedApply = useMemo(
        () =>
            debounce((q: string) => {
                onChange({ query: q });
            }, 300),
        [onChange]
    );
    useEffect(() => () => debouncedApply.cancel(), [debouncedApply]);

    // toggle tag (stable)
    // **同じタグは同じ物差しで見る。** 完全一致で切り替えていた頃は、
    // `?tags=<スラッグ>` で来た選択（`mount-fuji`）を生のチップ
    // （`Mount Fuji`）から外せず、押すたびに**2つ目が足される**だけだった。
    const toggleTag = useCallback(
        (t: string) => {
            const key = tagKey(t);
            const rest = values.selectedTags.filter((s) => tagKey(s) !== key);
            // 消えていれば「選択されていた」＝解除。同じ長さなら追加
            onChange({ selectedTags: rest.length === values.selectedTags.length ? [...rest, t] : rest });
        },
        [values.selectedTags, onChange]
    );

    // clear with guard + cancel debounce + low priority transition
    const [isPending, startTransition] = useTransition();
    const clearTags = useCallback(() => {
        if (!values.selectedTags || values.selectedTags.length === 0) return;
        try {
            debouncedApply.cancel?.();
        } catch {
            /* noop */
        }
        startTransition(() => {
            onChange({ selectedTags: [] });
        });
    }, [values.selectedTags, debouncedApply, onChange]);

    // labels for categories
    const labelForCategory = useCallback(
        (k: string) => {
            return categoryDisplayMap?.[k] ?? labels.category.names?.[k] ?? k;
        },
        [categoryDisplayMap, labels]
    );

    // compute counts (best-effort)
    const counts = useMemo(() => {
        if (Object.keys(tagCounts).length) return tagCounts;
        const map: Record<string, number> = {};
        for (const t of tags) map[t] = (map[t] ?? 0) + 1;
        return map;
    }, [tagCounts, tags]);

    // sort menu state refs and keyboard handling (stable)
    const [isSortOpen, setSortOpen] = useState(false);
    const sortButtonRef = useRef<HTMLButtonElement | null>(null);
    const fieldRef = useRef<HTMLInputElement | null>(null);
    const sortMenuRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const onDocClick = (e: PointerEvent) => {
            if (!isSortOpen) return;
            const tgt = e.target as Node | null;
            if (!tgt) return;
            if (sortButtonRef.current?.contains(tgt) || sortMenuRef.current?.contains(tgt)) return;
            setSortOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            // 並び替えメニューが開いているときだけ反応する。
            // 以前は常に document で拾って並び替えボタンに焦点を移していたので、
            //   - 一覧の下の方で写真モーダルを Esc で閉じると、位置が戻った直後に
            //     ページ先頭のボタンへ焦点が飛んでスクロールが巻き戻る
            //   - 検索欄で Esc（type="search" の消去）を押すと焦点を奪われ、
            //     続きが打てなくなる
            // が起きていた。
            if (!isSortOpen) return;
            if (e.key === "Escape") {
                setSortOpen(false);
                setTimeout(() => sortButtonRef.current?.focus(), 0);
            }
        };
        // **`pointerdown` で聞く。** `mousedown` だけだと、iOS は
        // 「押せない要素」に互換マウスイベントを合成しないことがあるので、
        // グリッドの余白をタップしても閉じない（このリポジトリは
        // `app/globals.css` に「button/a に cursor:pointer が無いと
        // タップが効かない」という同種の記録を既に持っている）。
        // スマホには Esc も無いので、閉じ損なうと開きっぱなしになる。
        document.addEventListener("pointerdown", onDocClick);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("pointerdown", onDocClick);
            document.removeEventListener("keydown", onKey);
        };
    }, [isSortOpen]);

    useEffect(() => {
        if (!isSortOpen) return;
        const options = Array.from(
            sortMenuRef.current?.querySelectorAll<HTMLButtonElement>("[role='option']") ?? []
        );
        if (!options.length) return;
        let idx = options.findIndex((o) => o.getAttribute("data-value") === values.sort);
        if (idx === -1) idx = 0;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "ArrowDown") {
                e.preventDefault();
                idx = (idx + 1) % options.length;
                options[idx]?.focus();
            } else if (e.key === "ArrowUp") {
                e.preventDefault();
                idx = (idx - 1 + options.length) % options.length;
                options[idx]?.focus();
            } else if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                options[idx]?.click();
            }
        };
        document.addEventListener("keydown", onKey);
        setTimeout(() => options[idx]?.focus(), 0);
        return () => document.removeEventListener("keydown", onKey);
    }, [isSortOpen, values.sort]);

    const sortOptions: Array<"new" | "old" | "popular"> = useMemo(
        () => ["new", "old", "popular"],
        []
    );

    // query change (local + debounced)
    const onQueryChange = useCallback(
        (v: string) => {
            setLocalQuery(v);
            // 自分で流した値は「外部からの変更」と見なさない（上の効果で打ち消さないため）
            appliedQueryRef.current = v;
            // 変換中は流さない。確定（compositionend）でまとめて流す
            if (!composingRef.current) debouncedApply(v);
        },
        [debouncedApply]
    );

    /** 変換確定。確定した文字列で即座に検索する */
    const onCompositionEnd = useCallback(
        (e: React.CompositionEvent<HTMLInputElement>) => {
            composingRef.current = false;
            const v = e.currentTarget.value;
            setLocalQuery(v);
            appliedQueryRef.current = v;
            debouncedApply(v);
        },
        [debouncedApply]
    );

    // chip keyboard handler
    const onChipKey = useCallback(
        (e: React.KeyboardEvent, t: string) => {
            if (e.key === " " || e.key === "Enter") {
                e.preventDefault();
                toggleTag(t);
            }
        },
        [toggleTag]
    );

    // Styles memoized to avoid re-creating objects on each render
    const STYLE = useMemo(
        () => ({
            chipBase: { ...CHIP_SIZE, borderRadius: 9999, width: "auto", flexShrink: 0 } as React.CSSProperties,
        }),
        []
    );

    // render helpers memoized
    const renderCategoryButtons = useMemo(
        () =>
            categories.map((c) => (
                <CategoryCircle key={c} name={labelForCategory(c)} active={values.category === c}
                                cover={categoryCovers?.[c]} onClick={() => onChange({ category: c })} />
            )),
        [categories, values.category, onChange, labelForCategory, categoryCovers]
    );

    const renderTagChips = useMemo(
        () =>
            tags.map((t) => {
                const active = values.selectedTags.some((s) => tagKey(s) === tagKey(t));
                const info = tagDisplayMap[t];
                const display = info?.label ?? t;
                const count = counts[t] ?? 0;
                const showCount = count > 0;
                const ariaLabel = `${display}${info?.desc ? `: ${info.desc}` : ""}${showCount ? ` (${count})` : ""}`;

                return (
                    <button
                        key={t}
                        type="button"
                        onClick={() => toggleTag(t)}
                        onKeyDown={(e) => onChipKey(e, t)}
                        role="switch"
                        aria-checked={active}
                        aria-label={ariaLabel}
                        className={`${CHIP_HIT} inline-flex items-center gap-1.5 text-[13px] transition-colors ${active ? CHIP_ON : CHIP_OFF}`}
                        style={{
                            ...STYLE.chipBase,
                            touchAction: "manipulation",
                            WebkitTapHighlightColor: "transparent",
                        }}
                    >
                        {active && <ChipCheck />}
                        <span className="truncate" style={{ maxWidth: 160 }}>
                            {display}
                        </span>
                        {showCount ? <span className={`text-[12px] ${active ? "text-accent" : "text-text-3"} tabular-nums`}>{count}</span> : null}
                    </button>
                );
            }),
        [tags, values.selectedTags, tagDisplayMap, counts, toggleTag, onChipKey, STYLE.chipBase]
    );

    const sortLabel = useMemo(() => {
        return labels.sort.options[values.sort] ?? values.sort;
    }, [labels, values.sort]);

    // 並べ替え。写真の見出しの右へ描く
    const sortNode = (
        <div className="relative flex-shrink-0">
            <button
                ref={sortButtonRef}
                type="button"
                onClick={() => setSortOpen((s) => !s)}
                aria-haspopup="listbox"
                aria-expanded={isSortOpen}
                aria-label={`${labels.sort.label} ${sortLabel}`}
                // 開いている間だけ指す（一覧は開いたときしか描かれないので、無条件だと存在しない id を指す）
                aria-controls={isSortOpen ? "sort-menu" : undefined}
                className="inline-flex items-center gap-1 min-h-[44px] min-w-[44px] whitespace-nowrap rounded text-text-2 hover:text-white transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                style={{ fontSize: "13px", lineHeight: "18px", touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
            >
                <span>{sortLabel}</span>
                <ChevronDownIcon aria-hidden="true" className={`transition-transform ${isSortOpen ? "rotate-180" : ""}`} style={{ width: 16, height: 16 }} />
            </button>

            {isSortOpen && (
                <div
                    ref={sortMenuRef}
                    id="sort-menu"
                    role="listbox"
                    aria-label={labels.sort.label}
                    className="absolute right-0 top-full z-50 w-[200px] rounded-xl overflow-hidden bg-surface-5 ring-1 ring-line-strong shadow-xl"
                >
                    {sortOptions.map((opt) => {
                        const isActive = values.sort === opt;
                        return (
                            <button
                                key={opt}
                                role="option"
                                data-value={opt}
                                aria-selected={isActive}
                                onClick={() => {
                                    onChange({ sort: opt as "new" | "old" | "popular" });
                                    setSortOpen(false);
                                    setTimeout(() => sortButtonRef.current?.focus(), 0);
                                }}
                                className={`flex items-center justify-between gap-3 w-full min-h-[48px] px-4 text-left hover:bg-white/5 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${isActive ? "text-accent font-semibold" : "text-white"}`}
                                style={{ fontSize: "15px", lineHeight: "22px", touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
                            >
                                {labels.sort.options[opt] ?? opt}
                                {isActive && <CheckIcon aria-hidden="true" className="flex-none" style={{ width: 16, height: 16 }} />}
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );

    const en = safeLocale === "en";
    return (
        <section className={className}>
            <div className="flex items-center gap-1">
            <div className="relative flex-1 min-w-0">
                <label htmlFor="filter-query" className="sr-only">
                    {labels.search.fieldName}
                </label>
                {/* 検索アイコン（デバウンス中は点滅） */}
                <MagnifyingGlassIcon aria-hidden="true" className={`${SEARCH_ICON} z-10 ${localQuery !== (values.query || "") ? "!text-white/70 animate-pulse" : ""}`} style={SEARCH_ICON_STYLE} />
                <input
                    ref={fieldRef}
                    id="filter-query"
                    type="search"
                    value={localQuery}
                    onChange={(e) => { onQueryChange(e.target.value); if (e.target.value) onOpenSearch?.(); }}
                    onClick={onOpenSearch}
                    onCompositionStart={() => { composingRef.current = true; }}
                    onCompositionEnd={onCompositionEnd}
                    onKeyDown={(e) => {
                        // 確定キー（iPhone では「検索」）でキーボードを閉じる。結果は打つたびに
                        // 出ているので、閉じないとキーボードが結果を隠したまま残る。
                        // 変換の確定の Enter は除く
                        if (e.key === "Enter" && !isImeKey(e.nativeEvent)) { debouncedApply.flush(); onSubmitSearch?.(localQuery); }
                        if (e.key === "Enter" && !isImeKey(e.nativeEvent)) e.currentTarget.blur();
                        if (e.key === "ArrowDown" && !onCancelSearch && onOpenSearch && !isImeKey(e.nativeEvent)) { e.preventDefault(); onOpenSearch(); }
                        // 字があるときの Escape は、欄を空にするだけ（`type="search"` の働き）
                        if (e.key === "Escape" && !localQuery && onCancelSearch) { onCancelSearch(); e.currentTarget.blur(); }
                    }}
                    enterKeyHint="search"
                    placeholder={labels.search.placeholder}
                    className={`${SEARCH_FIELD} ring-line-strong`}
                    // 探す頁の主役なので、共通の検索欄より一回り大きい（高さ 48、字 16）。右は ✕ の当たり 44 のぶん
                    style={{ ...SEARCH_FIELD_STYLE, minHeight: "48px", fontSize: "16px", paddingRight: "48px" }}
                />
                {/* 打った字があるときだけ。印は 16、当たりは 44 */}
                {localQuery && (
                    <button
                        type="button"
                        onClick={() => {
                            setLocalQuery("");
                            appliedQueryRef.current = "";
                            debouncedApply("");
                            fieldRef.current?.focus();
                        }}
                        className="absolute right-[2px] top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-[44px] h-[44px] rounded-full text-white hover:bg-white/10 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                        aria-label={labels.search.clear}
                        style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
                    >
                        <XMarkIcon aria-hidden="true" style={{ width: 16, height: 16 }} />
                    </button>
                )}
            </div>
            {onCancelSearch && (
                <button type="button" onClick={() => { debouncedApply.cancel(); setLocalQuery(""); appliedQueryRef.current = ""; onCancelSearch(); }}
                        className="flex-none inline-flex items-center justify-center min-h-[44px] min-w-[44px] pl-2 rounded text-white hover:text-accent-strong transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                        style={{ fontSize: "15px", lineHeight: "22px", touchAction: "manipulation" }}>
                    {en ? "Cancel" : "キャンセル"}
                </button>
            )}
            </div>

            {/* 段の当たりは 44 ずつ。スマホは間 4、PC は折り返した段と同じ 8 */}
            <div className="mt-3 empty:hidden flex flex-col gap-1 lg:gap-2">
                {scopeRow}
                {showCategories && categories.length > 0 && (
                    <ChipRow id="search-row-category" label={en ? "Category" : "カテゴリ"} testId="search-category-chips" circles>
                        <CategoryCircle all name={labelForCategory("all")} active={values.category === "all"} onClick={() => onChange({ category: "all" })} />
                        {renderCategoryButtons}
                    </ChipRow>
                )}
                {/* よく使うタグだけ。全件（数十個）並べても選べないので、残りは検索で探してもらう */}
                {showTags && tags.length > 0 && (
                    <ChipRow id="search-row-tag" label={en ? "Tags" : "タグ"} testId="filter-tag-chips"
                             end={values.selectedTags.length > 0 ? (
                                 <button
                                     type="button"
                                     onClick={clearTags}
                                     aria-disabled={isPending || undefined}
                                     className="flex-none inline-flex items-center min-h-[44px] min-w-[44px] lg:min-h-[36px] lg:ml-1.5 font-semibold whitespace-nowrap rounded text-accent hover:text-accent-strong transition-colors aria-disabled:opacity-60 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                     style={{ fontSize: "13px", lineHeight: "18px", touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
                                 >
                                     {clearLabel}
                                 </button>
                             ) : null}>
                        {renderTagChips}
                    </ChipRow>
                )}
            </div>
            {sortSlot && createPortal(sortNode, sortSlot)}
        </section>
    );
}

export default memo(FilterBarInner);
