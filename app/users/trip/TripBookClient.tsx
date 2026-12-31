"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpOnSquareIcon, BookOpenIcon, ChevronRightIcon, MapPinIcon } from "@heroicons/react/24/outline";
import { useLocale } from "../../i18n/context";
import { useAuth } from "../../auth/context";
import { useToast } from "../../../lib/hooks/useToast";
import { isGoneResponse, publicFetch, userFetch, userPublicFetch } from "../../../lib/utils/api";
import { usablePhotoRows } from "../../../lib/utils/apiRows";
import { publicImageUrl } from "../../../lib/utils/seo";
import { photoOwnTitle } from "../../../lib/utils/photoTitle";
import { getLocalizedParagraphs } from "../../../lib/data/photos";
import { loginWithNext, ROUTES } from "../../../lib/routes";
import { shareUrl } from "../../../lib/utils/share";
import { EmptyState, ErrorState, LoadingState } from "../../components/StateViews";
import OfflineBand from "../../components/OfflineBand";
import BackRow from "../../components/BackRow";
import SectionHead from "../../components/SectionHead";
import UserAvatar from "../../components/UserAvatar";
import { CARD } from "../../components/rowStyles";
import { PAGE_BOX } from "../../components/spotListShape";
import { toastFailed } from "../../../lib/utils/failedToast";
import { BTN_FILL, BTN_LINE } from "../../components/buttonStyles";
import { shortPlace } from "../../../lib/utils/editorialLayout";
import PHOTOS_JSON from "../../data/photos.json";
import {
    coverOf, dateRange, daysLabel, daysOf, distanceText, findTrip, monthDay, placeCount, profileTripPhotos,
    photoCountLabel, routeStops, sampledStops, shareText, shelfTrips, tripDays, tripDistanceKm, tripTitle, tripBookPath, type RouteStop, type Trip, type TripPhoto,
} from "../../../lib/utils/tripBook";
import { bookWord, extraPlace, neighbors, pageMeta, pageSlots, pageTime } from "./tripPages";
import SpacedParts from "@/app/components/SpacedParts";

/**
 * **旅の一冊**（iOS の `Features/Trips/TripBookView.swift`・板 TripBook・2026-10-21 に Web へ）。
 *
 * 表紙 → 題と数 → たどった場所 → 日ごとのページの順に、下へ流れる1本の読み物。
 * 写真を「並べる」のではなく「読ませる」——ここが一覧との違い。
 * **写真の上には何も載せない**（2026-12-27・板 People_trip）。表紙は写真そのままの比で、題はその下。
 * PC は左に写真、右の列（360）に旅のまとめを留める。
 *
 * - **その人の公開写真だけ**から、プロフィールの棚と同じ規則でまとめる（`profileTripPhotos`・
 *   `shelfTrips`）。一冊は URL の `p`（写真の id）を含む一冊。写真が増えても同じ一冊に着く
 * - **開けるのは本人と、本人が送ったリンクの人だけ**（2027-01-01 owner）。送るときにサーバーが印を作り
 *   （`POST /user/trip-link`）、開く人の印はサーバーが確かめる。通るまで写真を読まない・描かない。
 *   印が違う、写真が消えた・非公開・日常になった、ブロックの間柄は、どれも同じ「この一冊は見られません」
 * - **前の一冊、次の一冊は本人にだけ**。印は送った一冊のぶんだけなので、人には開けないし、あることも教えない
 * - 色: 眉ラベルと足取りの線は黒地の上なので真鍮。数字は白の等幅数字
 * - 「この一冊を送る」は写真のある画面の主ボタン＝白。共有シート（無ければ URL をコピー）。
 *   **本人の一冊だけに出す**（2026-10-21 判断: iOS にそろえる。iOS は 2026-10-16 に、人の一冊では
 *   出さないと決めた——人の旅を本人の知らない所へ配る口を、見ている人に持たせない）
 */

const display = (s: string) => shortPlace(s) || s;

function staticPhotos(userId: string): TripPhoto[] {
    return (PHOTOS_JSON as TripPhoto[]).filter((p) => p.userId === userId);
}

/**
 * 1回の読み込みの答え。`key` は、どの人のどのリンクの答えか（人が替わったら前の答えを出さない）、
 * `attempt` は何回目の読み込みか。`stale` は、公開の口を読めず静的な一覧でまとめた
 */
