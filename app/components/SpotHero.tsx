"use client";

import React from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import type { SpotCoverImage } from "@/lib/data/spots";
import type { SpotSample } from "@/lib/data/spotSamples";
import { commonsThumbAt, commonsSrcSet } from "@/lib/utils/commonsThumb";
import { takenMonthLine } from "../../lib/utils/takenMonth";

/**
 * **観光スポットの頁の上の写真**（`/spots/<slug>`・2026-12-02 判断。owner「Web の観光スポットの頁は推奨で」、
 * 案の模型の「4 Web の観光スポットの頁」）。
 *
 * 代表写真と作例（Wikimedia Commons などの写真）を、**横に送れる1つの列**にまとめた。以前の作例は
 * 約3画面下の別の節で、頁の高さを増やしていた。押す回数: 作例の2枚目まで 約3画面のスクロール → 横に1回送る。
 *
 * - **右の端に次の写真を 36px のぞかせ、右上に「1 / 2」。** 1枚なら数も矢印も出さない
 * - 指で横に送る（スクロールのスナップ）、矢印のキー、前と次のボタン（640px 以上）で動く。
 *   「動きを減らす」の設定では、ボタンとキーで送るときに滑らせない
 * - 読み上げ: 写真ごとに「写真 1 / 2」。送ったら数の行が知らせる
 * - **出典の行は、今見ている写真の分。** 全部の写真の出典は HTML に入っていて（同じ場所に重ね、今の1枚だけ見せる）、
 *   高さは一番長い出典で決まる＝送っても下が動かない
 * - **読めなかった画像は列から外し、数も出せた枚数にする**（下の「読めない画像」）。全部読めなければ地図の形
 * - 箱の高さは先に決まっている（スマホ 4:3・PC 12:5・上限 min(62vh, 520px)）。画像が届いても下は動かない
 *
 * ## 読めない画像は、頁の上で外す（作る段では除かない）
 *
 * 2026-12-02 の案の確かめで「作例5枚」と書いて2枚しか出ず、下へ送ると壊れた画像が出た（Wikimedia の直リンク）。
 * 作る段（ビルド）で除く案は取らなかった: ビルドが Commons に届くかで頁が変わり、ビルドのあとに消えた写真・
 * 見る人の通信の都合で読めない写真は防げない。頁の上なら、どの原因でも見る人の手元で外れる。
 * `onError` に加えて、水和の前に失敗し終えた画像も水和のあとに `decode()` で拾う
 * （`onError` は React が付く前に起きると届かない）。数を正しく出すため、2枚目からも先に読む（優先度は低）。
 *
 * ## 他人の写真（CLAUDE.md「他人の写真は、その人のもの」）
 *
 * 作例は写真ごとに題・作者・ライセンス（文面へ）・出典（写真のページへ）を出す（CC BY・CC BY-SA の表示条件）。
 * 画像を保存させる道（ダウンロードのボタン・元画像への直リンク）は作らない。
 * **作例は切り抜かない**（元の縦横比のまま箱に収める）——サイトに置いた提供元の写真（環境省・県の観光協会など）は
 * 規約が加工を縛るものがあり、以前の作例の節も切り抜かなかった。代表写真は今までどおり枠に合わせて切り抜き、
 * 出典の行にそう書く（CC 4.0 の「変更の表示」）
 */

/**
 * 代表写真を枠に合わせて切り抜いて出している（`object-cover`）ことの表示（2026-10-11 レビュー）。
 * CC BY / BY-SA 4.0 は「変更したかどうかの表示」を求める。Commons の代表写真の出典の行に添える
 */
export const COVER_CROP_NOTE = { ja: "一部を切り抜いて表示", en: "cropped for display" } as const;

/** 作例の出どころの名前（`source` が無ければ Wikimedia Commons・2026-10-04 から Flickr と環境省・県の観光協会なども） */
export const sampleSourceName = (s: SpotSample) => s.source?.name ?? "Wikimedia Commons";

