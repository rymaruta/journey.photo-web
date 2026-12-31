"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
    HomeIcon, MagnifyingGlassIcon, MapIcon, UserIcon,
} from "@heroicons/react/24/outline";
import {
    HomeIcon as HomeSolid, MagnifyingGlassIcon as SearchSolid,
    MapIcon as MapSolid, UserIcon as UserSolid,
} from "@heroicons/react/24/solid";
import { ROUTES, loginWithNext } from "../../lib/routes";
import { useAuth } from "../auth/context";
import { useLocale } from "../i18n/context";
import { useBottomBarHeight } from "../../lib/hooks/useBottomBarHeight";
import PostSheet from "./PostSheet";
import { track, type NavDest } from "../../lib/utils/analytics";
import { registerPostEntry, type PostEntryArea } from "../../lib/utils/postEntry";

/**
 * 画面下の5つのタブ（ホーム／探す／投稿／マップ／マイページ）。**文言は iOS の `L("…")` に揃える**。
 *
 * **見えるのは幅 1024 未満だけ**（owner 判断）。**部品は PC でも載せたまま**——投稿の2択（`PostSheet`）をここが持ち、
 * 上の帯からも `openPostEntry` で開く。寸法と字は px（押せる面は 44px 以上）。
 *
 * **高さは `--bottom-bar-h` に出す**（`useBottomBarHeight`）。下の隙間と safe-area を含めた実寸なので、
 * 読み手は safe-area を自分で足してはいけない。
 *
 * **形は「浮いたカプセル」**（owner の決定・iOS の `Main.dc.html`・`docs/ios-alignment-2026-09-27.md` §7）。
 * **帯の外側（左右と下の隙間）は押せないようにする**（`pointer-events-none`）——見えている写真やリンクが押せなくなる。
 * **全画面のものより後ろに置く**（z-40。拡大表示は z-50、ストーリーは z-[90]）
 */

/** どのタブを光らせるか。「投稿」は行き先ではないので持たない */
type TabKey = "home" | "search" | "map" | "me";

/**
 * パスからタブを決める。**行き先が1つとは限らない**（マイページは静的とクエリ版の2形があり、設定や下書きも含む）。
 * **人のページは、自分のときだけ「マイページ」。** `/users/search` は「探す」。
 * 綴りではなく `ROUTES` の値と前置きで見る
 */
export function activeTab(pathname: string, who: { myId?: string | null; profileId?: string | null } = {}): TabKey | null {
    if (pathname === ROUTES.HOME) return "home";
    if (pathname === ROUTES.SEARCH || pathname === ROUTES.USER_SEARCH) return "search";
    if (pathname === ROUTES.MAP) return "map";
    if (pathname === "/users" || pathname.startsWith("/users/")) {
        const viewed = pathname === "/users" ? who.profileId : safeDecode(pathname.slice("/users/".length).replace(/\/$/, ""));
        return who.myId && viewed && viewed === who.myId ? "me" : null;
    }
    if (pathname.startsWith("/user/")) return "me";
    // 自分だけの一覧（マイページから開く頁）。ログインしていなければ、どのタブでもない（板 Trips_changes の8・Saved_spots_sp）
    if (who.myId && MY_PAGES.test(pathname)) return "me";
    return null;
}
/** 行きたい場所（と地図）、保存した写真、いいねした写真、旅行プラン */
const MY_PAGES = /^\/(saved-spots|saves|favorites|trips)(\/|$)/;

/**
 * **タブの無いページでは、来た元のタブのまま光らせる**（iOS と同じ）。
 *
 * ただし**他人のページでは「マイページ」を光らせない**（owner）し、**消したことを状態に残す**
 * （戻り値をそのまま次の `lastTab` にする。表示だけで消すと、その人の写真へ進んだときまた光る）。
 * **ログインしていなければ「マイページ」を持ち越さない**。
 *
 * 直さない近い筋: 履歴の「戻る」では、来たときのタブではなく最後に通ったタブが光る
 */
