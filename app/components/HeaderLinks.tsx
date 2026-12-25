"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ROUTES } from "../../lib/routes";
import { track, type NavDest } from "../../lib/utils/analytics";
import { HEADER_PRESS_ATTR } from "../../lib/hooks/useCloseOnHeaderPress";
import { useLocale } from "../i18n/context";

/**
 * **PC の上の帯の行き先4本**（2026-12-24 owner 判断・「journey.photo Web の全画面」の「上の帯 PC」）。
 *
 * 出すのは幅 1024 以上だけ（`lg:`）。それより狭い画面は今までどおり下のタブ（`BottomNav`）で、
 * **2つは同時に出ない**。境目を変えるときは `BottomNav` の `lg:hidden` と `globals.css` の
 * `--bottom-bar-h` の段（どちらも 64rem）も合わせる。
 *
 * リンクは全頁の最初の HTML に入る（検索に効く内部リンク）。公開の頁に常駐するので先読みはしない。
 */
type Item = { href: string; ja: string; en: string; dest: NavDest };
const ITEMS: readonly Item[] = [
    { href: ROUTES.SPOTS, ja: "観光スポット", en: "Photo spots", dest: "spots" },
    { href: ROUTES.SEARCH, ja: "探す", en: "Search", dest: "search" },
    { href: ROUTES.MAP, ja: "マップ", en: "Map", dest: "map" },
    { href: ROUTES.LEARN, ja: "写真とカメラの教科書", en: "Photography guides", dest: "learn" },
];

/** 今いる頁がどの行き先の中か。観光スポットと教科書は、下の頁（県・個別・章）も含む */
export function activeHeaderLink(pathname: string): string | null {
    const under = (root: string) => pathname === root || pathname.startsWith(`${root}/`);
    // 「人を探す」は下のタブと同じく「探す」
    if (pathname === ROUTES.USER_SEARCH) return ROUTES.SEARCH;
    return ITEMS.find((it) => under(it.href))?.href ?? null;
}

export default function HeaderLinks() {
    const pathname = (usePathname() || "/").replace(/(.)\/$/, "$1");
    const { locale } = useLocale();
    const en = locale === "en";
    const active = activeHeaderLink(pathname);
    return (
        <nav aria-label={en ? "Browse" : "主な行き先"} className="hidden lg:flex flex-auto min-w-0 items-center gap-3 ml-8" data-testid="header-links">
            {ITEMS.map((it) => {
                const on = active === it.href;
                return (
                    <Link
                        key={it.href}
                        href={it.href}
                        prefetch={false}
                        {...HEADER_PRESS_ATTR}
                        // 行き先そのものに居るときだけ "page"。下の頁に居るときは「この中」（"true"）
                        aria-current={on ? (pathname === it.href ? "page" : "true") : undefined}
                        onClick={() => track("nav_click", { area: "header", dest: it.dest })}
                        className={`relative inline-flex items-center px-2 min-w-0 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${on
                            ? "text-accent font-semibold after:absolute after:inset-x-2 after:bottom-1 after:h-0.5 after:bg-accent after:content-['']"
                            : "text-white/85 hover:text-white"}`}
                        style={{ minHeight: "44px", fontSize: "15px", lineHeight: "20px", touchAction: "manipulation" }}
                    >
                        {/* 字を大きくした人・翻訳した人で入りきらないときは、ロゴ（`layout.tsx`）が先に縮み、それでも足りなければここを省略する。右のボタンに重ねない */}
                        <span className="truncate">{en ? it.en : it.ja}</span>
                    </Link>
                );
            })}
        </nav>
    );
}
