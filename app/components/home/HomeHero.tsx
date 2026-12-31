"use client";

import React from "react";
import { preload } from "react-dom";
import Link from "next/link";
import { MagnifyingGlassIcon, MapPinIcon } from "@heroicons/react/24/outline";
import type { HomeHeroData, HomeStats } from "@/lib/data/homeHero";
import { getLocalized } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { dropCachedPhoto } from "@/lib/utils/photoCache";
import { useSharperPhoto } from "@/lib/hooks/useSharperPhoto";
import { publicImageUrl } from "@/lib/utils/seo";
import { photoAltText } from "@/lib/utils/photoAlt";
import { usePlaceTable } from "@/lib/hooks/usePlaceTable";
import { photoFrameAspect, shortPlace } from "@/lib/utils/editorialLayout";
import { heroAuthorName, type HomeHeroPhoto } from "@/lib/utils/homeHeroPhoto";
import { TopicCreditLine } from "../SpotTopicLists";
import { BTN_FILL } from "../buttonStyles";
import { CHIP_HIT, CHIP_OFF, CHIP_ROW, CHIP_SIZE } from "../chipStyles";
import HomeStatsRow from "./HomeStatsRow";

/**
 * **ログインの前のホームの最初の画面**（デザインの板 頁27 の 27b・2026-12-16 owner「おすすめどおり」）。
 *
 *     大きな写真（切り抜かず全体。何も重ねない）と、その下に撮影地と撮った人
 *     見出し（h1・文は変えない）→ 一言「旅の一瞬を、誰かの次の旅へ。」（明朝）→ 副文
 *     → 「行きたい場所、季節、テーマで探す」（白・「探す」へ）→ 季節の近道のチップ → 数 → アプリへの1行
 *
 * スマホは写真が上、PC は左に言葉、右に写真（640）。以前は写真の上に見出しと検索を重ね、明るい写真では
 * 小さな字が読みにくかった（2026-12-26 の板で、字をすべて黒地に出した）。
 *
 * - **写真は1枚・動画は使わない**（自動で動くものは置かない）
 * - **利用者の写真を大きく出す**（2026-12-16 ひゃんさん「ドカンとユーザの写真とか使いたいね」）。選び方は `homeHeroPhoto`
 *   （今週運営が選んだ写真 → いまの季節に撮った公開の写真）。押すとその写真の頁へ。下に撮影地と「写真: 撮った人」を出す。
 *   **保存の道は作らない**（右クリックとドラッグを止める。`Thumb` と同じ。他人の写真は持ち主のもの）
 * - 使える利用者の写真が無いときは、台帳の観光スポットの代表写真に戻る（作者とライセンスを下に出す）
 * - **見出し（h1）の文は変えない**（サイト名と h1 は owner が決める）。大きく見せる一言は `<p>`
 * - 検索は入力欄ではなく「探す」へのリンク（打つ場所は探すの画面にある。ここで打たせると2つの検索ができる）
 * - 数は**ビルドで台帳から数えたもの**だけ。数えられなかったら行ごと出さない（「0」を出さない）。画面に入ったときに1回だけ数え上がる（`HomeStatsRow`）
 */
/** ランダムのときに、開いた人ごとに1枚を選ぶ（水和の前に走る。選んだ番号を `data-hero-pick` に書き、CSS で1枚だけ見せる） */
export const HERO_PICK_SCRIPT = "(function(s){var n=+s.getAttribute('data-hero-n')||1;s.setAttribute('data-hero-pick',String(Math.floor(Math.random()*n)))})(document.currentScript.parentNode)";

/**
 * ランダムのときに、選んだ1枚だけを急いで読む（2026-12-21 判断）。候補は全部 `loading="lazy"` で描くので、
 * 見せる1枚も遅れて読まれ、最初の画面の大きな写真が後から出ていた。写真の並びの直後に置き、選んだ番号の写真を
 * `fetchpriority="high"` と `loading="eager"` に替える（優先度を先に付けてから読み始めさせる）。隠した候補は読まないまま
 */
export const HERO_EAGER_SCRIPT = "(function(s){var p=s.getAttribute('data-hero-pick');if(p==null)return;var i=s.querySelector('[data-hero-i=\"'+p+'\"] img');if(i){i.setAttribute('fetchpriority','high');i.setAttribute('loading','eager')}})(document.currentScript.parentNode)";

