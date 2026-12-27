"use client";

import React from "react";
import Link from "next/link";
import { ArrowPathIcon, CalendarIcon, ChevronDownIcon, ChevronUpIcon, PlusIcon, TrashIcon, UsersIcon } from "@heroicons/react/24/outline";
import ConfirmSheet from "../components/ConfirmSheet";
import { MoreLink } from "../components/SectionHead";
import { RetryButton } from "../components/StateViews";
import { BTN_FILL, BTN_LINE, INLINE_BTN, INLINE_LINE } from "../components/buttonStyles";
import { useAuth } from "../auth/context";
import { usePhotos } from "../../lib/hooks/usePhotos";
import { useSavedSpots } from "../../lib/hooks/useSavedSpots";
import type { TripDay, TripPlan } from "../../lib/hooks/useTripPlans";
import { ROUTES } from "../../lib/routes";
import { collectEntries } from "../../lib/utils/collections";
import { parseSavedKey, dedupeSavedKeys } from "../../lib/utils/savedSpotKey";
import { tripDayText } from "../../lib/utils/tripDates";
import { planDayDate } from "../../lib/utils/tripLight";
import { itemHref, itemLabel, itemThumb, splitChoice, type SpotRefs } from "./tripItems";
import { Failure, PlacePicture, PlanMeta } from "./tripParts";

/** 並べている途中の日程。保存を押すまでサーバーへ送らない */
export type PlanDraft = { days: TripDay[]; start: string; end: string };

const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
/** 欄（高さ 48・角 12・字 16） */
const FIELD_LOOK = "rounded-field bg-surface-2 ring-1 ring-inset ring-line-strong";
/** 字のボタン（13・当たり 44） */
const QUIET = `inline-flex items-center gap-1 min-h-[44px] min-w-[44px] text-[13px] leading-[18px] text-text-2 hover:text-white transition-colors disabled:opacity-50 rounded ${FOCUS}`;
const LABEL = "block mb-1.5 text-[13px] leading-[18px] font-semibold text-text-2";
const TOUCH = { touchAction: "manipulation" } as const;

/**
 * 頭の行が、上の帯の下に張り付いているか。張り付いた間だけ角をまっすぐにして下に線を引く
 * （CSS だけでは、張り付いたかどうかを見分けられない）
 */
function useStuck(): [React.RefObject<HTMLDivElement | null>, boolean] {
    const mark = React.useRef<HTMLDivElement>(null);
    const [stuck, setStuck] = React.useState(false);
    React.useEffect(() => {
        const el = mark.current;
        if (!el || typeof IntersectionObserver === "undefined") return;
        const top = Math.ceil(document.querySelector("[data-site-header]")?.getBoundingClientRect().height ?? 0);
        const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top <= top),
            { rootMargin: `-${top}px 0px 0px 0px` });
        io.observe(el);
        return () => io.disconnect();
    }, []);
    return [mark, stuck];
}

/**
 * **開いているプラン**（板 Trips_plan の1・3〜6・11）。スマホは一覧の行の代わりの札、PC は右の札。
 * プランの名前と「保存する」の行は、開いたプランの終わりまで上に付いて来る
 */
