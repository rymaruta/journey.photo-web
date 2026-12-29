"use client";

// app/components/SpotNext.tsx
//
// **撮影スポット詳細の「次へ」**（2026-11-09 owner「任せる」・デザイナーの提案書の案C）。
// 検索から入った人（入口の約52%）は1頁だけ見て帰りやすい。いま約5,300px 下にある「同じ県の一覧・近く・季節の一覧」と
// アプリの案内の札を、頁の上の方へ引き上げる（2026-12-02 から、説明と「みんなの写真」のすぐ下）。
// 一覧のチップは2行で畳み、残りは「ほかの一覧 ›」で開く（`FoldedTopics`・2026-12-02 判断）。
//
// - **リンクを増やさない・節を複製しない。** 一覧（県・国）への「すべて見る」と「この撮影スポットが載っている一覧」
//   （国・テーマ・季節）は、元の置き場（右の柱）から**ここへ移した**。「近くの撮影スポット」は絵つきの行を右の柱に残し、
//   ここからはその節へ飛ぶだけ（頁内のリンク・新しい URL は増えない）。
// - **最初の HTML の文字リンク**（`next/link`・先読みなし）。ボタンにしない。
// - 押せる面は高さ 44px 以上。本文系の字は 12px 以上。真鍮は合図だけ（札の眉）で、リンクは白（合図ではなく道）。
// - 数える: `nav_click`（area=spot_next・dest=area/nearby/topic）。アプリの札は `app_store_click`（App Store へは placement=spot_detail、
//   iPhone の「アプリで開く」は spot_open_app）。
// - **アプリの札は、この頁の強みを言う**（2026-11-29 判断・集客の計画の案4）。作例のある頁は「作例を重ねて撮るカメラ」
//   （アプリの観光スポットの画面から開ける・無料。アプリは作例が1枚以上あるときだけ入口を出す＝`ComposeGuide.showsEntry`）。
//   iPhone で見ている人のボタンは「アプリで開く」（この観光スポットの画面がアプリで開く。入っていなければ App Store）。
//   頁の上の「アプリで保存」は外した（同じ行き先のボタンが2つ並ぶため・2026-11-29 判断・`openInApp.ts`）。
//   作例の絵は札に載せない（載せると作者とライセンスの表示が札にも要る。上の写真の列が表示を持つ）

import React from "react";
import Link from "next/link";
import { ChevronRightIcon, ArrowTopRightOnSquareIcon } from "@heroicons/react/24/outline";
import { CHIP_OFF, CHIP_SIZE, CHIP_HIT, CHIP_ROW } from "./chipStyles";
import { SectionTitle } from "./SectionHead";
import AppInstallCard, { type AppCardCopy } from "./AppInstallCard";
import { useAppOpenHref } from "./openInApp";
import TrackedLink from "./TrackedLink";
import { track } from "../../lib/utils/analytics";

export type SpotNextProps = {
    isJa: boolean;
    /** この観光スポットの slug（アプリで開く先） */
    slug: string;
    /** 作例が1枚以上あるか（あればアプリの札が「作例を重ねて撮る」を言う） */
    hasSamples: boolean;
    /** 県（国内）または国（海外）の一覧の行き先と、その名前。無ければ行を出さない */
    list: { href: string; name: string; nameEn: string } | null;
    /** 「近くの撮影スポット」の節があるか（あれば、その節へ飛ぶ行を出す） */
    hasNearby: boolean;
    /**
     * 経路（Google マップ・`directionsUrl`）。座標が無ければ null（行を出さない）。
     * 2026-12-21（最高の案「新しい案」6・ひゃんさん「まかせる」）: 写真の頁とアプリの観光スポットの画面には「経路」があるのに、
     * 観光スポットの頁には無かった（「地図で見る」はサイトの撮影地マップ）
     */
    directionsHref?: string | null;
    /**
     * アクセス、時間と料金の節の ID。無ければ null（行を出さない）。スマホでは右の柱が本文の後ろに来て、
     * 行き方と料金が頁の終わり近くに沈んでいた（同じ 2026-12-21）
     */
    accessId?: string | null;
    topics: Array<{ href: string; label: string; labelEn?: string; count: number }>;
};

