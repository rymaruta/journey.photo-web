"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import SignUpLoginLinks from "../components/SignUpLoginLinks";
import LeaveUnsavedSheet, { type LeaveKind } from "../components/LeaveUnsavedSheet";
import { useUnsavedWork } from "../../lib/utils/unsavedWork";
import { ChevronDownIcon, ChevronUpIcon, MapIcon, PlusIcon, TrashIcon } from "@heroicons/react/24/outline";
import { useAuth } from "../auth/context";
import { useLocale } from "../i18n/context";
import { usePhotos } from "../../lib/hooks/usePhotos";
import { useSavedSpots } from "../../lib/hooks/useSavedSpots";
import { useTripPlans, type TripDay, type TripPlan, type TripItem } from "../../lib/hooks/useTripPlans";
import { ROUTES } from "../../lib/routes";
import { collectEntries, collectionPath } from "../../lib/utils/collections";
import { parseSavedKey, dedupeSavedKeys } from "../../lib/utils/savedSpotKey";
import type { SpotRef } from "../../lib/data/spotLink";
import { formatStoredDateTime } from "../../lib/utils/photoDate";
import TripLightCard from "./TripLightCard";
import { HIT_44 } from "../components/chipStyles";

/**
 * 旅行プラン——**行きたい場所を「いつ・どの順で回るか」に並べる**画面。
 *
 * ## 何を作らないか（計画書 第13章）
 *
 * 移動時間・費用・経路最適化・AI 生成・予約は**作らない**。
 * 計算していない数字を出さない、が理由。ここが出すのは
 * **本人が置いた順番**だけ。
 *
 * ## 材料は「行きたい場所」から採る
 *
 * 項目を増やす口は**保存済みの行きたい場所から選ぶ**形にした。
 * 自由入力にすると、綴りの違う地名が増えて `/location/*` と噛み合わなく
 * なる（タグで同じことが起きて、固定の選択肢に直した経緯がある）。
 *
 * ## 「まだ」「聞けなかった」「0件」を混ぜない
 *
 * 混ぜると、通信に失敗しただけの人に「まだプランはありません」と
 * 言い切ることになる（`/saved-spots` と同じ判断）。
 *
 * ## 🔴 台帳はここから読まない
 *
 * `content/spots.json` を `"use client"` のここから読むと**全文がこの
 * ページのチャンクに載る**（`lib/data/spotLink.ts` の実測）。
 * **受け取るのは `name` と `slug` だけ**（`SpotRef`）——解くのは `page.tsx`。
 * 解いた `SpotLink` をそのまま渡すのも駄目で、props は HTML に乗る。
 */
