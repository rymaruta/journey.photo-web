"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowPathIcon, BriefcaseIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "@heroicons/react/24/outline";
import BackToMyPage from "../components/BackToMyPage";
import LeaveUnsavedSheet, { type LeaveKind } from "../components/LeaveUnsavedSheet";
import ListPageHeader from "../components/ListPageHeader";
import { MoreLink } from "../components/SectionHead";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";
import { BTN_FILL, BTN_LINE } from "../components/buttonStyles";
import { CARD } from "../components/rowStyles";
import SpacedParts from "../components/SpacedParts";
import { PAGE_BOX } from "../components/spotListShape";
import { useAuth } from "../auth/context";
import { useLocale } from "../i18n/context";
import { signInAskActions } from "../../lib/auth/signupBenefits";
import { useIsWide } from "../../lib/hooks/useIsWide";
import { usePhotos } from "../../lib/hooks/usePhotos";
import { useSavedSpots } from "../../lib/hooks/useSavedSpots";
import { useTripPlans, type TripPlan } from "../../lib/hooks/useTripPlans";
import { ROUTES } from "../../lib/routes";
import { dedupeSavedKeys } from "../../lib/utils/savedSpotKey";
import { profileTripPhotos, shelfTrips, tripBookPath, type TripPhoto } from "../../lib/utils/tripBook";
import { useUnsavedWork } from "../../lib/utils/unsavedWork";
import PlanEditor, { type PlanDraft } from "./PlanEditor";
import TripLightCard from "./TripLightCard";
import { firstItem, itemThumb, type SpotRefs } from "./tripItems";
import { Failure, PlacePicture, PlanMeta } from "./tripParts";
import { bookOf, departureText, isBackHome, localToday } from "./tripText";

/** 開いているプランを URL に書く名前（スマホ。ブラウザの戻るで一覧へ帰れる） */
const PLAN_PARAM = "plan";
const planInUrl = () => new URLSearchParams(window.location.search).get(PLAN_PARAM);
const urlOf = (id: string | null) => {
    const q = new URLSearchParams(window.location.search);
    if (id) q.set(PLAN_PARAM, id); else q.delete(PLAN_PARAM);
    return `${ROUTES.TRIPS}${q.size > 0 ? `?${q}` : ""}`;
};

/**
 * 履歴のこの1件は、一覧から自分で積んだ分か。**印は履歴の側に残す**——場所の頁へ行って戻る、読み直す、で
 * この部品が作り直されても分かり、閉じるときに1つ戻れる（直に開いた URL には印が無い）
 */
const PLAN_MARK = "tripPlan";
const pushPlan = (id: string) => window.history.pushState({ [PLAN_MARK]: id }, "", urlOf(id));
const isPushedPlan = (id: string | null) => id !== null && (window.history.state as Record<string, unknown> | null)?.[PLAN_MARK] === id;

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
export default function TripsClient({ spots }: { spots: SpotRefs }) {
    const { locale } = useLocale();
    const en = locale === "en";
    const { isAuthenticated, loading } = useAuth();
    // ログインしていない人には案内だけ（写真の一覧も行きたい場所も読みに行かない）
    if (loading || isAuthenticated) return <MyTrips spots={spots} />;
    return (
        <Shell en={en}>
            <EmptyState
                icon={BriefcaseIcon}
                className="pt-12 pb-6 px-2!"
                title={en ? "Log in to plan trips" : "ログインすると見られます"}
                message={en
                    ? "Name a trip and arrange the places you want to visit day by day.\nFrom the day before you leave, you'll see sunrise and sunset times.\nYou can also plan with companions."
                    : "旅に名前を付けて、行きたい場所を\n日ごとに並べられます。\n旅の前日からは、日の出と日の入りの時刻が出ます。\n仲間と一緒に使うこともできます。"}
                // 新規登録も並べる（札 journey.photo-ios#630、2026-11-15 判断で新規登録が主。写真の無い頁なので真鍮の塗り）
                {...signInAskActions(locale, ROUTES.TRIPS)}
                testId="trips-signin"
            />
        </Shell>
    );
}