/** 近くの節（`SpotGuideClient` の `Head id`）の ID。ここと節の ID が食い違うと行が空振りする（試験で見張る） */
export const NEARBY_SECTION_ID = "spot-nearby";
/** アクセスの節（`SpotGuideClient` の `Head id`）の ID。「アクセス、時間と料金」の行の行き先（2026-12-21） */
export const ACCESS_SECTION_ID = "spot-access";

const ROW = "flex min-h-[44px] w-full items-center justify-between gap-2 border-b border-line text-white hover:text-white/80 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const ROW_STYLE: React.CSSProperties = { fontSize: "15px", lineHeight: "22px", touchAction: "manipulation" };

/** 作例のある頁のアプリの札の文（アプリの「構図を重ねて撮る」のカメラ） */
export const CAMERA_COPY: Record<"ja" | "en", AppCardCopy> = {
    ja: {
        eyebrow: "アプリで撮る",
        // 文節ごとにまとめる（狭い幅で「撮れます」だけが次の行に落ちない）
        // 2026-12-05 判断: 「作例」は中の言葉なので「写真」と言う
        title: <><span className="inline-block">写真を重ねて、</span><span className="inline-block">同じ構図で撮れます</span></>,
        body: <><span className="inline-block">この観光スポットの写真を、</span><span className="inline-block">アプリのカメラに薄く重ねます。</span><span className="inline-block">行く前に、経路と時間も分かります。</span></>,
    },
    en: {
        eyebrow: "SHOOT IN THE APP",
        title: "Overlay a photo and match the shot",
        body: "The app's camera shows a photo of this spot as a faint overlay. Check the route and travel time before you go.",
    },
};

