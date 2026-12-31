"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { lockBodyScroll, unlockBodyScroll } from "@/lib/utils/scrollLock";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import {
    XMarkIcon, Bars3Icon, PlusIcon, ChevronRightIcon, MapPinIcon, UsersIcon, BookOpenIcon, QuestionMarkCircleIcon,
    RectangleStackIcon, HeartIcon, BookmarkIcon, ChatBubbleOvalLeftIcon,
} from "@heroicons/react/24/outline";
import { useAuth } from "../auth/context";
import { useLocale } from "../i18n/context";
import { log } from "../../lib/utils/log";
import { track, type NavDest } from "../../lib/utils/analytics";
import { ROUTES } from "../../lib/routes";
import dynamic from "next/dynamic";
import { HEADER_ICON_BTN, HEADER_ICON_BTN_STYLE, HEADER_ICON_STYLE } from "./headerIcon";
import { useFocusTrap } from "../../lib/hooks/useFocusTrap";
import HeaderAppLink, { useAppIPhone } from "./HeaderAppLink";
import HeaderMessagesLink from "./HeaderMessagesLink";
import WantFlagIcon from "./WantFlagIcon";
import { HEADER_PRESS_ATTR, useCloseOnHeaderPress } from "../../lib/hooks/useCloseOnHeaderPress";
import { useIsWide } from "../../lib/hooks/useIsWide";
import { openPostEntry } from "../../lib/utils/postEntry";
import { useDmInbox } from "../../lib/hooks/useDmInbox";

/**
 * **お知らせのベルは、ログインしている人のときだけ読み込む**（2026-11-11 判断・札 journey.photo-ios#527）。
 * 描くのは `isAuthenticated` のときだけ（下）なのに、部品（約1,100行・一覧・タブ・フォロー返し）は全員の最初の JS に
 * 入っていた。検索から来る人の大半はログインしていない。`ssr: false`——最初の HTML ではログインが分からず、もともと描かない
 */
//
// **読み込みの間も 44px の席を取る**（`loading`）。席が無いと、ベルが届いた瞬間に隣の ☰ が左へ 44px 動く
const NotificationsBell = dynamic(() => import("./NotificationsBell"), {
    ssr: false,
    loading: () => <span aria-hidden="true" data-testid="bell-placeholder" className="inline-block shrink-0" style={{ width: HEADER_ICON_BTN_STYLE.minWidth, height: HEADER_ICON_BTN_STYLE.minHeight }} />,
});

// キーボードの輪は**真鍮・内側**。パネルが `overflow` で切るので、外側に出すと輪の外半分が欠ける
const MENU_ITEM = "block px-4 py-3.5 whitespace-nowrap text-base transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";

/** ☰ の中の1行（PC の板） */
function MenuItem({ children, ...button }: React.ComponentProps<"button">) {
    return (
        <li style={{ margin: 0, padding: 0 }}>
            <button
                {...button}
                className={`${MENU_ITEM} text-white/90 bg-transparent hover:bg-white/10 hover:text-white w-full text-left`}
                style={{
                    touchAction: "manipulation", WebkitTapHighlightColor: "transparent",
                    minHeight: "44px", display: "block", width: "100%", textAlign: "left", cursor: "pointer",
                }}
            >
                {children}
            </button>
        </li>
    );
}

/**
 * ☰ の中の1行（スマホのシート・iOS の `SiteMenuRow` と `SiteMenuPlainRow`）。
 * 説明があれば高さ 72・左に 40 の印の札・明朝の題、無ければ 52 の素の行。`quiet`（ログアウト）は › と線を付けない
 */