export default function PlanEditor({ en, wide, plan, draft, dirty, spots, saving, busy, primary, saveError, removeError, onChange, onSave, onClose, onRemove }: {
    en: boolean;
    /** PC の右の札 */
    wide: boolean;
    /** 並べている途中の姿を重ねたプラン */
    plan: TripPlan;
    draft: PlanDraft;
    dirty: boolean;
    spots: SpotRefs;
    /** このプランを保存している */
    saving: boolean;
    /** 何かを書き込んでいる（どのプランでも） */
    busy: boolean;
    /** 塗りのボタンの色（小さい写真の出ている画面は白、出ていない画面は真鍮） */
    primary: string;
    saveError: string | null;
    removeError: string | null;
    onChange: (next: PlanDraft) => void;
    onSave: () => void;
    onClose: () => void;
    onRemove: () => Promise<boolean>;
}) {
    const { isAuthenticated, userId, loading: authLoading } = useAuth();
    const { photos, loaded: photosLoaded, failed: photosFailed, retry: retryPhotos } = usePhotos();
    const { slugs, pending: savedPending, failed: savedFailed, retry: retrySaved } = useSavedSpots(isAuthenticated, authLoading);
    const { days, start, end } = draft;
    const setDays = (next: TripDay[]) => onChange({ ...draft, days: next });

    const locations = React.useMemo(() => new Map(collectEntries(photos, "location").map((e) => [e.slug, e])), [photos]);
    /** 「行きたい場所」から選べる候補（公式スポットと撮影地の両方） */
    const choices = React.useMemo(() => {
        const out: { value: string; label: string }[] = [];
        for (const key of dedupeSavedKeys(slugs)) {
            const parsed = parseSavedKey(key);
            if (parsed.kind === "spot") {
                // **台帳は `slug` で引けない。** プランに入るのは `spotId` なので、
                // 候補もそちらで持つ（`page.tsx` が `spotId` で引ける形を渡す）
                const hit = Object.entries(spots).find(([, sp]) => sp.slug === parsed.slug);
                if (hit) out.push({ value: `spot:${hit[0]}`, label: hit[1].name });
                continue;
            }
            const entry = locations.get(parsed.slug);
            if (entry) out.push({ value: `location:${parsed.slug}`, label: entry.label });
        }
        return out;
    }, [slugs, spots, locations]);
    /**
     * 候補の様子。**「まだ」「聞けなかった」「0件」を混ぜない。**
     * 保存した撮影地の名前は写真の一覧から引くので、保存はあるのに1つも引けない間は、そちらの様子で言う
     */
    const unnamed = choices.length === 0 && slugs.length > 0;
    const choicesFailed = savedFailed || (unnamed && !photosLoaded && photosFailed);
    const choicesPending = !choicesFailed && (savedPending || (unnamed && !photosLoaded));
    const usable = !choicesPending && !choicesFailed && choices.length > 0;
    const choicePrompt = choicesPending
        ? (en ? "Loading your saved places…" : "行きたい場所を読み込み中…")
        : choicesFailed
            ? (en ? "Couldn't load your saved places" : "行きたい場所を読み込めませんでした")
            : usable
                ? (en ? "Add a saved place" : "行きたい場所から追加する")
                : unnamed
                    ? (en ? "None of your saved places can be added" : "いま並べられる場所がありません")
                    : (en ? "No saved places yet" : "まだ行きたい場所がありません");

    /** 動かしたあと、同じ場所のボタンへフォーカスを連れて行く（置き去りにすると、続けて押したとき別の場所が動く） */
    const rootRef = React.useRef<HTMLDivElement>(null);
    const focusNext = React.useRef<string[] | null>(null);
    React.useEffect(() => {
        const keys = focusNext.current;
        focusNext.current = null;
        for (const key of keys ?? []) {
            const btn = rootRef.current?.querySelector<HTMLButtonElement>(`[data-move="${key}"]`);
            if (btn && !btn.disabled) { btn.focus(); return; }
        }
    }, [days]);
    const moveItem = (di: number, ii: number, step: -1 | 1) => {
        const to = ii + step;
        // 端まで動いたら、押していた側は押せなくなるので反対側へ
        focusNext.current = step < 0 ? [`${di}-${to}-up`, `${di}-${to}-down`] : [`${di}-${to}-down`, `${di}-${to}-up`];
        setDays(days.map((d, i) => {
            if (i !== di || to < 0 || to >= d.items.length) return d;
            const items = [...d.items];
            [items[ii], items[to]] = [items[to], items[ii]];
            return { ...d, items };
        }));
    };
    const addItem = (dayIndex: number, value: string) => {
        const [kind, id] = splitChoice(value);
        if (!kind) return;
        setDays(days.map((d, i) => (i !== dayIndex ? d : {
            ...d,
            items: [...d.items, kind === "spot" ? { kind, spotId: id } : { kind, slug: id }],
        })));
    };

    const [confirming, setConfirming] = React.useState(false);
    const removeRef = React.useRef<HTMLButtonElement>(null);
    // 共有したプランの仲間（作った人でない）は「削除」ではなく「抜ける」（サーバーも仲間の DELETE は抜けるだけ）
    const leaving = !!plan.shared && plan.shared.ownerId !== userId;
    const onConfirm = async () => {
        const ok = await onRemove();
        if (!ok) setConfirming(false);   // 消せたら、この部品ごと無くなる
    };

    const [mark, stuck] = useStuck();
    // 変えていない間は押せない薄い線（無駄な往復と、別のタブで直した分の打ち消しを避ける）
    const save = (
        <button type="button" onClick={dirty && !busy ? onSave : undefined} aria-disabled={busy || !dirty || undefined}
                className={`flex-none inline-flex items-center justify-center gap-2 transition aria-disabled:opacity-50 aria-disabled:cursor-default ${FOCUS} ${
                    wide ? "min-w-[144px]" : saving ? "px-[16px]!" : ""} ${
                    dirty ? `${wide ? BTN_FILL : BTN_LINE.replace(/ring-\S+ ?|text-white/g, "")} ${primary}` : `${BTN_LINE}${wide ? " min-h-[50px]! text-[16px]!" : ""}`}`}
                style={TOUCH}>
            {saving && <ArrowPathIcon aria-hidden="true" className="motion-safe:animate-spin" style={{ width: 16, height: 16 }} />}
            {en ? "Save" : "保存する"}
        </button>
    );
    const failure = saveError !== null && (
        <Failure icon className="pb-3">
            {saveError || (en ? "Couldn't save your trip.\nThe days you arranged are still on this screen." : "保存できませんでした。\n並べた日程は、この画面に残してあります。")}
        </Failure>
    );
    const stickyBox = `sticky top-[var(--header-h)] z-20 bg-surface border-b ${stuck ? "border-line-strong" : "border-transparent"}`;

    return (
        <div ref={rootRef} className={`rounded-2xl bg-surface ring-1 ring-line ${wide ? "p-8" : "px-3 pt-1 pb-3"}`} aria-busy={saving || undefined}>
            {wide && <p aria-hidden="true" className="m-0 eyebrow eyebrow-line text-accent">{en ? "Open trip" : "開いているプラン"}</p>}
            <div ref={mark} aria-hidden="true" className="h-px -mb-px" />
            {wide ? (
                <div className={`${stickyBox} -mx-8 px-8 ${stuck ? "py-3" : "pt-2"}`}>
                    <div className="flex items-center justify-between gap-6">
                        <div className="min-w-0">
                            <h2 className="m-0 font-serif font-bold text-white text-[22px] leading-[28px] wrap-anywhere">{plan.title}</h2>
                            <PlanMeta plan={plan} en={en} className="mt-1 gap-x-3 text-[13px] leading-[18px] text-text-2" />
                        </div>
                        {save}
                    </div>
                    {failure && <div className="pt-3 -mb-3">{failure}</div>}
                </div>
            ) : (
                <div className={`${stickyBox} -mx-3 px-3 ${stuck ? "" : "rounded-t-2xl"}`}>
                    <div className="flex items-center gap-2 min-h-[60px]">
                        <button type="button" onClick={onClose} disabled={saving} aria-expanded="true"
                                className={`flex-1 min-w-0 min-h-[44px] text-left font-serif font-bold text-white text-[20px] leading-[26px] wrap-anywhere rounded ${FOCUS}`} style={TOUCH}>
                            {plan.title}
                        </button>
                        {save}
                        <button type="button" onClick={onClose} disabled={saving} aria-label={en ? `Close ${plan.title}` : `「${plan.title}」を閉じる`}
                                className={`flex-none -mr-3 inline-flex items-center justify-center w-[44px] h-[44px] rounded-full text-white hover:bg-white/10 ${FOCUS}`} style={TOUCH}>
                            <ChevronUpIcon aria-hidden="true" style={{ width: 20, height: 20 }} />
                        </button>
                    </div>
                    {failure}
                </div>
            )}
            {!wide && <PlanMeta plan={plan} en={en} className="gap-x-2 text-xs text-text-3" />}

            {/* **保存している間は、日程を触らせない**（送った後の直しは、返ってきた一覧に置き換わって消える） */}
            <fieldset disabled={saving} className={`m-0 p-0 border-0 min-w-0 transition-opacity${saving ? " opacity-50" : ""}`}>
                <legend className="sr-only">{en ? "Itinerary" : "日程"}</legend>
                {plan.shared && (
                    <div className={`flex items-start gap-3 ${wide ? "mt-5 py-4 border-y border-line" : "mt-4 mb-5"}`} data-testid="trip-shared-note">
                        <UsersIcon aria-hidden="true" className="flex-none mt-px text-accent" style={{ width: 20, height: 20 }} />
                        <p className="m-0 flex-1 min-w-0 text-[13px] leading-[18px] text-text-2 [word-break:auto-phrase]">
                            <span className="font-semibold text-white">{en ? `Shared with ${plan.shared.memberCount}. ` : `${plan.shared.memberCount}人で共有しています。`}</span>
                            {en
                                ? "Saving also changes your companions' trip. Use the iPhone app to invite companions or chat with them."
                                : "保存すると、仲間の旅行プランも変わります。仲間を招待する、仲間と話すのは、iPhone のアプリでできます。"}
                        </p>
                    </div>
                )}
                <div className={`flex max-[374px]:flex-col gap-3 ${wide ? "mt-6" : plan.shared ? "" : "mt-4"}`}>
                    <DateField en={en} wide={wide} id={`start-${plan.planId}`} label={en ? "From" : "出発"} value={start} onChange={(v) => onChange({ ...draft, start: v })} />
                    <DateField en={en} wide={wide} id={`end-${plan.planId}`} label={en ? "To" : "帰着"} value={end} onChange={(v) => onChange({ ...draft, end: v })} />
                </div>

                {days.length === 0 ? (
                    <p className="m-0 mt-5 text-[13px] leading-[18px] text-text-2 [word-break:auto-phrase]">
                        {en ? "No days yet. Add a day to arrange the places you want to visit." : "まだ日程がありません。日を追加すると、行きたい場所を並べられます。"}
                    </p>
                ) : (
                    <ol className="m-0 mt-6 p-0 list-none flex flex-col gap-6">
                        {days.map((day, di) => {
                            const date = tripDayText(planDayDate(di, day, start, end), en);
                            const name = en ? `Day ${di + 1}` : `${di + 1}日目`;
                            return (
                                <li key={di}>
                                    <div className="flex items-center justify-between gap-3 border-b border-line">
                                        <h3 className="m-0 min-w-0 font-semibold text-white text-[17px] leading-[24px]">
                                            {name}
                                            {date && <span className="ml-2 inline-block font-normal text-[13px] leading-[18px] text-text-2 tabular-nums">{date}</span>}
                                        </h3>
                                        <button type="button" onClick={() => setDays(days.filter((_, i) => i !== di))}
                                                aria-label={en ? `Delete day ${di + 1}` : `${name}を削除する`} className={`flex-none ${QUIET}`} style={TOUCH}>
                                            {en ? "Delete this day" : "この日を削除する"}
                                        </button>
                                    </div>
                                    {day.items.length === 0 ? (
                                        <p className="m-0 my-3 text-[13px] leading-[18px] text-text-2 [word-break:auto-phrase]">
                                            {en ? "No places yet. Add one from your saved places." : "まだ場所がありません。行きたい場所から追加します。"}
                                        </p>
                                    ) : (
                                        <ul className="m-0 mb-1 p-0 list-none">
                                            {day.items.map((item, ii) => (
                                                <ItemRow
                                                    key={ii}
                                                    en={en}
                                                    label={itemLabel(item, spots)}
                                                    note={item.kind === "location" ? (en ? "Photo location" : "撮影地") : null}
                                                    href={itemHref(item, spots, locations)}
                                                    src={itemThumb(item, spots)}
                                                    moveKey={`${di}-${ii}`}
                                                    onUp={ii > 0 ? () => moveItem(di, ii, -1) : null}
                                                    onDown={ii < day.items.length - 1 ? () => moveItem(di, ii, 1) : null}
                                                    onRemove={() => setDays(days.map((d, i) => (i !== di ? d : { ...d, items: d.items.filter((_, k) => k !== ii) })))}
                                                />
                                            ))}
                                        </ul>
                                    )}
                                    {/* **自由入力にしない。** 保存済みの行きたい場所から選ぶ
                                        ——綴りの違う地名を増やすと `/location/*` と噛み合わなくなる */}
                                    <div className="relative">
                                        <select
                                            aria-label={en ? `Add a saved place to day ${di + 1}` : `${name}に行きたい場所から追加する`}
                                            value=""
                                            onChange={(e) => { addItem(di, e.target.value); e.currentTarget.value = ""; }}
                                            disabled={!usable}
                                            className={`appearance-none w-full h-[48px] text-ellipsis text-[16px] leading-[22px] text-text-2 disabled:text-text-3 disabled:opacity-100 ${FIELD_LOOK} ${FOCUS} ${usable ? "pl-[42px] pr-[42px]" : "px-[14px]"}`}
                                        >
                                            <option value="">{choicePrompt}</option>
                                            {choices.map((c) => (
                                                <option key={c.value} value={c.value}>{c.label}</option>
                                            ))}
                                        </select>
                                        {usable && <>
                                            <PlusIcon aria-hidden="true" className="pointer-events-none absolute left-[14px] top-[14px] text-text-2" style={{ width: 20, height: 20 }} />
                                            <ChevronDownIcon aria-hidden="true" className="pointer-events-none absolute right-[14px] top-[14px] text-text-2" style={{ width: 20, height: 20 }} />
                                        </>}
                                    </div>
                                    {/* 次の一手は日ごとに並べず、最後の日の欄の下に1つだけ */}
                                    {di === days.length - 1 && !usable && !choicesPending && (
                                        <NextStep en={en} failed={choicesFailed} unnamed={unnamed}
                                                  onRetry={() => { if (savedFailed) retrySaved(); if (photosFailed) retryPhotos(); }} />
                                    )}
                                </li>
                            );
                        })}
                    </ol>
                )}

                <div className={days.length === 0 ? "mt-4" : "mt-6"}>
                    <div className="lg:flex lg:items-center lg:justify-between lg:gap-3">
                        <button type="button" onClick={() => setDays([...days, { items: [] }])}
                                className={`w-full lg:w-auto inline-flex items-center justify-center gap-2 transition ${FOCUS} ${
                                    days.length === 0 && !dirty ? `${BTN_FILL} ${primary}` : `${BTN_LINE} min-h-[50px]! px-[24px]! text-[16px]! hover:bg-white/5`}`}
                                style={TOUCH}>
                            <PlusIcon aria-hidden="true" style={{ width: 20, height: 20 }} />
                            {en ? "Add a day" : "日を追加する"}
                        </button>
                        <div className="flex justify-center mt-2 lg:mt-0">
                            <button ref={removeRef} type="button" onClick={() => setConfirming(true)} disabled={busy} className={QUIET} style={TOUCH}>
                                {!leaving && <TrashIcon aria-hidden="true" style={{ width: 16, height: 16 }} />}
                                {leaving ? (en ? "Leave this trip" : "このプランから抜ける") : (en ? "Delete this trip" : "このプランを削除する")}
                            </button>
                        </div>
                    </div>
                    {removeError !== null && (
                        <Failure icon className="mt-1 justify-center lg:justify-end">
                            {removeError || (leaving
                                ? (en ? "Couldn't leave the trip. Please try again." : "抜けられませんでした。もう一度お試しください。")
                                : (en ? "Couldn't delete the trip. Please try again." : "削除できませんでした。もう一度お試しください。"))}
                        </Failure>
                    )}
                </div>
            </fieldset>

            {/* **消す前に一度聞く。** 日程ごと消えるうえ、戻す手が無い */}
            <ConfirmSheet
                open={confirming}
                title={leaving
                    ? (en ? "Leave this trip?" : "この旅行プランから抜けますか")
                    : plan.shared
                        ? (en ? "Delete this trip for everyone?" : "仲間全員からこの旅行プランを削除しますか")
                        : (en ? "Delete this trip?" : "この旅行プランを削除しますか")}
                message={leaving
                    ? (en ? `"${plan.title}" will disappear from your list. It stays as it is for your companions.` : `「${plan.title}」が、あなたの一覧から消えます。ほかの仲間のプランはそのまま残ります。`)
                    : (en ? `"${plan.title}" and the days you arranged will be deleted. This can't be undone.` : `「${plan.title}」を削除します。並べた日程も消え、元に戻せません。`)}
                confirmLabel={leaving ? (en ? "Leave" : "抜ける") : (en ? "Delete" : "削除する")}
                cancelLabel={en ? "Cancel" : "やめる"}
                onConfirm={() => void onConfirm()}
                onCancel={() => setConfirming(false)}
                busy={confirming && busy}
                openerRef={removeRef}
            />
        </div>
    );
}