export function nextTab(
    pathname: string,
    who: { myId?: string | null; profileId?: string | null },
    lastTab: TabKey | null,
): TabKey | null {
    const routeTab = activeTab(pathname, who);
    if (routeTab) return routeTab;
    if (lastTab !== "me") return lastTab;
    const isPeoplePage = (pathname === "/users" || pathname.startsWith("/users/")) && pathname !== ROUTES.USER_SEARCH;
    return isPeoplePage || !who.myId ? null : "me";
}

/**
 * **写真の頁（スマホ）では、下へ送ると帯を隠し、上へ戻すと出す**（owner 判断・#625）。頁の上の方では必ず出す。
 * **`--bottom-bar-h` は変えない**——頁の高さが変わり、いちばん下で送りが跳ねて出し入れを繰り返す
 */
export const BAR_SHOW_TOP = 80;
export const BAR_SCROLL_DELTA = 6;
export function hidesBarOnScroll(pathname: string): boolean {
    return READING_PAGES.test(pathname);
}
/**
 * 下へ送ると帯を隠す頁。**読む頁だけ**（2026-12-15・Web 版のレビュー「下のナビがほぼ全頁で本文に重なる」）。
 * 写真（2026-11-15 から）に加えて、観光スポットとその一覧、構図、学ぶ、日の出と日の入り、タグ・撮影地・カテゴリ・機材の一覧。
 * ホーム（日本地図の札が帯の上に留まる）、マップ、投稿や編集の画面（帯の上に固定の段を持つ）は今のまま
 */
const READING_PAGES = /^\/(photo|spots|composition|learn|today|tag|location|category|camera)(\/|$)/;
/**
 * **ログインと新規登録の頁では帯を出さない**（iPhone でパスワードの欄とボタンが帯の裏に入る・owner の写真）。
 * 要素は残して隠す（`hidden`）——高さが 0 になり、`body` の下の余白も消える
 */
export function hidesBarOnPage(pathname: string): boolean {
    return /^\/(login|signup)\/?$/.test(pathname);
}
/** 前の位置 `prevY` から `y` へ送ったときに、帯を隠すか。小さな揺れ（`BAR_SCROLL_DELTA` 以下）では今のまま */
export function nextBarHidden(prevY: number, y: number, hidden: boolean): boolean {
    if (y < BAR_SHOW_TOP) return false;
    const dy = y - prevY;
    if (dy > BAR_SCROLL_DELTA) return true;
    if (dy < -BAR_SCROLL_DELTA) return false;
    return hidden;
}

function useHideOnScroll(active: boolean): [boolean, () => void] {
    const [hidden, setHidden] = React.useState(false);
    React.useEffect(() => {
        if (!active || typeof window === "undefined") { setHidden(false); return; }
        const phone = window.matchMedia?.("not all and (min-width: 64rem)");
        let lastY = window.scrollY;
        let frame = 0;
        const onScroll = () => {
            if (frame) return;
            frame = window.requestAnimationFrame(() => {
                frame = 0;
                const y = window.scrollY;
                if (phone && !phone.matches) { setHidden(false); lastY = y; return; }
                setHidden((h) => {
                    const next = nextBarHidden(lastY, y, h);
                    // 揺れのあいだは基準を動かさない（ゆっくり送っても溜まって判定できる）
                    if (Math.abs(y - lastY) > BAR_SCROLL_DELTA || y < BAR_SHOW_TOP) lastY = y;
                    return next;
                });
            });
        };
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => {
            window.removeEventListener("scroll", onScroll);
            if (frame) window.cancelAnimationFrame(frame);
            setHidden(false);
        };
    }, [active]);
    const show = React.useCallback(() => setHidden(false), []);
    return [hidden, show];
}

function safeDecode(s: string): string | null {
    try { return decodeURIComponent(s); } catch { return null; }
}