/**
 * 作例の画像の alt（2026-10-22）。**場所の名前を入れる**——画像検索は alt で写真の中身を読むので、
 * 「作例の写真（撮影: Σ64）」では何の写真か伝わらない。例「あぶくま洞の写真（作例、撮影: Σ64）」。
 * 題（Commons のファイル名）は英語や番号まじりが多いので使わない。出典の文（`credit`）はそのまま
 */
export function sampleAlt(spot: { name: string; nameEn?: string }, s: Pick<SpotSample, "author" | "credit">, isJa: boolean): string {
    if (!isJa) return `Example photo of ${spot.nameEn || spot.name} by ${s.author}`;
    return `${spot.name}の写真（作例、${s.credit ?? `撮影: ${s.author}`}）`;
}

/** 右の端にのぞかせる次の写真の幅（模型どおり 36px）と、写真の間（4px） */
const PEEK = 36;
const GAP = 4;
/** 写真の上のガラス（数の札と前後のボタン・`HomeMosaic` の札と同じ） */
const GLASS = "bg-black/55 backdrop-blur-[18px] ring-1 ring-inset ring-glass-line text-white";
const LINK = "text-white/60 underline underline-offset-2 hover:text-white";

type Slide = {
    key: string;
    kind: "cover" | "sample";
    /** 画像（代表写真はサイトに置いた縮小版、作例は Commons・Flickr・サイトに置いた提供元の写真） */
    src: string;
    srcSet?: string;
    width?: number;
    height?: number;
    alt: string;
    /** 出典の行（代表写真で表示が要らない写真は null） */
    credit: React.ReactNode;
};

/** 代表写真の出典（題 / 写真: 作者 / ライセンス / Wikimedia Commons（切り抜きの表示））。サイトの写真は規約の文 */
function CoverCredit({ cover, isJa }: { cover: SpotCoverImage; isJa: boolean }) {
    if (!cover.licenseLabel) return <>{cover.requiredCreditText || `Photo: ${cover.credit}`}</>;
    return (
        <>
            {cover.title ? `${cover.title} / ` : ""}
            {isJa ? "写真: " : "Photo: "}{cover.credit}{" / "}
            {cover.licenseUrl
                ? <a href={cover.licenseUrl} target="_blank" rel="noopener noreferrer license" className={LINK}>{cover.licenseLabel}</a>
                : cover.licenseLabel}
            {cover.sourceUrl && (
                <>{" / "}<a href={cover.sourceUrl} target="_blank" rel="noopener noreferrer" className={LINK}>Wikimedia Commons</a></>
            )}
            {isJa ? `（${COVER_CROP_NOTE.ja}）` : ` (${COVER_CROP_NOTE.en})`}
        </>
    );
}

/**
 * 作例の出典（TASL: 題 / 写真: 作者 / ライセンス（文面へ）/ 出どころ（写真のページへ）/ 加工の表記）。
 * Flickr は写真のページへ張る（Flickr の決まり）。サイトに置いた写真は規約が求める出典の文をそのまま。
 * 頭の「作例」は、利用者の投稿ではないことの印（眉と同じ真鍮・黒地の上）
 */
function SampleCredit({ s, isJa }: { s: SpotSample; isJa: boolean }) {
    return (
        <>
            <span className="mr-2 font-semibold text-accent">{isJa ? "作例" : "Example"}</span>
            <span data-testid="spot-sample-credit">
                <cite className="not-italic">{s.title}</cite>{" / "}
                {s.credit ?? <>{isJa ? "写真: " : "Photo: "}{s.author}</>}{" / "}
                {s.licenseUrl
                    ? <a href={s.licenseUrl} target="_blank" rel="noopener noreferrer license" className={LINK}>{s.license}</a>
                    : s.license}
                {" / "}
                <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer" className={LINK}>{sampleSourceName(s)}</a>
                {s.modified && <>{" / "}{s.modified}</>}
            </span>
        </>
    );
}