/** 場所を選ぶ欄が使えないときの、理由と次の一手 */
function NextStep({ en, failed, unnamed, onRetry }: { en: boolean; failed: boolean; unnamed: boolean; onRetry: () => void }) {
    return (
        <div role={failed ? "alert" : undefined} className="mt-1 flex items-center justify-between gap-3">
            <p className="m-0 flex-1 min-w-0 text-[13px] leading-[18px] text-text-2 [word-break:auto-phrase]">
                {failed
                    ? (en ? "The days you arranged haven't changed." : "並べた日程はそのままです。")
                    : unnamed
                        ? (en ? "The places you saved aren't available right now." : "入れた場所は、今は開けません。")
                        : (en ? "Save places from their pages to add them here." : "観光スポットのページで行きたい場所に入れると、ここで選べます。")}
            </p>
            {failed
                ? <RetryButton onRetry={onRetry} locale={en ? "en" : "ja"} inline />
                : unnamed
                    ? <MoreLink href={ROUTES.SAVED_SPOTS} label={en ? "See your places" : "行きたい場所を見る"} />
                    : <MoreLink href={ROUTES.SPOTS} label={en ? "Find places" : "観光スポットを探す"} />}
        </div>
    );
}

/** 日程の1か所。写真と名前（頁があればリンク）、上へ、下へ、外す。どれも押せる所は 44 */
function ItemRow({ en, label, note, href, src, moveKey, onUp, onDown, onRemove }: {
    en: boolean;
    label: string;
    /** 名前の下の小さい字（撮影地） */
    note: string | null;
    href: string | null;
    src?: string;
    /** 動かしたあとにフォーカスを連れて行くための印（`moveItem`） */
    moveKey: string;
    /** 先頭と末尾は、動かせない側が `null`（押せない） */
    onUp: (() => void) | null;
    onDown: (() => void) | null;
    onRemove: () => void;
}) {
    const move = `flex-none inline-flex items-center justify-center w-[44px] h-[44px] rounded-full text-white enabled:hover:bg-white/10 disabled:opacity-30 transition ${FOCUS}`;
    const place = "flex-1 max-[359px]:basis-full min-w-0 flex items-center gap-3 min-h-[72px] py-2";
    const body = <>
        <PlacePicture src={src} />
        <span className="flex-1 min-w-0">
            <span className="block font-serif font-bold text-white text-[17px] leading-[24px] wrap-anywhere [word-break:auto-phrase]">{label}</span>
            {note && <span className="block mt-0.5 text-xs text-text-3">{note}</span>}
        </span>
    </>;
    return (
        // 幅 360 に満たない画面では、名前が1字ずつ折れるので、操作を次の段の右へ送る
        <li className="flex max-[359px]:flex-wrap max-[359px]:justify-end max-[359px]:pb-2 items-center gap-1 border-b border-line last:border-b-0">
            {href
                ? <Link href={href} prefetch={false} aria-label={label} className={`${place} no-underline rounded hover:bg-white/5 ${FOCUS}`} style={TOUCH}>{body}</Link>
                : <span className={place}>{body}</span>}
            <span className="flex flex-none">
                <button type="button" onClick={onUp ?? undefined} disabled={!onUp} data-move={`${moveKey}-up`}
                        aria-label={en ? `Move ${label} up` : `「${label}」を上へ`} className={move} style={TOUCH}>
                    <ChevronUpIcon aria-hidden="true" style={{ width: 20, height: 20 }} />
                </button>
                <button type="button" onClick={onDown ?? undefined} disabled={!onDown} data-move={`${moveKey}-down`}
                        aria-label={en ? `Move ${label} down` : `「${label}」を下へ`} className={move} style={TOUCH}>
                    <ChevronDownIcon aria-hidden="true" style={{ width: 20, height: 20 }} />
                </button>
            </span>
            <button type="button" onClick={onRemove} aria-label={en ? `Remove ${label}` : `「${label}」を外す`}
                    className={`flex-none ${INLINE_BTN} ${INLINE_LINE}`}
                    style={{ ...TOUCH, minHeight: "36px", minWidth: "56px", fontSize: "13px", lineHeight: "18px", paddingLeft: "12px", paddingRight: "12px" }}>
                {en ? "Remove" : "外す"}
            </button>
        </li>
    );
}