export default function BottomNav() {
    const pathname = usePathname() || "/";
    const router = useRouter();
    const { isAuthenticated, userId, loading } = useAuth();
    const { locale } = useLocale();
    const barRef = React.useRef<HTMLElement | null>(null);
    /** 投稿の2択を開いたボタン（下のタブ・上の帯・☰）。閉じたらここへフォーカスを戻す */
    const postBtnRef = React.useRef<HTMLElement | null>(null);
    const [sheetOpen, setSheetOpen] = React.useState(false);

    useBottomBarHeight(barRef);
    const [barHidden, showBar] = useHideOnScroll(hidesBarOnScroll(pathname));
    const offPage = hidesBarOnPage(pathname);

    // **画面が変わったら閉じる**（この部品は常駐するので、遷移では外れない。形は `HeaderNav` と同じ）。
    // `開いている = (開いたパス === 今のパス)` とは書かない——離れて戻ると、触っていないのに開き直す
    const [seenPath, setSeenPath] = React.useState(pathname);
    if (seenPath !== pathname) {
        // 描画のときに1回だけ閉じる（React が「props が変わったら state を
        // 調整する」形として挙げているやり方。effect で setState すると連鎖描画）
        setSeenPath(pathname);
        if (sheetOpen) setSheetOpen(false);
    }

    // **クエリだけ変わる移動（`/users?id=A` → `?id=B`）は、ここでは聞かない。**
    // `PostSheet` が開いている間だけ自分で `popstate` を聞いて閉じる
    // （`PostSheet.tsx:67`）。ここにも置くと二重になり、片方を壊しても
    // 観測できなくなる（`bf3df612`「二重の守りは1本にする」）。
    // 一度書いて、変異テストで素通りして気づいた。

    const openPost = React.useCallback((area: PostEntryArea, el: HTMLElement | null) => {
        postBtnRef.current = el;
        // **投稿できない人はログインへ。** タブは5つとも出したまま——
        // 中央が欠けるとバーの形が崩れる。権限が無い人の事情は
        // `useMemberGate` が投稿画面で出す（同じ文言を2か所に書かない）。
        // 来た理由（`upload`）も運ぶ——無いとログイン画面が投稿の説明ではなく汎用の1行を出す（2026-12-23）
        // 頁の中のボタン（アーカイブの0件）は、帯やメニューの数に混ぜない
        if (area !== "page") track("nav_click", { area, dest: "post" });
        if (!isAuthenticated) {
            router.push(loginWithNext(ROUTES.UPLOAD, "upload"));
            return;
        }
        setSheetOpen(true);
    }, [isAuthenticated, router]);

    // 上の帯と ☰（PC）の「投稿」もここで開く
    React.useEffect(() => registerPostEntry(openPost), [openPost]);

    const closePost = React.useCallback(() => setSheetOpen(false), []);

    // クエリ版（`/users?id=`）の見ている人。`useSearchParams` はルートレイアウトでは使わない
    // （`HeaderNav` と同じ理由・静的書き出し全体に響く）。描画中に `location` を読むと
    // 書き出しの HTML と食い違うので、載ったあとと履歴の移動で読む
    const [profileId, setProfileId] = React.useState<string | null>(null);
    React.useEffect(() => {
        if (pathname !== "/users") { setProfileId(null); return; }
        const read = () => setProfileId(new URLSearchParams(window.location.search).get("id"));
        read();
        window.addEventListener("popstate", read);
        return () => window.removeEventListener("popstate", read);
    }, [pathname]);

    const who = { myId: isAuthenticated ? userId : null, profileId };
    // 直前に光っていたタブ（`nextTab` の注記）。描画のときに合わせる（上の `seenPath` と同じ形）
    const routeTab = activeTab(pathname, who);
    const [lastTab, setLastTab] = React.useState<TabKey | null>(routeTab);
    const current = nextTab(pathname, who, lastTab);
    if (current !== lastTab) setLastTab(current);
    // ストーリーのバーが在るのは、ホームと自分の頁（`/users/<自分>`）だけ。`/user/…` も "me" だがバーは無い
    // **聞かれた時の URL で答える**: `/users?id=自分` → `/users?id=他人` のリンクの移動では `profileId` が古いまま
    const storyBarHere = () => {
        const tab = activeTab(pathname, { ...who, profileId: new URLSearchParams(window.location.search).get("id") });
        return tab === "home" || (tab === "me" && !pathname.startsWith("/user/"));
    };
    const me = isAuthenticated && userId ? ROUTES.USER_PROFILE(userId) : ROUTES.LOGIN;

    // **未ログインの人には「ログイン」と書く**（2026-11-09 owner「任せる」・入口の案A）。以前は「マイページ」と書いて
    // ログインへ行っていた。**判定中（`loading`）は「マイページ」のまま**——ログイン済みの人に毎回「ログイン」が
    // 一瞬見えるのを避ける（`HeaderNav` の「判定中は出し分けない」と同じ考え）。行き先は変えない。
    const meIsLogin = !isAuthenticated && !loading;
    const items: Array<{
        key: TabKey; href: string; label: string; dest: NavDest;
        Outline: typeof HomeIcon; Solid: typeof HomeSolid;
    }> = [
        { key: "home", href: ROUTES.HOME, label: locale === "en" ? "Home" : "ホーム", dest: "home", Outline: HomeIcon, Solid: HomeSolid },
        { key: "search", href: ROUTES.SEARCH, label: locale === "en" ? "Search" : "探す", dest: "search", Outline: MagnifyingGlassIcon, Solid: SearchSolid },
        { key: "map", href: ROUTES.MAP, label: locale === "en" ? "Map" : "マップ", dest: "map", Outline: MapIcon, Solid: MapSolid },
        { key: "me", href: me, label: meIsLogin ? (locale === "en" ? "Log in" : "ログイン") : (locale === "en" ? "My Page" : "マイページ"), dest: me === ROUTES.LOGIN ? "login" : "me", Outline: UserIcon, Solid: UserSolid },
    ];

    // カプセルの中の1マス。選んでいるマスは真鍮＋黒55%の丸い面（`Tab`）
    const cell = "flex flex-col items-center justify-center gap-[2px] rounded-full min-h-[44px]";
    const labelStyle: React.CSSProperties = { fontSize: "12px", lineHeight: "14px", letterSpacing: "0.02em", whiteSpace: "nowrap" };
    const iconStyle: React.CSSProperties = { width: "22px", height: "22px" };

    return (
        <>
            <nav
                ref={barRef}
                aria-label={locale === "en" ? "Main" : "メインメニュー"}
                // 帯そのものは透明で押せない。**下の隙間は safe-area と大きい方**
                // （ホーム画面から起動した iPhone ではホームインジケーターの上に乗る）
                // 写真の頁（スマホ）で読んでいるあいだは下へ隠す（`useHideOnScroll`）。キーボードで中へ入ったら出す
                // ログインと新規登録の頁では出さない（`hidesBarOnPage`）
                hidden={offPage}
                className={`pointer-events-none fixed inset-x-0 bottom-0 z-40 lg:hidden transition-transform duration-200 ease-out motion-reduce:transition-none ${offPage ? "hidden" : ""}`}
                data-hidden={barHidden && !sheetOpen ? "true" : undefined}
                onFocusCapture={showBar}
                style={{
                    transform: barHidden && !sheetOpen ? "translateY(calc(100% + 8px))" : undefined,
                    paddingBottom: "max(22px, env(safe-area-inset-bottom, 0px))",
                    paddingLeft: "calc(16px + env(safe-area-inset-left, 0px))",
                    paddingRight: "calc(16px + env(safe-area-inset-right, 0px))",
                }}
            >
                <div
                    // 広い画面で間延びしないよう、端末の幅ほどで止める
                    className="tabbar-capsule pointer-events-auto relative z-[1] mx-auto grid max-w-[480px] grid-cols-5 rounded-full ring-1 ring-white/14 shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
                    style={{ height: "62px", padding: "4px" }}
                >
                    {items.slice(0, 2).map((it) => (
                        <Tab key={it.key} item={it} active={current === it.key} here={routeTab === it.key} cell={cell} labelStyle={labelStyle} iconStyle={iconStyle} />
                    ))}

                    {/* 「投稿」は行き先ではなく2択のシートを開く（`PostSheet`）。
                        アイコンは iOS と同じ「角丸の四角に＋」 */}
                    <button
                        type="button"
                        onClick={(e) => openPost("tab", e.currentTarget)}
                        aria-haspopup="dialog"
                        aria-expanded={sheetOpen}
                        className={`${cell} text-white/72 hover:text-white transition-colors`}
                        style={{ touchAction: "manipulation" }}
                    >
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                             strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" style={iconStyle}>
                            <rect x="3" y="3" width="18" height="18" rx="5" />
                            <path d="M12 8v8M8 12h8" />
                        </svg>
                        <span style={labelStyle}>{locale === "en" ? "Post" : "投稿"}</span>
                    </button>

                    {items.slice(2).map((it) => (
                        <Tab key={it.key} item={it} active={current === it.key} here={routeTab === it.key} cell={cell} labelStyle={labelStyle} iconStyle={iconStyle} />
                    ))}
                </div>
                {/* **帯の後ろを地の色で塗る**（owner「再表示時に本文へ重なる」）。高さは帯と同じ。
                    上へはみ出させない——帯のすぐ上に貼る物（コメントの欄、投稿のボタン）を隠さない */}
                <div aria-hidden="true" data-testid="tabbar-scrim"
                     className="tabbar-scrim pointer-events-none absolute inset-0" />
            </nav>

            {sheetOpen && <PostSheet onClose={closePost} locale={locale} restoreRef={postBtnRef} storyBarHere={storyBarHere} />}
        </>
    );
}