export default function TripsClient({ spots }: { spots: Record<string, SpotRef> }) {
    const { locale } = useLocale();
    const en = locale === "en";
    const { isAuthenticated, loading: authLoading, userId } = useAuth();
    const { plans, pending, failed, retry, busy, create, update, remove, error } = useTripPlans(isAuthenticated, authLoading);
    const [openId, setOpenId] = React.useState<string | null>(null);
    const [newTitle, setNewTitle] = React.useState("");

    /**
     * **並べた日程を、保存しないまま黙って消さない**（2026-12-21）。閉じる、別のプランを開く、作る、
     * リンクで離れる前に一度聞く。`dirty` は開いている編集（`PlanEditor`）が知らせる（開くのはいつも1つ）
     */
    const router = useRouter();
    const [dirty, setDirty] = React.useState(false);
    // 下のタブの「投稿」はリンクではないので、下の「まとめて受ける」では拾えない。書きかけがあることを知らせる
    useUnsavedWork(dirty ? "edits" : null);
    const [asking, setAsking] = React.useState<{ kind: LeaveKind; go: () => void } | null>(null);
    // 開いているプランを保存している間。結果が出るまで、閉じる、離れるも待たせる
    const saving = openId !== null && busy === openId;
    const guard = (kind: LeaveKind, go: () => void) => {
        if (dirty) setAsking({ kind, go });
        else go();
    };
    // **離れるリンクは、場所の名前だけではない**（光の時刻の札、上のメニュー、下のタブ）。1つずつ包むと
    // 必ず漏れるので、この頁の外へ出るリンクを押したところでまとめて受ける
    React.useEffect(() => {
        if (!dirty) return;
        const onClick = (e: MouseEvent) => {
            if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
            if (!a || (a.target && a.target !== "_self")) return;   // 別のタブで開くなら、この画面は残る
            const to = new URL(a.href, window.location.href);
            if (to.origin !== window.location.origin) return;
            e.preventDefault();
            e.stopPropagation();
            if (saving) return;
            setAsking({ kind: "continue", go: () => router.push(to.pathname + to.search + to.hash) });
        };
        document.addEventListener("click", onClick, true);
        return () => document.removeEventListener("click", onClick, true);
    }, [dirty, saving, router]);

    if (!authLoading && !isAuthenticated) {
        return (
            <Shell en={en} count={null}>
                <Empty
                    text={en ? "Sign in to plan a trip." : "旅行プランを作るにはログインしてください。"}
                    // 新規登録も並べる（札 journey.photo-ios#630、2026-11-15 判断で新規登録が主。写真の無い頁なので真鍮の塗り）
                    action={<SignUpLoginLinks locale={locale} next={ROUTES.TRIPS} variant="fill" testIdPrefix="trips-signin" />}
                />
            </Shell>
        );
    }

    const onCreate = async () => {
        const title = newTitle.trim();
        if (!title) return;
        // 作れたら新しいプランを開く＝いま開いている日程は閉じる（押す前に聞いてある）
        const made = await create(title);
        if (made) { setNewTitle(""); setOpenId(made.planId); }
    };

    return (
        // **数を出すのは、聞けたときだけ**（失敗した回に「0件」と言い切らない）
        <Shell en={en} count={pending || failed ? null : plans.length}>
            {failed && (
                <p role="alert" className="mb-4 text-sm text-danger">
                    {en ? "Couldn't load your trips. " : "旅行プランを読み込めませんでした。"}
                    {/* 2026-12-21 判断: 文の中の下線のボタンは、見た目の行の高さを変えずに押せる所だけ 44（`HIT_44`） */}
                    <button onClick={retry} className={`underline text-white/80 hover:text-white ${HIT_44}`}>
                        {en ? "Try again" : "もう一度"}
                    </button>
                </p>
            )}
            {/* **サーバーの言い分をそのまま出す。** 上限（403）と混雑（503）を
                「保存に失敗しました」に潰すと、何をすれば直るか分からない */}
            {error && <p role="alert" className="mb-4 text-sm text-danger">{error}</p>}

            {/* 作る口は、取れていなくても出す——**新しく作るのに一覧は要らない** */}
            <div className="mb-4 flex gap-2">
                <label htmlFor="new-trip-title" className="sr-only">
                    {en ? "Trip title" : "旅行プランのタイトル"}
                </label>
                <input
                    id="new-trip-title"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    maxLength={100}
                    placeholder={en ? "e.g. Finland in winter" : "例: 冬のフィンランド"}
                    className="flex-1 min-w-0 rounded-full bg-surface-2 ring-1 ring-line-strong px-4 text-sm text-white placeholder:text-white/40"
                    style={{ minHeight: 44 }}
                />
                <button
                    type="button"
                    onClick={() => guard("continue", () => void onCreate())}
                    disabled={busy !== null || !newTitle.trim()}
                    className="shrink-0 rounded-full bg-accent-fill text-ink px-4 text-sm font-semibold ring-1 ring-accent hover:brightness-110 disabled:opacity-60 transition inline-flex items-center gap-1"
                    style={{ touchAction: "manipulation", minHeight: 44 }}
                >
                    <PlusIcon className="w-4 h-4" aria-hidden />
                    {en ? "New" : "作る"}
                </button>
            </div>

            {pending ? (
                <div className="rounded-2xl bg-surface ring-1 ring-line py-16 flex items-center justify-center" aria-busy>
                    <p className="text-white/60 text-sm">{en ? "Loading…" : "読み込み中…"}</p>
                </div>
            ) : failed ? (
                // 上の `role="alert"` が事情と再試行を出しているので、ここは黙る
                null
            ) : plans.length === 0 ? (
                <Empty
                    text={en ? "No trips yet." : "旅行プランはまだありません。"}
                    action={
                        <span className="text-white/60 text-xs">
                            {en
                                ? "Name a trip above, then add spots you saved."
                                : "上でタイトルを付けて作ると、行きたい場所を並べられます。"}
                        </span>
                    }
                />
            ) : (
                <>
                {/* 当日モード（前日から最終日まで・今日か明日の撮影スポットの光の時刻）。当たらなければ何も出さない */}
                <TripLightCard plans={plans} spots={spots} en={en} />
                <ul className="flex flex-col gap-3">
                    {plans.map((plan) => (
                        <PlanCard
                            key={plan.planId}
                            en={en}
                            me={userId}
                            plan={plan}
                            spots={spots}
                            open={openId === plan.planId}
                            busy={busy !== null}
                            saving={saving}
                            onToggle={() => {
                                const next = openId === plan.planId ? null : plan.planId;
                                guard(next === null ? "close" : "continue", () => setOpenId(next));
                            }}
                            onDirtyChange={setDirty}
                            onUpdate={update}
                            onRemove={remove}
                        />
                    ))}
                </ul>
                </>
            )}
            <LeaveUnsavedSheet
                open={asking !== null}
                kind={asking?.kind}
                locale={en ? "en" : "ja"}
                onLeave={() => { const go = asking?.go; setAsking(null); go?.(); }}
                onStay={() => setAsking(null)}
            />
        </Shell>
    );
}

