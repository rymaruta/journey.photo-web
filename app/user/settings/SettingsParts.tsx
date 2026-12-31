"use client";

/**
 * **設定とその下の頁の部品**（板 Settings・2026-12-26）。
 *
 *     頁     「（どこ）に戻る」→ 題（明朝 26/32、PC 32/38）→ 何の頁かの1文。PC は下に線、左 240 に節の一覧、右に中身
 *     節     真鍮の眉ラベル（右へ消える線）→ 12 → 札。節の間 32（PC 40）
 *     行     スマホは高さ 54 以上で名前の下に説明（13）、PC は高さ 56 で右の列に説明。説明は名前だけで分からない行にだけ付ける
 *
 * - 行の絵は出さない。危ない行（アカウントの削除）は名前だけ danger
 * - 下の頁（ブロックした人など）も同じ入れ物（`SettingsShell`）で組む
 */

import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowPathIcon, ArrowTopRightOnSquareIcon, ChevronRightIcon, ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import { useAuth } from "../../auth/context";
import { useLocale } from "../../i18n/context";
import { BackLink } from "../../components/formParts";
import ToggleSwitch from "../../components/ToggleSwitch";
import GuestNotice from "../../components/GuestNotice";
import SendError from "../../components/SendError";
import { LoadingState } from "../../components/StateViews";
import TocSpy from "../../components/TocSpy";
import { CARD } from "../../components/rowStyles";
import { PAGE_BOX, SPOT_FRAME } from "../../components/spotListShape";
import { ROUTES } from "../../../lib/routes";
import { readProHint } from "../../../lib/utils/proHint";

/** 節の順（iOS の新しい設定の順。「旅の準備」は Web だけ）。PC の左の一覧と、頁の節の見出しで共用 */
export const SETTINGS_SECTIONS = [
    { id: "account", ja: "アカウント", en: "Account" },
    // 中身（Pro の知らせ）のある人にだけ出す
    { id: "notifications", ja: "通知", en: "Notifications" },
    { id: "pro", ja: "Pro", en: "Pro" },
    { id: "audience", ja: "見せる相手", en: "Who can see" },
    { id: "privacy", ja: "プライバシー", en: "Privacy" },
    { id: "plan", ja: "旅の準備", en: "Plan a trip" },
    { id: "photos", ja: "旅と写真", en: "Trips & photos" },
    { id: "help", ja: "ヘルプ", en: "Help" },
    { id: "leave", ja: "ログアウトと削除", en: "Log out & delete" },
] as const;
export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]["id"];

const anchorOf = (id: SettingsSectionId) => `settings-${id}`;
const NAV_ID = "settings-nav";

/** 行を束ねる札。行の間の線は、字の左右の端にそろえる */
export const SETTINGS_CARD = `${CARD} px-4 lg:px-5 flex flex-col divide-y divide-line`;

const ROW = "flex items-center gap-3 lg:gap-6 min-h-[54px] lg:min-h-[56px] py-2.5 lg:py-0 w-full text-left no-underline text-white hover:text-white/80 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50 disabled:cursor-default";
const ROW_MARK = "h-4 w-4 shrink-0 text-text-3";
/** 名前と説明の並び（スマホは上下、PC は 272 と残り） */
const TEXT = "flex-1 min-w-0 lg:flex lg:items-center lg:gap-6";
const NAME = "block text-base lg:w-[272px] lg:shrink-0";
const DETAIL = "block text-sm text-text-2 lg:mt-0 lg:flex-1 lg:min-w-0 text-pretty [word-break:auto-phrase]";

/** 節。札が2つある節（ログアウトと削除）は `bare` で、中に札を自分で置く */
export function SettingsGroup({ id, children, testId, bare = false }: {
    id: SettingsSectionId;
    children: React.ReactNode;
    testId?: string;
    bare?: boolean;
}) {
    const { locale } = useLocale();
    const { ja, en } = SETTINGS_SECTIONS.find((s) => s.id === id)!;
    return (
        // 上に固定の帯があるので、飛んだときに見出しが隠れないよう余白を取る
        <section id={anchorOf(id)} className="scroll-mt-24 mt-8 lg:mt-10 first:mt-0" data-testid={testId}>
            <h2 className="m-0 mb-3 eyebrow eyebrow-line normal-case! text-accent">{locale === "en" ? en : ja}</h2>
            {bare ? children : <div className={SETTINGS_CARD}>{children}</div>}
        </section>
    );
}

