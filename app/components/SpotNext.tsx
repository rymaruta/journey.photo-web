"use client";

// app/components/SpotNext.tsx
//
// **観光スポットの頁の「次に行く所」**: アプリの札（`SpotAppCard`）と、この観光スポットが載っている一覧（`SpotTopics`）、
// 県や国の一覧へのリンク（`AreaAllLink`）。2026-11-09（owner「任せる」・入口の案C）から1つの段にまとめていたのを、
// 2026-12-26（板 Spot_detail 8）でほどいた。経路はアクセスの段へ、県の一覧へのリンクはその一覧の下へ移し、
// 「近くの観光スポット」へ飛ぶだけの行は外した。よその頁へのリンクの数は変えていない。
//
// - **最初の HTML の文字リンク**（先読みなし）。ボタンにしない。押せる面は高さ 44px 以上
// - 数える: `nav_click`（area=spot_next・dest=area/topic）。アプリの札は `app_store_click`（App Store へは placement=spot_detail、
//   iPhone の「アプリで開く」は spot_open_app）
// - **アプリの札は、この頁の強みを言う**（2026-11-29 判断・集客の計画の案4）。Commons などの写真のある頁は「写真を重ねて撮るカメラ」
//   （アプリの観光スポットの画面から開ける・無料。アプリは写真が1枚以上あるときだけ入口を出す＝`ComposeGuide.showsEntry`）。
//   iPhone で見ている人のボタンは「アプリで開く」（この観光スポットの画面がアプリで開く。入っていなければ App Store）。
//   写真は札に載せない（載せると作者とライセンスの表示が札にも要る。上の写真の列が表示を持つ）
// - 札のボタンは**線**。この頁の主の操作は「行きたい場所に入れる」1つ

import React from "react";
import { ChevronDownIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import { CHIP_OFF, CHIP_SIZE, CHIP_HIT, CHIP_ROW } from "./chipStyles";
import { Head, LG_CARD, QUIET_LINK, TEXT_LINK } from "./SpotParts";
import AppInstallCard, { type AppCardCopy } from "./AppInstallCard";
import { useAppOpenHref } from "./openInApp";
import TrackedLink from "./TrackedLink";

export type SpotTopic = { href: string; label: string; labelEn?: string; count: number };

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

/** アプリの札。`hasSamples` は Commons などの写真があるか（あれば「写真を重ねて撮る」を言う） */
export function SpotAppCard({ slug, hasSamples, isJa, className = "" }: { slug: string; hasSamples: boolean; isJa: boolean; className?: string }) {
    // iPhone で見ているときだけ（それ以外は App Store の頁へ）。アプリが入っていない人が開いた頁は App Store へ移す
    // （移すのは全部の頁に出る `AppOpenFallback`・2026-12-16）
    const openHref = useAppOpenHref(slug);
    return (
        <AppInstallCard placement="spot_detail" quiet className={className}
            copy={hasSamples ? CAMERA_COPY[isJa ? "ja" : "en"] : undefined}
            openHref={openHref || undefined} openLabel={isJa ? "無料アプリで開く" : "Open in the free app"} openPlacement="spot_open_app" />
    );
}

/** 県（国内）か国（海外）の一覧へ。一覧の行のすぐ下に置く */
export function AreaAllLink({ list, isJa }: { list: { href: string; name: string; nameEn: string }; isJa: boolean }) {
    return (
        <TrackedLink href={list.href} navArea="spot_next" navDest="area" className={TEXT_LINK} data-testid="spot-next-list">
            {isJa ? `${list.name}の観光スポットをすべて見る` : `See all spots in ${list.nameEn}`}
            <ChevronRightIcon aria-hidden="true" className="h-4 w-4 flex-shrink-0" />
        </TrackedLink>
    );
}

/** この観光スポットが載っている一覧（国・テーマ・季節）。PC は右の列の札 */
export function SpotTopics({ topics, isJa, className = "" }: { topics: SpotTopic[]; isJa: boolean; className?: string }) {
    if (topics.length === 0) return null;
    return (
        <section className={`${LG_CARD} ${className}`} aria-labelledby="spot-topics" data-testid="spot-topics">
            <Head id="spot-topics" eyebrow={isJa ? "同じ地域と季節" : "SAME AREA AND SEASON"}>{isJa ? "この観光スポットが載っている一覧" : "Lists with this spot"}</Head>
            <FoldedTopics topics={topics} isJa={isJa} />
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
 * 多い頁では7行ほど縦に並び、本文が下へ押し出されていた。2行を超えた分は「ほかの一覧」で開く。
 *
 * - **リンクは全部 HTML に残す**（検索の入口を減らさない）。畳んだ分は見えなくするだけ（`visibility: hidden`＝
 *   読み上げとキーの止まり先からも外れる）。3行目より後かは、水和のあとに実際の位置で測る（幅で行数が変わる）
 * - 水和の前は箱の高さで2行に切っておく（読み込みのあとに下が飛ばない）。「ほかの一覧」の行は、チップが3つ以上なら
 *   （2つは2行を超えない）はじめから場所を取り、測って要らなければ**見えなくするだけ**（出し入れで下が動かない・
 *   2026-12-02 確かめ役の指摘。以前は数の目安で出し、測ってから外していた）。測った時点で段が画面の外なら、場所ごと外す
 *   （見えている所は動かない・PC で残っていた見えない空白をなくす）
 * - 開いたら、最初に見えるようになったチップへキーの止まり先を移す（押したボタンは消える）
 */
function FoldedTopics({ topics, isJa }: { topics: SpotTopic[]; isJa: boolean }) {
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
                        className={`${showMore ? "" : "invisible"} mt-1 ${QUIET_LINK}`}
                        style={{ touchAction: "manipulation" }}>
                    {isJa ? "ほかの一覧" : "More lists"}
                    <ChevronDownIcon aria-hidden="true" className="h-4 w-4 flex-shrink-0" />
                </button>
            )}
        </>
    );
}