/** 何か所ぶん置いてあるか（日をまたいで数える） */
function countItems(plan: TripPlan): number {
    return plan.days.reduce((n, d) => n + d.items.length, 0);
}

function PlanCard({ en, me, plan, spots, open, busy, saving, onToggle, onDirtyChange, onUpdate, onRemove }: {
    en: boolean;
    /** ログインしている人（共有したプランで、作った人か仲間かを分ける） */
    me?: string | null;
    plan: TripPlan;
    spots: Record<string, SpotRef>;
    open: boolean;
    /** 何かを書き込んでいる（どのプランでも） */
    busy: boolean;
    /** 開いているプランを保存している */
    saving: boolean;
    onDirtyChange: (dirty: boolean) => void;
    onUpdate: ReturnType<typeof useTripPlans>["update"];
    onRemove: ReturnType<typeof useTripPlans>["remove"];
    onToggle: () => void;
}) {
    const [confirming, setConfirming] = React.useState(false);
    const count = countItems(plan);
    // 共有したプランの仲間（作った人でない）は「削除」ではなく「抜ける」（サーバーも仲間の DELETE は抜けるだけ）
    const leaving = !!plan.shared && plan.shared.ownerId !== me;

    return (
        <li className="rounded-2xl bg-surface ring-1 ring-line overflow-hidden">
            <div className="flex items-center gap-3 px-4 py-3">
                <button
                    type="button"
                    onClick={onToggle}
                    disabled={saving}
                    aria-expanded={open}
                    className="flex-1 min-w-0 text-left"
                    style={{ touchAction: "manipulation", minHeight: 44 }}
                >
                    <span className="block truncate text-sm font-semibold">{plan.title}</span>
                    {/* 期間・場所の数・共有の人数は余白で分ける（中黒で区切らない・2026-11-12 の決まり） */}
                    <span className="flex flex-wrap gap-x-2 text-xs text-white/60" style={{ marginTop: "2px" }}>
                        {[
                            period(plan, en ? "en" : "ja"),
                            en ? `${count} place${count !== 1 ? "s" : ""}` : `${count} か所`,
                            plan.shared ? (en ? `Shared with ${plan.shared.memberCount}` : `${plan.shared.memberCount}人で共有`) : "",
                        ]
                            .filter(Boolean)
                            .map((part) => <span key={part}>{part}</span>)}
                    </span>
                </button>
                <button
                    type="button"
                    onClick={() => setConfirming(true)}
                    disabled={busy}
                    aria-label={leaving
                        ? (en ? `Leave ${plan.title}` : `「${plan.title}」から抜ける`)
                        : (en ? `Delete ${plan.title}` : `「${plan.title}」を削除`)}
                    className="shrink-0 rounded-full px-3 text-xs bg-surface ring-1 ring-white/15 text-white/70 hover:bg-white/15 hover:text-white disabled:opacity-60 transition inline-flex items-center"
                    style={{ touchAction: "manipulation", minHeight: 44 }}
                >
                    <TrashIcon className="w-4 h-4" aria-hidden />
                </button>
            </div>

            {/* **消す前に一度聞く。** 日程ごと消えるうえ、戻す手が無い */}
            {confirming && (
                <div className="px-4 pb-3 flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-white/80">
                        {leaving
                            ? (en ? "Leave this shared trip?" : "この旅行プランから抜けますか？")
                            : plan.shared
                                ? (en ? "Delete this trip for everyone?" : "仲間全員からこの旅行プランを削除しますか？")
                                : (en ? "Delete this trip?" : "この旅行プランを削除しますか？")}
                    </span>
                    <button
                        type="button"
                        onClick={() => { setConfirming(false); void onRemove(plan.planId); }}
                        disabled={busy}
                        className="rounded-full px-3 text-xs ring-1 ring-danger/50 text-danger hover:bg-danger/10 disabled:opacity-60 transition"
                        style={{ touchAction: "manipulation", minHeight: 44 }}
                    >
                        {leaving ? (en ? "Leave" : "抜ける") : (en ? "Delete" : "削除する")}
                    </button>
                    <button
                        type="button"
                        onClick={() => setConfirming(false)}
                        className="rounded-full px-3 text-xs bg-surface ring-1 ring-white/15 text-white/70 hover:bg-white/15 transition"
                        style={{ touchAction: "manipulation", minHeight: 44 }}
                    >
                        {en ? "Cancel" : "やめる"}
                    </button>
                </div>
            )}

            {open && (
                <PlanEditor en={en} plan={plan} spots={spots} busy={busy} saving={saving}
                            onDirtyChange={onDirtyChange} onUpdate={onUpdate} />
            )}
        </li>
    );
}