const RowText = ({ title, detail, danger }: { title: string; detail?: string; danger?: boolean }) => (
    <span className={TEXT}><span className={`${NAME} ${danger ? "text-danger" : ""}`}>{title}</span>{detail && <span className={`${DETAIL} mt-0.5`}>{detail}</span>}</span>
);

/** ほかの頁へ行く行。**先読みしない**（本人だけの画面・`linkPrefetch.test.ts`） */
export function SettingsRowLink({ href, title, detail, testId, external }: {
    href: string;
    title: string;
    detail?: string;
    testId?: string;
    /** `mailto:` など、サイトの中の頁ではない行き先 */
    external?: boolean;
}) {
    const body = (
        <>
            <RowText title={title} detail={detail} />
            {external ? <ArrowTopRightOnSquareIcon aria-hidden="true" className={ROW_MARK} /> : <ChevronRightIcon aria-hidden="true" className={ROW_MARK} />}
        </>
    );
    const rest = { className: ROW, style: { touchAction: "manipulation" }, "data-testid": testId } as const;
    return external ? <a href={href} {...rest}>{body}</a> : <Link href={href} prefetch={false} {...rest}>{body}</Link>;
}

/** その場で効く行、窓を開く行（ログアウト、アカウントの削除）。待つ間も言葉は替えず、回る印を足す */
export function SettingsRowButton({ title, detail, onClick, danger = false, chevron = false, busy = false, ref }: {
    title: string;
    detail?: string;
    onClick: () => void;
    danger?: boolean;
    chevron?: boolean;
    busy?: boolean;
    ref?: React.Ref<HTMLButtonElement>;
}) {
    return (
        <button ref={ref} type="button" onClick={onClick} disabled={busy} aria-busy={busy || undefined} className={ROW} style={{ touchAction: "manipulation" }}>
            <RowText title={title} detail={detail} danger={danger} />
            {busy && <ArrowPathIcon aria-hidden="true" className="h-4 w-4 shrink-0 motion-safe:animate-spin" />}
            {chevron && <ChevronRightIcon aria-hidden="true" className={ROW_MARK} />}
        </button>
    );
}

const Bone = ({ w, className = "" }: { w: string; className?: string }) => <span className={`block rounded-sm bg-surface-4 ${className}`} style={{ width: w }} />;

/** 入切の行。`loading` は今の値を読む前（名前は出し、説明とつまみは同じ場所に骨組み）。`error` は同じ行の中の、説明のすぐ下 */
export function SettingsToggleRow({ label, detail, on, disabled, onToggle, loading = false, error, testId }: {
    label: string;
    detail: string;
    on: boolean;
    disabled?: boolean;
    onToggle: () => void;
    loading?: boolean;
    error?: string | null;
    testId?: string;
}) {
    return (
        <div className="py-3 lg:min-h-[72px]" data-testid={testId}>
            <div className="flex items-center gap-4 lg:gap-6 lg:min-h-[48px]">
                <span className={TEXT}>
                    <span className={NAME}>{label}</span>
                    {loading ? (
                        // 字のまま透かして高さを合わせ、その上に骨を置く（読めたときに下の行が動かない）
                        <span aria-hidden="true" className={`${DETAIL} mt-1 leading-[18px] whitespace-pre-line text-transparent! select-none`}>
                            <span className="rounded-sm bg-surface-4 box-decoration-clone">{detail}</span>
                        </span>
                    ) : <span className={`${DETAIL} mt-1 leading-[18px] whitespace-pre-line`}>{detail}</span>}
                </span>
                {loading
                    ? <span aria-hidden="true" className="my-[6.5px] h-[31px] w-[51px] shrink-0 rounded-full bg-surface-4" />
                    : <ToggleSwitch label={label} on={on} disabled={disabled} onToggle={onToggle} />}
            </div>
            {error && <SendError message={error} className="mt-2 lg:mt-1 lg:ml-[296px]" />}
        </div>
    );
}

