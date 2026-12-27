"use client";

/**
 * **設定とその下の頁の部品**（板 Settings・2026-12-26）。
 *
 *     頁     「（どこ）に戻る」→ 題（明朝 26/32、PC 32/38）→ 何の頁かの1文。PC は下に線、左 240 に節の一覧、右に中身
 *     節     真鍮の眉ラベル（右へ消える線）→ 12 → 札。節の間 32（PC 40）
 *     行     スマホは高さ 64 で名前の下に説明（12）、PC は高さ 56 で右の列に説明（13）
 *
 * - 行の絵は出さない。危ない行（アカウントの削除）は名前だけ danger
 * - 下の頁（ブロックした人など）も同じ入れ物（`SettingsShell`）で組む
 */

import React from "react";
import Link from "next/link";
import { ArrowPathIcon, ArrowTopRightOnSquareIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import { useAuth } from "../../auth/context";
import { useLocale } from "../../i18n/context";
import { BackLink, Switch } from "../../components/formParts";
import GuestNotice from "../../components/GuestNotice";
import SendError from "../../components/SendError";
import { LoadingState } from "../../components/StateViews";
import TocSpy from "../../components/TocSpy";
import { CARD } from "../../components/rowStyles";
import { SPOT_FRAME } from "../../components/spotListShape";
import { ROUTES } from "../../../lib/routes";

/** 節の順（iOS の新しい設定の順。「旅の準備」は Web だけ）。PC の左の一覧と、頁の節の見出しで共用 */
export const SETTINGS_SECTIONS = [
    { id: "account", ja: "アカウント", en: "Account" },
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

const ROW = "flex items-center gap-3 lg:gap-6 min-h-[64px] lg:min-h-[56px] py-2.5 lg:py-0 w-full text-left no-underline text-white hover:text-white/80 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50 disabled:cursor-default";
const ROW_MARK = "h-4 w-4 shrink-0 text-text-3";
/** 名前と説明の並び（スマホは上下、PC は 272 と残り） */
const TEXT = "flex-1 min-w-0 lg:flex lg:items-center lg:gap-6";
const NAME = "block text-base lg:w-[272px] lg:shrink-0";
const DETAIL = "block text-xs text-text-3 lg:mt-0 lg:flex-1 lg:min-w-0 lg:text-sm lg:text-text-2 text-pretty [word-break:auto-phrase]";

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

/** ほかの頁へ行く行。**先読みしない**（本人だけの画面・`linkPrefetch.test.ts`） */
export function SettingsRowLink({ href, title, detail, testId, external }: {
    href: string;
    title: string;
    detail: string;
    testId?: string;
    /** `mailto:` など、サイトの中の頁ではない行き先 */
    external?: boolean;
}) {
    const body = (
        <>
            <span className={TEXT}><span className={NAME}>{title}</span><span className={`${DETAIL} mt-0.5`}>{detail}</span></span>
            {external ? <ArrowTopRightOnSquareIcon aria-hidden="true" className={ROW_MARK} /> : <ChevronRightIcon aria-hidden="true" className={ROW_MARK} />}
        </>
    );
    const rest = { className: ROW, style: { touchAction: "manipulation" }, "data-testid": testId } as const;
    return external ? <a href={href} {...rest}>{body}</a> : <Link href={href} prefetch={false} {...rest}>{body}</Link>;
}

/** その場で効く行、窓を開く行（ログアウト、アカウントの削除）。待つ間も言葉は替えず、回る印を足す */
export function SettingsRowButton({ title, detail, onClick, danger = false, chevron = false, busy = false, ref }: {
    title: string;
    detail: string;
    onClick: () => void;
    danger?: boolean;
    chevron?: boolean;
    busy?: boolean;
    ref?: React.Ref<HTMLButtonElement>;
}) {
    return (
        <button ref={ref} type="button" onClick={onClick} disabled={busy} aria-busy={busy || undefined} className={ROW} style={{ touchAction: "manipulation" }}>
            <span className={TEXT}><span className={`${NAME} ${danger ? "text-danger" : ""}`}>{title}</span><span className={`${DETAIL} mt-0.5`}>{detail}</span></span>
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
                    : <Switch label={label} on={on} disabled={disabled} onToggle={onToggle} />}
            </div>
            {error && <SendError message={error} className="mt-2 lg:mt-1 lg:ml-[296px]" />}
        </div>
    );
}

/** ログインを確かめている間の、設定のはじめの4節の骨組み（中身と同じ位置） */
export function SettingsTopBones() {
    const rows: Array<[SettingsSectionId, Array<[string, string]>]> = [
        ["account", [["52%", "66%"], ["46%", "78%"]]], ["pro", [["50%", "72%"]]],
        ["audience", [["28%", "84%"], ["38%", "70%"]]], ["privacy", [["86%", "94%"]]],
    ];
    return (
        <div>
            {rows.map(([id, bars]) => (
                <SettingsGroup key={id} id={id}>
                    {bars.map(([a, b]) => (
                        <div key={a} className="flex flex-col justify-center gap-2 min-h-[64px] lg:min-h-[56px]"><Bone w={a} className="h-[14px]" /><Bone w={b} className="h-[10px] lg:hidden" /></div>
                    ))}
                </SettingsGroup>
            ))}
        </div>
    );
}

/** PC の左の節の一覧。設定の頁では今の節に付いて動き、下の頁では入っている節を示す（押すと設定のその節へ） */
function SectionNav({ current }: { current: SettingsSectionId | "spy" }) {
    const { locale } = useLocale();
    const spy = current === "spy";
    return (
        <nav id={NAV_ID} aria-label={locale === "en" ? "Settings sections" : "設定の節"} className="hidden lg:block -mt-3.5 lg:sticky lg:top-[calc(var(--header-h)+24px)]">
            <ul className="m-0 p-0 list-none border-l border-line">
                {SETTINGS_SECTIONS.map((s) => (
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

/**
 * 設定と、その下の頁の入れ物。
 *
 * - **門はログインだけ見る**（`useMemberGate` を使わない。投稿権限の付かなかった人にも退会とパスワードの変更は要る）
 * - 確かめている間は、戻る道と題と1文を同じ位置に先に出し、その下だけ骨組み。**事前描画で焼かれるのはこの枝**
 * - ログインしていない人には、何も言わずに移さず案内を出す（`GuestNotice`）
 */
export function SettingsShell({ title, lead, section, guest, guestNote, bones, children, testId = "settings-shell" }: {
    title: string;
    /** 題のすぐ下の、何の頁かの1文 */
    lead: string;
    /** 左の一覧の今の節。`spy` は設定の頁。無ければ一覧を出さない */
    section?: SettingsSectionId | "spy";
    /** ログインしていない人への案内の1文目 */
    guest: string;
    guestNote?: string;
    /** 確かめている間の骨組み */
    bones?: React.ReactNode;
    children?: React.ReactNode;
    testId?: string;
}) {
    const { isAuthenticated, loading } = useAuth();
    const { locale } = useLocale();
    const en = locale === "en";
    const top = section === "spy";

    if (!loading && !isAuthenticated) {
        return <main className={SPOT_FRAME}><GuestNotice title={title} message={guest} note={guestNote} locale={locale} /></main>;
    }
    const body = loading ? <LoadingState kind="rows" bones={bones} locale={en ? "en" : "ja"} /> : children;
    return (
        <main className={`${SPOT_FRAME} lg:pb-[72px]`} data-testid={loading ? undefined : testId}>
            <BackLink href={top ? ROUTES.HOME : ROUTES.SETTINGS}>
                {top ? (en ? "Back to Home" : "ホームに戻る") : (en ? "Back to Settings" : "設定に戻る")}
            </BackLink>
            <header className="pt-2 lg:pt-0 lg:pb-6 lg:border-b lg:border-line">
                <h1 className="m-0 font-serif font-bold text-3xl lg:text-4xl text-white [word-break:auto-phrase]">{title}</h1>
                <p className="m-0 mt-2 text-sm lg:text-base text-text-2 text-pretty [word-break:auto-phrase]">{lead}</p>
            </header>
            {section ? (
                <div className="mt-6 lg:mt-10 lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:items-start lg:gap-16">
                    <SectionNav current={section} />
                    <div className="min-w-0">{body}</div>
                    {/* 中身が出てから節を探す */}
                    {top && !loading && <TocSpy navId={NAV_ID} fromTop />}
                </div>
            ) : <div className="mt-6 lg:mt-10">{body}</div>}
        </main>
    );
}
