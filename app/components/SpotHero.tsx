"use client";

import React from "react";
import { ChevronLeftIcon, ChevronRightIcon, PhotoIcon } from "@heroicons/react/24/outline";
import type { SpotCoverImage } from "@/lib/data/spots";
import type { SpotSample } from "@/lib/data/spotSamples";
import { commonsThumbAt, commonsSrcSet } from "@/lib/utils/commonsThumb";
import { useSharperPhoto } from "@/lib/hooks/useSharperPhoto";
import { takenMonthLine } from "../../lib/utils/takenMonth";
import { COMMONS_SOURCE_NAME, sourceNameOf } from "@/lib/data/spotSampleSource";
import { BTN_LINE } from "./buttonStyles";
import { CARD_BOX, SOURCE_LINK } from "./SpotParts";

/**
 * **観光スポットの頁の上の写真**（`/spots/<slug>`・板 Spot_detail・2026-12-26。owner「写真の解像度が低い」）。
 *
 * 代表写真と、Wikimedia Commons などの写真を、**横に送れる1つの列**にする。
 *
 * - **切り抜かない。** 代表写真は横 960px の1枚しか無いので、PC は左の 680 の箱に全体を収める
 *   （以前は画面の幅いっぱいに引き伸ばし、上下を切っていた）。縦の写真も箱に収める
 * - **写真の上に物を載せない。** 数（1 / 6）と前後のボタンは、写真のすぐ下の出典の行の右
 * - スマホは左の端から。右の端に次の写真を 36px のぞかせる（横に送れる合図）。PC は前後のボタンがあるのでのぞかせない
 * - 指で横に送る（スクロールのスナップ）、矢印のキー、前と次のボタン（640px 以上）で動く。
 *   「動きを減らす」の設定では、ボタンとキーで送るときに滑らせない
 * - **出典の行は、今見ている写真の分。** 全部の写真の出典は HTML に入っていて（同じ場所に重ね、今の1枚だけ見せる）、
 *   高さは一番長い出典で決まる＝送っても下が動かない
 * - **読めなかった画像は列から外し、数も出せた枚数にする**（下の「読めない画像」）。1枚も読めなければ、その事と読み直すボタンを出す
 * - 箱の高さは画像が届く前に決まる（1枚目の縦横比）。写真が1枚も無い頁は、何も描かない
 *
 * ## 読めない画像は、頁の上で外す（作る段では除かない）
 *
 * 作る段（ビルド）で除く案は取らなかった: ビルドが Commons に届くかで頁が変わり、ビルドのあとに消えた写真・
 * 見る人の通信の都合で読めない写真は防げない。頁の上なら、どの原因でも見る人の手元で外れる。
 * `onError` に加えて、水和の前に失敗し終えた画像も水和のあとに `decode()` で拾う
 * （`onError` は React が付く前に起きると届かない）。数を正しく出すため、2枚目も先に読む（優先度は低）。
 *
 * ## 他人の写真（CLAUDE.md「他人の写真は、その人のもの」）
 *
 * 写真ごとに作者・題・ライセンス（文面へ）・出どころ（写真のページへ）を出す（CC BY・CC BY-SA の表示条件）。
 * 画像を保存させる道（ダウンロードのボタン・元画像への直リンク）は作らない。
 */

/**
 * 写真の高さの上限（スマホとタブレット・2026-12-23 owner 承認）。**頁を開いた画面に主ボタンが入る**ように、
 * スマホは画面の 32%、640px 以上は 50%（最大 520px）で止める。単位は `svh`（アドレスバーが出ているときの高さ）。
 * 背の低いスマホで写真が帯のように細くならないよう、下限は 180px。
 * 写真を切らずに高さを止めるので、止まる画面では1枚の幅を縮める（下の `SLIDE_W`）＝左右に黒い帯を作らない
 */
const HERO_MAX_H = "[--hero-max-h:max(32svh,180px)] sm:[--hero-max-h:min(50svh,520px)]";
/** 1枚だけの頁の幅。のぞかせる次の写真が無いので、本文と同じ左右 16 の内側に置く（高さの上限は同じ。止めても幅は本文とそろえる） */
const SINGLE_W = "ml-4 rounded-xl overflow-hidden w-[calc(100%_-_32px)] max-h-[var(--hero-max-h)] lg:ml-0 lg:w-full lg:max-h-none";
/** 1枚の幅。のぞかせる分（`PEEK` と間の 4）を引いた幅か、高さの上限から決まる幅の小さい方。半分より細くしない（端の1枚まで送れるように） */
const SLIDE_W = "w-[max(51%,min(calc(100%_-_40px),calc(var(--hero-max-h)_*_var(--hero-ar))))] lg:w-full";

