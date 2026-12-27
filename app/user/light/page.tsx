"use client";

/**
 * 朝焼けと夕焼けの予報（Pro・デザインの板 LightAlert）。行きたい場所の今週の一覧。2026-12-21 に「行きたい場所の光と天気」から。
 * iOS の `LightForecastView`（2026-10-09）を Web に持ってきた（2026-10-11 owner）。
 *
 * 入口は設定の Pro の節（`app/user/settings/LightAlertSettings.tsx`）だけ。**Pro でない人には
 * 入口を出さない**が、URL を直に開かれることはあるので、403 は「Pro の方の機能です」と言うだけにする
 * ——**Web では何も売らない**ので、購入の案内へは繋がない。
 *
 * 板 Mypage_light のとおり:
 * - 場所ごとの札: 左に印の四角（太陽＝朝焼けと夕焼け、星＝夜景、時計＝予報なし）、名前といつ、見込みと天気。
 *   見込み「高」のいちばん早い1枚だけ真鍮の縁と「今週いちばんの見込み」
 * - 札を押すと、その場所の7日を札の中に開く（スマホは日ごとの行、PC は3列の表）
 * - 注記と **Apple Weather の出典**（Apple が表示を求めている）。PC は右の列
 * - 読み込み中・読めなかった（403 / 503 / ログイン切れ / その他）・0件を分ける
 */

import React, { useEffect, useState } from "react";
import { ArrowTopRightOnSquareIcon, ChevronDownIcon, ChevronUpIcon, ClockIcon, LockClosedIcon, SparklesIcon, SunIcon } from "@heroicons/react/24/outline";
import { useAuth } from "../../auth/context";
import { useLocale } from "../../i18n/context";
import { userFetch } from "../../../lib/utils/api";
import { useIsWide } from "../../../lib/hooks/useIsWide";
import { ROUTES, loginWithNext } from "../../../lib/routes";
import {
    parseLightForecast, parseWeatherLogo, attributionJsonUrl, failureOf, failureText, lightCards, weekLines, momentHeads, noteFor,
    type LightChance, type LightDayLine, type LightFailure, type LightForecast, type LightLocale, type WeatherLogo,
} from "../../../lib/utils/lightForecast";
import { EmptyState, ErrorState, LoadingState } from "../../components/StateViews";
import WantFlagIcon from "../../components/WantFlagIcon";
import BackRow from "../../components/BackRow";
import OwnPageHead from "../../components/OwnPageHead";
import SignInToSee from "../../components/SignInToSee";
import { PAGE_BOX } from "../../components/spotListShape";

type Phase =
    | { kind: "loading" }
    | { kind: "loaded"; forecast: LightForecast; at: Date }
    | { kind: "failed"; failure: LightFailure };

/** 一覧を読んで、画面の段階にする（状態は持たない。403 / 503 / 401 を分ける） */
async function fetchPhase(): Promise<Phase> {
    try {
        const res = await userFetch("/user/light-forecast");
        if (!res.ok) return { kind: "failed", failure: failureOf(res.status) };
        const forecast = parseLightForecast(await res.json().catch(() => null));
        return forecast ? { kind: "loaded", forecast, at: new Date() } : { kind: "failed", failure: "other" };
    } catch {
        return { kind: "failed", failure: "other" };
    }
}

/** Apple Weather のロゴ（`lib/utils/lightForecast.ts` の注記）。読めなければ null（文字の表記に倒す） */
async function fetchWeatherLogo(locale: LightLocale): Promise<WeatherLogo | null> {
    try {
        const res = await fetch(attributionJsonUrl(locale), { credentials: "omit" });
        if (!res.ok) return null;
        return parseWeatherLogo(await res.json().catch(() => null));
    } catch {
        return null;
    }
}