/**
 * 「2026年12月24日 〜 2026年12月28日」。片方しか無ければその1つ。
 * **無ければ空文字**（作り話をしない）。
 *
 * 🔴 **サイトの他の画面と同じ形で出す。** 最初は保存されている
 * `2026-12-24` をそのまま出していたが、**画面に見える日付はサイト全体で
 * `2026年12月24日` に統一されている**（`YYYY-MM-DD` が出るのは JSON-LD と
 * meta＝機械向けの経路だけ）。ここだけ生の値を出すと、同じ「日付」が
 * 2つの見え方を持つ——台帳の切り口「同じ概念に複数の語を使っている」。
 *
 * 整形は `photoDate.ts` を使い回す。**`toLocaleString` を使わない**理由
 * （水和の不一致・閲覧者のゾーンで1日ずれる）があちらに書いてあり、
 * 旅の日付にもそのまま当てはまる——「12月24日に出発する」は
 * 閲覧者のゾーンに変換すべき値ではない。
 */
function period(plan: TripPlan, locale: "ja" | "en"): string {
    // 読めない値は**出さない**（`formatStoredDateTime` が null を返す）
    const s = formatStoredDateTime(plan.startDate, locale) ?? "";
    const e = formatStoredDateTime(plan.endDate, locale) ?? "";
    if (s && e) return `${s} 〜 ${e}`;
    return s || e;
}

