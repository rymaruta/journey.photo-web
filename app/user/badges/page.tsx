"use client";

/**
 * **自分のメダルの棚**と**名前の横の設定**（板 Badges_medals・2026-12-26。前の形は 2026-10-11 owner の決定）。
 *
 * - 「名前の横に飾る」——今のメダル。ボタンで名前の横の設定（`NameSideSheet`）
 * - 3つの棚板に、持っているもの（「あと◯で銀」）とまだのもの（灰色）。押すと取った日やもらい方（`MedalSheet`）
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
import { BTN_FILL, INLINE_BTN, INLINE_BTN_STYLE, INLINE_LINE } from "../../components/buttonStyles";
import { BackLink } from "../../components/formParts";
import GuestNotice from "../../components/GuestNotice";
import MedalIcon from "../../components/MedalIcon";
import MedalShelf, { MedalShelfBones } from "../../components/MedalShelf";
import { CARD } from "../../components/rowStyles";
import SectionHead from "../../components/SectionHead";
import { SPOT_FRAME } from "../../components/spotListShape";
import { EmptyState, ErrorState, LoadingState } from "../../components/StateViews";
import { useIsWide } from "../../../lib/hooks/useIsWide";
import { useToast } from "../../../lib/hooks/useToast";
import { ROUTES } from "../../../lib/routes";
import { userFetch } from "../../../lib/utils/api";
import { badgeImage, badgeLabel, sanitizeBadgeMap, type BadgeMap } from "../../../lib/data/badges";
import {
    hasEarlyMemberQualification, ownShelf, readBadgeProgress, readNameSide,
    type BadgeProgressMap, type NameSideProfile, type ShelfItem,
} from "../../../lib/data/badgeShelf";
import MedalSheet from "./MedalSheet";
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
    const wide = useIsWide();

    const [profile, setProfile] = useState<Load<NameSideProfile>>({ state: "loading" });
    const [shelf, setShelf] = useState<Load<{ badges?: BadgeMap; progress: BadgeProgressMap }>>({ state: "loading" });
    const [sheetOpen, setSheetOpen] = useState(false);
    const openerRef = useRef<HTMLButtonElement | null>(null);
    /** 棚で押したメダル */
    const [picked, setPicked] = useState<ShelfItem | null>(null);
    const [takingOff, setTakingOff] = useState(false);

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

    const title = en ? "Badges" : "バッジ";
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

    /** 飾っているメダルを、選ぶシートを開かずに外す（送るのは `displayBadge` だけ） */
    const takeOff = async () => {
        if (takingOff || !mine) return;
        setTakingOff(true);
        try {
            const res = await userFetch("/user/profile", { method: "PUT", body: JSON.stringify({ displayBadge: null }) });
            if (!res.ok) throw new Error(String(res.status));
            const saved = readNameSide(await res.json().catch(() => null));
            setProfile({ state: "ready", value: saved ? { ...saved, badges: saved.badges ?? mine.badges } : { ...mine, displayBadge: null } });
            // 「外す」は消えるので、隣の「選ぶ」へ
            openerRef.current?.focus();
        } catch {
            showToast(en ? "Couldn't take it off. Please try again later." : "外せませんでした。\n時間をおいてもう一度お試しください。", "error");
        } finally {
            setTakingOff(false);
        }
    };
    const chosenName = mine?.displayBadge && current ? badgeLabel(mine.displayBadge, current.tier, locale) : null;
    /** 飾っているメダルの絵。無ければ点線の丸 */
    const art = (size: string) => (currentSrc
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={currentSrc} alt="" width={96} height={96} className={`shrink-0 ${size}`} />
        : <span aria-hidden="true" className={`shrink-0 rounded-full border border-dashed border-white/30 ${size}`} />);
    const oneOnly = en ? "You can show one" : "飾れるのは1つです";
    // スマホは横1行（iOS の `BadgeShelfView` の札）。印の設定は「変える」のシートの中
    const card = !wide && mine ? (
        <section aria-labelledby="badges-name-side" className={`${CARD} p-[14px]`} data-testid="name-side-card">
            <div className="flex items-center gap-3">
                {art("w-[52px] h-[52px]")}
                <div className="min-w-0 flex-1" data-testid="name-side-current">
                    <h2 id="badges-name-side" className="m-0 text-xs font-normal text-text-3">{en ? "Next to your name" : "名前の横に飾る"}</h2>
                    <p className={`m-0 mt-0.5 text-[15px] leading-5 font-semibold [word-break:auto-phrase] ${chosenName ? "text-white" : "text-text-2"}`}>{chosenName ?? (en ? "Nothing chosen yet" : "まだ選んでいません")}</p>
                </div>
                <button {...open} style={{ ...INLINE_BTN_STYLE, ...open.style }} className={`${INLINE_BTN} ${INLINE_LINE} shrink-0`}>{current ? (en ? "Change" : "変える") : (en ? "Choose" : "選ぶ")}</button>
                {chosenName && (
                    <button type="button" onClick={() => void takeOff()} aria-disabled={takingOff || undefined} aria-label={en ? `Take off ${chosenName}` : `${chosenName}を外す`} style={{ touchAction: "manipulation" }}
                            className="shrink-0 min-h-[44px] min-w-[44px] -mx-1 rounded text-[13px] text-text-2 transition hover:text-white aria-disabled:opacity-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                        {en ? "Take off" : "外す"}
                    </button>
                )}
            </div>
            {note && <p className="m-0 mt-2.5 text-xs text-text-3">{note}</p>}
        </section>
    ) : (
        <section aria-labelledby="badges-name-side" className={`${CARD} p-4 lg:p-5`} data-testid="name-side-card">
            <h2 id="badges-name-side" className="m-0 eyebrow eyebrow-line text-accent">{en ? "Next to your name" : "名前の横に飾る"}</h2>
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
                    <div className="mt-5 flex flex-col items-center gap-4 text-center">
                        {art("w-24 h-24")}
                        <div className="min-w-0" data-testid="name-side-current">
                            <p className="m-0 text-base font-semibold text-white">
                                {chosenName ?? (en ? "No medal chosen" : "飾るメダルを選んでいません")}
                            </p>
                            <p className="m-0 mt-0.5 text-sm text-text-2">
                                {current ? (en ? "Shown next to your name" : "名前の横に出ています") : (en ? "Choose one to show next to your name" : "選ぶと、名前の横に出ます")}
                            </p>
                        </div>
                    </div>
                    <div className="mt-5 pt-4 border-t border-line">
                        <p className="m-0 mb-2 text-xs text-text-3">{en ? "On your profile" : "プロフィールでの見え方"}</p>
                        <NamePreview profile={mine} side={mine} locale={locale} className="text-2xl" />
                    </div>
                    <button {...open} className={`${BTN_FILL} mt-5 w-full bg-accent-fill text-ink transition hover:brightness-110 active:scale-[0.98] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg`}>
                        {current ? (en ? "Change medal" : "飾るメダルを変える") : (en ? "Choose a medal" : "飾るメダルを選ぶ")}
                    </button>
                    <p className="m-0 mt-3 text-xs text-text-3 text-center">{oneOnly}</p>
                    {note && <p className="m-0 mt-1 text-xs text-text-3 text-center">{note}</p>}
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
                {none ? (
                    <SectionHead id="badges-shelf" className="mb-6" eyebrow={en ? "Coming up" : "これから"} title={en ? "Medals you can earn" : "手に入るメダル"}
                        action={<span className="shrink-0 text-sm leading-7! text-text-2 tabular-nums" data-testid="badges-count">{ownedCount} / {items.length}</span>} />
                ) : <h2 id="badges-shelf" className="sr-only">{en ? "Your medals" : "手に入れたメダル"}</h2>}
                <MedalShelf items={items} locale={locale} own onPick={setPicked} />
            </section>
        );

    return (
        <main className={`${SPOT_FRAME} lg:pb-[72px]`}>
            <BackLink href={userId ? ROUTES.USER_PROFILE(userId) : ROUTES.HOME}>
                {userId ? (en ? "Back to My page" : "マイページに戻る") : (en ? "Back to Home" : "ホームに戻る")}
            </BackLink>
            <header className="pt-2 lg:pt-0">
                <h1 className="m-0 font-serif font-bold text-3xl lg:text-4xl text-white">{title}</h1>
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
                <div className="mt-5 lg:mt-10 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-12">
                    <div className="lg:col-start-2 lg:row-start-1 lg:sticky lg:top-24">{card}</div>
                    <div className="min-w-0 mt-8 lg:mt-0 lg:col-start-1 lg:row-start-1">{shelfBody}</div>
                </div>
            )}

            {picked && shelf.state === "ready" && (
                <MedalSheet item={picked} at={shelf.value.badges?.[picked.key]?.at} progress={shelf.value.progress[picked.key as keyof BadgeProgressMap]}
                            locale={locale} onClose={() => setPicked(null)} />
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