/** 自分の行の骨組み（顔の丸と2本の線） */
export function PersonBones({ label }: { label?: string }) {
    return (
        <div className="flex items-center gap-3 min-h-[64px]" data-testid="settings-me-bones">
            {label && <span className="sr-only">{label}</span>}
            <span className="h-11 w-11 shrink-0 rounded-full bg-surface-4" />
            <span className="flex flex-col gap-2"><Bone w="140px" className="h-[15px]" /><Bone w="90px" className="h-3" /></span>
        </div>
    );
}

/** ログインを確かめている間の、設定のはじめの4節の骨組み（中身と同じ位置）。2つ目の幅は説明のある行だけ */
export function SettingsTopBones() {
    const rows: Array<[SettingsSectionId, Array<[string, string?]>]> = [
        ["account", [["52%", "66%"], ["46%"]]], ["pro", [["50%", "72%"]]],
        ["audience", [["28%"], ["38%"]]], ["privacy", [["86%", "94%"]]],
    ];
    return (
        <div>
            {rows.map(([id, bars]) => (
                <SettingsGroup key={id} id={id}>
                    {id === "account" && <PersonBones />}
                    {bars.map(([a, b]) => (
                        <div key={a} className="flex flex-col justify-center gap-2 min-h-[54px] lg:min-h-[56px]"><Bone w={a} className="h-[14px]" />{b && <Bone w={b} className="h-[10px] lg:hidden" />}</div>
                    ))}
                </SettingsGroup>
            ))}
        </div>
    );
}

const noSubscribe = () => () => {};

/** PC の左の節の一覧。設定の頁では今の節に付いて動き、下の頁では入っている節を示す（押すと設定のその節へ） */
function SectionNav({ current, notifications }: { current: SettingsSectionId | "spy"; notifications?: boolean }) {
    const { locale } = useLocale();
    // 下の頁は自分のプロフィールを読まないので、前にこの端末で読めた答えで決める
    const hint = useSyncExternalStore(noSubscribe, readProHint, () => false);
    const spy = current === "spy";
    return (
        <nav id={NAV_ID} aria-label={locale === "en" ? "Settings sections" : "設定の節"} className="hidden lg:block -mt-3.5 lg:sticky lg:top-[calc(var(--header-h)+24px)]">
            <ul className="m-0 p-0 list-none border-l border-line">
                {SETTINGS_SECTIONS.filter((s) => s.id !== "notifications" || (notifications ?? hint)).map((s) => (
                    <li key={s.id}>
                        <Link href={`${spy ? "" : ROUTES.SETTINGS}#${anchorOf(s.id)}`} prefetch={false} aria-current={!spy && s.id === current ? "true" : undefined}
                              className="flex items-center min-h-[44px] px-4 -ml-px text-[15px] leading-5 text-text-2 no-underline hover:text-white transition-colors aria-[current]:text-accent aria-[current]:font-semibold aria-[current]:shadow-[inset_2px_0_0_var(--color-accent)] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">
                            {locale === "en" ? s.en : s.ja}
                        </Link>
                    </li>
                ))}
            </ul>
        </nav>
    );
}

/** 下の頁の「保存する」。長い一覧でも押せるよう、送っても上の帯のすぐ下に残す */
export type SettingsSave = {
    label: string;
    onPress: () => void;
    disabled?: boolean;
    busy?: boolean;
    /** 送ったあとの帯に出す1行（保存していない数か、保存できない訳） */
    note?: string;
    failed?: boolean;
};

