import React from "react";
import { BookOpenIcon, HeartIcon, Squares2X2Icon, SunIcon } from "@heroicons/react/24/outline";
import {
    BookOpenIcon as BookOpenSolid, HeartIcon as HeartSolid, Squares2X2Icon as Squares2X2Solid, SunIcon as SunSolid,
} from "@heroicons/react/24/solid";
import { nextTabIndex } from "../../lib/utils/tabKeys";

export type ProfileTab = "posts" | "daily" | "popular" | "shelf";

const TABS: Record<ProfileTab, { ja: string; en: string; Icon: typeof HeartIcon; On: typeof HeartIcon }> = {
    posts: { ja: "投稿", en: "Posts", Icon: Squares2X2Icon, On: Squares2X2Solid },
    daily: { ja: "日常", en: "Daily", Icon: SunIcon, On: SunSolid },
    popular: { ja: "人気", en: "Popular", Icon: HeartIcon, On: HeartSolid },
    shelf: { ja: "本棚", en: "Bookshelf", Icon: BookOpenIcon, On: BookOpenSolid },
};

/**
 * プロフィールの札の行（iOS の `ProfileTabColumns` と同じ形）。等分の列に印と字を縦に置き、選んでいる札の下を真鍮の線が動く。
 * 押し直しても外れないので、`aria-pressed` ではなく本物のタブにする（Tab の止まり先は選んでいる1つ、矢印で隣へ）
 */
export default function ProfileTabs({ tabs, value, onChange, en, rowRef }: {
    tabs: readonly ProfileTab[]; value: ProfileTab; onChange: (tab: ProfileTab) => void; en: boolean;
    rowRef?: React.RefObject<HTMLDivElement | null>;
}) {
    const at = Math.max(0, tabs.indexOf(value));
    const onKeyDown = (e: React.KeyboardEvent) => {
        const to = nextTabIndex(e.key, at, tabs.length);
        if (to === null) return;
        e.preventDefault();          // 矢印での横スクロールを起こさない
        onChange(tabs[to]);
        // roving tabindex なので、選んだ札へフォーカスも移す
        document.getElementById(`profile-tab-${tabs[to]}`)?.focus();
    };
    return (
        <div ref={rowRef} role="tablist" aria-label={en ? "Profile sections" : "プロフィールの表示"}
             className="relative flex scroll-mt-[var(--header-h)] border-b border-line">
            {tabs.map((key, i) => {
                const active = i === at;
                const { Icon, On } = TABS[key];
                const Mark = active ? On : Icon;
                return (
                    <button
                        key={key} type="button" role="tab" id={`profile-tab-${key}`}
                        aria-selected={active} aria-controls={active ? `profile-panel-${key}` : undefined}
                        tabIndex={active ? 0 : -1} onClick={() => onChange(key)} onKeyDown={onKeyDown}
                        data-profile-tab={key}
                        className={`flex min-h-[56px] min-w-0 flex-1 flex-col items-center justify-center gap-[3px] px-0.5 py-2 text-xs transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${active ? "font-semibold text-accent" : "font-medium text-text-3 hover:text-white"}`}
                        style={{ touchAction: "manipulation" }}
                    >
                        <Mark aria-hidden="true" className="h-5 w-5 flex-shrink-0" />
                        <span className="whitespace-nowrap">{en ? TABS[key].en : TABS[key].ja}</span>
                    </button>
                );
            })}
            <span aria-hidden="true" className="pointer-events-none absolute bottom-[-1px] left-0 h-0.5 px-2 transition-transform duration-200 ease-out motion-reduce:transition-none"
                  style={{ width: `${100 / tabs.length}%`, transform: `translateX(${at * 100}%)` }}>
                <span className="block h-full rounded-full bg-accent" />
            </span>
        </div>
    );
}