/** 日程の編集。**保存は明示的**（打つたびにサーバーへ送らない） */
function PlanEditor({ en, plan, spots, busy, saving, onDirtyChange, onUpdate }: {
    en: boolean;
    plan: TripPlan;
    spots: Record<string, SpotRef>;
    busy: boolean;
    saving: boolean;
    onDirtyChange: (dirty: boolean) => void;
    onUpdate: ReturnType<typeof useTripPlans>["update"];
}) {
    const { photos, loaded: photosLoaded, failed: photosFailed, retry: retryPhotos } = usePhotos();
    const { isAuthenticated, loading: authLoading } = useAuth();
    const { slugs, pending: savedPending, failed: savedFailed, retry: retrySaved } = useSavedSpots(isAuthenticated, authLoading);
    const [days, setDays] = React.useState(plan.days);
    const [start, setStart] = React.useState(plan.startDate ?? "");
    const [end, setEnd] = React.useState(plan.endDate ?? "");

    /**
     * **開き直したら、サーバーの姿に戻す。**
     *
     * 持ち越すと、別のタブで直したぶんを打ち消す形で保存できてしまう
     * （`/user/edit` が同じ理由で「変えた項目だけ送る」にしている）。
     *
     * **見るのは中身。** 一覧は書き込みのたびに新しい入れ物で届くので、`plan` が替わったことだけを
     * 見ると、別のプランを消しただけで、いま並べている途中の日程が黙って消える（2026-12-21）
     */
    const server = JSON.stringify({ days: plan.days, start: plan.startDate ?? "", end: plan.endDate ?? "" });
    React.useEffect(() => {
        const now = JSON.parse(server) as { days: TripDay[]; start: string; end: string };
        setDays(now.days);
        setStart(now.start);
        setEnd(now.end);
    }, [server]);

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
     * 候補の様子。**「まだ」「聞けなかった」「0件」を混ぜない**——読み込み中でも
     * 「先に『行きたい場所』に保存してください」と言っていた（2026-12-21）。
     * 保存した撮影地の名前は写真の一覧から引くので、保存はあるのに1つも引けない間は、そちらの様子で言う
     */
    const unnamed = choices.length === 0 && slugs.length > 0;
    const choicesFailed = savedFailed || (unnamed && !photosLoaded && photosFailed);
    const choicesPending = !choicesFailed && (savedPending || (unnamed && !photosLoaded));
    const choicePrompt = choicesPending
        ? (en ? "Loading your saved places…" : "行きたい場所を読み込み中…")
        : choicesFailed
            ? (en ? "Couldn't load your saved places" : "行きたい場所を読み込めませんでした")
            : choices.length > 0
                ? (en ? "Add a saved place…" : "行きたい場所から追加…")
                : unnamed
                    ? (en ? "None of your saved places can be added" : "いま並べられる場所がありません")
                    : (en ? "Save places first" : "先に「行きたい場所」に保存してください");

    const dirty = JSON.stringify({ days, start, end }) !== server;
    React.useEffect(() => {
        onDirtyChange(dirty);
        return () => onDirtyChange(false);
    }, [dirty, onDirtyChange]);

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
        setDays((prev) => prev.map((d, i) => {
            if (i !== di || to < 0 || to >= d.items.length) return d;
            const items = [...d.items];
            [items[ii], items[to]] = [items[to], items[ii]];
            return { ...d, items };
        }));
    };

    const addItem = (dayIndex: number, value: string) => {
        const [kind, id] = splitChoice(value);
        if (!kind) return;
        setDays((prev) => prev.map((d, i) => (i !== dayIndex ? d : {
            ...d,
            items: [...d.items, kind === "spot" ? { kind, spotId: id } : { kind, slug: id }],
        })));
    };

    return (
        <div ref={rootRef} className="border-t border-line px-4 py-3" aria-busy={saving || undefined}>
            {/* **保存している間は、日程を触らせない**（送った後の直しは、返ってきた一覧に置き換わって消える） */}
            <fieldset disabled={saving} className={`m-0 p-0 border-0 min-w-0 flex flex-col gap-3 transition-opacity${saving ? " opacity-60" : ""}`}>
            <legend className="sr-only">{en ? "Itinerary" : "日程"}</legend>
            <div className="flex gap-2 flex-wrap">
                <DateField en={en} planId={plan.planId} which="start" value={start} onChange={setStart} />
                <DateField en={en} planId={plan.planId} which="end" value={end} onChange={setEnd} />
            </div>

            {days.length === 0 ? (
                <p className="text-xs text-white/60">
                    {en ? "No days yet. Add one below." : "まだ日程がありません。下から追加してください。"}
                </p>
            ) : (
                <ol className="flex flex-col gap-3">
                    {days.map((day, di) => (
                        <li key={di} className="rounded-xl bg-surface ring-1 ring-line p-3">
                            <div className="flex items-center justify-between gap-2 mb-2">
                                <span className="text-xs font-semibold text-white/80">
                                    {en ? `Day ${di + 1}` : `${di + 1} 日目`}
                                    {/* 日付もサイトの形で（上の `period` と同じ理由） */}
                                    {formatStoredDateTime(day.date, en ? "en" : "ja")
                                        ? <span className="ml-1.5">{formatStoredDateTime(day.date, en ? "en" : "ja")}</span>
                                        : null}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setDays((prev) => prev.filter((_, i) => i !== di))}
                                    aria-label={en ? `Remove day ${di + 1}` : `${di + 1} 日目を削除`}
                                    className="rounded-full px-2 text-xs bg-surface ring-1 ring-white/15 text-white/70 hover:bg-white/15 transition inline-flex items-center"
                                    style={{ touchAction: "manipulation", minHeight: 44 }}
                                >
                                    <TrashIcon className="w-4 h-4" aria-hidden />
                                </button>
                            </div>
                            {day.items.length === 0 ? (
                                <p className="text-xs text-white/50 mb-2">
                                    {en ? "Nothing planned." : "まだ何も入っていません。"}
                                </p>
                            ) : (
                                <ul className="flex flex-col gap-1 mb-2">
                                    {day.items.map((item, ii) => (
                                        <ItemRow
                                            key={ii}
                                            en={en}
                                            label={itemLabel(item, spots)}
                                            href={itemHref(item, spots, locations)}
                                            moveKey={`${di}-${ii}`}
                                            onUp={ii > 0 ? () => moveItem(di, ii, -1) : null}
                                            onDown={ii < day.items.length - 1 ? () => moveItem(di, ii, 1) : null}
                                            onRemove={() => setDays((prev) => prev.map((d, i) => (i !== di ? d : { ...d, items: d.items.filter((_, k) => k !== ii) })))}
                                        />
                                    ))}
                                </ul>
                            )}
                            {/* **自由入力にしない。** 保存済みの行きたい場所から選ぶ
                                ——綴りの違う地名を増やすと `/location/*` と噛み合わなくなる */}
                            <label htmlFor={`add-${plan.planId}-${di}`} className="sr-only">
                                {en ? "Add a saved place" : "行きたい場所から追加"}
                            </label>
                            <select
                                id={`add-${plan.planId}-${di}`}
                                value=""
                                onChange={(e) => { addItem(di, e.target.value); e.currentTarget.value = ""; }}
                                disabled={choicesPending || choicesFailed || choices.length === 0}
                                className="w-full rounded-full bg-surface-2 ring-1 ring-line-strong px-3 text-sm text-white disabled:opacity-60"
                                style={{ minHeight: 44 }}
                            >
                                <option value="">{choicePrompt}</option>
                                {choices.map((c) => (
                                    <option key={c.value} value={c.value}>{c.label}</option>
                                ))}
                            </select>
                        </li>
                    ))}
                </ol>
            )}

            {/* 失敗は日の数だけ並べず、ここで1回だけ言う */}
            {choicesFailed && days.length > 0 && (
                <p role="alert" className="m-0 text-xs text-danger">
                    {en ? "Couldn't load your saved places. " : "行きたい場所を読み込めませんでした。"}
                    <button
                        type="button"
                        onClick={() => { if (savedFailed) retrySaved(); if (photosFailed) retryPhotos(); }}
                        className={`underline text-white/80 hover:text-white ${HIT_44}`}
                    >
                        {en ? "Try again" : "もう一度"}
                    </button>
                </p>
            )}

            <div className="flex gap-2 flex-wrap">
                <button
                    type="button"
                    onClick={() => setDays((prev) => [...prev, { items: [] }])}
                    className="rounded-full px-3 text-xs bg-surface ring-1 ring-white/15 text-white/80 hover:bg-white/15 transition inline-flex items-center gap-1"
                    style={{ touchAction: "manipulation", minHeight: 44 }}
                >
                    <PlusIcon className="w-4 h-4" aria-hidden />
                    {en ? "Add a day" : "日を追加"}
                </button>
                <button
                    type="button"
                    onClick={() => void onUpdate(plan.planId, { days, startDate: start, endDate: end })}
                    // **変えていなければ押させない**（無駄な往復と、他のタブの編集の打ち消しを避ける）
                    disabled={busy || !dirty}
                    className="rounded-full bg-accent-fill text-ink px-4 text-xs font-semibold ring-1 ring-accent hover:brightness-110 disabled:opacity-60 transition"
                    style={{ touchAction: "manipulation", minHeight: 44 }}
                >
                    {saving ? (en ? "Saving…" : "保存中…") : (en ? "Save" : "保存")}
                </button>
            </div>
            </fieldset>
        </div>
    );
}