/** 代表写真が無い（または全部読めなかった）ときの形。名前と地域を主役にする（owner「無関係な写真で埋めない」） */
function MapHero({ name, region, isJa }: { name: string; region: string; isJa: boolean }) {
    return (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface" data-testid="spot-map-hero">
            <p className="m-0 font-serif font-bold text-white text-center px-6" style={{ fontSize: "32px", lineHeight: "1.25" }}>{name}</p>
            {region && <p className="m-0 text-white/60" style={{ fontSize: "13px" }}>{region}</p>}
            <p className="m-0 mt-1 text-white/60" style={{ fontSize: "12px" }}>
                {isJa ? "代表写真はまだありません" : "No guide photo yet"}
            </p>
        </div>
    );
}

/** 「動きを減らす」の設定か（ボタンとキーで送るときに滑らせない） */
const prefersReducedMotion = () =>
    typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function SpotHero({ spot, region, cover, showCoverCredit, samples, isJa }: {
    spot: { name: string; nameEn?: string };
    region: string;
    /** 出してよい代表写真（`usesMapHero` が false のときだけ渡す） */
    cover?: SpotCoverImage;
    /** 代表写真の出典の行を出すか（`needsVisibleCredit`） */
    showCoverCredit: boolean;
    samples: SpotSample[];
    isJa: boolean;
}) {
    const slides: Slide[] = [];
    if (cover) {
        slides.push({
            key: `cover:${cover.src}`, kind: "cover",
            src: cover.src, alt: cover.alt,
            credit: showCoverCredit ? <CoverCredit cover={cover} isJa={isJa} /> : null,
        });
    }
    for (const s of samples) {
        slides.push({
            key: `sample:${s.sourceUrl}`, kind: "sample",
            src: commonsThumbAt(s.src, 960) ?? s.src, srcSet: commonsSrcSet(s.src, s.width),
            width: s.width, height: s.height, alt: sampleAlt(spot, s, isJa),
            credit: <SampleCredit s={s} isJa={isJa} />,
        });
    }

    const [broken, setBroken] = React.useState<ReadonlySet<string>>(() => new Set());
    const shown = slides.filter((x) => !broken.has(x.key));
    const [current, setCurrent] = React.useState(0);
    const at = Math.min(current, Math.max(shown.length - 1, 0));
    const many = shown.length > 1;

    const scroller = React.useRef<HTMLDivElement | null>(null);
    const imgs = React.useRef(new Map<string, HTMLImageElement>());
    const markBroken = (keys: string[]) => {
        if (keys.length > 0) setBroken((prev) => new Set([...prev, ...keys]));
    };

    // 水和の前に読み終わって失敗した画像は `onError` が届かない。水和のあとに一度だけ `decode()` で確かめる
    // （壊れた画像は断られる。まだ読んでいる画像は読み終わるまで待つ）。断られても、幅が出ている（描けている）画像は外さない
    React.useEffect(() => {
        for (const [key, el] of imgs.current) {
            el.decode?.().catch(() => { if (el.naturalWidth === 0) markBroken([key]); });
        }
    }, []);

    /** 今の位置（いちばん左に寄っている写真）を数え直す。送りきった端は最後の1枚 */
    const sync = () => {
        const el = scroller.current;
        const first = el?.firstElementChild as HTMLElement | null;
        if (!el || !first) return;
        const step = first.offsetWidth + GAP;
        const end = el.scrollLeft >= el.scrollWidth - el.clientWidth - 1;
        const count = el.childElementCount;
        setCurrent(end ? count - 1 : Math.min(Math.round(el.scrollLeft / step), count - 1));
    };
    const frame = React.useRef(0);
    const onScroll = () => {
        cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(sync);
    };
    React.useEffect(() => () => cancelAnimationFrame(frame.current), []);

    const go = (i: number) => {
        const el = scroller.current;
        const target = el?.children[i] as HTMLElement | undefined;
        if (!el || !target) return;
        el.scrollTo({ left: target.offsetLeft, behavior: prefersReducedMotion() ? "auto" : "smooth" });
        setCurrent(i);
    };
    const onKeyDown = (e: React.KeyboardEvent) => {
        if (!many) return;
        if (e.key === "ArrowRight" && at < shown.length - 1) { e.preventDefault(); go(at + 1); }
        else if (e.key === "ArrowLeft" && at > 0) { e.preventDefault(); go(at - 1); }
    };

    // 写真が1枚も無い頁は、はじめから地図の形（低い箱）。写真があったのに全部読めなかった頁は、箱の高さのまま地図の形
    const mapOnly = slides.length === 0;
    const label = (i: number) => (isJa ? `写真 ${i + 1} / ${shown.length}` : `Photo ${i + 1} of ${shown.length}`);
    // 出典の升は、読めなかった写真の分も見えないまま残す（升の高さが縮んで下が飛ばないように）。見せるのは今の1枚の分だけ
    const credits = slides.filter((x) => x.credit);

    return (
        <section aria-label={isJa ? `${spot.name}の写真` : `Photos of ${spot.nameEn || spot.name}`} data-testid="spot-hero">
            <div className={`relative w-full overflow-hidden ${mapOnly ? "aspect-[2/1] sm:aspect-[16/5]" : "aspect-[4/3] sm:aspect-[12/5]"}`}
                 style={{ maxHeight: "min(62vh, 520px)" }} data-testid="spot-hero-box">
                {shown.length === 0 ? <MapHero name={spot.name} region={region} isJa={isJa} /> : (
                    <>
                        {/* 写真の列。キーで送れるように止まり先にする（1枚なら止まらない） */}
                        <div ref={scroller} onScroll={many ? onScroll : undefined} onKeyDown={onKeyDown}
                             tabIndex={many ? 0 : undefined}
                             className="absolute inset-0 flex overflow-x-auto overscroll-x-contain snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden focus:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-accent"
                             style={{ gap: `${GAP}px` }} data-testid="spot-hero-track">
                            {shown.map((x, i) => (
                                <div key={x.key} role="group" aria-roledescription={isJa ? "写真" : "slide"} aria-label={many ? label(i) : undefined}
                                     className={`relative h-full flex-none snap-start snap-always ${x.kind === "sample" ? "bg-bg" : ""}`}
                                     style={{ width: many ? `calc(100% - ${PEEK}px)` : "100%" }} data-testid="spot-hero-slide">
                                    {/* 一番上の写真は頁の LCP（本番の実測・2026-11-11 札 #527）。先に取らせる。2枚目からも先に読む（優先度は低）——
                                        読めない画像を早く見つけて、数を正しく出すため */}
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={x.src} srcSet={x.srcSet} sizes={x.srcSet ? `calc(100vw - ${PEEK}px)` : undefined}
                                         width={x.width} height={x.height} alt={x.alt}
                                         ref={(el) => { if (el) imgs.current.set(x.key, el); else imgs.current.delete(x.key); }}
                                         fetchPriority={i === 0 ? "high" : "low"} loading="eager" decoding={i === 0 ? undefined : "async"}
                                         draggable={false}
                                         onError={() => markBroken([x.key])}
                                         className={`absolute inset-0 w-full h-full select-none ${x.kind === "cover" ? "object-cover" : "object-contain"}`} />
                                </div>
                            ))}
                        </div>
                        {many && (
                            <>
                                <p className={`absolute right-3 top-3 m-0 inline-flex items-center h-7 px-2.5 rounded-full tabular-nums pointer-events-none ${GLASS}`}
                                   style={{ fontSize: "13px", lineHeight: "18px" }} aria-live="polite" data-testid="spot-hero-count">
                                    <span className="sr-only">{isJa ? "写真 " : "Photo "}</span>{at + 1} / {shown.length}
                                </p>
                                {/* 前と次（PC）。指で送る幅では出さない。端では出さない */}
                                {at > 0 && (
                                    <button type="button" onClick={() => go(at - 1)} aria-label={isJa ? "前の写真" : "Previous photo"} data-testid="spot-hero-prev"
                                            className={`hidden sm:inline-flex absolute left-3 top-1/2 -translate-y-1/2 w-11 h-11 items-center justify-center rounded-full hover:bg-black/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent ${GLASS}`}>
                                        <ChevronLeftIcon className="w-5 h-5" aria-hidden />
                                    </button>
                                )}
                                {at < shown.length - 1 && (
                                    <button type="button" onClick={() => go(at + 1)} aria-label={isJa ? "次の写真" : "Next photo"} data-testid="spot-hero-next"
                                            className={`hidden sm:inline-flex absolute top-1/2 -translate-y-1/2 w-11 h-11 items-center justify-center rounded-full hover:bg-black/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent ${GLASS}`}
                                            style={{ right: `${PEEK + 12}px` }}>
                                        <ChevronRightIcon className="w-5 h-5" aria-hidden />
                                    </button>
                                )}
                            </>
                        )}
                    </>
                )}
            </div>
            {/* 出典の行（写真の箱の外・下）。左右は本文の列にそろえる（最大幅まで同じ箱）。
                全部の出典を同じ升に重ね、今の1枚だけ見せる（高さは一番長い出典で決まる＝送っても、読めない写真を外しても下が動かない） */}
            {/* 1枚も出せなかった頁（地図の形）は升ごと畳む（見えない升だけが黒い空白として残らないように） */}
            {credits.length > 0 && shown.length > 0 && (
                <div className="mt-1.5 mx-auto w-full max-w-5xl lg:max-w-6xl px-4 sm:px-6 md:px-8 grid text-white/60 wrap-anywhere"
                     style={{ fontSize: "12px", lineHeight: "18px" }} data-testid="spot-hero-credits">
                    {credits.map((x) => {
                        const on = shown.length > 0 && x === shown[at];
                        return (
                            <p key={x.key} className={`m-0 [grid-area:1/1] ${on ? "" : "invisible"}`} aria-hidden={on ? undefined : true}
                               data-testid="spot-hero-credit" data-current={on ? "true" : undefined}>
                                {x.credit}
                            </p>
                        );
                    })}
                </div>
            )}
        </section>
    );
}

