"use client";

/**
 * **自分のメダルの棚**と**名前の横の設定**（板 Badges_medals・2026-12-26。前の形は 2026-10-11 owner の決定）。
 *
 * - 「名前の横に飾る」——今のメダル。ボタンで名前の横の設定（`NameSideSheet`）
 * - 「手に入れたメダル」——3つの棚板に、持っているもの（「あと◯で銀」）とまだのもの（灰色）
 *
 * 読むのは2本。`GET /user/profile`（名前の横の初期値。**生の値**から読む——`readNameSide` の注記）と
 * `GET /user/badges`（棚。開くたびにサーバーが数え直す）。**片方が落ちても、もう片方は出す**。
 *
 * 入口: 自分のページの「メダル」、設定の「メダルと名前の横」、
 * 自分の名前の横のメダルから開く一覧の下。
 *
 * 門は `/user/settings` と同じ（ログインだけ見る。グループ＝投稿権限は見ない）。
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import { useAuth } from "../../auth/context";
import { useLocale } from "../../i18n/context";
import { BTN_FILL } from "../../components/buttonStyles";
import { BackLink } from "../../components/formParts";
import GuestNotice from "../../components/GuestNotice";
import MedalIcon from "../../components/MedalIcon";
import MedalShelf, { MedalShelfBones } from "../../components/MedalShelf";
import { CARD } from "../../components/rowStyles";
import SectionHead from "../../components/SectionHead";
import { SPOT_FRAME } from "../../components/spotListShape";
import { EmptyState, ErrorState, LoadingState } from "../../components/StateViews";
import { useToast } from "../../../lib/hooks/useToast";
import { ROUTES } from "../../../lib/routes";
import { userFetch } from "../../../lib/utils/api";
import { badgeImage, badgeLabel, sanitizeBadgeMap, type BadgeMap } from "../../../lib/data/badges";
import {
    hasEarlyMemberQualification, ownShelf, readBadgeProgress, readNameSide,
    type BadgeProgressMap, type NameSideProfile,
} from "../../../lib/data/badgeShelf";
import NamePreview from "./NamePreview";
import NameSideSheet from "./NameSideSheet";

type Load<T> = { state: "loading" } | { state: "failed" } | { state: "ready"; value: T };

/**
 * 飾るメダルのほかに、設定で変えられる印（持っている人にだけ1行で言う）。無ければ null。
 * `none` はメダルが 0個のときの行（ボタンの名前が無いので「は」で言う）
 */
function marksNote(p: NameSideProfile, en: boolean, none = false): string | null {
    const names = [
        ...(p.verified ? [en ? "official" : "公式"] : []),
        ...(p.pro ? ["Pro"] : []),
        ...(hasEarlyMemberQualification(p.badges) ? [en ? "early member" : "初期メンバー"] : []),
    ];
    if (names.length === 0) return null;
    if (en) return `You can also change your ${names.join(" and ")} ${names.length > 1 ? "marks" : "mark"} here`;
    if (names.length > 1) return `${names.join("と").replace("Pro", " Pro ").trim()}の印もここで変えられます`;
    if (names[0] === "Pro") return "Pro マークの形もここで変えられます";
    return `${names[0]}の印${none ? "は" : "も"}ここで付け外しできます`;
}

