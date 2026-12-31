"use client";

import React from "react";
import Link from "next/link";
import { BriefcaseIcon, InformationCircleIcon, MapPinIcon } from "@heroicons/react/24/outline";
import { useAuth } from "../auth/context";
import { usePhotos } from "../../lib/hooks/usePhotos";
import { useSavedSpots } from "../../lib/hooks/useSavedSpots";
import { useLocale } from "../i18n/context";
import BackToMyPage from "../components/BackToMyPage";
import ListPageHeader from "../components/ListPageHeader";
import SavedTabs from "../components/SavedTabs";
import WantFlagIcon from "../components/WantFlagIcon";
import Thumb from "../components/Thumb";
import SpotPhoto, { usePhotoFailed } from "../components/SpotPhoto";
import PlaceName from "../components/PlaceName";
import { SectionCredits } from "../components/SpotPhotoParts";
import { PAGE_BOX } from "../components/spotListShape";
import { BTN_FILL, INLINE_BTN, INLINE_BTN_STYLE, INLINE_LINE } from "../components/buttonStyles";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";
import { useSavedSpotCards, type SavedPlaceCard } from "../components/home/SavedSpotsShelf";
import { ROUTES } from "../../lib/routes";
import { signInAskActions } from "../../lib/auth/signupBenefits";
import { parseSavedKey } from "../../lib/utils/savedSpotKey";
import { GUEST_SPOTS_MAX } from "../../lib/utils/guestSpots";

/**
 * 行きたい場所（保存した撮影スポット）の一覧。
 *
 * ## 写真の「保存」とは別のページ
 *
 * `/favorites` は**いいねした写真**。こちらは**行きたい場所**で、
 * 中身も入れ物（`spots#<uid>`）も別。
 *
 * ## 端末の控えと和を取らない
 *
 * `/favorites` はサーバーと `localStorage` の**和**を出す（未ログインでも
 * 押せるいいねを拾うため）。こちらは和を取らない——ログインしているあいだは
 * **サーバーの一覧が唯一の状態**。未ログインのあいだだけ端末の控えを出し
 * （2026-12-16・板 27d）、ログインしたら `useSavedSpots` がアカウントへ移して端末から消す。
 *
 * ## 「まだ」「聞けなかった」「0件」を混ぜない
 *
 * 混ぜると、通信に失敗しただけの人に「保存した場所はまだありません」と
 * 言い切ることになる（この台帳が何度も踏んでいる形）。
 *
 * ## 2種類が同じ一覧に並ぶ
 *
 *  - **公式撮影地ガイド**（`/spots/<slug>`）… 鍵に頭が付く（`SPOT-`）。
 *    見出しは**台帳**（`content/spots.json`）から引く
 *  - **撮影地の集約ページ**（`/location/<スラッグ>`）… これまでの形。
 *    見出しは**写真から**引く（`collectEntries`）
 *
 * 見分けは `lib/utils/savedSpotKey.ts` の1か所だけ。**綴りで判定しない。**
 * 台帳から消えた／下書きに戻ったスポットは、**行ごと消さずにリンクを外し、理由を書く**
 * ——押しても 404 のページへ送らず、それでも「外す」は押せる
 * （消すと、本人が外す手段を失う）。
 *
 * ## 写真と出典（板 Saved_changes の1・2026-12-26）
 *
 * ホームの棚と同じ所（`useSavedSpotCards`）から取る。出典は一覧の下に、畳まず全部出す（CC BY の条件）。
 *
 * ## 🔴 台帳はここから読まない
 *
 * `content/spots.json` は人が書く棚で、1件ごとに概要・見どころ・季節・
 * アクセス・出典まで持つ。`"use client"` のここから `SPOTS` を読むと
 * **その全文がこのページのチャンクに載る**（台帳に1件入れてビルドして実測）。
 * **受け取るのは名前と地域だけ**——解くのは `page.tsx`。
 */
/** 頁が受け取る名前と地域。写真と出典は索引（`useSavedSpotCards`）から */
export type SavedSpotName = { name: string; region: string };

