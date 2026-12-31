/**
 * メダルの棚（デザインの板 `Shelf.dc.html`と Badges_medals・2026-12-26）。3つの棚板に分け、絵、名前、下の1行を並べる。
 * まだのもの（自分の棚だけ）は灰色で薄く置く。
 *
 * 使うのは2か所: 自分の棚（`/user/badges`・下の1行は「あと◯で銀」）と、
 * 人の名前の横のメダルから開く一覧（`ProfileNameMarks` の `MedalListDialog`・持っているものだけ）。
 * 行を組むのは `lib/data/badgeShelf.ts`。
 */
import React from "react";
import { badgeImage } from "../../lib/data/badges";
import { shelfSections, type ShelfItem } from "../../lib/data/badgeShelf";

/**
 * 取った日（その段を初めて取った日）。日付まで・日本時間。形はほかの頁と同じ「2026年3月15日」
 * （以前の短い形「2026.03.15」は、札の枠の中に収めるためだった。枠をやめて入るようになった・2026-12-26）
 */
export function formatMedalDate(at: string, locale: "ja" | "en"): string {
    const t = Date.parse(at);
    if (Number.isNaN(t)) return "";
    try {
        return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "ja-JP", {
            year: "numeric", month: locale === "en" ? "short" : "long", day: "numeric", timeZone: "Asia/Tokyo",
        }).format(t);
    } catch {
        return "";
    }
}

/**
 * メダルの名前。段の部分（「（1年目）」「 · Silver」）は**ひとかたまりで折る**——
 * 狭い札で「続けた年（1年 / 目）」のように1字だけ次の行に落ちないように
 * （2026-10-11 判断。名前の横の設定のシートの一覧も同じ部品を使う）。
 */
export function MedalName({ label }: { label: string }) {
    const i = label.search(/（| · /);
    if (i <= 0) return <>{label}</>;
    return (
        <>
            {label.slice(0, i)}
            {label[i] === " " && " "}
            <span className="whitespace-nowrap" data-testid="medal-name-tier">{label.slice(i).trimStart()}</span>
        </>
    );
}

/**
 * 3つの棚板（投稿と旅、光と季節、行った場所）。1つずつの枠は無く、棚板ごとに細い線を1本。
 * `own`（自分の棚）は、棚板ごとの数と、何で数えるかも出し、PC では1行に6個。人の窓は PC で4個
 */
export default function MedalShelf({ items, locale, own = false, onPick }: {
    items: ShelfItem[]; locale: "ja" | "en"; own?: boolean;
    /** 渡すと、1つずつが押せる（自分の棚。もらい方や取った日のシートを開く） */
    onPick?: (item: ShelfItem) => void;
}) {
    return (
        <div className={`flex flex-col ${own ? "gap-10" : "gap-4"}`} data-testid="medal-shelf">
            {shelfSections(items, locale).map((s) => (
                <section key={s.id} aria-label={s.title} data-testid="medal-shelf-section">
                    <div className={`flex items-start justify-between gap-3 border-b border-line ${own ? "pb-3" : "pb-2"}`}>
                        <div className="min-w-0">
                            <h3 className="m-0 font-serif font-bold text-lg text-white">{s.title}</h3>
                            {own && <p className="m-0 mt-1 text-xs text-text-3 whitespace-pre-line lg:whitespace-normal [word-break:auto-phrase]">{s.hint}</p>}
                        </div>
                        {own && (
                            <span className="shrink-0 text-sm leading-6! text-text-2 tabular-nums" data-testid="medal-shelf-count">
                                {s.items.filter((i) => i.owned).length} / {s.items.length}
                            </span>
                        )}
                    </div>
                    <MedalGrid items={s.items} locale={locale} own={own} onPick={onPick} />
                </section>
            ))}
        </div>
    );
}

/** メダルの絵。季節の章で絵の無い年は null → 同じ大きさの空き（並びをそろえる）。まだのものは灰色 */
export function MedalArt({ item, className }: { item: Pick<ShelfItem, "key" | "tier" | "owned">; className: string }) {
    const src = badgeImage(item.key, item.tier, false);
    if (!src) return <span aria-hidden="true" className={`block ${className}`} />;
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={96} height={96} loading="lazy" className={`${className} ${item.owned ? "" : "grayscale opacity-35"}`} />;
}

function MedalGrid({ items, locale, own, onPick }: { items: ShelfItem[]; locale: "ja" | "en"; own: boolean; onPick?: (item: ShelfItem) => void }) {
    const size = own ? "w-[96px] h-[96px] lg:w-[88px] lg:h-[88px]" : "w-[72px] h-[72px]";
    return (
        <ul className={`m-0 p-0 list-none grid grid-cols-3 gap-x-2 ${own ? "mt-5 gap-y-6 lg:grid-cols-6 lg:gap-x-3" : "mt-2 gap-y-3 lg:grid-cols-4"}`}>
            {items.map((b) => {
                const date = b.at ? formatMedalDate(b.at, locale) : "";
                // ボタンの中に段落は置けない
                const Line = onPick ? "span" : "p";
                const body = (
                    <>
                        <MedalArt item={b} className={size} />
                        <Line className={`block m-0 mt-2.5 text-xs font-semibold text-balance [word-break:auto-phrase] ${b.owned ? "text-white" : "text-text-2"}`}>
                            <MedalName label={b.label} />
                            {/* まだのものは灰色だけで分けない（読み上げにも伝える） */}
                            {!b.owned && <span className="sr-only">{locale === "en" ? " (not yet)" : "（まだ）"}</span>}
                        </Line>
                        {/* 1字だけ次の行に落ちないよう、行の長さをならし、文節の切れ目で折る */}
                        {b.sub && <Line className={`block m-0 mt-0.5 text-xs tabular-nums text-balance [word-break:auto-phrase] ${b.owned ? "text-text-2" : "text-text-3"}`} data-testid="medal-shelf-sub">{b.sub}</Line>}
                        {date && <Line className="block m-0 mt-0.5 text-xs text-text-3 tabular-nums whitespace-nowrap" data-testid="medal-shelf-date">{date}</Line>}
                    </>
                );
                return (
                    <li key={b.key} className={`min-w-0 flex flex-col items-center text-center ${onPick ? "*:w-full" : ""}`} data-owned={b.owned ? "true" : "false"} data-testid="medal-shelf-item">
                        {onPick ? (
                            <button type="button" aria-haspopup="dialog" onClick={() => onPick(b)} style={{ touchAction: "manipulation" }}
                                    className="flex h-full flex-col items-center rounded-xl text-center transition hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                                {body}
                            </button>
                        ) : body}
                    </li>
                );
            })}
        </ul>
    );
}

/** 棚の形の骨組み（読み込み中） */
export function MedalShelfBones() {
    return (
        <div className="grid grid-cols-3 lg:grid-cols-6 gap-x-2 gap-y-6 lg:gap-x-3">
            {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="flex flex-col items-center">
                    <div className="w-[96px] h-[96px] lg:w-[88px] lg:h-[88px] rounded-full bg-surface-4" />
                    <div className="mt-3 h-3 w-[72px] rounded bg-surface-4" /><div className="mt-1.5 h-3 w-[52px] rounded bg-surface-4" />
                </div>
            ))}
        </div>
    );
}