function SaveButton({ save, className }: { save: SettingsSave; className: string }) {
    const off = save.disabled || save.busy;
    return (
        <button type="button" onClick={off ? undefined : save.onPress} aria-disabled={off || undefined} aria-busy={save.busy || undefined}
                className={`shrink-0 inline-flex items-center justify-center gap-2 rounded-full bg-accent-fill text-ink font-semibold hover:brightness-110 aria-disabled:opacity-50 aria-disabled:cursor-default aria-disabled:hover:brightness-100 transition focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white ${className}`}
                style={{ touchAction: "manipulation" }}>
            {save.busy && <ArrowPathIcon aria-hidden="true" className="h-[18px] w-[18px] motion-safe:animate-spin" />}
            {save.label}
        </button>
    );
}

function SaveNote({ save, className = "" }: { save: SettingsSave; className?: string }) {
    return (
        <p className={`m-0 flex items-start gap-2 text-sm whitespace-pre-line [word-break:auto-phrase] ${save.failed ? "text-danger" : "text-accent"} ${className}`}>
            {save.failed && <ExclamationTriangleIcon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />}<span>{save.note}</span>
        </p>
    );
}

/** 「設定に戻る」と「保存する」の帯の高さ */
const BAR_H = 56;

/** `ref` の要素が、上の帯の下へ送られて見えなくなったか */
function usePassed(ref: React.RefObject<HTMLElement | null>, on: boolean): boolean {
    const [passed, setPassed] = useState(false);
    useEffect(() => {
        if (!on) return;
        const check = () => {
            const bottom = ref.current?.getBoundingClientRect().bottom;
            const header = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
            setPassed(window.scrollY > 0 && bottom !== undefined && bottom <= header + BAR_H);
        };
        window.addEventListener("scroll", check, { passive: true });
        window.addEventListener("resize", check);
        return () => { window.removeEventListener("scroll", check); window.removeEventListener("resize", check); };
    }, [ref, on]);
    return passed;
}

/**
 * 設定と、その下の頁の入れ物。
 *
 * - **門はログインだけ見る**（`useMemberGate` を使わない。投稿権限の付かなかった人にも退会とパスワードの変更は要る）
 * - 確かめている間は、戻る道と題と1文を同じ位置に先に出し、その下だけ骨組み。**事前描画で焼かれるのはこの枝**
 * - ログインしていない人には、何も言わずに移さず案内を出す（`GuestNotice`）
 */