export default function SavedSpotsClient({ spots }: { spots: Readonly<Record<string, SavedSpotName>> }) {
    const { locale } = useLocale();
    const en = locale === "en";
    const lang = en ? "en" : "ja";
    const { isAuthenticated, loading: authLoading } = useAuth();
    const { photos, loaded } = usePhotos();
    const { slugs, pending, failed, retry, toggle, busy } = useSavedSpots(isAuthenticated, authLoading);
    const cards = useSavedSpotCards(slugs, photos, lang, Infinity);

    /**
     * 保存したスラッグ → 1行。**保存した順（新しい順）を保つ**（枚数順に並べ替えない）。
     *
     * サーバーはスラッグしか返さないので、撮影地の見出しと枚数は集約の頁と同じ関数から引く（`useSavedSpotCards` の中の
     * `collectEntries`。ここで別に作ると、飛んだ先の見出しと食い違う）。
     *
     * 観光スポットの名前と地域は、頁が渡した分（`spots`）を先に使う——写真の索引が読めない回（圏外）でも名前とリンクが残る。
     */
    const entries = React.useMemo(() => cards.map((card): Entry => {
        const remove = (label: string) => (en ? `Remove ${label} from Want to go` : `「${label}」を行きたい場所から外す`);
        if (card.kind === "location") {
            // 一覧がまだ届いていない間は枚数を言わない（「0枚」と言い切らない）
            const n = card.count;
            const note = n !== undefined ? (en ? `Location, ${n} ${n === 1 ? "photo" : "photos"}` : `撮影地　写真 ${n}枚`)
                : loaded ? (en ? "Location" : "撮影地") : "…";
            return { card, label: card.name, href: card.href, note, missing: false, removeLabel: remove(card.name) };
        }
        const slug = parseSavedKey(card.key).slug;
        const known = spots[slug];
        const label = known?.name ?? card.name;
        return {
            card, label, missing: !known, removeLabel: remove(label),
            // 頁の一覧に無い観光スポットの頁は建っていない（押すと 404）
            href: known ? `${ROUTES.SPOTS}/${slug}` : null,
            note: known ? known.region : (en ? "This page isn't available right now" : "このページは、今は見られません"),
        };
    }), [cards, spots, en, loaded]);

    const guest = !authLoading && !isAuthenticated;
    if (guest && entries.length === 0) {
        // 端末に何も無い未ログイン。アカウントに入れた人がログインし忘れて「消えた」と思わないよう、ログインも並べる
        return (
            <Shell locale={locale}>
                <EmptyState
                    className="!pt-12 !pb-6"
                    icon={WantFlagIcon}
                    title={en ? "No places yet" : "まだ行きたい場所がありません"}
                    message={en
                        ? "Tap “Want to go” on a spot's page to see it here. Sign in to see the places in your account."
                        : "観光スポットのページで「行きたい」を押すと、ここに並びます。アカウントに入れた場所は、ログインすると出ます。"}
                    // 新規登録も並べる（札 journey.photo-ios#630、2026-11-15 判断で新規登録が主）
                    {...signInAskActions(locale, ROUTES.SAVED_SPOTS)}
                />
            </Shell>
        );
    }

    return (
        // **数を出すのは、聞けたときだけ。** 失敗した回に件数を出すと
        // 「0か所」と言い切ることになる（このファイルの docstring が「混ぜない」と書いている当の形）。
        // **数えるのは描く一覧そのもの**（`entries`）——生の `slugs` で
        // 数えると、畳んだぶん・壊れた値のぶんだけ行数と食い違う
        <Shell locale={locale} count={pending || failed ? null : entries.length} guest={guest}>
            {guest && <GuestNote en={en} full={entries.length >= GUEST_SPOTS_MAX} />}
            {pending ? (
                // 読み込み中は行と同じ形の灰の骨格（0.3 秒より早ければ出さない）
                <LoadingState kind="wants" locale={lang} className="mt-5 lg:mt-8" testId="saved-spots-loading" />
            ) : failed ? (
                // **失敗した回に「まだありません」と言わない。** 件数も出さない（`Shell` の `count` が null）
                <div role="alert">
                    <ErrorState
                        className="!pt-10"
                        title={en ? "Couldn't load your saved spots" : "行きたい場所を読み込めませんでした"}
                        safe={en ? "The places you saved are still there." : "入れた場所は、そのまま残っています。"}
                        onRetry={retry}
                        locale={lang}
                    />
                </div>
            ) : entries.length === 0 ? (
                // 何が無いか（見出し）→ どうすれば埋まるか → 一手「観光スポットを探す」（地図のタブ＝Web は /map）
                <EmptyState
                    className="!pt-12 !pb-6"
                    icon={WantFlagIcon}
                    title={en ? "No places yet" : "まだ行きたい場所がありません"}
                    message={en
                        ? "Tap “Want to go” on a spot's page to see it here."
                        : "観光スポットのページで「行きたい」を押すと、ここに並びます。"}
                    action={{ label: en ? "Find photo spots" : "観光スポットを探す", href: ROUTES.MAP }}
                />
            ) : (
                <section aria-label={en ? "Places you want to go" : "行きたい場所の一覧"} className={guest ? "mt-6 lg:mt-8" : "mt-3 lg:mt-8"}>
                    <div className="flex items-center justify-between gap-3 min-h-[44px] lg:mb-3">
                        <p className="m-0 eyebrow text-accent tabular-nums">{en ? `All places ${entries.length}` : `すべての行きたい場所 ${entries.length}`}</p>
                        {/* ログインしてからの画面なので、端末の控えを出している回は置かない */}
                        {!guest && (
                            <Link href={ROUTES.SAVED_SPOTS_MAP} prefetch={false} aria-label={en ? "View on map: your saved places" : "行きたい場所を地図で見る"}
                                  className="inline-flex flex-none items-center min-h-[44px] rounded font-semibold text-accent text-[13px] leading-[18px] no-underline hover:text-accent-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                  style={{ touchAction: "manipulation" }}>
                                {en ? "View on map" : "地図で見る"}
                            </Link>
                        )}
                    </div>
                    <ul className="m-0 p-0 border-t border-line lg:border-t-0 md:grid md:grid-cols-2 md:gap-x-8 lg:grid-cols-4 lg:gap-x-6 lg:gap-y-8" style={{ listStyle: "none" }}>
                        {entries.map((e) => (
                            // **1件でも書き込み中なら、全部押させない。** `busy === 鍵` だけを見ていたので、行Aの処理中に
                            // 行Bを押すと `toggle` が `false` を返して何も起きない（押せるのに無反応）
                            <PlaceItem key={e.card.key} entry={e} en={en} disabled={busy !== null} onRemove={() => void toggle(e.card.key)} />
                        ))}
                    </ul>
                    <SectionCredits testId="saved-spots-credits" items={entries.flatMap(({ card, label, missing }) =>
                        (card.src && card.credit && !missing ? [{ key: card.key, name: label, credit: card.credit }] : []))} />
                </section>
            )}
        </Shell>
    );
}