/** 選んだ1枚だけを見せる。番号が付く前（JS が無いとき）は最初の1枚 */
export function heroPickCss(n: number): string {
    const rules = ["[data-hero-n]:not([data-hero-pick]) [data-hero-i]:not([data-hero-i=\"0\"]){display:none}"];
    for (let i = 0; i < n; i++) rules.push(`[data-hero-pick="${i}"] [data-hero-i]:not([data-hero-i="${i}"]){display:none}`);
    return rules.join("");
}

/**
 * 大きな写真の段。読めなければ1つずつ下がる（2026-12-25「トップの写真が真っ黒」）。
 *
 *     avif（長い辺 1600）→ original（元の JPEG）→ spot（観光スポットの代表写真）→ none（色のグラデーションと観光スポットの名前）
 *
 * それまでは素の `<img>` で、読めないと絵の無い暗い面が残った。しかも Service Worker の写真の控えは
 * キャッシュ優先なので、壊れた応答が一度入ると**再読み込みしても直らなかった**（`Thumb` には控えを捨てる処理があり、ここだけ無かった）
 */
/** 利用者の写真が無いとき（最初から観光スポットの写真）の鍵 */
const SPOT_KEY = "spot";
type HeroStage = "avif" | "original" | "spot" | "none";
const NEXT_STAGE: Record<HeroStage, HeroStage> = { avif: "original", original: "spot", spot: "none", none: "none" };

/** 写真が届く前と、写真を1枚も出せないときの面。写真の代表色（`dominantColor`）は使わない（黒に近い写真だと、届くまで真っ黒に見える） */
const HERO_FALLBACK_BG = "linear-gradient(160deg, #6f9cc4 0%, #c79a8c 45%, #e8a765 100%)";

/**
 * 大きな写真の `<img>` に付ける ref。読めなかったら控えを捨てて `onFail` を呼ぶ。失敗の見つけ方は3つ:
 *   - `error`（React が付いたあとに失敗した）
 *   - 付いた時点で `complete` なのに大きさが無い（静的な HTML の `<img>` は React より先に失敗し終える。`error` はもう来ない）
 *   - `decode()` が断る（途中で切れた画像は `load` が来て大きさも分かるのに、何も描かれない）
 *
 * まだ読み始めていない写真（ランダムで隠した候補）は `complete` にならないので触らない
 */
export function watchHeroImg(onFail: () => void) {
    return (img: HTMLImageElement | null) => {
        if (!img) return;
        let alive = true;
        const failed = () => {
            if (!alive) return;
            alive = false;
            void dropCachedPhoto(img.currentSrc || img.src);
            onFail();
        };
        const check = () => {
            if (!alive || !img.complete) return;
            if (img.naturalWidth === 0) failed();
            else if (typeof img.decode === "function") img.decode().catch(failed);
        };
        img.addEventListener("load", check);
        img.addEventListener("error", failed);
        check();
        return () => {
            alive = false;
            img.removeEventListener("load", check);
            img.removeEventListener("error", failed);
        };
    };
}

/** 観光スポットの大きな写真。サイトに置いた横 960px の版を先に出し、足りない画面だけ、あとから大きい版に替える（`useSharperPhoto`） */
function SpotHeroImg({ hero, onFail }: { hero: HomeHeroData; onFail: () => void }) {
    const img = React.useRef<HTMLImageElement | null>(null);
    const [src, revert] = useSharperPhoto(() => img.current, hero.src, hero.large);
    const watch = watchHeroImg(() => { if (!revert()) onFail(); });
    return (
        // eslint-disable-next-line @next/next/no-img-element -- 静的書き出し（`SpotsEntry` と同じ）
        <img ref={(el) => { img.current = el; return watch(el); }} src={src} alt={hero.alt} width={960} height={720} decoding="async" fetchPriority="high"
             className="absolute inset-0 w-full h-full object-cover" />
    );
}

