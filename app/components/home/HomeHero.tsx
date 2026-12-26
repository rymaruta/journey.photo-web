"use client";

import React from "react";
import { preload } from "react-dom";
import Link from "next/link";
import type { HomeHeroData, HomeStats } from "@/lib/data/homeHero";
import { getLocalized } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { dropCachedPhoto } from "@/lib/utils/photoCache";
import { publicImageUrl } from "@/lib/utils/seo";
import { shortPlace } from "@/lib/utils/editorialLayout";
import { heroAuthorName, type HomeHeroPhoto } from "@/lib/utils/homeHeroPhoto";
import { TopicCreditLine } from "../SpotTopicLists";
import HomeStatsRow from "./HomeStatsRow";

/**
 * **ログインの前のホームの最初の画面**（デザインの板 頁27 の 27b・2026-12-16 owner「おすすめどおり」）。
 *
 *     季節の大きな写真（押すとその観光スポットの頁へ）
 *       └ 見出し（h1・文は変えない）→ 一言「旅の一瞬を、誰かの次の旅へ。」（明朝）→ 副文
 *       └ ガラスの検索（押すと「探す」へ）→ 季節の近道のチップ → 写真の観光スポットの名前と出典
 *     数（観光スポット・国と地域・都道府県）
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

export default function HomeHero({ hero, photos = [], stats, heading, locale }: {
    hero: HomeHeroData;
    /** 大きく出す利用者の写真。1枚なら固定、2枚以上なら開いた人ごとにどれか1枚（ランダム）。空なら観光スポットの写真 */
    photos?: readonly HomeHeroPhoto[];
    stats: HomeStats | null;
    /** 見出し（h1）と一言と副文。描くのは親（見出しは HTML に1つだけ） */
    heading: React.ReactNode;
    locale: "ja" | "en";
}) {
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
    const spotPhoto = (id: string, index?: number) => (
        <Link key={id} href={hero.href} prefetch={false} tabIndex={-1} aria-hidden="true"
              className="absolute inset-0 -z-10" data-testid="home-hero-photo" data-kind={stageOf(id) === "none" ? "none" : "spot"} data-hero-i={index}
              style={{ background: HERO_FALLBACK_BG }}>
            {stageOf(id) !== "none" && (
                // eslint-disable-next-line @next/next/no-img-element -- 静的書き出し。サイトに置いた横 960px の版をそのまま使う（`SpotsEntry` と同じ）
                <img ref={watchHeroImg(() => failFrom(id, "spot"))} src={hero.src} alt="" width={960} height={720} decoding="async" fetchPriority="high"
                         className="absolute inset-0 w-full h-full object-cover" style={{ objectPosition: "50% 40%" }} />
            )}
            <HeroShade />
        </Link>
    );
    const spotCaption = (id: string, index?: number) => (
        <div key={id} className="mt-3" data-testid="home-hero-caption" data-hero-i={index}>
            <p className="m-0 text-white" style={{ fontSize: "12px", lineHeight: "18px" }}>
                <Link href={hero.href} prefetch={false} className="text-white underline underline-offset-[3px] hover:text-white/80">
                    {hero.name}
                </Link>
                {hero.area ? (en ? ` (${hero.area})` : `（${hero.area}）`) : null}
            </p>
            {/* 写真を出せなかったときは、出典も出さない（無い写真の作者を書かない） */}
            {hero.credit && stageOf(id) !== "none" && <TopicCreditLine credit={hero.credit} />}
        </div>
    );
    return (
        <>
            <section data-testid="home-hero" aria-labelledby="site-title" data-hero-n={random ? users.length : undefined}
                     suppressHydrationWarning
                     className="relative -mx-4 -mt-4 sm:mx-0 sm:mt-0 sm:rounded-2xl overflow-hidden bg-surface isolate h-[min(560px,74svh)] min-h-[460px] lg:h-[520px]">
                {random && <script dangerouslySetInnerHTML={{ __html: HERO_PICK_SCRIPT }} />}
                {random && <style dangerouslySetInnerHTML={{ __html: heroPickCss(users.length) }} />}
                {users.length > 0 ? users.map((user, i) => {
                    const stage = stageOf(user.id);
                    if (stage === "spot" || stage === "none") return spotPhoto(user.id, random ? i : undefined);
                    return (
                    // 写真そのものも、押すと写真の頁へ。読み上げとキーボードは下の名前のリンクで足りるので、こちらは外す
                    <Link key={user.id} href={ROUTES.PHOTO(user.id)} prefetch={false} tabIndex={-1} aria-hidden="true"
                          className="absolute inset-0 -z-10" data-testid="home-hero-photo" data-kind="user" data-hero-i={random ? i : undefined}
                          style={{ background: HERO_FALLBACK_BG }}>
                        {/* 段が下がったら `<picture>` ごと作り直す（失敗した `<img>` を使い回さない） */}
                        <picture key={stage}>
                            {stage === "avif" && <source type="image/avif" srcSet={publicImageUrl(user.srcAvif)} />}
                            {/* 詳細と同じ版（長い辺 1600 まで）を使う（`ModalImage` と同じ）。
                                ランダムのときは見せない候補を落とさないよう、全部を遅れて読む（隠した写真は読まれない） */}
                            {/* 選んだ1枚は水和の前に `HERO_EAGER_SCRIPT` が eager と high に替える（自分の属性の食い違いは警告しない） */}
                            <img ref={watchHeroImg(() => failFrom(user.id, stage))}
                                 src={publicImageUrl(user.src)} alt="" width={user.width} height={user.height} decoding="async"
                                 loading={random ? "lazy" : undefined} fetchPriority={random ? undefined : "high"}
                                 suppressHydrationWarning={random}
                                 draggable={false} onContextMenu={(e) => e.preventDefault()}
                                 className="absolute inset-0 w-full h-full object-cover select-none"
                                 style={{ objectPosition: user.focalPoint ? `${Math.round(user.focalPoint.x * 100)}% ${Math.round(user.focalPoint.y * 100)}%` : "50% 45%" }} />
                        </picture>
                        <HeroShade />
                    </Link>
                    );
                }) : spotPhoto(SPOT_KEY)}
                {random && <script dangerouslySetInnerHTML={{ __html: HERO_EAGER_SCRIPT }} />}

                <div className="absolute inset-x-0 bottom-0 px-5 pb-4 sm:px-8 sm:pb-6 lg:px-10 pointer-events-none">
                    <div className="pointer-events-auto max-w-xl">
                        {heading}
                        <Link href={ROUTES.SEARCH} prefetch={false} data-testid="home-hero-search"
                              className="mt-4 flex items-center gap-2.5 rounded-full bg-black/55 backdrop-blur-[18px] ring-1 ring-inset ring-glass-line px-[18px] text-white/85 no-underline hover:bg-black/65 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent transition-transform duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100"
                              style={{ minHeight: 52, fontSize: "15px", touchAction: "manipulation" }}>
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13zM15.5 15.5 20 20" />
                            </svg>
                            <span className="truncate">{en ? "Search by place, season or theme" : "行きたい場所、季節、テーマで探す"}</span>
                        </Link>
                        <ul className="m-0 mt-3 p-0 flex flex-wrap gap-2" style={{ listStyle: "none" }} data-testid="home-hero-chips">
                            {hero.chips.map((c) => (
                                <li key={c.href}>
                                    <Link href={c.href} prefetch={false}
                                          className="inline-flex items-center rounded-full bg-black/55 backdrop-blur-[18px] ring-1 ring-inset ring-glass-line px-3.5 text-white no-underline font-semibold hover:bg-black/65 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent transition-transform duration-150 active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100"
                                          style={{ minHeight: 44, fontSize: "13px", touchAction: "manipulation" }}>
                                        {en ? c.labelEn : c.label}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                        {users.length > 0 ? users.map((user, i) => {
                            const stage = stageOf(user.id);
                            if (stage === "spot" || stage === "none") return spotCaption(user.id, random ? i : undefined);
                            const place = shortPlace(user.location);
                            return (
                                <div key={user.id} className="mt-3" data-testid="home-hero-caption" data-hero-i={random ? i : undefined}>
                                    <p className="m-0 text-white" style={{ fontSize: "12px", lineHeight: "18px" }}>
                                        <Link href={ROUTES.PHOTO(user.id)} prefetch={false} className="text-white underline underline-offset-[3px] hover:text-white/80">
                                            {place || getLocalized(user.title, locale) || (en ? "See this photo" : "この写真を見る")}
                                        </Link>
                                    </p>
                                    <p className="m-0 text-white/75" style={{ fontSize: "12px", lineHeight: "18px" }} data-testid="home-hero-author">
                                        {en ? "Photo: " : "写真: "}
                                        {user.userId ? (
                                            <Link href={ROUTES.USER_PROFILE(user.userId)} prefetch={false} className="text-white/75 hover:text-white">
                                                {heroAuthorName(user, en)}
                                            </Link>
                                        ) : heroAuthorName(user, en)}
                                    </p>
                                </div>
                            );
                        }) : spotCaption(SPOT_KEY)}
                    </div>
                </div>
            </section>

            {stats && <HomeStatsRow stats={stats} locale={locale} />}
        </>
    );
}

/** 上は少し、下は濃く暗くする（白い文字と検索を読ませる。板の 27b と同じ段） */
function HeroShade() {
    return (
        <span aria-hidden="true" className="absolute inset-0"
              style={{ background: "linear-gradient(rgba(0,0,0,.35), rgba(0,0,0,0) 22%, rgba(0,0,0,0) 30%, rgba(0,0,0,.72) 62%, rgba(0,0,0,.92) 100%)" }} />
    );
}