function MyTrips({ spots }: { spots: SpotRefs }) {
    const { locale } = useLocale();
    const en = locale === "en";
    const L = en ? "en" : "ja";
    const wide = useIsWide();
    const { isAuthenticated, userId, loading: authLoading } = useAuth();
    const photoList = usePhotos();
    const saved = useSavedSpots(isAuthenticated, authLoading);
    const { plans, pending, failed, retry, busy, create, update, remove, error } = useTripPlans(isAuthenticated, authLoading);
    // 観光スポットの頁などから戻ってきた人は、開いていたプランから
    const [picked, setPicked] = React.useState<string | null>(() => (typeof window === "undefined" ? null : planInUrl()));
    const [newTitle, setNewTitle] = React.useState("");
    const titleRef = React.useRef<HTMLInputElement>(null);
    /** 直近の書き込みがどこから始まったか。失敗の理由を、起きた所のすぐ近くに出す */
    const [wrote, setWrote] = React.useState<"new" | "save" | "remove" | null>(null);
    const errorAt = (place: typeof wrote) => (error !== null && wrote === place ? error : null);

    // PC はいつも1つ開いている（開いた直後と、開いていたプランを消した後は、いちばん上）。スマホは押すまで開かない
    const openPlan = plans.find((p) => p.planId === picked) ?? (wide ? plans[0] : undefined);
    const openId = openPlan?.planId ?? null;

    /**
     * **並べている途中の日程。** どのプランのどの姿から直し始めたか（`from`）と一緒に持ち、サーバーの姿が
     * 変われば捨てる——持ち越すと、別のタブで直したぶんを打ち消す形で保存できてしまう。
     * **見るのは中身。** 一覧は書き込みのたびに新しい入れ物で届くので、入れ物が替わっただけでは捨てない。
     * 画面の幅が変わって札の置き場所が移っても残るように、札（`PlanEditor`）ではなくここで持つ
     */
    const server: PlanDraft = { days: openPlan?.days ?? [], start: openPlan?.startDate ?? "", end: openPlan?.endDate ?? "" };
    const from = JSON.stringify([openId, server]);
    const [held, setHeld] = React.useState<{ from: string; draft: PlanDraft } | null>(null);
    const draft = held?.from === from ? held.draft : server;
    const dirty = JSON.stringify(draft) !== JSON.stringify(server);
    const show = (id: string | null) => { setHeld(null); setWrote(null); setPicked(id); };

    /**
     * **スマホは、開くと日程だけの1画面へ進む**（iOS と同じ）。`?plan=<id>` を履歴に積むので、ブラウザの戻るで一覧へ帰る。
     * 積んだのが自分なら閉じるときに1つ戻り、直にこの URL を開いた人には URL だけ直す（サイトの外へ出さない）
     */
    const pushed = React.useRef(typeof window !== "undefined" && isPushedPlan(planInUrl()));
    /** 自分で1つ戻った回。もう閉じてあるので、下の「ブラウザの戻る」では聞かない */
    const closing = React.useRef(false);
    /** 一覧へ帰ったときに戻す所（押したプランと、一覧の送り位置） */
    const back = React.useRef<{ id: string; y: number } | null>(null);
    const open = (id: string) => {
        if (!wide) {
            back.current = { id, y: window.scrollY };
            pushPlan(id);
            pushed.current = true;
        }
        show(id);
    };
    const close = () => {
        show(null);
        if (pushed.current) { pushed.current = false; closing.current = true; window.history.back(); }
        else if (planInUrl()) window.history.replaceState(null, "", urlOf(null));
    };
    const phoneOpen = !wide && openPlan !== undefined;
    const shownPhone = phoneOpen ? openId : null;
    // 画面が入れ替わるので、開いたら題へ、帰ったら押した札へフォーカスを移す
    const wasOpen = React.useRef<string | null>(null);
    React.useEffect(() => {
        if (wasOpen.current === shownPhone) return;
        wasOpen.current = shownPhone;
        if (shownPhone) {
            document.querySelector<HTMLElement>('[data-testid="trip-plan-title"]')?.focus({ preventScroll: true });
            window.scrollTo?.(0, 0);
        } else if (back.current) {
            const { id, y } = back.current;
            back.current = null;
            document.querySelector<HTMLElement>(`[data-trip="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
            window.scrollTo?.(0, y);
        }
    }, [shownPhone]);

    /**
     * **並べた日程を、保存しないまま黙って消さない**（2026-12-21）。閉じる、別のプランを開く、作る、
     * リンクで離れる前に一度聞く（開くのはいつも1つ）
     */
    const router = useRouter();
    // 下のタブの「投稿」はリンクではないので、下の「まとめて受ける」では拾えない。書きかけがあることを知らせる
    useUnsavedWork(dirty ? "edits" : null);
    const [asking, setAsking] = React.useState<{ kind: LeaveKind; go: () => void } | null>(null);
    // 開いているプランを保存している間。結果が出るまで、閉じる、離れるも待たせる
    const saving = openId !== null && busy === openId && wrote === "save";
    const guard = (kind: LeaveKind, go: () => void) => {
        if (dirty) setAsking({ kind, go });
        else go();
    };
    // ブラウザの戻る、進む。並べた日程があれば、いまの画面に留めてから一度聞く
    React.useEffect(() => {
        if (wide) return;
        const onPop = () => {
            if (closing.current) { closing.current = false; return; }
            // 戻った先が別の頁なら、ここでは何もしない（その頁の URL にプランの名前を積まない）
            if (window.location.pathname.replace(/\/$/, "") !== ROUTES.TRIPS) return;
            const id = planInUrl();
            if (id === picked) return;
            if (picked !== null && (dirty || saving)) {
                pushPlan(picked);
                pushed.current = true;
                if (!saving) setAsking({ kind: "back", go: close });
                return;
            }
            pushed.current = isPushedPlan(id);
            show(id);
        };
        window.addEventListener("popstate", onPop);
        return () => window.removeEventListener("popstate", onPop);
    });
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

    const onCreate = () => {
        const title = newTitle.trim();
        if (busy !== null) return;
        if (!title) { titleRef.current?.focus(); return; }
        guard("continue", async () => {
            setWrote("new");
            // 作れたら新しいプランを開く＝いま開いている日程は閉じる（押す前に聞いてある）
            const made = await create(title);
            if (made) { setNewTitle(""); open(made.planId); }
        });
    };

    const known = !pending && !failed;
    const none = known && plans.length === 0;
    const today = localToday();
    // 帰った旅の一冊。自分の公開写真だけから、旅の棚と同じ規則で探す
    const shelf = React.useMemo(
        () => (userId ? shelfTrips(profileTripPhotos((photoList.photos as TripPhoto[]).filter((p) => p.userId === userId), false)) : []),
        [photoList.photos, userId],
    );
    const wanted = saved.pending || saved.failed ? 0 : dedupeSavedKeys(saved.slugs).length;
    // 頭の1行は数。聞けていない間は、数ではなく何の頁かを言う
    const line = known && !none ? (
        <SpacedParts parts={en
            ? [`${plans.length} ${plans.length === 1 ? "trip" : "trips"}`, wanted > 0 && `${wanted} saved ${wanted === 1 ? "place" : "places"}`]
            : [`旅行プラン${plans.length}件`, wanted > 0 && `行きたい場所${wanted}か所`]} />
    ) : undefined;
    /** 一覧の行。開いているプランは、並べている途中の姿で言う */
    const shown = (p: TripPlan): TripPlan => (p.planId === openId
        ? { ...p, days: draft.days, startDate: draft.start, endDate: draft.end } : p);
    // **塗りのボタンはいつも1つ**: 変えていれば「保存する」、日が1つも無いプランは「日を追加する」、ほかは「作る」。
    // 色は、小さい写真が出ている画面では白、出ていない画面では真鍮
    const pictured = plans.some((p) => shown(p).days.some((d) => d.items.some((it) => itemThumb(it, spots)))
        && (p.planId === openId || itemThumb(firstItem(p), spots)));
    const primary = `${pictured ? "bg-primary" : "bg-accent-fill"} text-ink hover:brightness-110`;
    const createIsMain = !dirty && !(openPlan && draft.days.length === 0);

    const newError = errorAt("new");
    const creating = busy === "new";
    const form = (
        <form className={none ? "w-full max-w-[420px] mx-auto" : undefined} onSubmit={(e) => { e.preventDefault(); onCreate(); }}>
            <label htmlFor="new-trip-title" className="block mb-1.5 text-[13px] leading-[18px] font-semibold text-text-2">
                {en ? "Name of the new trip" : "新しい旅行プランの名前"}
            </label>
            <div className={none ? "" : "flex gap-2"}>
                <input
                    ref={titleRef}
                    id="new-trip-title"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    maxLength={100}
                    autoComplete="off"
                    placeholder={en ? "e.g. Finland in winter" : "例: 冬のフィンランド"}
                    aria-invalid={newError !== null || undefined}
                    aria-describedby={newError !== null ? "new-trip-error" : undefined}
                    className={`${none ? "w-full" : "flex-1"} min-w-0 h-[48px] px-[14px] rounded-field bg-surface-2 ring-1 ring-inset text-white placeholder:text-text-3 outline-none focus-visible:ring-2 focus-visible:ring-accent ${newError !== null ? "ring-danger" : "ring-line-strong"}`}
                    style={{ fontSize: "16px" }}
                />
                {/* 名前が空でも薄くしない。押したら名前の欄へ送る */}
                <button
                    type="submit"
                    aria-disabled={busy !== null || undefined}
                    className={`inline-flex items-center justify-center gap-2 transition aria-disabled:opacity-50 aria-disabled:cursor-default focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent ${
                        none ? `w-full mt-3 ${BTN_FILL} ${primary}`
                            : `flex-none min-h-[48px]! ${createIsMain ? `rounded-full px-[20px] text-[15px] font-semibold ${primary}` : `${BTN_LINE} hover:bg-white/5`}`}`}
                    style={{ touchAction: "manipulation" }}
                >
                    {creating
                        ? <ArrowPathIcon aria-hidden="true" className="motion-safe:animate-spin" style={{ width: 20, height: 20 }} />
                        : !none && <PlusIcon aria-hidden="true" style={{ width: 20, height: 20 }} />}
                    {none ? (en ? "Create a trip" : "旅行プランを作る") : (en ? "New" : "作る")}
                </button>
            </div>
            {/* **サーバーの言い分をそのまま出す。** 上限（403）と混雑（503）を潰すと、何をすれば直るか分からない */}
            {newError !== null && (
                <div id="new-trip-error" className="mt-2">
                    <Failure>{newError || (en ? "Couldn't create the trip. Please try again." : "旅行プランを作れませんでした。もう一度お試しください。")}</Failure>
                </div>
            )}
        </form>
    );
    const savedLink = <MoreLink href={ROUTES.SAVED_SPOTS} label={en ? "See your places" : "行きたい場所を見る"} testId="trips-to-saved" />;

    const editor = openPlan && (
        <PlanEditor
            key={openPlan.planId}
            en={en}
            wide={wide}
            plan={shown(openPlan)}
            draft={draft}
            dirty={dirty}
            spots={spots}
            today={today}
            photoList={photoList}
            saved={saved}
            saving={saving}
            busy={busy !== null}
            primary={primary}
            saveError={errorAt("save")}
            removeError={errorAt("remove")}
            // 直し始めたら、そのプランを開いたままにする（PC で選ばずに直し始めた人も）
            onChange={(next) => { setPicked(openPlan.planId); setHeld({ from, draft: next }); }}
            onSave={() => { setWrote("save"); void update(openPlan.planId, { days: draft.days, startDate: draft.start, endDate: draft.end }); }}
            onRemove={async () => {
                setWrote("remove");
                const ok = await remove(openPlan.planId);
                if (ok) close();
                return ok;
            }}
        />
    );

    const leaveSheet = (
        <LeaveUnsavedSheet
            open={asking !== null}
            kind={asking?.kind}
            locale={L}
            onLeave={() => { const go = asking?.go; setAsking(null); go?.(); }}
            onStay={() => setAsking(null)}
        />
    );

    // スマホで開いている間は、題も作る欄も一覧も出さず、日程だけ
    if (phoneOpen) {
        return (
            <main className={`min-h-screen text-white bg-bg ${PAGE_BOX} pb-10`}>
                <button type="button" onClick={() => guard("back", close)} disabled={saving}
                        className="-ml-1 inline-flex min-h-[44px] items-center gap-1.5 rounded-md pr-2 text-base text-white hover:text-white/80 disabled:opacity-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                        style={{ touchAction: "manipulation" }}>
                    <ChevronLeftIcon aria-hidden="true" className="h-5 w-5 flex-none" />
                    {en ? "Trip plans" : "旅行プラン"}
                </button>
                {editor}
                {leaveSheet}
            </main>
        );
    }

    return (
        <Shell en={en} line={line}>
            {known && plans.length > 0 && <TripLightCard plans={plans} spots={spots} en={en} />}
            {none ? (
                <>
                    <EmptyState
                        icon={BriefcaseIcon}
                        className="pt-10 pb-6"
                        title={en ? "No trips yet" : "まだ旅行プランがありません"}
                        message={en
                            ? "Name a trip to create it,\nthen arrange the places you want to visit day by day."
                            : "旅に名前を付けて作ると、\n行きたい場所を日ごとに並べられます。"}
                    />
                    {form}
                    <div className="mt-2 flex justify-center">{savedLink}</div>
                </>
            ) : (
                // 作る欄は、読めるのを待たずに使える（新しく作るのに一覧は要らない）
                <div className={`${known ? "mt-6" : "mt-5"} lg:mt-8 lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:gap-12 lg:items-start`}>
                    {/* PC の左の列は、下へ送っても上に付いて来る。長い一覧は、この列の中で送る */}
                    <div className="lg:sticky lg:top-[calc(var(--header-h)_+_24px)] lg:max-h-[calc(100dvh_-_var(--header-h)_-_24px)] lg:overflow-y-auto lg:-mx-3 lg:px-3 lg:-mt-1 lg:pt-1 lg:pb-6">
                        {form}
                        {pending && <LoadingState kind="places" locale={L} className="mt-8 border-y border-line" />}
                        {known && (
                            <section className="mt-4" aria-labelledby="trips-list">
                                <div className="flex justify-end">{savedLink}</div>
                                <h2 id="trips-list" className="sr-only">{en ? "Your trips" : "あなたのプラン"}</h2>
                                <ul className="m-0 mt-1 p-0 list-none flex flex-col gap-2.5" data-testid="trips-list">
                                    {plans.map((p) => {
                                        const plan = shown(p);
                                        const home = isBackHome(plan, today);
                                        const book = home ? bookOf(plan, shelf) : null;
                                        return (
                                            <PlanCard key={p.planId} en={en} plan={plan} src={itemThumb(firstItem(plan), spots)} disabled={saving} home={home}
                                                      eyebrow={departureText(plan, today, en)}
                                                      bookHref={book && userId ? tripBookPath(userId, book) : null}
                                                      open={wide ? p.planId === openId : undefined}
                                                      onOpen={() => { if (p.planId !== openId) guard("continue", () => open(p.planId)); }} />
                                        );
                                    })}
                                </ul>
                                {pictured && (
                                    <p className="m-0 mt-4 text-xs text-text-3 [word-break:auto-phrase]">
                                        {en ? "Photo credits are on each spot's page." : "写真の出典は、それぞれの観光スポットのページにあります。"}
                                    </p>
                                )}
                            </section>
                        )}
                    </div>
                    {failed && (
                        <div role="alert">
                            <ErrorState
                                locale={L}
                                className="pt-10 pb-12"
                                title={en ? "Couldn't load your trips" : "旅行プランを\n読み込めませんでした"}
                                safe={en ? "The trips you made are still there." : "作ったプランは、そのまま残っています。"}
                                onRetry={retry}
                            />
                        </div>
                    )}
                    {wide && editor && <section aria-label={openPlan.title}>{editor}</section>}
                </div>
            )}
            {leaveSheet}
        </Shell>
    );
}

/** 一覧の1件（iOS の `TripPlansView` の札）。押すと日程へ。帰った旅に一冊があれば、下の行から開ける */
function PlanCard({ en, plan, src, eyebrow, home, bookHref, open, disabled, onOpen }: {
    en: boolean; plan: TripPlan; src?: string; eyebrow: string | null; home: boolean; bookHref: string | null;
    /** PC の右に開いているか。スマホは次の画面へ進むので渡さない */
    open?: boolean;
    disabled: boolean; onOpen: () => void;
}) {
    const focus = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";
    return (
        <li className={`${CARD} ${open ? "bg-surface-2! ring-line-strong!" : ""}`}>
            <button type="button" onClick={onOpen} disabled={disabled} aria-expanded={open} data-trip={plan.planId}
                    className={`flex items-center gap-[14px] w-full p-[14px] text-left rounded-2xl hover:bg-white/5 transition-colors ${focus}`}
                    style={{ touchAction: "manipulation" }}>
                <PlacePicture large src={src} empty={!firstItem(plan)} />
                <span className="flex-1 min-w-0">
                    {eyebrow && <span className="block mb-1 eyebrow text-accent">{eyebrow}</span>}
                    <span className={`font-serif font-bold text-[17px] leading-[24px] wrap-anywhere [word-break:auto-phrase] line-clamp-2 ${home ? "text-text-2" : "text-white"}`}>{plan.title}</span>
                    <PlanMeta plan={plan} en={en} home={home} className="mt-1 gap-x-2 text-xs text-text-3" />
                </span>
                <ChevronRightIcon aria-hidden="true" className="flex-none text-text-3" style={{ width: 16, height: 16 }} />
            </button>
            {bookHref && (
                <Link href={bookHref} prefetch={false}
                      className={`flex min-h-[44px] items-center justify-between gap-3 border-t border-line px-[14px] text-[13px] leading-[18px] font-semibold text-accent no-underline hover:bg-white/5 rounded-b-2xl ${focus}`}
                      style={{ touchAction: "manipulation" }}>
                    {en ? "See the trip book" : "旅の一冊を見る"}
                    <ChevronRightIcon aria-hidden="true" className="flex-none" style={{ width: 14, height: 14 }} />
                </Link>
            )}
        </li>
    );
}

function Shell({ en, line, children }: { en: boolean; line?: React.ReactNode; children: React.ReactNode }) {
    return (
        <main className={`min-h-screen text-white bg-bg ${PAGE_BOX} pb-10`}>
            <BackToMyPage />
            <ListPageHeader
                className="pt-2 lg:pt-0"
                title={en ? "Trip plans" : "旅行プラン"}
                description={line ?? (en ? "Plan where to go, and when." : "行きたい場所を、いつ、どの順で回るかに並べる。")}
            />
            {children}
        </main>
    );
}