export function SettingsShell({ title, lead, section, notifications, guest, save, guestNote, bones, children, testId = "settings-shell" }: {
    title: string;
    /** 題のすぐ下の、何の頁かの1文 */
    lead?: string;
    /** 左の一覧の今の節。`spy` は設定の頁。無ければ一覧を出さない */
    section?: SettingsSectionId | "spy";
    /** 「通知」の節があるか（左の一覧に出すか）。設定の頁だけが渡す */
    notifications?: boolean;
    /** ログインしていない人への案内の1文目 */
    guest: string;
    guestNote?: string;
    save?: SettingsSave;
    /** 確かめている間の骨組み */
    bones?: React.ReactNode;
    children?: React.ReactNode;
    testId?: string;
}) {
    const { isAuthenticated, loading } = useAuth();
    const { locale } = useLocale();
    const en = locale === "en";
    const top = section === "spy";
    const headRef = useRef<HTMLElement | null>(null);
    const showSave = !!save && !loading && isAuthenticated;
    const passed = usePassed(headRef, showSave);

    if (!loading && !isAuthenticated) {
        return <main className={SPOT_FRAME}><GuestNotice title={title} message={guest} note={guestNote} locale={locale} /></main>;
    }
    const back = top ? (en ? "Back to Home" : "ホームに戻る") : (en ? "Back to Settings" : "設定に戻る");
    const body = loading ? <LoadingState kind="rows" bones={bones} locale={en ? "en" : "ja"} /> : children;
    return (
        <main className={`${SPOT_FRAME} lg:pb-[72px]`} data-testid={loading ? undefined : testId}>
            {showSave ? (
                <>
                    {/* スマホは戻る道と「保存する」が同じ帯。PC は題の右に置き、題が隠れたら帯を出す */}
                    <div className="lg:hidden sticky top-[var(--header-h)] z-30 -mx-4 px-4 sm:-mx-6 sm:px-6 bg-bg border-b border-line" data-testid="settings-save-bar">
                        <div className="flex items-center justify-between gap-3" style={{ minHeight: BAR_H }}>
                            <BackLink href={ROUTES.SETTINGS}>{back}</BackLink>
                            <SaveButton save={save} className="min-h-[44px] px-5 text-[15px]" />
                        </div>
                        {passed && save.note && <SaveNote save={save} className="pb-2.5" />}
                    </div>
                    <BackLink href={ROUTES.SETTINGS} className="hidden lg:flex">{back}</BackLink>
                    {passed && (
                        <div className="hidden lg:block fixed inset-x-0 top-[var(--header-h)] z-30 bg-bg border-b border-line">
                            <div className={`${PAGE_BOX} flex items-center gap-6 py-2`}>
                                <BackLink href={ROUTES.SETTINGS} className="lg:h-11!">{back}</BackLink>
                                <p className="m-0 min-w-0 flex-1 truncate font-serif font-bold text-lg text-white">{title}</p>
                                {save.note && <SaveNote save={save} />}
                                <SaveButton save={save} className="min-h-[44px] min-w-[160px] px-5 text-[15px]" />
                            </div>
                        </div>
                    )}
                </>
            ) : <BackLink href={top ? ROUTES.HOME : ROUTES.SETTINGS}>{back}</BackLink>}
            <header ref={headRef} className={`${showSave ? "pt-5 lg:flex lg:items-end lg:justify-between lg:gap-8" : "pt-2"} lg:pt-0 lg:pb-6 lg:border-b lg:border-line`}>
                <div className="min-w-0">
                    <h1 className="m-0 font-serif font-bold text-3xl lg:text-4xl text-white [word-break:auto-phrase]">{title}</h1>
                    {lead && <p className="m-0 mt-2 text-sm lg:text-base text-text-2 text-pretty [word-break:auto-phrase]">{lead}</p>}
                </div>
                {showSave && <SaveButton save={save} className="hidden! lg:inline-flex! min-h-[50px] min-w-[160px] px-6 text-[16px]" />}
            </header>
            {section ? (
                <div className="mt-6 lg:mt-10 lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:items-start lg:gap-16">
                    <SectionNav current={section} notifications={notifications} />
                    <div className="min-w-0">{body}</div>
                    {/* 中身が出てから節を探す。「通知」の節は後から足されるので、増えたら探し直す */}
                    {top && !loading && <TocSpy key={String(notifications)} navId={NAV_ID} fromTop />}
                </div>
            ) : <div className="mt-6 lg:mt-10">{body}</div>}
        </main>
    );
}

/** 人の一覧（ブロックした人、親しい友達）。スマホは1列、PC は2列。行は 64 で下に線 */
export const PEOPLE_LIST = "m-0 p-0 list-none lg:grid lg:grid-cols-2 lg:gap-x-8";

/** 名前と @名。名前を出せない人（退会など）は `quiet` */
export function PersonLines({ name, sub, quiet }: { name: string; sub?: string; quiet?: boolean }) {
    return (
        <span className="flex-1 min-w-0 flex flex-col">
            <span className={`truncate text-base font-semibold leading-5 ${quiet ? "text-text-3" : "text-white"}`}>{name}</span>
            {sub && <span className="truncate text-xs text-text-3">{sub}</span>}
        </span>
    );
}

/** 人の行の骨組み。右は押す所の形 */
export function PeopleBones({ right }: { right: string }) {
    const bone = "bg-white/6";
    return (
        <div className="lg:grid lg:grid-cols-2 lg:gap-x-8">
            {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex items-center gap-3 min-h-[64px] border-b border-line">
                    <span className={`${bone} h-11 w-11 rounded-full shrink-0`} />
                    <span className="flex-1 flex flex-col gap-2"><span className={`${bone} h-3.5 w-2/5 rounded`} /><span className={`${bone} h-3 w-3/5 rounded`} /></span>
                    <span className={`${bone} ${right} rounded-full shrink-0`} />
                </div>
            ))}
        </div>
    );
}