/**
 * 作例の画像の alt（2026-10-22）。**場所の名前を入れる**——画像検索は alt で写真の中身を読むので、
 * 「写真（撮影: Σ64）」では何の写真か伝わらない。例「あぶくま洞の写真（撮影: Σ64）」。
 * 題（Commons のファイル名）は英語や番号まじりが多いので使わない。出典の文（`credit`）はそのまま。
 * 2026-12-05 判断: 「作例」は中の言葉なので alt にも出さない（CLAUDE.md「内部の言葉を利用者に見せない」）
 */
export function sampleAlt(spot: { name: string; nameEn?: string }, s: Pick<SpotSample, "author" | "credit">, isJa: boolean): string {
    if (!isJa) return `Photo of ${spot.nameEn || spot.name} by ${s.author}`;
    return `${spot.name}の写真（${s.credit ?? `撮影: ${s.author}`}）`;
}

/** 写真の間（4px）。右の端にのぞく次の写真は 36px（`SLIDE_W` の 40 からこの間を引いた幅） */
const GAP = 4;
/**
 * 作例の画像の幅の目安（`srcset` から選ばせる）。PC は箱の幅 680。スマホは 320px と申告して、3倍の画面でも 960px の版を選ばせる
 * （写真は箱に収める＝枠より小さく出ることが多く、枠どおりに申告すると 1,280px の元の版を取りに行く）
 */
const SAMPLE_SIZES = "(min-width: 1024px) 680px, (min-width: 640px) calc(100vw - 40px), 320px";
/** 箱の縦横比の幅。縦の写真と極端に横長の写真は、この端の比の箱に収める（切らない） */
const BOX_AR_MIN = 1.3;
const BOX_AR_MAX = 2.4;
/** 寸法の分からない写真の箱（4:3） */
const BOX_AR_DEFAULT = 4 / 3;
/**
 * 先に読む枚数（2026-12-02 確かめ役の指摘）。1枚目は頁の LCP なので高い優先度、2枚目は右の端にのぞくので低い優先度で先に読む。
 * 3枚目から後は遅れて読む（`loading="lazy"`・送って近づいたら読む）。以前は全部を先に読み、送らない人にも4〜6枚を読ませていた
 */
const EAGER = 2;
/** 列の1枚の鍵の頭（作例は出典の URL を続ける） */
const SAMPLE_KEY = "sample:";

type Slide = {
    key: string;
    kind: "cover" | "sample";
    /** 画像（代表写真はサイトに置いた縮小版。足りない画面はあとで大きい版に替える。作例は Commons・Flickr・サイトに置いた提供元の写真） */
    src: string;
    srcSet?: string;
    width?: number;
    height?: number;
    /** 縦横比（幅 ÷ 高さ）。箱の高さを画像が届く前に決める */
    ratio?: number;
    alt: string;
    /** 出典の行（代表写真で表示が要らない写真は null） */
    credit: React.ReactNode;
};

/** 出典の1行「写真: 作者「題」、ライセンス（文面へ）、出どころ（写真のページへ）」 */
function CreditLine({ who, title, license, licenseUrl, source, sourceUrl, note, isJa }: {
    who: React.ReactNode; title?: string; license?: string; licenseUrl?: string; source?: string; sourceUrl?: string; note?: string; isJa: boolean;
}) {
    const sep = isJa ? "、" : ", ";
    return (
        <>
            {who}{title && (isJa ? <>「<cite className="not-italic">{title}</cite>」</> : <>{sep}“<cite className="not-italic">{title}</cite>”</>)}
            {license && <>{sep}{licenseUrl
                ? <a href={licenseUrl} target="_blank" rel="noopener noreferrer license" className={SOURCE_LINK}>{license}</a>
                : license}</>}
            {source && sourceUrl && <>{sep}<a href={sourceUrl} target="_blank" rel="noopener noreferrer" className={SOURCE_LINK}>{source}</a></>}
            {note && <>{sep}{note}</>}
        </>
    );
}

/** 代表写真の出典。サイトの写真（ライセンス名の無いもの）は規約の文をそのまま */
function CoverCredit({ cover, isJa }: { cover: SpotCoverImage; isJa: boolean }) {
    if (!cover.licenseLabel) return <>{cover.requiredCreditText || `Photo: ${cover.credit}`}</>;
    return <CreditLine isJa={isJa} who={`${isJa ? "写真: " : "Photo: "}${cover.credit}`} title={cover.title}
                       license={cover.licenseLabel} licenseUrl={cover.licenseUrl} source={COMMONS_SOURCE_NAME} sourceUrl={cover.sourceUrl} />;
}