type Entry = { card: SavedPlaceCard; label: string; href: string | null; note: string; missing: boolean; removeLabel: string };

/**
 * 1か所。スマホは写真 56 と名前と地域の行で、右の塗りの旗を押すと外す（iOS と同じ）。PC は写真 3:2 の札
 * （下に名前と地域）で、名前のすぐ右に「外す」。
 *
 * PC の「外す」は写真の下に重ねて置く（リンクの中にボタンを入れない）。上からの位置は札の幅から決める
 * （写真の高さ＝幅の 2/3・`cqw`）ので、写真の下 14 にそろう
 */
function PlaceItem({ entry: { card, label, href, note, missing, removeLabel }, en, disabled, onRemove }: {
    entry: Entry; en: boolean; disabled: boolean; onRemove: () => void;
}) {
    const [photoFailed, onPhotoFail] = usePhotoFailed(card.src ?? undefined);
    const sizes = "(min-width: 64rem) 262px, 56px";
    const picture = missing ? null
        : card.photo ? <Thumb photo={card.photo} alt="" sizes={sizes} cellAspect={3 / 2} />
            : card.src && !photoFailed ? <SpotPhoto src={card.src} sizes={sizes} cell={3 / 2} onFail={onPhotoFail} />
                : null;
    const inner = (
        <>
            <span className="relative flex flex-none items-center justify-center overflow-hidden bg-surface-4 w-[56px] h-[56px] rounded-lg lg:w-full lg:h-auto lg:aspect-[3/2] lg:rounded-xl">
                {picture ?? <MapPinIcon aria-hidden="true" className="text-text-3 w-5 h-5 lg:w-6 lg:h-6" strokeWidth={1.6} />}
            </span>
            <span className="block min-w-0 flex-1 lg:pr-[68px]">
                <span className={`block wrap-anywhere [word-break:auto-phrase] ${missing
                    ? "font-semibold text-text-2 text-[15px] leading-[22px] lg:text-[17px] lg:leading-[24px]"
                    : "font-serif font-bold text-white text-[17px] leading-[24px]"}`}><PlaceName name={label} /></span>
                {note && <span className="block mt-0.5 lg:mt-0 tabular-nums [word-break:auto-phrase] text-text-3 text-[12px] leading-[16px] lg:text-text-2 lg:text-[13px] lg:leading-[18px]">{note}</span>}
            </span>
        </>
    );
    const box = "flex flex-1 min-w-0 min-h-[72px] items-center gap-3 py-2 lg:min-h-0 lg:flex-col lg:items-stretch lg:gap-2.5 lg:py-0";
    return (
        <li className="relative flex items-center gap-3 border-b border-line lg:border-b-0 lg:items-start lg:[container-type:inline-size]">
            {href
                ? <Link href={href} prefetch={false} style={{ touchAction: "manipulation" }}
                        className={`${box} rounded no-underline hover:text-white/80 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent lg:rounded-xl`}>{inner}</Link>
                : <div className={box}>{inner}</div>}
            <button type="button" onClick={onRemove} disabled={disabled} aria-label={removeLabel}
                    className="flex-none rounded-full disabled:opacity-60 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent lg:absolute lg:right-0 lg:top-[calc(66.667cqw+14px)]"
                    style={{ touchAction: "manipulation" }}>
                <span className="lg:hidden flex w-[44px] h-[44px] items-center justify-center text-accent"><WantFlagIcon filled style={{ width: 24, height: 24 }} /></span>
                <span className={`max-lg:hidden ${INLINE_BTN} ${INLINE_LINE}`} style={{ ...INLINE_BTN_STYLE, minWidth: 56 }}>{en ? "Remove" : "外す"}</span>
            </button>
        </li>
    );
}