/** 選んでいるタブの1マス（真鍮の字と絵・黒55%の丸い面）。試験が比を計算するので名前で出す */
export const TAB_CELL_ON = "bg-black/55 text-accent";

function Tab({ item, active, here, cell, labelStyle, iconStyle }: {
    item: { key: TabKey; href: string; label: string; dest: NavDest; Outline: typeof HomeIcon; Solid: typeof HomeSolid };
    active: boolean;
    /** このタブの行き先そのものに居る。来た元のタブとして光っているだけのときは false（`aria-current` を付けない） */
    here: boolean;
    cell: string;
    labelStyle: React.CSSProperties;
    iconStyle: React.CSSProperties;
}) {
    const Icon = active ? item.Solid : item.Outline;
    return (
        <Link
            href={item.href}
            // **公開ページに常駐するので先読みしない**（`d8884430`）。
            // 静的書き出しなので先読みが引くのは行き先の HTML と `.txt` で、
            // どちらも `no-cache` で配る＝画面に出入りするたび落とし直す
            prefetch={false}
            aria-current={here ? "page" : undefined}
            onClick={() => track("nav_click", { area: "tab", dest: item.dest })}
            // **選んでいないタブは白72%**（カプセルは写真が透けるので、白60%だと明るい写真の上で読めない）。
            // **選択中は真鍮＋黒55%の丸い面**（iOS v2・owner「白より真鍮」）。
            // 🔴 面は白7%（板の値）ではなく黒55%——真っ白な写真の上で 2.78:1 しか無い（`BottomNav.test.tsx` が計算する）
            className={`${cell} transition-colors ${active ? TAB_CELL_ON : "text-white/72 hover:text-white"}`}
            style={{ touchAction: "manipulation" }}
        >
            <Icon aria-hidden="true" style={iconStyle} />
            {/* 選択中は太字（案B「浮いたカプセル」の選択中＝600）。白と形だけだと、
                PC でカーソルを載せたタブと見分けにくい */}
            <span style={active ? { ...labelStyle, fontWeight: 600 } : labelStyle}>{item.label}</span>
        </Link>
    );
}