/** Commons・Flickr・提供元の写真の出典。Flickr は写真のページへ張る（Flickr の決まり）。規約が求める文があればそれを頭に */
function SampleCredit({ s, isJa }: { s: SpotSample; isJa: boolean }) {
    return (
        <span data-testid="spot-sample-credit">
            <CreditLine isJa={isJa} who={s.credit ?? `${isJa ? "写真: " : "Photo: "}${s.author}`} title={s.title}
                        license={s.license} licenseUrl={s.licenseUrl} source={sourceNameOf(s)} sourceUrl={s.sourceUrl} note={s.modified} />
        </span>
    );
}

/** 写真があるのに1枚も読めなかったとき。「まだありません」とは言わない（無いのではなく、読めていない） */
function PhotosUnreadable({ isJa, onRetry }: { isJa: boolean; onRetry: () => void }) {
    return (
        <div role="alert" className={`${CARD_BOX} mx-4 mt-4 flex flex-col items-center px-4 py-8 text-center lg:m-0 lg:min-h-full lg:justify-center`} data-testid="spot-hero-unreadable">
            <PhotoIcon className="h-8 w-8 text-text-3" style={{ strokeWidth: 1.4 }} aria-hidden />
            <p className="m-0 mt-3 text-white text-base font-semibold">{isJa ? "写真を読み込めませんでした" : "Couldn't load the photos"}</p>
            <p className="m-0 mt-1 text-text-2 text-sm">{isJa ? "説明やアクセスは下で読めます。" : "You can still read the guide and how to get there."}</p>
            <button type="button" onClick={onRetry} className={`${BTN_LINE} mt-4 hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}>
                {isJa ? "もう一度読み込む" : "Try again"}
            </button>
        </div>
    );
}

/** 「動きを減らす」の設定か（ボタンとキーで送るときに滑らせない） */
const prefersReducedMotion = () =>
    typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function SpotHero({ spot, cover, coverLarge, showCoverCredit, samples, isJa, onSamplesGone, onEmpty }: {
    spot: { name: string; nameEn?: string };
    /** 出してよい代表写真（`usesMapHero` が false のときだけ渡す） */
    cover?: SpotCoverImage;
    /** 同じ代表写真の大きい版（Commons の横 1280px・`spotCoverLarge`）。960px で足りない画面だけ、あとから替える */
    coverLarge?: string;
    /** 代表写真の出典の行を出すか（`needsVisibleCredit`） */
    showCoverCredit: boolean;
    samples: SpotSample[];
    isJa: boolean;
    /** 読めずに外した作例（出典の URL）を親へ知らせる（頁の最後の「作例について」を出せた写真だけで書くため） */
    onSamplesGone?: (sourceUrls: string[]) => void;
    /** 1枚も読めなくなった（true）・読み直しを始めた（false）。親は主ボタンの色を合わせる */
    onEmpty?: (empty: boolean) => void;
}) {
    const slides: Slide[] = [];
    if (cover) {
        slides.push({
            key: `cover:${cover.src}`, kind: "cover",
            src: cover.src, alt: cover.alt, ratio: cover.aspectRatio,
            credit: showCoverCredit ? <CoverCredit cover={cover} isJa={isJa} /> : null,
        });
    }
    for (const s of samples) {
        slides.push({
            key: `${SAMPLE_KEY}${s.sourceUrl}`, kind: "sample",
            src: commonsThumbAt(s.src, 960) ?? s.src, srcSet: commonsSrcSet(s.src, s.width),
            width: s.width, height: s.height, ratio: s.width && s.height ? s.width / s.height : undefined, alt: sampleAlt(spot, s, isJa),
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
    const [coverSrc, revertCover] = useSharperPhoto(() => (cover ? imgs.current.get(`cover:${cover.src}`) : null), cover?.src ?? "", coverLarge);
    const markBroken = (keys: string[]) => {
        if (keys.length === 0) return;
        setBroken((prev) => new Set([...prev, ...keys]));
        const gone = keys.filter((k) => k.startsWith(SAMPLE_KEY)).map((k) => k.slice(SAMPLE_KEY.length));
        if (gone.length > 0) onSamplesGone?.(gone);
    };

    // 全部外れたことは描いたあとの数で知らせる（同時に何枚も失敗すると、外す側から見える `broken` は古い）
    const allGone = slides.length > 0 && shown.length === 0;
    const tellEmpty = React.useEffectEvent(() => onEmpty?.(true));
    React.useEffect(() => { if (allGone) tellEmpty(); }, [allGone]);

    /** 読み直し。外した写真を全部もどす（画像の部品ごと作り直すので、もう一度取りに行く） */
    const retry = () => {
        setBroken(new Set());
        setCurrent(0);
        onEmpty?.(false);
    };

    // 水和の前に読み終わって失敗した画像は `onError` が届かない。水和のあとに一度だけ、**読もうとし終えた画像**
    // （`complete`）を `decode()` で確かめる（壊れた画像は断られる）。断られても、幅が出ている（描けている）画像は外さない。
    // まだ読んでいない画像（遅れて読む3枚目から後）は触らない——読もうとした時点の `onError` で外し、そのとき数も直る
    const markBrokenLater = React.useEffectEvent((key: string) => markBroken([key]));
    React.useEffect(() => {
        for (const [key, el] of imgs.current) {
            if (!el.complete) continue;
            el.decode?.().catch(() => { if (el.naturalWidth === 0) markBrokenLater(key); });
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

    /** 前と次のボタン（640px 以上。指で送る幅では出さない）。端では消さずに押せない形にする（押していたキーの止まり先が飛ばない） */
    const step = (d: -1 | 1) => {
        const edge = d < 0 ? at === 0 : at === shown.length - 1;
        const Icon = d < 0 ? ChevronLeftIcon : ChevronRightIcon;
        return (
            <button type="button" onClick={() => { if (!edge) go(at + d); }} aria-disabled={edge || undefined}
                    aria-label={d < 0 ? (isJa ? "前の写真" : "Previous photo") : (isJa ? "次の写真" : "Next photo")}
                    data-testid={d < 0 ? "spot-hero-prev" : "spot-hero-next"}
                    className={`hidden sm:inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent transition-opacity motion-reduce:transition-none ${edge ? "opacity-30 cursor-default" : "hover:bg-surface-2"}`}>
                <Icon className="h-5 w-5" aria-hidden />
            </button>
        );
    };

    if (slides.length === 0) return null;
    const label = (i: number) => (isJa ? `写真 ${i + 1} / ${shown.length}` : `Photo ${i + 1} of ${shown.length}`);
    // 出典の升は、読めなかった写真の分も見えないまま残す（升の高さが縮んで下が飛ばないように）。見せるのは今の1枚の分だけ
    const credits = slides.filter((x) => x.credit);
    // 箱の比は1枚目の写真で決め、外れても変えない（下が動かない）
    const ar = Math.min(Math.max(slides[0].ratio ?? BOX_AR_DEFAULT, BOX_AR_MIN), BOX_AR_MAX);

    if (shown.length === 0) {
        return <section data-testid="spot-hero" className="lg:h-full"><PhotosUnreadable isJa={isJa} onRetry={retry} /></section>;
    }
    return (
        <section data-testid="spot-hero" className={HERO_MAX_H} style={{ "--hero-ar": ar } as React.CSSProperties}>
            <div className="w-full overflow-hidden lg:rounded-xl" data-testid="spot-hero-box">
                {/* 写真の列（読み上げの区切り「〈名前〉の写真」）。キーで送れるように止まり先にする（1枚なら止まらない） */}
                <div ref={scroller} onScroll={many ? onScroll : undefined} onKeyDown={onKeyDown}
                     tabIndex={many ? 0 : undefined} role="region"
                     aria-label={isJa ? `${spot.name}の写真` : `Photos of ${spot.nameEn || spot.name}`}
                     className="relative flex overflow-x-auto overscroll-x-contain snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden focus:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-white lg:rounded-xl"
                     style={{ gap: `${GAP}px` }} data-testid="spot-hero-track">
                    {shown.map((x, i) => (
                        <div key={x.key} role="group" aria-label={many ? label(i) : undefined}
                             className={`relative flex-none snap-start snap-always bg-surface ${many ? SLIDE_W : SINGLE_W}${i >= EAGER ? " [content-visibility:auto]" : ""}`}
                             style={{ aspectRatio: ar }} data-testid="spot-hero-slide">
                            {/* 一番上の写真は頁の LCP（本番の実測・2026-11-11 札 #527）。先に取らせる。2枚目は低い優先度で先に、
                                3枚目から後は遅れて読む（上の `EAGER`）。どれも HTML には入る（検索に読ませる） */}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={x.kind === "cover" ? coverSrc : x.src} srcSet={x.srcSet} sizes={x.srcSet ? SAMPLE_SIZES : undefined}
                                 width={x.width} height={x.height} alt={x.alt}
                                 ref={(el) => { if (el) imgs.current.set(x.key, el); else imgs.current.delete(x.key); }}
                                 fetchPriority={i === 0 ? "high" : i < EAGER ? "low" : undefined}
                                 loading={i < EAGER ? "eager" : "lazy"} decoding={i === 0 ? undefined : "async"}
                                 draggable={false}
                                 onError={() => { if (x.kind !== "cover" || !revertCover()) markBroken([x.key]); }}
                                 className="absolute inset-0 w-full h-full select-none object-contain" />
                        </div>
                    ))}
                </div>
            </div>
            {/* 写真のすぐ下: 左に出典、右に数と前後のボタン。
                全部の出典を同じ升に重ね、今の1枚だけ見せる（高さは一番長い出典で決まる＝送っても、読めない写真を外しても下が動かない） */}
            {(credits.length > 0 || many) && (
                <div className={`mx-auto flex w-full items-start justify-between gap-4 px-4 lg:px-0 ${many ? "mt-2 sm:mt-1 sm:items-center" : "mt-2"}`}>
                    <div className="grid min-w-0 flex-1 text-xs text-text-3 wrap-anywhere" data-testid="spot-hero-credits">
                        {credits.map((x) => {
                            const on = x === shown[at];
                            return (
                                <p key={x.key} className={`m-0 [grid-area:1/1] ${on ? "" : "invisible"}`} aria-hidden={on ? undefined : true}
                                   data-testid="spot-hero-credit" data-current={on ? "true" : undefined}>
                                    {x.credit}
                                </p>
                            );
                        })}
                    </div>
                    {many && (
                        <div className="flex flex-shrink-0 items-center gap-1 sm:-mr-3">
                            {step(-1)}
                            <p className="m-0 text-center text-xs sm:text-sm text-text-2 tabular-nums sm:min-w-[40px]" aria-live="polite" data-testid="spot-hero-count">
                                <span className="sr-only">{isJa ? "写真 " : "Photo "}</span>{at + 1} / {shown.length}
                            </p>
                            {step(1)}
                        </div>
                    )}
                </div>
            )}
        </section>
    );
}

/**
 * **上の写真の断り書き**（「出典と確認日」の段）。Commons などの写真が、どこの写真か・誰の写真かを言う。
 * 渡すのは**上の列に出せた写真だけ**（読めずに外した写真は数えない・全部外れたら出さない。`SpotHero` の `onSamplesGone`）
 */
export function SampleNote({ samples, isJa }: { samples: SpotSample[]; isJa: boolean }) {
    if (samples.length === 0) return null;
    const sources = [...new Set(samples.map(sourceNameOf))]
        .sort((a, b) => Number(b === COMMONS_SOURCE_NAME) - Number(a === COMMONS_SOURCE_NAME));
    // 自由なライセンスの出どころ（Commons・Flickr）と、規約に従って載せる提供元（環境省・県の観光協会など）を分けて書く
    const free: string[] = sources.filter((n) => n === COMMONS_SOURCE_NAME || n === "Flickr");
    const hosted = sources.filter((n) => !free.includes(n));
    return (
        <p className="m-0 text-xs text-text-3" data-testid="spot-samples-note">
            {isJa
                ? [
                    free.length > 0
                        ? `上の写真のうち、出典が ${free.join("、")} のものは、この観光スポットの近くで撮られ、自由なライセンスのもと公開されている写真です。`
                        : "",
                    hosted.length > 0 ? `${hosted.join("、")}の写真は、提供元の利用規約に従って掲載しています。` : "",
                    "撮影者はこのサイトの利用者ではありません。",
                ].join("")
                : [
                    free.length > 0
                        ? `Photos above credited to ${free.join(" and ")} were taken near this spot and published there under free licenses. `
                        : "",
                    hosted.length > 0 ? `Photos from ${hosted.join(" and ")} are shown under the provider's terms of use. ` : "",
                    "The photographers are not members of this site.",
                ].join("")}
        </p>
    );
}

/** 写真が撮られた月（撮影日の分かる分だけ・2026-10-11）。月の読める写真が無ければ出さない */
export function SampleMonths({ samples, isJa }: { samples: SpotSample[]; isJa: boolean }) {
    const months = takenMonthLine(samples, isJa);
    return months ? <p className="m-0 text-xs text-text-3" data-testid="spot-sample-months">{months}</p> : null;
}