/**
 * 未ログインで端末の控えを出しているときの案内（板 27d・Saved_spots_sp_guest_device）。どこに残っているかと、登録すると何が変わるか。
 * 端末に残せる数いっぱいなら、そのことを先に言う（以前は入れようとしたときの知らせだけだった）
 */
function GuestNote({ en, full }: { en: boolean; full: boolean }) {
    const { action, secondaryAction } = signInAskActions(en ? "en" : "ja", ROUTES.SAVED_SPOTS);
    const link = "inline-flex items-center min-h-[44px] min-w-[44px] rounded text-[13px] leading-[18px] no-underline hover:text-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
    return (
        <div role="note" className="mt-5 lg:mt-6 lg:max-w-[560px] rounded-xl bg-accent-soft pt-3.5 px-4 pb-1.5 flex items-start gap-3" data-testid="saved-spots-guest-note">
            <InformationCircleIcon aria-hidden="true" className="flex-none text-accent" strokeWidth={1.6} style={{ width: 20, height: 20, marginTop: 1 }} />
            <div className="flex-1 min-w-0">
                <p className="m-0 text-white/90 [word-break:auto-phrase]" style={{ fontSize: "13px", lineHeight: "20px" }}>
                    {full
                        ? (en ? `This device can keep up to ${GUEST_SPOTS_MAX} places. Sign up to keep more.` : `この端末に残せるのは ${GUEST_SPOTS_MAX}か所までです。新規登録すると、もっと残せます。`)
                        : (en ? "Saved on this device. Sign up to see them on your other devices too." : "この端末に残っています。新規登録すると、ほかの端末でも見られます。")}
                </p>
                <div className="flex items-center gap-6">
                    <Link href={action.href} prefetch={false} className={`${link} font-semibold text-accent`} style={{ touchAction: "manipulation" }}>{action.label}</Link>
                    <Link href={secondaryAction.href} prefetch={false} className={`${link} text-text-2`} style={{ touchAction: "manipulation" }}>{secondaryAction.label}</Link>
                </div>
            </div>
        </div>
    );
}

/**
 * 頁の枠と頭。題は「保存」で、札「写真」「行きたい場所」がその下（`SavedTabs`・2026-12-31 owner）。
 *
 * 頭の右（スマホは下）に、集めた後にすること「旅行プランを作る」（白い塗り・主）。「地図で見る」は一覧の上の行に置く。
 * どちらもログインしてからの画面なので、ログイン後で1か所以上あるときだけ（`guest` のときは出さない）
 */
function Shell({ locale, count, children, guest = false }: {
    locale: "ja" | "en"; count?: number | null; children: React.ReactNode;
    /** 未ログインで端末の控えを出しているとき */
    guest?: boolean;
}) {
    const en = locale === "en";
    const known = typeof count === "number";
    const next = known && count > 0 && !guest;
    const focus = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg";
    return (
        <main className={`min-h-screen text-white bg-bg ${PAGE_BOX} pb-10`}>
            <BackToMyPage />
            <div className="pt-2 lg:pt-0 lg:flex lg:items-end lg:justify-between lg:gap-8">
                <ListPageHeader
                    className="min-w-0 flex-1"
                    eyebrow={en ? "Kept for later" : "取っておいたもの"}
                    title={en ? "Saved" : "保存"}
                    tabs={<SavedTabs current="places" locale={locale} />}
                    count={known && count > 0 ? (en ? `${count} ${count === 1 ? "place" : "places"}` : `${count}か所`) : null}
                    description={en ? "Spots and photo locations you want to visit, newest first." : <>
                        <span className="inline-block">行きたい場所に入れた観光スポットと撮影地が、</span>
                        <span className="inline-block">新しく入れた順に並びます。</span>
                    </>}
                />
                {next && (
                    <div className="mt-5 lg:mt-0 flex flex-col flex-none" data-testid="saved-spots-actions">
                        <Link href={ROUTES.TRIPS} prefetch={false}
                              className={`${BTN_FILL} ${focus} inline-flex items-center justify-center gap-2 bg-primary text-ink no-underline hover:brightness-110 transition`}
                              style={{ touchAction: "manipulation" }}>
                            <BriefcaseIcon className="w-5 h-5" strokeWidth={1.6} aria-hidden="true" />
                            {en ? "Make a trip plan" : "旅行プランを作る"}
                        </Link>
                    </div>
                )}
            </div>
            {children}
        </main>
    );
}