/** 日程の1か所。名前（頁があればリンク）と、上へ、下へ、外す。どれも押せる所は 44 */
function ItemRow({ en, label, href, moveKey, onUp, onDown, onRemove }: {
    en: boolean;
    label: string;
    href: string | null;
    /** 動かしたあとにフォーカスを連れて行くための印（`moveItem`） */
    moveKey: string;
    /** 先頭と末尾は、動かせない側が `null`（押せない） */
    onUp: (() => void) | null;
    onDown: (() => void) | null;
    onRemove: () => void;
}) {
    const button = "shrink-0 rounded-full text-xs bg-surface ring-1 ring-white/15 text-white/70 enabled:hover:bg-white/15 disabled:opacity-25 transition inline-flex items-center justify-center";
    const size = { touchAction: "manipulation", minWidth: 44, minHeight: 44 } as const;
    return (
        <li className="flex items-center gap-1.5">
            {href ? (
                <Link
                    href={href}
                    prefetch={false}
                    className="flex-1 min-w-0 inline-flex items-center text-sm text-link hover:text-white"
                    style={{ touchAction: "manipulation", minHeight: 44 }}
                >
                    <span className="line-clamp-2 wrap-anywhere">{label}</span>
                </Link>
            ) : (
                <span className="flex-1 min-w-0 text-sm line-clamp-2 wrap-anywhere">{label}</span>
            )}
            <button type="button" onClick={onUp ?? undefined} disabled={!onUp} data-move={`${moveKey}-up`}
                aria-label={en ? `Move ${label} up` : `「${label}」を上へ`} className={button} style={size}>
                <ChevronUpIcon className="w-4 h-4" aria-hidden />
            </button>
            <button type="button" onClick={onDown ?? undefined} disabled={!onDown} data-move={`${moveKey}-down`}
                aria-label={en ? `Move ${label} down` : `「${label}」を下へ`} className={button} style={size}>
                <ChevronDownIcon className="w-4 h-4" aria-hidden />
            </button>
            <button type="button" onClick={onRemove}
                aria-label={en ? `Remove ${label}` : `「${label}」を外す`} className={button} style={size}>
                <TrashIcon className="w-4 h-4" aria-hidden />
            </button>
        </li>
    );
}