/**
 * **作例について**（本文の終わりに小さく）。上の写真の列に混ぜた作例が、どこの写真か・誰の写真かを言う。
 * 以前は作例の節の前書きだった。作例が撮られた月（撮影日の分かる分だけ・2026-10-11）もここ
 */
export function SampleNote({ samples, isJa }: { samples: SpotSample[]; isJa: boolean }) {
    if (samples.length === 0) return null;
    const sources = [...new Set(samples.map(sampleSourceName))]
        .sort((a, b) => Number(b === "Wikimedia Commons") - Number(a === "Wikimedia Commons"));
    // 自由なライセンスの出どころ（Commons・Flickr）と、規約に従って載せる提供元（環境省・県の観光協会など）を分けて書く
    const free: string[] = sources.filter((n) => n === "Wikimedia Commons" || n === "Flickr");
    const hosted = sources.filter((n) => !free.includes(n));
    const months = takenMonthLine(samples, isJa);
    return (
        <div className="pt-8 text-white/60" style={{ fontSize: "12px", lineHeight: "18px" }} data-testid="spot-samples-note">
            <p className="m-0">
                {isJa
                    ? [
                        free.length > 0
                            ? `上の写真のうち「作例」は、この観光スポットの近くで撮られ、${free.join("、")} で自由なライセンスのもと公開されている写真です。`
                            : `上の写真のうち「作例」は、${hosted.join("、")}の写真です。`,
                        hosted.length > 0 ? `${hosted.join("、")}の写真は、提供元の利用規約に従って掲載しています。` : "",
                        "撮影者はこのサイトの利用者ではありません。",
                    ].join("")
                    : [
                        free.length > 0
                            ? `Photos marked "Example" above were taken near this spot and published under free licenses on ${free.join(" and ")}. `
                            : `Photos marked "Example" above are from ${hosted.join(" and ")}. `,
                        hosted.length > 0 ? `Photos from ${hosted.join(" and ")} are shown under the provider's terms of use. ` : "",
                        "The photographers are not members of this site.",
                    ].join("")}
            </p>
            {months && <p className="m-0 mt-1" data-testid="spot-sample-months">{months}</p>}
        </div>
    );
}