export default function SpotNext({ isJa, slug, hasSamples, list, hasNearby, topics, directionsHref = null, accessId = null }: SpotNextProps) {
    const hasRows = !!list || hasNearby || !!directionsHref || !!accessId;
    // iPhone で見ているときだけ（それ以外は App Store の頁へ）。アプリが入っていない人が開いた頁は App Store へ移す
    // （移すのは全部の頁に出る `AppOpenFallback`・2026-12-16）
    const openHref = useAppOpenHref(slug);
    return (
        <section aria-label={isJa ? "次に見る" : "Next"} data-testid="spot-next" className="max-w-3xl pt-5 pb-6 border-b border-line">
            {(hasRows || topics.length > 0) && (
                <nav aria-label={isJa ? "観光スポットの一覧" : "Photo spot lists"}>
                    {hasRows && (
                        <ul className="m-0 p-0" style={{ listStyle: "none" }}>
                            {directionsHref && (
                                <li>
                                    {/* 外へ出る行（Google マップの経路・出発地は現在地）。印は ↗ で、読み上げの名前も外へ出ると言う。
                                        新しい計測は承認が要るので、この行と下の頁内の行は数えない（`NAV_DESTS` を増やさない） */}
                                    <a href={directionsHref} target="_blank" rel="noopener noreferrer" className={ROW} style={ROW_STYLE}
                                       data-testid="spot-next-directions"
                                       aria-label={isJa ? "ここへの経路（Google マップ）" : "Directions here (Google Maps)"}>
                                        <span>{isJa ? "ここへの経路" : "Directions here"}</span>
                                        <ArrowTopRightOnSquareIcon aria-hidden="true" className="shrink-0 text-text-2" style={{ width: 14, height: 14, strokeWidth: 2 }} />
                                    </a>
                                </li>
                            )}
                            {accessId && (
                                <li>
                                    {/* 頁内の移動（同じ頁のアクセス、時間と料金へ）。新しい URL は増えない */}
                                    <Link href={`#${accessId}`} prefetch={false} className={ROW} style={ROW_STYLE} data-testid="spot-next-access">
                                        <span>{isJa ? "アクセス、時間と料金" : "Getting there, hours and fees"}</span>
                                        <ChevronRightIcon aria-hidden="true" className="shrink-0 text-text-2" style={{ width: 14, height: 14, strokeWidth: 2 }} />
                                    </Link>
                                </li>
                            )}
                            {list && (
                                <li>
                                    <TrackedLink href={list.href} navArea="spot_next" navDest="area" className={ROW} style={ROW_STYLE} data-testid="spot-next-list">
                                        <span>{isJa ? `${list.name}の観光スポットをすべて見る` : `See all spots in ${list.nameEn}`}</span>
                                        <ChevronRightIcon aria-hidden="true" className="shrink-0 text-text-2" style={{ width: 14, height: 14, strokeWidth: 2 }} />
                                    </TrackedLink>
                                </li>
                            )}
                            {hasNearby && (
                                <li>
                                    {/* 頁内の移動（同じ頁の「近くの撮影スポット」へ）。新しい URL は増えない */}
                                    <Link href={`#${NEARBY_SECTION_ID}`} prefetch={false} className={ROW} style={ROW_STYLE} data-testid="spot-next-nearby"
                                       onClick={() => track("nav_click", { area: "spot_next", dest: "nearby" })}>
                                        <span>{isJa ? "近くの観光スポット" : "Nearby spots"}</span>
                                        <ChevronRightIcon aria-hidden="true" className="shrink-0 text-text-2" style={{ width: 14, height: 14, strokeWidth: 2 }} />
                                    </Link>
                                </li>
                            )}
                        </ul>
                    )}
                    {topics.length > 0 && (
                        <div className={hasRows ? "mt-4" : ""} data-testid="spot-topics">
                            <SectionTitle id="spot-topics">{isJa ? "この観光スポットが載っている一覧" : "Lists with this spot"}</SectionTitle>
                            <FoldedTopics topics={topics} isJa={isJa} />
                        </div>
                    )}
                </nav>
            )}
            <AppInstallCard placement="spot_detail" className={hasRows || topics.length > 0 ? "mt-5" : ""}
                copy={hasSamples ? CAMERA_COPY[isJa ? "ja" : "en"] : undefined}
                openHref={openHref || undefined} openLabel={isJa ? "無料アプリで開く" : "Open in the free app"} openPlacement="spot_open_app" />
        </section>
    );
}

/** 畳んだときに見せるチップの行数と、1行の高さ（`CHIP_SIZE` の 34）・行の間（`CHIP_ROW` の 10） */
const FOLD_ROWS = 2;
const CHIP_H = 34;
const ROW_GAP = 10;
/** 当たり（`CHIP_HIT`）が上下に 5px はみ出すので、畳んだ箱の上下に同じだけ余白を持たせる（切れない） */
const HIT_SLACK = 5;

/**
 * **「この観光スポットが載っている一覧」のチップを2行で畳む**（2026-12-02 判断・案の模型の「4 Web の観光スポットの頁」）。
 * 多い頁では7行ほど縦に並び、本文が下へ押し出されていた。2行を超えた分は「ほかの一覧 ›」で開く。
 *
 * - **リンクは全部 HTML に残す**（検索の入口を減らさない）。畳んだ分は見えなくするだけ（`visibility: hidden`＝
 *   読み上げとキーの止まり先からも外れる）。3行目より後かは、水和のあとに実際の位置で測る（幅で行数が変わる）
 * - 水和の前は箱の高さで2行に切っておく（読み込みのあとに下が飛ばない）。「ほかの一覧」の行は、チップが3つ以上なら
 *   （2つは2行を超えない）はじめから場所を取り、測って要らなければ**見えなくするだけ**（出し入れで下が動かない・
 *   2026-12-02 確かめ役の指摘。以前は数の目安で出し、測ってから外していた）。測った時点で段が画面の外なら、場所ごと外す
 *   （見えている所は動かない・PC で残っていた見えない空白をなくす）
 * - 開いたら、最初に見えるようになったチップへキーの止まり先を移す（押したボタンは消える）
 */