export default function BadgesPage() {
    const { isAuthenticated, loading, userId } = useAuth();
    const { locale: rawLocale } = useLocale();
    const locale = rawLocale === "en" ? "en" : "ja";
    const en = locale === "en";
    const { showToast } = useToast();

    const [profile, setProfile] = useState<Load<NameSideProfile>>({ state: "loading" });
    const [shelf, setShelf] = useState<Load<{ badges?: BadgeMap; progress: BadgeProgressMap }>>({ state: "loading" });
    const [sheetOpen, setSheetOpen] = useState(false);
    const openerRef = useRef<HTMLButtonElement | null>(null);

    // 「読み込み中」に戻すのは押し直したときだけ（初回は初期値が読み込み中）。
    // 効果の中で同期に setState しない（react-hooks/set-state-in-effect）
    const loadProfile = useCallback(async (signal?: AbortSignal) => {
        try {
            const res = await userFetch("/user/profile", signal ? { signal } : undefined);
            const v = res.ok ? readNameSide(await res.json()) : null;
            if (signal?.aborted) return;
            setProfile(v ? { state: "ready", value: v } : { state: "failed" });
        } catch {
            if (!signal?.aborted) setProfile({ state: "failed" });
        }
    }, []);
    const loadShelf = useCallback(async (signal?: AbortSignal) => {
        try {
            const res = await userFetch("/user/badges", signal ? { signal } : undefined);
            const raw = res.ok ? await res.json() as { badges?: unknown; progress?: unknown } | null : null;
            if (signal?.aborted) return;
            if (!raw || typeof raw !== "object") { setShelf({ state: "failed" }); return; }
            setShelf({ state: "ready", value: { badges: sanitizeBadgeMap(raw.badges), progress: readBadgeProgress(raw.progress) } });
        } catch {
            if (!signal?.aborted) setShelf({ state: "failed" });
        }
    }, []);

    useEffect(() => {
        if (loading || !isAuthenticated) return;
        const ac = new AbortController();
        void (async () => { await Promise.all([loadProfile(ac.signal), loadShelf(ac.signal)]); })();
        return () => ac.abort();
    }, [loading, isAuthenticated, loadProfile, loadShelf]);

    const title = en ? "Medals" : "メダル";
    if (!loading && !isAuthenticated) {
        return (
            <main className={SPOT_FRAME}>
                <GuestNotice title={title} locale={locale} message={en ? "Medals you earn by posting photos line up here." : "写真を投稿して手に入れたメダルが、ここに並びます。"} />
            </main>
        );
    }

    // 名前の横で選べるのは、棚の答え（開いたときに数え直した分）があればそちら。
    // プロフィールの行は数え直しの保存より先に読まれることがある
    const mine: NameSideProfile | null = profile.state === "ready"
        ? (shelf.state === "ready" && shelf.value.badges ? { ...profile.value, badges: shelf.value.badges } : profile.value)
        : null;
    const current = mine?.displayBadge ? mine.badges?.[mine.displayBadge] : undefined;
    const currentSrc = mine?.displayBadge && current ? badgeImage(mine.displayBadge, current.tier, false) : null;

    const items = shelf.state === "ready" ? ownShelf(shelf.value.badges, shelf.value.progress, locale) : [];
    const ownedCount = items.filter((i) => i.owned).length;
    // 分母は「棚に並べた数」＝持っているもの＋まだの数えるメダル（`ownShelf`）。
    // 数えるメダルの数は決まっているが、初期ユーザー・Pro のメダルは持っている人にだけ並ぶので、
    // 分母もその分だけ増える（持っていないものを分母に入れると、Web では取れないものを数えることになる）
    const none = shelf.state === "ready" && ownedCount === 0;
    const open = { ref: openerRef, type: "button" as const, onClick: () => setSheetOpen(true), "aria-haspopup": "dialog" as const, "aria-expanded": sheetOpen, "data-testid": "name-side-open", style: { touchAction: "manipulation" as const } };
    const note = mine && marksNote(mine, en);

    const oneOnly = en ? "You can show one" : "飾れるのは1つです";
    const card = (
        <section aria-labelledby="badges-name-side" className={`${CARD} p-4 lg:p-5`} data-testid="name-side-card">
            <div className="flex items-center gap-3">
                <h2 id="badges-name-side" className="m-0 flex-1 eyebrow eyebrow-line text-accent">{en ? "Next to your name" : "名前の横に飾る"}</h2>
                {mine && <span className="lg:hidden text-xs text-text-3">{oneOnly}</span>}
            </div>
            {profile.state === "loading" ? (
                <LoadingState className="mt-4" locale={locale} bones={(
                    <div className="flex items-center gap-4">
                        <div className="h-16 w-16 rounded-full bg-surface-4" />
                        <div className="flex-1"><div className="h-3.5 w-1/2 rounded bg-surface-4" /><div className="mt-2 h-3 w-[70%] rounded bg-surface-4" /></div>
                    </div>
                )} />
            ) : !mine ? (
                <div role="alert" className="mt-2">
                    <ErrorState compact locale={locale}
                                title={en ? "Couldn't load the medal you're showing" : "いま飾っているメダルを読み込めませんでした"}
                                onRetry={() => { setProfile({ state: "loading" }); void loadProfile(); }} />
                </div>
            ) : (
                <>
                    <div className="mt-4 lg:mt-5 flex lg:flex-col items-center gap-4 lg:text-center">
                        {currentSrc ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={currentSrc} alt="" width={96} height={96} className="shrink-0 w-16 h-16 lg:w-24 lg:h-24" />
                        ) : (
                            <span aria-hidden="true" className="shrink-0 w-16 h-16 lg:w-24 lg:h-24 rounded-full border border-dashed border-white/30" />
                        )}
                        <div className="min-w-0" data-testid="name-side-current">
                            <p className="m-0 text-base font-semibold text-white">
                                {mine.displayBadge && current ? badgeLabel(mine.displayBadge, current.tier, locale) : (en ? "No medal chosen" : "飾るメダルを選んでいません")}
                            </p>
                            <p className="m-0 mt-0.5 text-sm text-text-2">
                                {current ? (en ? "Shown next to your name" : "名前の横に出ています") : (en ? "Choose one to show next to your name" : "選ぶと、名前の横に出ます")}
                            </p>
                        </div>
                    </div>
                    <div className="hidden lg:block mt-5 pt-4 border-t border-line">
                        <p className="m-0 mb-2 text-xs text-text-3">{en ? "On your profile" : "プロフィールでの見え方"}</p>
                        <NamePreview profile={mine} side={mine} locale={locale} className="text-2xl" />
                    </div>
                    <button {...open} className={`${BTN_FILL} mt-4 lg:mt-5 w-full bg-accent-fill text-ink transition hover:brightness-110 active:scale-[0.98] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg`}>
                        {current ? (en ? "Change medal" : "飾るメダルを変える") : (en ? "Choose a medal" : "飾るメダルを選ぶ")}
                    </button>
                    <p className="hidden lg:block m-0 mt-3 text-xs text-text-3 text-center">{oneOnly}</p>
                    {note && <p className="m-0 mt-3 lg:mt-1 text-xs text-text-3 text-center">{note}</p>}
                </>
            )}
        </section>
    );
    // メダルが 0個の人には、塗りのボタンを「写真を投稿する」だけにする。付け外しできる印を持つ人にだけ、1行の入口を残す
    const noneNote = mine && marksNote(mine, en, true);
    const noneRow = mine && noneNote && (
        <button {...open} className={`${CARD} mt-6 w-full flex items-center gap-3 p-4 text-left transition hover:bg-surface-3 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}>
            <span aria-hidden="true" className="shrink-0 w-11 h-11 rounded-full border border-dashed border-white/30" />
            <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold text-white">{en ? "No medal to show yet" : "飾るメダルはまだありません"}</span>
                <span className="block text-xs text-text-3">{noneNote}</span>
            </span>
            <ChevronRightIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-text-3" />
        </button>
    );

    const shelfBody = shelf.state === "loading" ? <LoadingState locale={locale} bones={<MedalShelfBones />} />
        : shelf.state === "failed" ? (
            <div role="alert">
                <ErrorState locale={locale} headingLevel={2}
                            title={en ? "Couldn't load your medals" : "メダルを\n読み込めませんでした"}
                            safe={en ? "The medals you earned haven't been removed." : "手に入れたメダルが消えたわけではありません。"}
                            onRetry={() => { setShelf({ state: "loading" }); void loadShelf(); }} />
            </div>
        ) : (
            <section aria-labelledby="badges-shelf">
                <SectionHead id="badges-shelf" className="mb-6"
                    eyebrow={none ? (en ? "Coming up" : "これから") : (en ? "From your posts" : "投稿の記録")}
                    title={none ? (en ? "Medals you can earn" : "手に入るメダル") : (en ? "Medals earned" : "手に入れたメダル")}
                    action={(
                        <span className="shrink-0 text-sm leading-7! text-text-2 tabular-nums" data-testid="badges-count">
                            <span className={none ? "" : "font-semibold text-white"}>{ownedCount}</span> / {items.length}
                        </span>
                    )} />
                <MedalShelf items={items} locale={locale} own />
            </section>
        );

    return (
        <main className={`${SPOT_FRAME} lg:pb-[72px]`}>
            <BackLink href={userId ? ROUTES.USER_PROFILE(userId) : ROUTES.HOME}>
                {userId ? (en ? "Back to My page" : "マイページに戻る") : (en ? "Back to Home" : "ホームに戻る")}
            </BackLink>
            <header className="pt-2 lg:pt-0">
                <h1 className="m-0 font-serif font-bold text-3xl lg:text-4xl text-white">{title}</h1>
                {/* 0個のときは、下の空の文が同じ事を言う */}
                {!none && (
                    <p className="m-0 mt-2 max-w-[720px] text-sm lg:text-base text-text-2 [word-break:auto-phrase]">
                        {(en
                            ? ["Post photos to earn medals for how many you take and where you go.", "Most medals have four tiers: bronze, silver, gold and rainbow."]
                            : ["写真を投稿すると、撮った数や行った場所に合わせてメダルが手に入ります。", "多くのメダルには、銅、銀、金、虹の4つの段があります。"]
                        ).map((t) => <span key={t} className="lg:block">{t}{en ? " " : ""}</span>)}
                    </p>
                )}
            </header>
            {none ? (
                <>
                    <EmptyState icon={MedalIcon} headingLevel={2} className="pt-8! pb-2!"
                        title={en ? "No medals yet" : "まだメダルがありません"}
                        message={en ? "Post one photo to earn your first medal.\nPost more, and go more places, to earn the others." : "写真を1枚投稿すると、最初のメダルが手に入ります。\n撮った数や行った場所が増えると、\nほかのメダルも手に入ります。"}
                        action={{ label: en ? "Post a photo" : "写真を投稿する", href: ROUTES.UPLOAD }} />
                    {profile.state === "failed" ? <div className="mt-6">{card}</div> : noneRow && <div className="lg:max-w-[420px] lg:mx-auto">{noneRow}</div>}
                    <div className="mt-8 lg:mt-12">{shelfBody}</div>
                </>
            ) : (
                <div className="mt-6 lg:mt-10 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-12">
                    <div className="lg:col-start-2 lg:row-start-1 lg:sticky lg:top-24">{card}</div>
                    <div className="min-w-0 mt-10 lg:mt-0 lg:col-start-1 lg:row-start-1">{shelfBody}</div>
                </div>
            )}

            {sheetOpen && mine && (
                <NameSideSheet
                    profile={mine}
                    locale={locale}
                    restoreRef={openerRef}
                    onClose={() => setSheetOpen(false)}
                    onSaved={(next) => setProfile({ state: "ready", value: next })}
                    showToast={(m, k) => showToast(m, k)}
                />
            )}
        </main>
    );
}