/** `spot:sp_xxx` / `location:パリ` を種別と ID に割る */
export function splitChoice(value: string): ["spot" | "location" | null, string] {
    const i = value.indexOf(":");
    if (i < 0) return [null, ""];
    const kind = value.slice(0, i);
    const id = value.slice(i + 1);
    if (!id) return [null, ""];
    return kind === "spot" || kind === "location" ? [kind, id] : [null, ""];
}

/**
 * 項目に出す名前。**引けないときは ID をそのまま出す**
 * ——「不明な場所」のような、こちらで作った言葉を置かない
 * （`/saved-spots` と同じ判断）。
 */
export function itemLabel(item: TripItem, spots: Record<string, SpotRef>): string {
    if (item.kind === "spot") return spots[item.spotId]?.name || item.spotId;
    try {
        return decodeURIComponent(item.slug);
    } catch {
        return item.slug;
    }
}

/**
 * 項目の頁。**頁があると分かるものだけ**リンクにする（`/saved-spots` と同じ判断）——台帳から下りた
 * 観光スポットと、写真が1枚も無くなった撮影地は、押した先に頁が無い
 */
export function itemHref(item: TripItem, spots: Record<string, SpotRef>, locations: ReadonlyMap<string, unknown>): string | null {
    if (item.kind === "spot") {
        const slug = spots[item.spotId]?.slug;
        return slug ? `${ROUTES.SPOTS}/${encodeURIComponent(slug)}` : null;
    }
    const slug = itemLabel(item, spots);   // 保存した鍵は `%E3…` の形のことがある
    return locations.has(slug) ? collectionPath("location", slug) : null;
}