/**
 * 出発と帰着。**サイトの日付の形（曜日つき）で見せる**ため、ブラウザの日付の欄は透明にして上に重ねる。
 * 押せば選ぶ画面が開く。キーで打つ人には、打っている数字が見えるようにブラウザの欄をそのまま見せる
 */
function DateField({ en, wide, id, label, value, onChange }: { en: boolean; wide: boolean; id: string; label: string; value: string; onChange: (v: string) => void }) {
    const [typing, setTyping] = React.useState(false);
    // スマホの欄は幅が 160 ほどで年まで入らない。年は、すぐ上の期間の行が言う。
    // 2桁の月日（12月26日（土））でも曜日が切れないよう、スマホは字と印を小さくし、幅 375 に満たなければ縦に積む
    const text = tripDayText(value, en, wide ? undefined : Number(value.slice(0, 4)));
    return (
        <div className="flex-1 min-w-0">
            <label htmlFor={id} className={LABEL}>{label}</label>
            <div className={`relative h-[48px] focus-within:ring-2 focus-within:ring-accent ${FIELD_LOOK}`}>
                {!typing && (
                    <span aria-hidden="true" className={`absolute inset-0 px-[10px] lg:px-[14px] flex items-center lg:gap-2 text-[15px] lg:text-[16px] leading-[22px] tabular-nums ${text ? "text-white" : "text-text-3"}`}>
                        <span className="flex-1 min-w-0 whitespace-nowrap overflow-hidden text-ellipsis">{text || (en ? "Pick a date" : "日付を選ぶ")}</span>
                        <CalendarIcon className="flex-none w-[18px] h-[18px] lg:w-[20px] lg:h-[20px]" />
                    </span>
                )}
                <input
                    id={id}
                    type="date"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    onClick={(e) => { if (!typing) try { e.currentTarget.showPicker?.(); } catch { /* 開けないブラウザは、欄を押した今までの動きのまま */ } }}
                    onKeyDown={(e) => { if (e.key !== "Tab" && e.key !== "Shift") setTyping(true); }}
                    onBlur={() => setTyping(false)}
                    className={`absolute inset-0 w-full h-full px-[14px] bg-transparent text-white rounded-field outline-none scheme-dark ${typing ? "" : "opacity-0"}`}
                    style={{ ...TOUCH, fontSize: "16px" }}
                />
            </div>
        </div>
    );
}