export default function HomeHero({ hero, photos = [], stats, heading, app, locale }: {
    hero: HomeHeroData;
    /** 大きく出す利用者の写真。1枚なら固定、2枚以上なら開いた人ごとにどれか1枚（ランダム）。空なら観光スポットの写真 */
    photos?: readonly HomeHeroPhoto[];
    stats: HomeStats | null;
    /** 見出し（h1）と一言と副文。描くのは親（見出しは HTML に1つだけ） */
    heading: React.ReactNode;
    /** 数の下のアプリへの1行（親が持つ） */
    app?: React.ReactNode;
    locale: "ja" | "en";
}) {
    usePlaceTable();
    const en = locale === "en";
    const users = photos.map((p) => p.photo);
    const random = users.length > 1;
    // 写真ごとの段（鍵は写真の id。観光スポットの写真だけのときは "spot"）
    const [stages, setStages] = React.useState<Record<string, HeroStage>>({});
    const stageOf = (id: string): HeroStage => stages[id] ?? (id === SPOT_KEY ? "spot" : "avif");
    /** 失敗した段から1つ下げる。同じ段の失敗が2度届いても、1つしか下げない */
    const failFrom = (id: string, from: HeroStage) => setStages((prev) => {
        const now = prev[id] ?? (id === SPOT_KEY ? "spot" : "avif");
        return now === from ? { ...prev, [id]: NEXT_STAGE[from] } : prev;
    });
    // LCP の写真なので `<head>` で先に読み始める（`<picture>` の中の `<img>` は React が自動で先読みに上げない）。
    // ランダムのときはどれが出るか HTML では決まらないので出さない（`HERO_EAGER_SCRIPT` が急がせる）
    if (users.length === 1 && stageOf(users[0].id) === "avif" && users[0].srcAvif) {
        preload(publicImageUrl(users[0].srcAvif), { as: "image", type: "image/avif", fetchPriority: "high" });
    }
    const photoLink = "relative block overflow-hidden sm:rounded-xl";
    /** 写真の下の1行（左に場所、右に撮った人。どちらも押せる・高さ 44） */
    const captionRow = "flex items-center justify-between gap-3 lg:gap-4 px-4 sm:px-0";
    const captionLink = "inline-flex items-center gap-1 min-h-[44px] text-text-2 no-underline hover:text-white transition-colors rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
    const captionText: React.CSSProperties = { fontSize: "13px", lineHeight: "18px" };

    const spotFigure = (id: string, index?: number) => {
        const none = stageOf(id) === "none";
        return (
            <figure key={id} className="m-0" data-hero-i={index}>
                <Link href={hero.href} prefetch={false} tabIndex={-1} aria-hidden="true"
                      className={photoLink} data-testid="home-hero-photo" data-kind={none ? "none" : "spot"}
                      style={{ aspectRatio: "4 / 3", background: HERO_FALLBACK_BG }}>
                    {!none && (
                        <SpotHeroImg hero={hero} onFail={() => failFrom(id, "spot")} />
                    )}
                </Link>
                <figcaption className="px-4 sm:px-0" data-testid="home-hero-caption">
                    <Link href={hero.href} prefetch={false} className={captionLink} style={captionText}>
                        <MapPinIcon aria-hidden="true" className="shrink-0" style={{ width: 16, height: 16 }} />
                        {hero.name}{hero.area ? (en ? ` (${hero.area})` : `（${hero.area}）`) : null}
                    </Link>
                    {/* 写真を出せなかったときは、出典も出さない（無い写真の作者を書かない） */}
                    {hero.credit && !none && <div className="pb-2"><TopicCreditLine credit={hero.credit} /></div>}
                </figcaption>
            </figure>
        );
    };
    const userFigure = (user: HomeHeroPhoto["photo"], index?: number) => {
        const stage = stageOf(user.id);
        if (stage === "spot" || stage === "none") return spotFigure(user.id, index);
        // 縦長の写真は正方形の枠に全体を収める（最初の画面を写真だけで埋めて、言葉と「探す」を下へ追い出さない）
        const { frame, exact } = photoFrameAspect(user, 1);
        const place = shortPlace(user.location);
        return (
            <figure key={user.id} className="m-0" data-hero-i={index}>
                {/* 写真そのものも、押すと写真の頁へ。読み上げとキーボードは下の名前のリンクで足りるので、こちらは外す */}
                <Link href={ROUTES.PHOTO(user.id)} prefetch={false} tabIndex={-1} aria-hidden="true"
                      className={photoLink} data-testid="home-hero-photo" data-kind="user"
                      style={{ aspectRatio: frame, background: exact ? HERO_FALLBACK_BG : "var(--color-surface-4)" }}>
                    {/* 段が下がったら `<picture>` ごと作り直す（失敗した `<img>` を使い回さない） */}
                    <picture key={stage}>
                        {stage === "avif" && <source type="image/avif" srcSet={publicImageUrl(user.srcAvif)} />}
                        {/* 詳細と同じ版（長い辺 1600 まで）を使う（`ModalImage` と同じ）。
                            ランダムのときは見せない候補を落とさないよう、全部を遅れて読む（隠した写真は読まれない） */}
                        {/* 選んだ1枚は水和の前に `HERO_EAGER_SCRIPT` が eager と high に替える（自分の属性の食い違いは警告しない） */}
                        <img ref={watchHeroImg(() => failFrom(user.id, stage))}
                             src={publicImageUrl(user.src)} alt={photoAltText(user, locale)} width={user.width} height={user.height} decoding="async"
                             loading={random ? "lazy" : undefined} fetchPriority={random ? undefined : "high"}
                             suppressHydrationWarning={random}
                             draggable={false} onContextMenu={(e) => e.preventDefault()}
                             className="absolute inset-0 w-full h-full object-contain select-none" />
                    </picture>
                </Link>
                <figcaption className={captionRow} data-testid="home-hero-caption">
                    <Link href={ROUTES.PHOTO(user.id)} prefetch={false} className={`${captionLink} min-w-0`} style={captionText}>
                        {place && <MapPinIcon aria-hidden="true" className="shrink-0" style={{ width: 16, height: 16 }} />}
                        <span className="min-w-0 wrap-anywhere">{place || getLocalized(user.title, locale) || (en ? "See this photo" : "この写真を見る")}</span>
                    </Link>
                    <span className="shrink-0 max-w-[50%]" data-testid="home-hero-author">
                        {user.userId ? (
                            <Link href={ROUTES.USER_PROFILE(user.userId)} prefetch={false} className={captionLink} style={captionText}>
                                {en ? "Photo: " : "写真: "}{heroAuthorName(user, en)}
                            </Link>
                        ) : <span className="text-text-2" style={captionText}>{en ? "Photo: " : "写真: "}{heroAuthorName(user, en)}</span>}
                    </span>
                </figcaption>
            </figure>
        );
    };
    return (
        // 言葉が HTML の先（見出し → 探す）。スマホでは写真を上に見せ、PC では右に置く
        <section data-testid="home-hero" aria-labelledby="site-title"
                 className="flex flex-col lg:grid lg:grid-cols-[minmax(340px,424fr)_minmax(0,640fr)] lg:gap-14 lg:items-center lg:pt-10">
            <div className="pt-1 lg:pt-0 min-w-0">
                {heading}
                {/* 打つ場所は「探す」の画面にある。ここは入力欄に見せず、行き先のボタンにする（白＝この画面の主の操作） */}
                <Link href={ROUTES.SEARCH} prefetch={false} data-testid="home-hero-search"
                      className={`${BTN_FILL} mt-4 lg:mt-7 max-[359px]:px-[16px]! max-[359px]:text-[14px]! flex lg:inline-flex items-center justify-center gap-2 bg-primary text-ink no-underline hover:brightness-110 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg transition-transform duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100`}
                      style={{ lineHeight: "22px", touchAction: "manipulation" }}>
                    <MagnifyingGlassIcon aria-hidden="true" className="shrink-0" style={{ width: 20, height: 20 }} />
                    {en ? "Search by place, season or theme" : "行きたい場所、季節、テーマで探す"}
                </Link>
                <ul className={`${CHIP_ROW} mt-3 lg:mt-4`} style={{ listStyle: "none" }} data-testid="home-hero-chips">
                    {hero.chips.map((c) => (
                        <li key={c.href}>
                            <Link href={c.href} prefetch={false} className={`${CHIP_HIT} inline-flex items-center justify-center rounded-full no-underline ${CHIP_OFF} transition-colors`}
                                  style={{ ...CHIP_SIZE, touchAction: "manipulation" }}>
                                {en ? c.labelEn : c.label}
                            </Link>
                        </li>
                    ))}
                </ul>
                {stats && <HomeStatsRow stats={stats} locale={locale} />}
                {app}
            </div>
            <div className="order-first lg:order-none -mx-4 sm:mx-0 sm:mt-6 lg:mt-0 min-w-0" data-hero-n={random ? users.length : undefined} suppressHydrationWarning>
                {random && <script dangerouslySetInnerHTML={{ __html: HERO_PICK_SCRIPT }} />}
                {random && <style dangerouslySetInnerHTML={{ __html: heroPickCss(users.length) }} />}
                {users.length > 0 ? users.map((user, i) => userFigure(user, random ? i : undefined)) : spotFigure(SPOT_KEY)}
                {random && <script dangerouslySetInnerHTML={{ __html: HERO_EAGER_SCRIPT }} />}
            </div>
        </section>
    );
}