function SheetRow({ title, note, icon: Icon, value, quiet = false, ...button }: {
    title: string; note?: string; icon?: React.ElementType; value?: string; quiet?: boolean;
} & Omit<React.ComponentProps<"button">, "title" | "value">) {
    const id = useId();
    const described = [note && `${id}n`, value && `${id}v`].filter(Boolean).join(" ") || undefined;
    return (
        <li style={{ margin: 0, padding: 0 }}>
            <button
                type="button"
                {...button}
                aria-labelledby={`${id}t`}
                aria-describedby={described}
                className={`flex w-full items-center gap-4 border-0 bg-transparent px-0 text-left transition-colors hover:bg-white/5 active:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${quiet ? "" : "border-b border-solid border-line"}`}
                style={{ minHeight: note ? 72 : 52, touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
            >
                {Icon && (
                    <span aria-hidden="true" className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-field bg-surface-2 text-white">
                        <Icon style={{ width: 20, height: 20, strokeWidth: 1.6 }} />
                    </span>
                )}
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span id={`${id}t`} data-menu-title="" className={note ? "truncate font-serif font-bold text-white" : quiet ? "text-text-2" : "text-white"}
                          style={note ? { fontSize: "18px", lineHeight: "24px" } : { fontSize: "15px", lineHeight: "20px" }}>{title}</span>
                    {note && <span id={`${id}n`} className="text-text-3 [word-break:auto-phrase]" style={{ fontSize: "12px", lineHeight: "16px" }}>{note}</span>}
                </span>
                {value && <span id={`${id}v`} className="flex-shrink-0 font-semibold text-accent tabular-nums" style={{ fontSize: "13px" }}>{value}</span>}
                {!quiet && <ChevronRightIcon aria-hidden="true" className="flex-shrink-0 text-text-3" style={{ width: 16, height: 16, strokeWidth: 2 }} />}
            </button>
        </li>
    );
}

/** スマホのシートの節（眉の見出しと行） */
function SheetSection({ title, children }: { title: string; children: React.ReactNode }) {
    const id = useId();
    return (
        <section aria-labelledby={id}>
            <h2 id={id} className="m-0 mb-1 eyebrow eyebrow-line text-accent">{title}</h2>
            <ul className="m-0 p-0" style={{ listStyle: "none" }}>{children}</ul>
        </section>
    );
}

export default function HeaderNav({ className = "" }: { className?: string }) {
    const router = useRouter();
    const { isAuthenticated, isAdminUser, isGeneralUser, logout, loading, userId } = useAuth();
    const { locale, labels } = useLocale();

    useEffect(() => {
        log.info("HeaderNav: 認証状態", { isAuthenticated, isAdminUser, loading });
    }, [isAuthenticated, isAdminUser, loading]);

    const navLabels = labels.navigation || {};

    // **「開いた画面」ごと覚える。**
    //
    // このヘッダーはルートレイアウトにあるのでクライアント遷移では
    // 再マウントされず、閉じるのは「メニューのリンクを押す」「Escape」
    // 「× を押す」の3つだけだった。**ブラウザの戻る・進む**では背後の
    // ページだけが変わり、オーバーレイは出したまま、`body` の
    // スクロールロックも残る（× か Escape でしか抜けられない）。
    // スマホの「戻る＝閉じる」という期待とは逆に、遷移だけが起きていた。
    //
    // エフェクトで閉じるのではなく、**描画のときに見比べる**
    // （エフェクトの中で setState すると連鎖描画になる）。
    // パスはメニューを開いても変わらないので、閉じるのは
    // 「実際に画面が変わったとき」だけ。`useGallery` の `?photo=` は
    // クエリなのでここには効かない。
    const pathname = usePathname();
    const [open, setOpen] = useState(false);
    const [seenPath, setSeenPath] = useState(pathname);
    if (seenPath !== pathname) {
        // **描画のときに1回だけ閉じる**（React が公式に「props が変わったら
        // state を調整する」形として挙げているやり方）。エフェクトの中で
        // setState すると連鎖描画になるので、そちらは使わない。
        //
        // **`open = (開いたパス === 今のパス)` にしてはいけない。** それは
        // 「画面が変わったら閉じる」ではなく「**そのパスに居る間ずっと
        // 開いている**」という意味で、閉じる操作を経ずに離れると、戻って
        // きた瞬間に**触っていないのに開き直す**（一度そう書いて回帰にした）。
        setSeenPath(pathname);
        if (open) setOpen(false);
    }
    const panelRef = useRef<HTMLDivElement | null>(null);

    // **クエリだけ変わる移動でも閉じる。**
    //
    // 上の調整は `usePathname` が変わったときにしか効かない。`/users?id=A`
    // → `?id=B`（プロフィールの行き来）や `/user/edit?id=` はパスが同じ
    // なので、戻る・進むでメニューも `body` のスクロールロックも残ったまま、
    // 背後だけが別の人に変わる（スマホの「戻る＝閉じる」と逆）。
    //
    // `useSearchParams` は使わない——ルートレイアウトに置くと静的書き出し
    // 全体に響く。ここで要るのは「履歴を動いた」ことだけなので `popstate` で足りる。
    // 開いている間だけ聞く（閉じているときに開く方へ倒す経路を作らない）。
    useEffect(() => {
        if (!open) return;
        const close = () => setOpen(false);
        window.addEventListener("popstate", close);
        return () => window.removeEventListener("popstate", close);
    }, [open]);

    // ☰ の中の公開の入口だけ数える（`nav_click`・2026-11-09）。ログイン中の項目（保存・設定・管理）は数えない。
    // マイページだけは数える（PC では下のタブの代わりなので、数えないと `me` が 0 に見える・2026-12-24）
    const MENU_DEST: Record<string, NavDest> = {
        [ROUTES.MAP]: "map", [ROUTES.SPOTS]: "spots", [ROUTES.USER_SEARCH]: "people",
        [ROUTES.LEARN]: "learn", [ROUTES.LOGIN]: "login", [ROUTES.SIGNUP]: "signup",
        ...(userId ? { [ROUTES.USER_PROFILE(userId)]: "me" as const } : {}),
    };
    const handleNavigation = (href: string) => {
        const dest = MENU_DEST[href];
        if (dest) track("nav_click", { area: "menu", dest });
        setOpen(false);
        router.push(href);
    };


    const closeMenu = useCallback(() => setOpen(false), []);
    useCloseOnHeaderPress(open, closeMenu);

    // Close on Escape key
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setOpen(false);
        };
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, []);

    // **開いたらメニューの中へフォーカスを移し、Tab を閉じ込める。**
    //
    // パネルは `createPortal(..., document.body)` で body の末尾に出るので、
    // DOM 順は**ページの一番最後**。開いてから Tab を押すと、フォーカスは
    // メニューではなくその下の本文（写真グリッドの全リンク）へ進み、
    // トップページなら数十個のリンクとフッターを通り抜けないと
    // 「マイページ」「ログアウト」に届かなかった（＝開いても入れない）。
    //
    // 最初はここに手書きで14行置いたが、同じことをする `useFocusTrap` を
    // 別で作ったので寄せた（そちらは Shift+Tab で裏へ抜ける穴も塞ぐ。
    // `aria-modal="true"` なので、抜けた先は読み上げでは「存在しない」場所）。
    const toggleRef = useRef<HTMLButtonElement | null>(null);
    useFocusTrap(open, panelRef, toggleRef);

    // 背景スクロールロック。**共通の実装に寄せた**（`lib/utils/scrollLock.ts`）。
    // ここは `overflow` + `paddingRight` だけの自前実装で、解除は無条件に
    // `""` を書いていた——数を数えているモーダル側と同時に開くと、
    // こちらを閉じただけで向こうのロックまで外れる。
    useEffect(() => {
        if (!open) return;
        lockBodyScroll();
        return () => unlockBodyScroll();
    }, [open]);

    // **アプリを入れられる iPhone では「アプリ」が1つ増える**（2026-11-20 札 journey.photo-ios#666）。ロゴ「Journey Photo」を切らないよう、
    // 並びの隙間を 8 → 4 に詰め、「ログイン」の字リンクは下のタブに任せる（どれも当たりは 44 のまま）。
    // 実測（390px の容れ物・2026-11-20。字は当時の「登録」）: 右の並び「アプリ・登録・☰」は 153px。375〜440px で切れない（「Journey Photo」は
    // 容れ物の serif で 130・Charter でも切れない。幅の広い DejaVu Serif の太字 22px（168）だけ 375px で 14px 切れる。実機の New York はその間で、実機では見ていない）
    const appIPhone = useAppIPhone();
    // メッセージの未読（ヘッダーのふきだしと同じ1回の答え）。360px 未満はふきだしを ☰ の中へ移すので、☰ に点で出す
    const inbox = useDmInbox(isAuthenticated ? userId : null);
    const dmUnread = inbox.status === "ready" ? inbox.unread : 0;
    // PC は小さい板、スマホは下から出るシート。CSS で隠すと、見えない行が最初のフォーカス先になるので描き分ける
    const wideMenu = useIsWide();
    const en = locale === "en";

    /** スマホのシートの中身（iOS の `SiteMenuView` と同じ節と言葉。「探す」は Web だけの行） */
    const sheet = () => (
        <>
            {/* メッセージ: 360px 未満だけ（上のバーに入りきらないふきだしをここへ移す・2026-12-02 札 #796）。未読は数で言う */}
            {isAuthenticated && (
                <ul className="m-0 p-0 min-[360px]:hidden" style={{ listStyle: "none" }}>
                    <SheetRow icon={ChatBubbleOvalLeftIcon} title={en ? "Messages" : "メッセージ"} note={en ? "Read them in the iPhone app" : "iPhone のアプリで読めます"}
                              value={dmUnread > 0 ? (en ? `${dmUnread} unread` : `未読 ${dmUnread}件`) : undefined}
                              onClick={() => handleNavigation(ROUTES.HELP_PAGE("messages"))} data-testid="menu-messages" />
                </ul>
            )}
            {isAuthenticated && (
                <SheetSection title={en ? "Plan a trip" : "旅を計画する"}>
                    <SheetRow icon={WantFlagIcon} title={en ? "Want to go" : "行きたい場所"} note={en ? "See your places on a map" : "行きたい場所を地図で見る"}
                              onClick={() => handleNavigation(ROUTES.SAVED_SPOTS)} />
                </SheetSection>
            )}
            {/* 共同アルバムは会員だけ（PC の板の同じ行の注記） */}
            {isAuthenticated && (isAdminUser || isGeneralUser) && (
                <SheetSection title={en ? "Keep your travels" : "旅を残す"}>
                    <SheetRow icon={RectangleStackIcon} title={navLabels.albums || "Shared Albums"} note={en ? "Collect photos with your travel companions" : "招待リンクで、旅の仲間と写真を集める"}
                              onClick={() => handleNavigation(ROUTES.ALBUMS)} />
                </SheetSection>
            )}
            <SheetSection title={en ? "Explore" : "探す"}>
                <SheetRow icon={MapPinIcon} title={en ? "Photo spots" : "観光スポット"} note={en ? "Browse by prefecture or country" : "県や国から探す"} onClick={() => handleNavigation(ROUTES.SPOTS)} />
                <SheetRow icon={UsersIcon} title={en ? "Find people" : "ユーザーを探す"} note={en ? "Search by name or @username" : "名前や @ユーザー名で探す"} onClick={() => handleNavigation(ROUTES.USER_SEARCH)} />
                <SheetRow icon={BookOpenIcon} title={en ? "Photography guides" : "写真とカメラの教科書"} note={en ? "Learn how to take photos" : "写真の撮り方を読む"} onClick={() => handleNavigation(ROUTES.LEARN)} />
                <SheetRow icon={QuestionMarkCircleIcon} title={en ? "How to use" : "使い方"} note={en ? "What each feature does" : "機能ごとの説明を読む"} onClick={() => handleNavigation(ROUTES.HELP)} />
            </SheetSection>
            <SheetSection title={en ? "More" : "ほか"}>
                {isAuthenticated && (
                    <>
                        <SheetRow icon={HeartIcon} title={navLabels.favorites || "Favorites"} note={en ? "Photos you liked, the author is told" : "ハートを押した写真、作者に届きます"} onClick={() => handleNavigation(ROUTES.FAVORITES)} />
                        <SheetRow icon={BookmarkIcon} title={navLabels.saves || "Saved"} note={en ? "Photos you saved for later" : "あとで見返す写真"} onClick={() => handleNavigation(ROUTES.SAVES)} />
                        <SheetRow title={navLabels.settings || "Settings"} onClick={() => handleNavigation(ROUTES.SETTINGS)} />
                    </>
                )}
                {/* ログインを確かめている間は、出し分ける行の高さだけ取る（PC の板の同じ所の注記） */}
                {loading ? <li aria-hidden="true" style={{ margin: 0, padding: 0, height: 52 }} />
                    : isAuthenticated ? <SheetRow quiet title={navLabels.logout || "Logout"} onClick={() => { setOpen(false); logout(); }} />
                        : (
                            <>
                                <SheetRow title={navLabels.login || "Login"} onClick={() => handleNavigation(ROUTES.LOGIN)} />
                                <SheetRow title={navLabels.signup || "Sign up"} onClick={() => handleNavigation(ROUTES.SIGNUP)} />
                            </>
                        )}
            </SheetSection>
        </>
    );

    return (
        <nav aria-label={locale === "en" ? "Site header" : "ヘッダー"}
             className={`site-header__nav flex items-center ${appIPhone && !isAuthenticated ? "gap-1" : "gap-2"} flex-shrink-0 ${className}`}>
            {/* **右はお知らせ（ログイン中）とメニューの2つだけ・地を持たない**（2026-10-30 判断・束 0b C2・
                iOS のホームのバーと同じ）。以前は左に「ユーザーを探す」の虫眼鏡を置き、お知らせとメニューを
                地の付いたガラスの丸い札（`.header-glass`）に入れていた。探すは下の札（`BottomNav`）に任せる。
                「ユーザーを探す」の行き先は消さず、メニューの1行に移した（下） */}
            {/* **iPhone だけ「アプリ」**（2026-11-20 owner 判断・札 journey.photo-ios#666）。Safari にも出す。
                上の帯を × で閉じた後も、ここから App Store へ行ける。並びの左端（お知らせ・メニューの前） */}
            {/* 2026-12-02（札 journey.photo-ios#796）: ログイン中はメッセージが増えたので、狭い電話（400px 未満）では「アプリ」を出さない。
                ログインの前は 375px 未満だけ出さない（「新規登録」の字が長く、360px でロゴが 10px 切れた）。**ログイン中の隙間は 8**（44 の押し面の中心どうしを 52 空ける・
                人間工学の「必ず」3）。360px 未満はそれでも入らないので、ふきだしを ☰ の中へ移す（未読は ☰ に点）。
                実測（Chromium・iPhone の UA・ロゴの字 119〜130px）: 320・360・375・390px でロゴが切れない（`scripts/e2e-smoke.mjs` の上のバーの節が見張る） */}
            <HeaderAppLink className={isAuthenticated ? "max-[399px]:hidden" : "max-[374px]:hidden"} />
            {/* **PC だけ「投稿する」**（2026-12-24）。下のタブを出さない幅の投稿の入口。線のボタン（塗りは頁の中の主の操作に譲る）。
                投稿の頁では出さない（同じ頁へのボタンになる）。2択のシートは `BottomNav` が持つ */}
            {isAuthenticated && !(pathname ?? "").startsWith(ROUTES.UPLOAD) && (
                <button
                    type="button"
                    {...HEADER_PRESS_ATTR}
                    data-testid="header-post"
                    aria-haspopup="dialog"
                    onClick={(e) => openPostEntry("header", e.currentTarget)}
                    className="hidden lg:inline-flex items-center justify-center gap-1.5 rounded-full px-4 whitespace-nowrap font-semibold text-white ring-1 ring-inset ring-white/25 hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                    style={{ minHeight: "44px", fontSize: "15px", lineHeight: "20px", touchAction: "manipulation" }}
                >
                    <PlusIcon aria-hidden="true" style={{ width: 18, height: 18 }} />
                    {locale === "en" ? "Post" : "投稿する"}
                </button>
            )}
            {/* メッセージ（ふきだし・2026-12-02 札 journey.photo-ios#796）。iOS のホームのバーと同じ「メッセージ → お知らせ → メニュー」。
                Web に会話の画面ができるまでは行き先が使い方の頁（`HeaderMessagesLink` の注記） */}
            {isAuthenticated && <HeaderMessagesLink className="max-[359px]:hidden" />}
            {/* 通知ベル: 「あなたの写真が誰かを旅立たせました」が届く */}
            {isAuthenticated && <NotificationsBell />}
            {/* **未ログインの人にだけ「ログイン」の文字リンクと「新規登録」**（ログインは 2026-11-09 owner「任せる」・入口の案A の最小。
                登録は同日 owner 承認「はい」・9人のレビュー: 登録の入口が ☰ の6項目目だけだった。字は 2026-12-02 に「登録」から
                「新規登録」へ。ホーム・☰・ログインのお願いと同じ呼び名・札 journey.photo-ios#796）。
                どちらも `next/link` の文字リンク。**最初の HTML にも初回の描画にも出ない**——`AuthProvider` の初期値が `loading: true` で、
                判定中は出さない（ログイン済みの人に一瞬出ないように・☰ の中の行と同じ判断）ので、認証が確定したあとにクライアントで出る。
                出る瞬間にロゴの幅が動かないよう、ロゴの切れ方は「新規登録」だけが並んだ幅でも切れないことを実測している（下のログインの注記）。ログイン・登録の画面そのものでは出さない。
                ログインは地の無い文字（高さ 44px・字 14px・輪は他のヘッダーの押し面と同じ白60%）。
                登録は**白の塗りに墨の字**（板 05・写真を持つ画面の主ボタン＝白。見た目 36・当たり 44・字 13。左右の余白は 400px 未満で 10、以上で 14）。
                2つ目の真鍮の塗りは置かない */}
            {!loading && !isAuthenticated && !(pathname ?? "").startsWith(ROUTES.LOGIN) && !(pathname ?? "").startsWith(ROUTES.SIGNUP) && (
                <>
                <Link
                    href={ROUTES.LOGIN}
                    prefetch={false}
                    data-testid="header-login"
                    onClick={() => track("nav_click", { area: "header", dest: "login" })}
                    // **440px 未満では出さない**（2026-11-09 は 414px。2026-12-02 に「新規登録」へ替えて 414px でロゴが 5px 切れたので 440 に上げた・実測）。
                    // ログインは下のタブにある。登録は常に残す
                    // アプリを入れられる iPhone では出さない（右に「アプリ」が入るので・2026-11-20 札 #666。ログインは下のタブにある）
                    className={`${appIPhone ? "hidden" : "hidden min-[440px]:inline-flex"} items-center justify-center rounded-full px-3 text-white/85 hover:text-white hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60`}
                    style={{ minHeight: "44px", minWidth: "44px", fontSize: "14px", lineHeight: "20px", touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
                >
                    {locale === "en" ? "Log in" : "ログイン"}
                </Link>
                <Link
                    href={ROUTES.SIGNUP}
                    prefetch={false}
                    data-testid="header-signup"
                    onClick={() => track("nav_click", { area: "header", dest: "signup" })}
                    // 見た目 36・当たりは上下 4 ずつ広げて 44（`INLINE_BTN` と同じ形）
                    className="relative inline-flex items-center justify-center rounded-full bg-primary text-ink font-semibold whitespace-nowrap px-[10px] min-[400px]:px-[14px] hover:brightness-110 transition before:absolute before:inset-x-0 before:-inset-y-[4px] before:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:ring-offset-2 focus-visible:ring-offset-black"
                    style={{ minHeight: "36px", minWidth: "44px", fontSize: "13px", lineHeight: "18px", touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
                >
                    {locale === "en" ? "Sign up" : "新規登録"}
                </Link>
                </>
            )}
            {/* **自分のアバターは出さない**（iOS のヘッダーは 探す・お知らせ・メニュー の3つ）。
                マイページへは下部タブ（PC はメニューのいちばん上）から行ける */}
            <button
                ref={toggleRef}
                aria-expanded={open}
                // **開いている間だけ指す。** メニュー本体（`id="site-menu"`）は
                // `open` のときしか描かれない（body へポータルする）ので、
                // 無条件に書くと**閉じている全ページで存在しない id を指す**
                // ——実ビルドの141ページ全部がその状態だった。ARIA は
                // IDREF の指す先が在ることを求める。
                // **状態は `aria-expanded` が伝える**ので、閉じている間に
                // `aria-controls` を落としても読み上げは痩せない。
                aria-controls={open ? "site-menu" : undefined}
                aria-label={open ? "メニューを閉じる" : "メニューを開く"}
                // **E2E はこの目印で引く。** 表示ラベルで引いていたので、
                // 文言を日本語に直した回に `scripts/e2e-smoke.mjs` が
                // 追随できず、**本番デプロイだけが落ちる**形になっていた
                // （スモークは prod のステップにしか無いので staging は緑）。
                // 目印と文言を分けておけば、次に文言を直す人が壊せない。
                data-e2e="menu-toggle"
                onClick={() => setOpen(!open)}
                style={HEADER_ICON_BTN_STYLE}
                className={HEADER_ICON_BTN}
            >
                {open ? <XMarkIcon aria-hidden="true" style={HEADER_ICON_STYLE} /> : <Bars3Icon aria-hidden="true" style={HEADER_ICON_STYLE} />}
                {/* 360px 未満はメッセージが ☰ の中にあるので、未読を ☰ に真鍮の点で出す（お知らせのベルと同じ 8px・黒 2px の縁） */}
                {!open && dmUnread > 0 && (
                    <span aria-hidden="true" data-testid="menu-unread-dot" className="absolute rounded-full bg-accent min-[360px]:hidden"
                          style={{ top: 10, right: 10, width: 8, height: 8, boxShadow: "0 0 0 2px var(--color-bar)" }} />
                )}
            </button>

            {/* メニューは body へポータルする。以前ヘッダーが backdrop-blur を持っていた頃、
                backdrop-filter は CSS 仕様で position:fixed の包含ブロックになるため、
                ヘッダー内に置くと「高さ0の不可視ダイアログ」に潰れた（実害のあった不具合）。
                いまのヘッダーはぼかしを持たないが、**戻しても壊れないようポータルのまま**にする。 */}
            {open && createPortal(
                <div
                    id="site-menu"
                    role="dialog"
                    aria-modal="true"
                    aria-label={locale === "en" ? "Menu" : "メニュー"}
                    ref={panelRef}
                    className="fixed left-0 right-0 bottom-0 top-[calc(var(--header-h)_+_var(--app-banner-h,0px))] z-50"
                >
                    {/* Backdrop */}
                    <div
                        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
                        onClick={() => setOpen(false)}
                        aria-hidden="true"
                    />

                    {!wideMenu ? (
                        /* スマホ: 下から出る全幅のシート（iOS の `SiteMenuView`・お知らせと同じ形）。上の帯は残すので ☰ でも閉じられる */
                        <div data-testid="menu-sheet"
                             className="absolute inset-x-0 bottom-0 flex max-h-[calc(100%-8px)] flex-col rounded-t-3xl bg-black pt-2 text-white shadow-[0_-1px_0_var(--color-line-strong)] story-media-in">
                            <div aria-hidden="true" className="mx-auto mb-1 h-[5px] w-9 flex-shrink-0 rounded-full bg-white/30" />
                            <div className="grid flex-shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center px-5" style={{ minHeight: 44 }}>
                                <button type="button" onClick={closeMenu}
                                        className="justify-self-start rounded text-white hover:text-white/80 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                        style={{ fontSize: 17, lineHeight: "24px", minHeight: 44, minWidth: 44, touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}>
                                    {en ? "Close" : "閉じる"}
                                </button>
                                <p className="m-0 font-semibold text-white" style={{ fontSize: "17px", lineHeight: "24px" }}>{en ? "Menu" : "メニュー"}</p>
                            </div>
                            {/* 画面が低いときは中を送る。左右はノッチ、下はホームへ戻る帯のぶん空ける */}
                            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-4 pl-[max(20px,env(safe-area-inset-left,0px))] pr-[max(20px,env(safe-area-inset-right,0px))] pb-[calc(32px+env(safe-area-inset-bottom,0px))]">
                                <nav aria-label={en ? "Main menu" : "メインメニュー"} className="flex flex-col gap-8">{sheet()}</nav>
                                <div className="mt-8 flex flex-wrap gap-x-4 text-accent" style={{ fontSize: "12px", lineHeight: "16px" }}>
                                    {([[ROUTES.TERMS, en ? "Terms of Use" : "利用規約"], [ROUTES.PRIVACY, en ? "Privacy Policy" : "プライバシーポリシー"]] as const).map(([href, label]) => (
                                        <Link key={href} href={href} prefetch={false} onClick={closeMenu}
                                              className="inline-flex min-h-[44px] items-center rounded text-accent underline underline-offset-2 hover:text-accent-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                              style={{ touchAction: "manipulation" }}>{label}</Link>
                                    ))}
                                </div>
                            </div>
                        </div>
                    ) : (
                    <div
                        className="absolute top-2 right-8 w-[52%] max-w-[220px] rounded-2xl ring-1 ring-line shadow-2xl overflow-x-hidden overflow-y-auto overscroll-contain story-media-in"
                        // **画面が低いときは中でスクロールさせる。**
                        // ページのスクロールは `lockBodyScroll` で止めているので、
                        // パネル自身が縮まないと届く手段が無い。下は 8px と
                        // ホームへ戻る帯のぶん空ける（帯の上で押すとホームへ戻る
                        // 操作と取り合う）。右もノッチのぶん内側へ寄せる。
                        style={{
                            backgroundColor: "var(--color-surface)",
                            zIndex: 10,
                            maxHeight: "calc(100% - 16px - env(safe-area-inset-bottom, 0px))",
                            marginRight: "env(safe-area-inset-right, 0px)",
                        }}
                    >
                        <nav aria-label={en ? "Main menu" : "メインメニュー"}>
                            <ul className="flex flex-col m-0 p-0 divide-y divide-white/5" style={{ listStyle: "none" }}>
                                {/* 撮影地マップは 2026-11-12 に外した（デザインの案 第10章「どこに何を置くか」・iOS の ≡ と同じ）。
                                    下の札（`BottomNav`）と PC の上の帯の「マップ」と同じ所へ行く入口が2つあった。フッターの地図は残す */}
                                {/* マイページ（2026-12-24）: 下のタブが無い幅なので、入口をここに置く。スマホのシートには出さない（下の札と同じ所） */}
                                {isAuthenticated && userId && (
                                    <MenuItem onClick={() => handleNavigation(ROUTES.USER_PROFILE(userId))}>{locale === "en" ? "My Page" : "マイページ"}</MenuItem>
                                )}
                                {/* 撮影スポット（2026-11-05 owner「WEB版をもっと認知してもらいたい」）: 3,000 件超の入口がメニューに無かった。公開の頁なので誰にでも出す */}
                                <MenuItem onClick={() => handleNavigation(ROUTES.SPOTS)}>{locale === "en" ? "Photo spots" : "観光スポット"}</MenuItem>
                                {/* ユーザーを探す（2026-10-30 束 0b C2）: ヘッダーの虫眼鏡から移した。行き先は消さない */}
                                <MenuItem onClick={() => handleNavigation(ROUTES.USER_SEARCH)}>{locale === "en" ? "Find people" : "ユーザーを探す"}</MenuItem>
                                {/* 写真とカメラの教科書（2026-11-04 owner「カメラ講座の入口が無い」）: 公開の記事なので誰にでも出す */}
                                <MenuItem onClick={() => handleNavigation(ROUTES.LEARN)}>{locale === "en" ? "Photography guides" : "写真とカメラの教科書"}</MenuItem>
                                {/* 使い方（2026-12-26 の板 Static 1）: 頁はあるのに、Web からの入口が無かった。足もとには足さない（全部の頁のリンクが増える） */}
                                <MenuItem onClick={() => handleNavigation(ROUTES.HELP)}>{locale === "en" ? "How to use" : "使い方"}</MenuItem>
                                {/* 投稿（ログイン前だけ・2026-12-24）: ログイン中は上の帯に「投稿する」がある。押すとログインへ（来た理由つき） */}
                                {!loading && !isAuthenticated && (
                                    <MenuItem onClick={() => { setOpen(false); openPostEntry("menu", toggleRef.current); }}>{locale === "en" ? "Post a photo" : "写真を投稿する"}</MenuItem>
                                )}
                                {/* いいねした写真: **ログイン中だけ**（2026-11-09 から。未ログインのいいねは端末に溜めない・
                                    以前に端末へ残ったお気に入りも出さない＝空の頁にしかならない） */}
                                {isAuthenticated && (
                                    <MenuItem onClick={() => handleNavigation(ROUTES.FAVORITES)}>{navLabels.favorites || "Favorites"}</MenuItem>
                                )}
                                {/* 保存した写真: **ログイン中だけ**。いいねと違って
                                    未ログインでは押せないので、出しても空のページにしか
                                    ならない（いいねは端末の控えがあるので条件が違う） */}
                                {isAuthenticated && (
                                    <MenuItem onClick={() => handleNavigation(ROUTES.SAVES)}>{navLabels.saves || "Saved"}</MenuItem>
                                )}
                                {/* 行きたい場所: **ログイン中だけ**（2026-11-10 札 #515）。フッターから外した代わりの入口。
                                    いいね・保存の下（どれも「自分が取っておいたもの」）。押下は数えない（上の `MENU_DEST` の決まり） */}
                                {isAuthenticated && (
                                    <MenuItem onClick={() => handleNavigation(ROUTES.SAVED_SPOTS)}>{locale === "en" ? "Want to go" : "行きたい場所"}</MenuItem>
                                )}
                                {isAuthenticated && (
                                    <li style={{ margin: 0, padding: "10px 12px 4px" }}>
                                        <span className="text-[12px] tracking-widest uppercase text-white/50">
                                            {navLabels.account || "Account"}
                                        </span>
                                    </li>
                                )}
                                {/* 共同アルバム（案C）。**ログイン中だけ**——招待リンクを
                                    配る側の画面で、未ログインには行き先が無い。
                                    文言は他の項目と同じく `navLabels` から取る
                                    （直書きにすると英語UIでここだけ日本語になる） */}
                                {/* **画面と同じ条件で出す。** 行き先は
                                    `useMemberGate`（グループが要る）で守られて
                                    いるので、`isAuthenticated` だけで出すと
                                    グループ未所属の人には**押した先が会員限定の
                                    案内**になる（行き先の無い項目）。
                                    この項目はメニューで唯一の会員限定の行き先 */}
                                {isAuthenticated && (isAdminUser || isGeneralUser) && (
                                    <MenuItem onClick={() => handleNavigation(ROUTES.ALBUMS)}>{navLabels.albums || "Shared Albums"}</MenuItem>
                                )}
                                {/* 設定（アカウント・プライバシー・サポート）。
                                    **`isAuthenticated` だけで出す**——共同アルバムと
                                    違ってグループ（投稿権限）を見ない。パスワードの
                                    変更と退会は、権限が付かなかった人にこそ要る
                                    （`/user/settings` の門も同じ判断） */}
                                {isAuthenticated && (
                                    <MenuItem onClick={() => handleNavigation(ROUTES.SETTINGS)}>{navLabels.settings || "Settings"}</MenuItem>
                                )}
                                {/* **判定中は出し分けない。** `loading` を受け取っているのに
                                    使っておらず、Cognito のセッション確認が終わる前は
                                    isAuthenticated が false なので、ログイン済みの人にも
                                    一瞬「ログイン / 新規登録」が並んでいた。押すと
                                    ログイン済みのままログイン画面に飛ぶ。
                                    分かるまでは、この行だけ何も出さない。 */}
                                {loading ? (
                                    <li aria-hidden style={{ margin: 0, padding: 0 }}>
                                        <span className={`${MENU_ITEM} opacity-0`} style={{ minHeight: "44px" }}>&nbsp;</span>
                                    </li>
                                ) : isAuthenticated ? (
                                    <MenuItem onClick={() => { setOpen(false); logout(); }}>{navLabels.logout || "Logout"}</MenuItem>
                                ) : (
                                    <>
                                        <MenuItem onClick={() => handleNavigation(ROUTES.LOGIN)}>{navLabels.login || "Login"}</MenuItem>
                                        <MenuItem onClick={() => handleNavigation(ROUTES.SIGNUP)}>{navLabels.signup || "Sign up"}</MenuItem>
                                    </>
                                )}
                            </ul>
                        </nav>
                    </div>
                    )}
                </div>,
                document.body,
            )}
        </nav>
    );
}