export default function LightForecastPage() {
    const { isAuthenticated, loading } = useAuth();
    const { locale: rawLocale } = useLocale();
    const locale: LightLocale = rawLocale === "en" ? "en" : "ja";
    const en = locale === "en";

    const [phase, setPhase] = useState<Phase>({ kind: "loading" });
    const [logo, setLogo] = useState<WeatherLogo | null>(null);

    // 商標のロゴは Apple の配る画像をそのまま使う（認証なし・30日控えてよい応答）
    useEffect(() => {
        let live = true;
        void fetchWeatherLogo(locale).then((l) => { if (live) setLogo(l); });
        return () => { live = false; };
    }, [locale]);

    useEffect(() => {
        if (!isAuthenticated) return;
        let live = true;
        void fetchPhase().then((p) => { if (live) setPhase(p); });
        return () => { live = false; };
    }, [isAuthenticated]);

    const retry = () => {
        setPhase({ kind: "loading" });
        void fetchPhase().then(setPhase);
    };

    // 送らずに、何の画面かとログインの道を出す（読んでいる途中で切れたときは、下の「ログインが切れました」）
    if (!loading && !isAuthenticated) return <SignInToSee page={{ ja: "この予報", en: "This forecast" }} locale={locale} />;

    const forecast = phase.kind === "loaded" ? phase.forecast : null;
    return (
        <main className="min-h-screen bg-bg text-white">
            <div className={`${PAGE_BOX} pb-16`}>
                <BackRow href={ROUTES.SETTINGS} label={en ? "Back to settings" : "設定に戻る"} />
                <OwnPageHead
                    title={en ? "Sunrise and sunset forecast" : "朝焼けと夕焼けの予報"}
                    lead={en
                        ? "One promising time this week for each place you want to go. Press a place to see all 7 days."
                        : "行きたい場所ごとに、今週いちばん良さそうな時間を1つ出します。押すと7日ぶんが開きます。"}
                />
                <div className="mt-6 lg:mt-8 lg:grid lg:grid-cols-[minmax(0,1fr)_352px] lg:items-start lg:gap-12">
                    <section aria-labelledby="light-week">
                        <h2 id="light-week" className="eyebrow eyebrow-line m-0 text-accent">
                            {en ? "This week's forecast for your wishlist places" : "行きたい場所の今週の予報"}
                        </h2>
                        {phase.kind === "loading" && <LoadingState kind="rows" locale={locale} className="mt-3" />}
                        {phase.kind === "failed" && <Failed failure={phase.failure} locale={locale} onRetry={retry} />}
                        {phase.kind === "loaded" && <Places forecast={phase.forecast} at={phase.at} locale={locale} />}
                    </section>
                    {forecast && (
                        <aside aria-label={en ? "About this forecast" : "この予報について"} className="mt-4 lg:mt-0">
                            <h2 className="eyebrow eyebrow-line m-0 hidden text-accent lg:flex">{en ? "About this forecast" : "この予報について"}</h2>
                            <div className="lg:mt-3 lg:rounded-2xl lg:bg-surface lg:p-5 lg:pb-1.5 lg:ring-1 lg:ring-inset lg:ring-line">
                                <p className="m-0 text-xs text-text-3">{noteFor(forecast, locale)}</p>
                                {/* **Apple Weather の出典は必ず出す**（Apple の求め・0件でも出す） */}
                                <a
                                    href={forecast.attribution.legalUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    data-testid="light-attribution"
                                    className="mt-1 inline-flex min-h-[44px] flex-wrap items-center gap-x-3 rounded-md text-xs font-semibold text-accent no-underline hover:text-accent-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                >
                                    {logo ? (
                                        // 商標（ Weather）。黒地なので dark。高さは配られる @1x の 14px
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                            src={logo.x1}
                                            srcSet={`${logo.x1} 1x, ${logo.x2} 2x, ${logo.x3} 3x`}
                                            alt={forecast.attribution.serviceName}
                                            data-testid="light-attribution-logo"
                                            className="inline-block"
                                            style={{ height: "14px", width: "auto" }}
                                        />
                                    ) : <span className="text-white">{forecast.attribution.serviceName}</span>}
                                    <span className="inline-flex items-center gap-1">
                                        {en ? "Other data sources" : "ほかのデータの出典"}
                                        <ArrowTopRightOnSquareIcon aria-hidden="true" className="h-4 w-4" />
                                    </span>
                                </a>
                            </div>
                        </aside>
                    )}
                </div>
            </div>
        </main>
    );
}

function Failed({ failure, locale, onRetry }: { failure: LightFailure; locale: LightLocale; onRetry: () => void }) {
    const en = locale === "en";
    const t = failureText(failure, locale);
    return (
        <div data-testid={`light-failed-${failure}`}>
            {failure === "unavailable" || failure === "other" ? (
                <ErrorState locale={locale} title={t.title} message={t.body}
                            safe={en ? "The places you saved are still there." : "行きたい場所はそのまま残っています。"} onRetry={onRetry} />
            ) : (
                // 403 とログイン切れは押し直しても直らないので、読み直しを出さない（購入の案内も出さない）
                <EmptyState icon={LockClosedIcon} title={t.title} message={t.body} lineAction={failure === "notPro" ? true : undefined}
                            action={failure === "signedOut"
                                ? { label: en ? "Log in" : "ログインする", href: loginWithNext(ROUTES.LIGHT_FORECAST) }
                                : { label: en ? "Back to settings" : "設定に戻る", href: ROUTES.SETTINGS }} />
            )}
        </div>
    );
}

const ICON_OF = { morning: SunIcon, evening: SunIcon, night: SparklesIcon } as const;

function Places({ forecast, at, locale }: { forecast: LightForecast; at: Date; locale: LightLocale }) {
    const en = locale === "en";
    const wide = useIsWide();
    const [open, setOpen] = useState<Set<string>>(() => new Set());
    const toggle = (key: string) => setOpen((cur) => {
        const next = new Set(cur);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
    });
    const cards = lightCards(forecast, at, locale);
    const byKey = new Map(forecast.places.map((p) => [p.key, p]));

    if (cards.length === 0) {
        return (
            <EmptyState
                icon={WantFlagIcon}
                title={en ? "No places to forecast yet" : "予報を出せる場所がまだありません"}
                message={en
                    ? "Save a photo spot with “Want to go” and this week's forecast appears here.\nPlaces saved by name can't be forecast."
                    : "観光スポットのページで「行きたい場所に入れる」を押すと、ここに今週の予報が並びます。\n地名だけで入れた場所は、予報を出せません。"}
                action={{ label: en ? "Find photo spots" : "観光スポットを探す", href: ROUTES.SPOTS }}
            />
        );
    }
    return (
        <ul className="m-0 mt-3 flex list-none flex-col gap-3 p-0">
            {cards.map((card) => {
                const place = byKey.get(card.key);
                const week = place ? weekLines(place, at, locale) : [];
                const isOpen = open.has(card.key) && week.length > 0;
                const Icon = card.chance && card.moment ? ICON_OF[card.moment] : ClockIcon;
                const Chevron = isOpen ? ChevronUpIcon : ChevronDownIcon;
                const high = card.chance === "high";
                return (
                    <li
                        key={card.key}
                        data-testid="light-card"
                        data-best={card.isBest ? "true" : undefined}
                        className={`overflow-hidden rounded-2xl bg-surface ring-inset ${card.isBest ? "ring-[1.5px] ring-accent" : "ring-1 ring-line"}`}
                    >
                        <button
                            type="button"
                            onClick={() => { if (week.length > 0) toggle(card.key); }}
                            aria-expanded={week.length > 0 ? isOpen : undefined}
                            className="flex min-h-[88px] w-full items-center gap-3 rounded-2xl px-4 py-3 text-left focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white lg:gap-4 lg:px-5 lg:py-4"
                            style={{ touchAction: "manipulation" }}
                        >
                            <span aria-hidden="true" className={`flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-lg bg-surface-2 lg:h-14 lg:w-14 ${high ? "text-accent" : "text-text-3"}`}>
                                <Icon className="h-6 w-6" />
                            </span>
                            <span className="min-w-0 flex-1 lg:flex lg:items-center lg:gap-4">
                                <span className="block min-w-0 lg:flex-1">
                                    {/* 縁の色だけで「いちばん」を伝えない */}
                                    {card.isBest && <span className="mb-0.5 block text-xs font-semibold text-accent">{en ? "Best this week" : "今週いちばんの見込み"}</span>}
                                    <span className="line-clamp-2 font-serif text-lg font-semibold text-white">{card.name}</span>
                                    <span className="block text-sm text-text-2 tabular-nums">{card.when}</span>
                                </span>
                                <span className="flex flex-wrap gap-x-2 text-sm lg:flex-shrink-0 lg:flex-col lg:items-end">
                                    {card.kind && <span className={`lg:text-base ${high ? "font-semibold text-white" : "text-text-2"}`}>{card.kind}</span>}
                                    <span className="text-text-3">{card.weather}</span>
                                </span>
                            </span>
                            {week.length > 0 && <Chevron aria-hidden="true" className="h-4 w-4 flex-shrink-0 text-text-3" />}
                        </button>
                        {isOpen && (wide ? <WeekTable week={week} locale={locale} /> : <WeekList week={week} />)}
                    </li>
                );
            })}
        </ul>
    );
}

const outlookTone = (chance: LightChance | null) => chance === "high" ? "font-semibold text-white" : chance === "mid" ? "text-text-2" : "text-text-3";

/** 7日（スマホ）。日ごとに、時刻、見込み、天気の行。幅 360 未満は天気を見込みの下へ（横に置くと見込みの字が途中で折れる） */
function WeekList({ week }: { week: LightDayLine[] }) {
    return (
        <div className="border-t border-line px-4 pb-1">
            {week.map((day) => (
                <div key={day.date} className="border-t border-line py-3 first:border-t-0">
                    <p className="m-0 mb-1 text-sm font-semibold">{day.title}</p>
                    {day.items.map((item) => (
                        <p key={item.moment} className="m-0 grid grid-cols-[minmax(110px,auto)_1fr_auto] items-baseline gap-x-2.5 text-xs max-[359px]:grid-cols-[minmax(110px,auto)_1fr] max-[359px]:mb-1">
                            <span className="text-text-3 tabular-nums">{item.event}</span>
                            <span className={`text-sm ${outlookTone(item.chance)}`}>{item.word} {item.outlook}</span>
                            <span className="text-text-3 max-[359px]:col-start-2">{item.weather}</span>
                        </p>
                    ))}
                </div>
            ))}
        </div>
    );
}

/** 7日（PC）。朝焼け、夕焼け、夜景の3列 */
function WeekTable({ week, locale }: { week: LightDayLine[]; locale: LightLocale }) {
    const heads = momentHeads(locale);
    return (
        <div className="border-t border-line px-5 pb-2">
            <table className="w-full table-fixed border-collapse text-left text-sm">
                <thead>
                    <tr className="text-xs text-text-3">
                        <td className="w-[116px]" />
                        {heads.map((h) => <th key={h.moment} scope="col" className="pb-2 pt-3 font-normal">{h.label}</th>)}
                    </tr>
                </thead>
                <tbody>
                    {week.map((day) => (
                        <tr key={day.date} className="border-t border-line">
                            <th scope="row" className="py-2.5 font-semibold">{day.title}</th>
                            {heads.map((h) => {
                                const item = day.items.find((x) => x.moment === h.moment);
                                return (
                                    <td key={h.moment} className="py-2.5 align-middle">
                                        {item && (
                                            <span className="flex items-baseline gap-2">
                                                <span className="w-10 flex-shrink-0 text-text-3 tabular-nums">{item.clock}</span>
                                                <span>
                                                    <span className={`block ${outlookTone(item.chance)}`}>{item.outlook}</span>
                                                    {item.weather && <span className="block text-xs text-text-3">{item.weather}</span>}
                                                </span>
                                            </span>
                                        )}
                                    </td>
                                );
                            })}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