type Loaded = { key: string; attempt: number; status: "open" | "closed" | "failed"; photos: TripPhoto[]; stale: boolean };

/** 送られたリンクの印をサーバーに確かめる。ログイン中は、ブロックの間柄も見る口で */
async function checkSeal(query: string, signedIn: boolean, signal: AbortSignal): Promise<Loaded["status"]> {
    const res = signedIn
        ? await userFetch(`/user/trip-link?${query}`, { signal, cache: "no-store" })
        : await userPublicFetch(`/trip-link?${query}`, { signal, cache: "no-store" });
    if (res.ok) return "open";
    // 口がまだ無い 404（API Gateway）は「見られません」と言い切らない
    return await isGoneResponse(res) ? "closed" : "failed";
}

export default function TripBookClient({ userId, photoId, seal = "" }: { userId: string; photoId: string; seal?: string }) {
    const { locale } = useLocale();
    const isJa = locale !== "en";
    const { showToast } = useToast();
    const { isAuthenticated, userId: viewerId, loading } = useAuth();
    const [attempt, setAttempt] = useState(0);
    const [loaded, setLoaded] = useState<Loaded | null>(null);

    const isMine = isAuthenticated && !!viewerId && viewerId === userId;
    // 本人の一冊か、本人が送った印のあるリンクだけ読みに行く
    const canAsk = !loading && !!userId && !!photoId && (isMine || !!seal);
    const key = [isAuthenticated, viewerId, userId, photoId, seal].join("|");

    useEffect(() => {
        if (!canAsk) return;
        const controller = new AbortController();
        const done = (status: Loaded["status"], photos: TripPhoto[] = [], stale = false) => {
            if (controller.signal.aborted) return;
            setLoaded((prev) => (
                // もう開けている一冊は、読み直しに失敗しても消さない（上の帯が出たまま残る）
                status === "failed" && prev?.key === key && prev.status === "open"
                    ? { ...prev, attempt, stale: true }
                    : { key, attempt, status, photos, stale }
            ));
        };
        void (async () => {
            try {
                if (!isMine) {
                    const query = new URLSearchParams({ id: userId, p: photoId, t: seal }).toString();
                    const status = await checkSeal(query, isAuthenticated, controller.signal);
                    if (status !== "open") { done(status); return; }
                }
                // 公開の口から最新を読む（ビルド後の写真も一冊に入る）。読めなければ静的のまま
                const res = await publicFetch(`/photos?userId=${encodeURIComponent(userId)}`, { signal: controller.signal, cache: "no-store" }).catch(() => null);
                const rows = res?.ok ? usablePhotoRows<TripPhoto>(await res.json().catch(() => null), "GET /photos?userId=") : null;
                const photos = rows ?? staticPhotos(userId);
                const found = !!findTrip(shelfTrips(profileTripPhotos(photos, false)), photoId);
                done(found ? "open" : rows ? "closed" : "failed", photos, !rows);
            } catch {
                done("failed");
            }
        })();
        return () => controller.abort();
    }, [canAsk, key, attempt, isMine, isAuthenticated, userId, photoId, seal]);

    const now = canAsk && loaded?.key === key ? loaded : null;
    const busy = !!now && now.attempt !== attempt;
    const shelf = useMemo(() => (now?.status === "open" ? shelfTrips(profileTripPhotos(now.photos, false)) : []), [now]);
    const trip = useMemo(() => findTrip(shelf, photoId), [shelf, photoId]);
    const profileHref = userId ? ROUTES.USER_PROFILE(userId) : ROUTES.HOME;

    const lang = isJa ? "ja" as const : "en" as const;
    const backLabel = isJa ? "プロフィールに戻る" : "Back to profile";
    const retry = () => setAttempt((n) => n + 1);

    if (!trip) {
        const waiting = loading || (canAsk && (!now || busy));
        return (
            <main className={`min-h-screen text-white bg-bg pb-16 ${PAGE_BOX}`}>
                <h1 className="sr-only">{isJa ? "旅の一冊" : "Trip book"}</h1>
                <BackRow href={profileHref} label={backLabel} />
                {waiting ? (
                    <LoadingState kind="book" locale={lang} testId="trip-book-loading" />
                ) : now?.status === "failed" ? (
                    <div role="alert">
                        <ErrorState
                            headingLevel={2}
                            title={isJa ? "旅を読み込めませんでした" : "Couldn't load this trip"}
                            safe={isJa ? "前に開いたページは、そのまま見られます。" : "Pages you've opened before are still there."}
                            onRetry={retry}
                            locale={lang}
                            testId="trip-book-failed"
                        />
                    </div>
                ) : isMine ? (
                    <EmptyState
                        icon={BookOpenIcon}
                        headingLevel={2}
                        title={isJa ? "この旅は見つかりませんでした" : "This trip wasn't found"}
                        message={isJa ? "写真が非公開になったか、\n削除された可能性があります。" : "Its photos may have been made private or deleted."}
                        action={{ label: isJa ? "プロフィールを見る" : "View profile", href: profileHref }}
                        testId="trip-book-missing"
                    />
                ) : (
                    <Closed isJa={isJa} signedIn={isAuthenticated} ownHref={`/users/trip?${new URLSearchParams({ id: userId, p: photoId })}`} />
                )}
            </main>
        );
    }

    const owner = now?.photos.find((x) => x.displayName || x.uploaderDisplayName);
    return (
        <Book trip={trip} near={isMine ? neighbors(trip, shelf) : { previous: null, next: null }} isJa={isJa} userId={userId}
              ownerName={owner?.displayName || owner?.uploaderDisplayName || ""} profileHref={profileHref} showToast={showToast} canShare={isMine}
              top={<>
                  <BackRow href={profileHref} label={backLabel} />
                  {now?.stale && <OfflineBand className="mb-3 lg:mb-6" what={isJa ? "最新の写真を" : "the latest photos"} locale={lang} busy={busy} onRetry={retry} testId="trip-book-band" />}
              </>} />
    );
}