function FoldedTopics({ topics, isJa }: { topics: SpotNextProps["topics"]; isJa: boolean }) {
    const list = React.useRef<HTMLUListElement | null>(null);
    const [open, setOpen] = React.useState(false);
    /** 3行目の最初のチップの番号。null はまだ測っていない、-1 は2行に収まった */
    const [foldAt, setFoldAt] = React.useState<number | null>(null);
    /**
     * 2行に収まったとき、「ほかの一覧」の場所を外したか。**測った時点でその段が画面の外なら外す**（見えている所は動かない）。
     * 画面の中なら、見えなくするだけ（外すと目の前の中身が動く）。PC は2行に収まることが多く、見えない空白が残っていた
     */
    const [dropped, setDropped] = React.useState(false);
    const more = React.useRef<HTMLButtonElement | null>(null);
    React.useEffect(() => {
        const el = list.current;
        if (!el || open) return;
        const measure = () => {
            const items = Array.from(el.children) as HTMLElement[];
            const tops = [...new Set(items.map((li) => li.offsetTop))].sort((a, b) => a - b);
            const fits = tops.length <= FOLD_ROWS;
            setFoldAt(fits ? -1 : items.findIndex((li) => li.offsetTop >= tops[FOLD_ROWS]));
            const r = more.current?.getBoundingClientRect();
            if (fits && r && r.height > 0 && (r.top >= window.innerHeight || r.bottom <= 0)) setDropped(true);
        };
        measure();
        if (typeof ResizeObserver === "undefined") return;
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, [open]);
    const folded = !open && foldAt !== -1;
    /** 「ほかの一覧」の場所を取るか（3つ以上）と、押せる形で見せるか（測って3行目があったとき） */
    const reserve = !open && topics.length > FOLD_ROWS && !(dropped && foldAt === -1);
    const showMore = reserve && foldAt !== null && foldAt > 0;
    const expand = () => {
        setOpen(true);
        const first = foldAt !== null && foldAt > 0 ? foldAt : 0;
        requestAnimationFrame(() => list.current?.querySelectorAll("a")[first]?.focus());
    };
    return (
        <>
            <ul ref={list} id="spot-topics-list" className={CHIP_ROW} data-testid="spot-topics-list" data-folded={folded ? "true" : undefined}
                style={{
                    listStyle: "none", paddingBlock: HIT_SLACK, marginBlock: -HIT_SLACK,
                    ...(folded ? { maxHeight: CHIP_H * FOLD_ROWS + ROW_GAP * (FOLD_ROWS - 1) + HIT_SLACK * 2, overflow: "hidden" } : {}),
                }}>
                {topics.map((t, i) => {
                    const hidden = !open && foldAt !== null && foldAt > 0 && i >= foldAt;
                    return (
                        <li key={t.href} className={hidden ? "invisible" : undefined} data-testid="spot-topic-chip">
                            <TrackedLink href={t.href} navArea="spot_next" navDest="topic"
                                         className={`${CHIP_HIT} inline-flex items-center gap-1.5 rounded-full ${CHIP_OFF} transition-colors`}
                                         style={CHIP_SIZE}>
                                {!isJa && t.labelEn ? t.labelEn : t.label}
                                <span className="text-white/60" style={{ fontSize: "12px" }}>{t.count}</span>
                            </TrackedLink>
                        </li>
                    );
                })}
            </ul>
            {reserve && (
                <button ref={more} type="button" onClick={expand} aria-expanded={false} aria-controls="spot-topics-list" data-testid="spot-topics-more"
                        aria-hidden={showMore ? undefined : true} tabIndex={showMore ? undefined : -1}
                        className={`${showMore ? "" : "invisible"} mt-1 inline-flex items-center gap-1 min-h-[44px] text-text-2 hover:text-white transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded`}
                        style={{ fontSize: "13px", lineHeight: "18px", touchAction: "manipulation" }}>
                    {isJa ? "ほかの一覧" : "More lists"}
                    <ChevronRightIcon aria-hidden="true" style={{ width: 12, height: 12, strokeWidth: 2 }} />
                </button>
            )}
        </>
    );
}