function DateField({ en, planId, which, value, onChange }: {
    en: boolean; planId: string; which: "start" | "end"; value: string; onChange: (v: string) => void;
}) {
    const id = `${which}-${planId}`;
    return (
        <span className="flex items-center gap-2">
            <label htmlFor={id} className="text-xs text-white/70">
                {which === "start" ? (en ? "From" : "出発") : (en ? "To" : "帰着")}
            </label>
            <input
                id={id}
                type="date"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                className="rounded-full bg-surface-2 ring-1 ring-line-strong px-3 text-sm text-white"
                style={{ minHeight: 44 }}
            />
        </span>
    );
}

function Shell({ en, count, children }: { en: boolean; count?: number | null; children: React.ReactNode }) {
    return (
        <main className="p-4 sm:p-6 md:p-8 min-h-screen text-white bg-bg max-w-5xl mx-auto w-full pb-28">
            <div className="mb-4 sm:mb-6">
                <h1 className="text-2xl sm:text-3xl font-bold">{en ? "Trip plans" : "旅行プラン"}</h1>
                <p className="text-sm text-white/60 mt-1">
                    {count === null || count === undefined
                        ? (en ? "Plan where to go, and when." : "行きたい場所を、いつ、どの順で回るかに並べる。")
                        : en
                            ? `${count} trip${count !== 1 ? "s" : ""}`
                            : `旅行プラン ${count} 件`}
                </p>
            </div>
            {children}
        </main>
    );
}

function Empty({ text, action }: { text: string; action: React.ReactNode }) {
    return (
        <div className="rounded-2xl bg-surface ring-1 ring-line py-16 flex flex-col items-center justify-center gap-3 text-center">
            <div className="w-16 h-16 rounded-full bg-surface flex items-center justify-center">
                <MapIcon className="w-8 h-8 text-white/60" />
            </div>
            <p className="text-white/70 text-sm">{text}</p>
            {action}
        </div>
    );
}