/** 人が開けないとき。理由を分けずに出す（印が違う、写真が無い、ブロックのどれかを教えない） */
function Closed({ isJa, signedIn, ownHref }: { isJa: boolean; signedIn: boolean; ownHref: string }) {
    const ask = isJa ? "送った人に、送り直してもらってください。" : "Ask the person who sent it to send it again.";
    const login = isJa ? "自分の一冊は、ログインすると見られます。" : "Log in to see your own trip book.";
    return (
        <EmptyState
            icon={BookOpenIcon}
            headingLevel={2}
            title={isJa ? "この一冊は見られません" : "You can't open this trip book"}
            message={signedIn ? ask : `${ask}\n${login}`}
            action={signedIn ? { label: isJa ? "ホームに戻る" : "Back to home", href: ROUTES.HOME }
                : { label: isJa ? "ログインする" : "Log in", href: loginWithNext(ownHref) }}
            testId="trip-book-missing"
        />
    );
}

/** スマホは写真を画面の端から端まで敷く。PC は角 14 */
const BLEED = "-mx-4 sm:-mx-6 lg:mx-0 lg:rounded-xl overflow-hidden bg-surface-2";

function Book({ trip, near, isJa, userId, ownerName, profileHref, showToast, canShare, top }: {
    trip: Trip; near: ReturnType<typeof neighbors>; isJa: boolean; userId: string; ownerName: string; profileHref: string;
    showToast: ReturnType<typeof useToast>["showToast"];
    /** 「この一冊を送る」を出すか（本人の一冊だけ） */
    canShare: boolean;
    /** いちばん上の「プロフィールに戻る」と、最新を読めなかったときの帯 */
    top: React.ReactNode;
}) {
    const cover = coverOf(trip);
    const title = tripTitle(trip, isJa, display);
    const distance = tripDistanceKm(trip.photos);
    const stops = sampledStops(routeStops(trip), 6);
    const word = bookWord(trip, isJa ? "ja" : "en");
    const days = daysOf(trip);

    const [sending, setSending] = useState(false);
    // 一度もらった印は使い回す（2回目からは待たせない）
    const link = useRef<{ photoId: string; url: string } | null>(null);
    const share = async () => {
        if (sending) return;
        setSending(true);
        const lang = isJa ? "ja" : "en";
        try {
            const first = trip.photos[0].id;
            if (link.current?.photoId !== first) {
                const res = await userFetch("/user/trip-link", {
                    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ photoId: first }),
                });
                const seal = res.ok ? (await res.json() as { seal?: unknown }).seal : null;
                if (typeof seal !== "string" || !seal) throw new Error("no seal");
                link.current = { photoId: first, url: new URL(tripBookPath(userId, trip, seal), window.location.origin).href };
            }
            const text = `${shareText(trip, isJa, display)}${ownerName ? (isJa ? `\n撮影: ${ownerName}` : `\nPhotos by ${ownerName}`) : ""}`;
            const r = await shareUrl(link.current.url, title, text, "trip");
            if (r === "copied") showToast(isJa ? "リンクをコピーしました" : "Link copied", "success");
            else if (r === "failed") toastFailed(showToast, { ja: "共有できませんでした", en: "Couldn't share" }, lang);
        } catch {
            // 印の無いリンクは人が開けないので、送らずに止める
            toastFailed(showToast, { ja: "リンクを作れませんでした", en: "Couldn't make the link" }, lang);
        } finally {
            setSending(false);
        }
    };
    const shareButton = (testId: string) => (
        <button type="button" onClick={() => void share()} aria-disabled={sending || undefined} data-testid={testId}
                className={`${BTN_FILL} w-full inline-flex items-center justify-center gap-2 bg-primary text-ink hover:brightness-95 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
                style={{ touchAction: "manipulation" }}>
            <ArrowUpOnSquareIcon aria-hidden="true" style={{ width: "20px", height: "20px" }} />
            {isJa ? "この一冊を送る" : "Send this trip book"}
        </button>
    );

    return (
        <main className={`min-h-screen text-white bg-bg ${PAGE_BOX}`} data-testid="trip-book">
            {top}
            {/* PC は左の列に表紙と日ごとのページ、右の列にまとめ。まとめが表紙より長いときの余りは2段目が持つ（`1fr`） */}
            <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_1fr] lg:gap-x-10">
                {cover && (
                    <div className={`lg:col-start-1 lg:row-start-1 lg:self-start ${BLEED}`} data-testid="trip-book-cover">
                        <PhotoImage photo={cover} alt={photoAlt(cover, isJa)} priority />
                    </div>
                )}
                <div className="pt-5 lg:pt-0 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:self-start lg:sticky lg:top-[calc(var(--header-h)+24px)]" data-testid="trip-book-summary">
                    {/* 英語の「TRIP BOOK」は大文字のまま1字ずつ読まれないよう、読み上げの字を別に置く */}
                    <p className="m-0 eyebrow text-accent" data-testid="trip-book-eyebrow">
                        <span aria-hidden="true">{isJa ? "旅の一冊" : "TRIP BOOK"}</span>
                        <span className="sr-only">{isJa ? "旅の一冊" : "Trip book"}</span>
                    </p>
                    <h1 className="m-0 mt-2 font-serif text-[32px] leading-[38px] font-bold text-white break-words [word-break:auto-phrase]">{title}</h1>
                    <p className="m-0 mt-2 text-sm text-text-2 tabular-nums">
                        <SpacedParts parts={[dateRange(trip.start, trip.end), daysLabel(tripDays(trip), isJa)]} />
                    </p>
                    {word && <p className="m-0 mt-3 whitespace-pre-line text-base text-white wrap-anywhere" style={{ lineHeight: "26px" }} data-testid="trip-book-word">{word.text}</p>}
                    {ownerName && (
                        <Link href={profileHref} prefetch={false} data-testid="trip-book-owner"
                              className="mt-3 flex min-h-[44px] w-fit max-w-full items-center gap-3 rounded-md no-underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              style={{ touchAction: "manipulation" }}>
                            <UserAvatar userId={userId} name={ownerName} className="h-10 w-10 flex-shrink-0" iconClassName="h-6 w-6" />
                            <span className="flex min-w-0 flex-col">
                                <span className="text-xs text-text-3">{isJa ? "撮影" : "Photos by"}</span>
                                <span className="truncate text-base font-semibold text-white">{ownerName}</span>
                            </span>
                        </Link>
                    )}

                    {/* 数（枚・撮影地・移動（直線））。距離は写真の座標を直線でつないだ合計で、道のりではない。数えられなければ、代わりに日数 */}
                    <dl className="m-0 mt-4 grid grid-cols-3 gap-2 border-t border-line pt-4" data-testid="trip-book-stats">
                        <Stat value={String(trip.photos.length)} label={isJa ? "枚" : "Photos"} />
                        <Stat value={String(placeCount(trip.photos))} label={isJa ? "撮影地" : "Places"} />
                        {distance !== null ? <Stat value={distanceText(distance)} unit="km" label={isJa ? "移動（直線）" : "Distance (straight)"} />
                            : tripDays(trip) === 1 ? <Stat value="1" unit={isJa ? "日" : "day"} label={isJa ? "日帰り" : "Day trip"} />
                                : <Stat value={String(tripDays(trip))} unit={isJa ? "日間" : "days"} label={isJa ? "日数" : "Days"} />}
                    </dl>

                    {stops.length > 0 && <Route stops={stops} km={distance} isJa={isJa} />}
                    {canShare && <div className="mt-6 hidden lg:block">{shareButton("trip-book-share-wide")}</div>}
                </div>

                {/* 日ごとのページ。写真を1枚ずつ大きく（一覧の格子にすると「一冊」にならない） */}
                <div className="pb-10 lg:col-start-1 lg:row-start-2 lg:pb-16">
                    {days.map((d) => (
                        <section key={d.number} id={`day-${d.number}`} aria-labelledby={`trip-day-${d.number}`} className="mt-10 lg:mt-16 scroll-mt-[calc(var(--header-h)+16px)]" data-testid="trip-book-day">
                            <SectionHead
                                id={`trip-day-${d.number}`}
                                className=""
                                eyebrow={<SpacedParts parts={[isJa ? `${d.number}日目` : `DAY ${d.number}`, monthDay(d.day)]} />}
                                title={<>
                                    <span className="sr-only">{isJa ? `${d.number}日目 ${monthDay(d.day)} ` : `Day ${d.number}, ${monthDay(d.day)} `}</span>
                                    {d.place ? display(d.place) : <span aria-hidden="true">{monthDay(d.day)}</span>}
                                </>}
                                action={<span className="flex-none pb-1 text-xs text-text-3 tabular-nums">{photoCountLabel(d.photos.length, isJa)}</span>}
                            />
                            <div className="mt-5 flex flex-col gap-10">
                                {pageSlots(d.photos, d.place).map((slot) => (slot.length === 2 ? (
                                    // 題も文も無い縦長が2枚続く所だけ、横に並べる
                                    <div key={slot[0].id} className="-mx-2 lg:mx-0 grid grid-cols-2 gap-1.5" data-testid="trip-book-pair">
                                        {slot.map((p) => <PairPage key={p.id} photo={p} isJa={isJa} />)}
                                    </div>
                                ) : <Page key={slot[0].id} photo={slot[0]} dayPlace={d.place} told={word?.photoId === slot[0].id} isJa={isJa} />))}
                            </div>
                        </section>
                    ))}
                    <Colophon near={near} userId={userId} profileHref={profileHref} isJa={isJa} />
                </div>
            </div>

            {/* 「この一冊を送る」——下の案内の上に貼る（写真のある画面の主ボタン＝白）。**本人の一冊だけ**。写真に重ならないよう黒い地に置く。
                再生バー（`MiniPlayer`）が出ている間はそのぶん上がる（`--mini-player-h`・2026-10-21 判断）。PC は右の列の中 */}
            {canShare && (
                <div className="sticky z-30 -mx-4 bg-bg px-4 py-3 sm:-mx-6 sm:px-6 lg:hidden" data-testid="trip-book-share-bar"
                     style={{ bottom: "calc(var(--bottom-bar-h, 84px) + var(--mini-player-h, 0px))" }}>
                    {shareButton("trip-book-share")}
                </div>
            )}
        </main>
    );
}

function Stat({ value, unit, label }: { value: string; unit?: string; label: string }) {
    return (
        // 見た目は数が上・札が下。dl の決まり（dt が先）に合わせて、並びは逆順に描く
        <div className="flex flex-col-reverse justify-end gap-0.5 min-w-0">
            <dt className="truncate text-xs text-text-3">{label}</dt>
            <dd className="m-0 whitespace-nowrap">
                <span className="text-3xl font-semibold text-white tabular-nums">{value}</span>
                {unit && <span className="ml-1 text-xs text-text-3">{unit}</span>}
            </dd>
        </div>
    );
}

/**
 * たどった場所（iOS の `route`）。図は番号の丸を真鍮の細い線でつなぐだけ（終点は塗り）、名前はその下に1か所1行。
 * 行を押すとその日の段へ。**2か所以上のときだけ**（`routeStops`）、6か所まで（`sampledStops`）
 */
function Route({ stops, km, isJa }: { stops: RouteStop[]; km: number | null; isJa: boolean }) {
    const dayName = (day: number) => (isJa ? `${day}日目` : `Day ${day}`);
    const spoken = stops.map((s) => `${dayName(s.day)} ${display(s.place)}`).join(isJa ? "、" : ", ");
    const half = 50 / stops.length;
    return (
        <section aria-labelledby="trip-route-heading" className="mt-10 lg:mt-8">
            <h2 id="trip-route-heading" className="m-0 eyebrow eyebrow-line text-accent">{isJa ? "たどった場所" : "WHERE THEY WENT"}</h2>
            <div className="mt-3 rounded-xl bg-surface px-2 py-4 ring-1 ring-inset ring-line" data-testid="trip-book-route">
                {km !== null && (
                    <p className="m-0 mb-3 px-2 flex gap-2 text-xs text-text-3 tabular-nums">
                        <span>{isJa ? "移動（直線）" : "ROUTE"}</span><span>{distanceText(km)} km</span>
                    </p>
                )}
                {/* 1枚の図として読ませる（`role="img"` の子は読まれない。`ol` に付けると並びの意味と食い違う） */}
                <div role="img" aria-label={spoken} className="relative flex">
                    {/* 線は最初の丸の中心から最後の丸の中心まで */}
                    <span aria-hidden="true" className="absolute top-3 h-px bg-accent/55" style={{ left: `${half}%`, right: `${half}%` }} />
                    {stops.map((s, i) => (
                        <div key={i} aria-hidden="true" className="relative flex min-w-0 flex-1 justify-center">
                            <StopNumber n={i + 1} last={i === stops.length - 1} />
                        </div>
                    ))}
                </div>
            </div>
            <ol className="m-0 mt-1 list-none p-0" data-testid="trip-book-stops">
                {stops.map((s, i) => (
                    <li key={i} className="border-b border-line">
                        <Link href={`#day-${s.day}`} prefetch={false} style={{ touchAction: "manipulation" }}
                           className="flex min-h-[44px] items-center gap-3 rounded py-2 text-white no-underline hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">
                            <span aria-hidden="true"><StopNumber n={i + 1} last={i === stops.length - 1} /></span>
                            <span className="flex-none text-xs text-text-3 tabular-nums">{dayName(s.day)}</span>
                            <span className="min-w-0 flex-1 truncate text-sm">{display(s.place)}</span>
                            <ChevronRightIcon aria-hidden="true" className="h-4 w-4 flex-none text-text-3" />
                        </Link>
                    </li>
                ))}
            </ol>
        </section>
    );
}

function StopNumber({ n, last }: { n: number; last: boolean }) {
    return (
        <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${last ? "bg-accent-fill text-ink" : "bg-surface text-accent ring-1 ring-inset ring-accent"}`}>
            {n}
        </span>
    );
}

/** 一冊の終わり。前の一冊、次の一冊（撮った順の前後）と、棚（プロフィール）への道 */
function Colophon({ near, userId, profileHref, isJa }: { near: ReturnType<typeof neighbors>; userId: string; profileHref: string; isJa: boolean }) {
    const book = (trip: Trip | null, label: string) => {
        // 無い側は同じ幅の空き（並びを動かさない）
        if (!trip) return <span aria-hidden="true" />;
        const cover = coverOf(trip);
        return (
            <Link href={tripBookPath(userId, trip)} prefetch={false} style={{ touchAction: "manipulation" }}
                  className={`${CARD} flex min-h-[72px] min-w-0 items-center gap-2.5 p-2.5 no-underline hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent`}>
                <span aria-hidden="true" className="block h-[52px] w-[40px] flex-none overflow-hidden rounded-[3px] bg-surface-4">
                    {cover && <img src={publicImageUrl(cover.thumbSrc || cover.src)} alt="" loading="lazy" decoding="async" width={40} height={52} className="h-full w-full object-cover" />}
                </span>
                <span className="min-w-0">
                    <span className="block text-xs text-text-3">{label}</span>
                    <span className="mt-0.5 block truncate font-serif text-base font-bold text-white">{tripTitle(trip, isJa, display)}</span>
                </span>
            </Link>
        );
    };
    return (
        <div className="mt-12 border-t border-line pt-8 lg:mt-16" data-testid="trip-book-end">
            {(near.previous || near.next) && (
                <nav aria-label={isJa ? "前と次の一冊" : "Previous and next trip books"} className="mb-3 grid grid-cols-2 gap-2">
                    {book(near.previous, isJa ? "前の一冊" : "Previous")}
                    {book(near.next, isJa ? "次の一冊" : "Next")}
                </nav>
            )}
            <Link href={profileHref} prefetch={false} style={{ touchAction: "manipulation" }}
                  className={`${BTN_LINE} flex w-full items-center justify-center no-underline hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent`}>
                {isJa ? "棚に戻る" : "Back to shelf"}
            </Link>
        </div>
    );
}

const photoAlt = (photo: TripPhoto, isJa: boolean): string => {
    const place = (photo.location ?? "").trim();
    return photoOwnTitle(photo, isJa ? "ja" : "en") || (place ? display(place) : (isJa ? "旅の写真" : "Trip photo"));
};

/** 写真1枚を、写真そのままの比で大きく（読み終わる前に高さを取っておく） */
function PhotoImage({ photo, alt, priority = false, crop }: { photo: TripPhoto; alt: string; priority?: boolean; crop?: number }) {
    const ratio = crop ? crop : photo.width && photo.height ? photo.width / photo.height : photo.aspectRatio;
    return (
        <picture>
            {photo.srcAvif && <source type="image/avif" srcSet={publicImageUrl(photo.srcAvif)} />}
            <img src={publicImageUrl(photo.src)} alt={alt} decoding="async"
                 {...(priority ? { fetchPriority: "high" as const } : { loading: "lazy" as const })}
                 className="block h-auto w-full object-cover" style={ratio ? { aspectRatio: String(ratio) } : undefined} />
        </picture>
    );
}

const PAGE_LINK = "block overflow-hidden rounded-xl bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";

/**
 * ページ1枚（写真を大きく → 題 → 一言（1行。続きは写真の頁）→ 撮影時刻と設定 → 撮影地（段の頭と違うときだけ））。
 * スマホの写真は字の端より左右 8 ずつ広い。表紙の下に出したひとこと（`told`）は、ここではくり返さない
 */
function Page({ photo, dayPlace, told, isJa }: { photo: TripPhoto; dayPlace: string; told: boolean; isJa: boolean }) {
    const title = photoOwnTitle(photo, isJa ? "ja" : "en");
    const first = told ? "" : getLocalizedParagraphs(photo.description, isJa ? "ja" : "en")[0] ?? "";
    const meta = pageMeta(photo);
    const place = extraPlace(photo, dayPlace);
    return (
        <article>
            <Link href={ROUTES.PHOTO(photo.id)} prefetch={false} className={`-mx-2 lg:mx-0 ${PAGE_LINK}`}>
                <PhotoImage photo={photo} alt={photoAlt(photo, isJa)} />
            </Link>
            {title && <h3 className="m-0 mt-3 font-serif text-lg font-bold text-white [word-break:auto-phrase]">{title}</h3>}
            {first && <p className={`m-0 truncate text-base text-text-2 ${title ? "mt-1" : "mt-3"}`} style={{ lineHeight: "26px" }}>{first}</p>}
            {meta.length > 0 && <p className="m-0 mt-2 text-xs text-text-3 tabular-nums"><SpacedParts parts={meta} /></p>}
            {place && (
                <p className="m-0 mt-2 flex items-center gap-1.5 text-xs text-text-3">
                    <MapPinIcon aria-hidden="true" className="h-3.5 w-3.5 flex-shrink-0" />
                    {display(place)}
                </p>
            )}
        </article>
    );
}

/** 2枚並びの1枚（3:4）。下は撮影時刻だけ */
function PairPage({ photo, isJa }: { photo: TripPhoto; isJa: boolean }) {
    const time = pageTime(photo);
    return (
        <article className="min-w-0">
            <Link href={ROUTES.PHOTO(photo.id)} prefetch={false} className={PAGE_LINK}>
                <PhotoImage photo={photo} alt={photoAlt(photo, isJa)} crop={3 / 4} />
            </Link>
            {time && <p className="m-0 mt-2 px-2 lg:px-0 text-xs text-text-3 tabular-nums">{time}</p>}
        </article>
    );
}
