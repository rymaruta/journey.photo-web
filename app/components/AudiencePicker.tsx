"use client";

import React from "react";
import { CheckIcon, GlobeAltIcon, InformationCircleIcon, UserGroupIcon, StarIcon } from "@heroicons/react/24/outline";
import { AUDIENCES, type Audience } from "../../lib/utils/audience";
import { ROUTES } from "../../lib/routes";
import NoticeBand from "./NoticeBand";
import { MoreLink } from "./SectionHead";

const ICON: Record<Audience, typeof GlobeAltIcon> = {
    everyone: GlobeAltIcon,
    followers: UserGroupIcon,
    closeFriends: StarIcon,
};

type Props = {
    value: Audience;
    onChange: (a: Audience) => void;
    locale: string;
    disabled?: boolean;
    /** 日常の写真か。全体に公開でも検索には出ない（2026-12-31 owner） */
    daily?: boolean;
    /** 組の名前になる見出しの id */
    labelledBy: string;
    /** `name` 属性（同じ画面に2つ置かないが、ラジオの組を分けるため） */
    name?: string;
};

/**
 * **公開範囲の三択**（iOS の投稿・写真の編集と同じ）。ラジオの組で、矢印キーで選べる。
 * 選んだ札は地を黒いまま、縁と右の丸を真鍮にする（白い塗りは「投稿する」より目立った・板 Upload 7）
 */
export default function AudiencePicker({ value, onChange, locale, disabled, daily = false, labelledBy, name = "audience" }: Props) {
    const isJa = locale !== "en";
    return (
        <fieldset disabled={disabled} aria-labelledby={labelledBy} className="m-0 p-0 border-0 min-w-0 disabled:opacity-50">
            <div className="flex flex-col gap-2">
                {AUDIENCES.map((a) => {
                    const on = value === a.value;
                    const Icon = ICON[a.value];
                    return (
                        <label
                            key={a.value}
                            className={`flex items-center gap-3 rounded-2xl bg-surface px-4 py-3 ring-1 ring-inset cursor-pointer transition has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${on ? "ring-accent" : "ring-line hover:bg-white/5"}`}
                        >
                            <input
                                type="radio"
                                name={name}
                                value={a.value}
                                checked={on}
                                onChange={() => onChange(a.value)}
                                className="sr-only"
                            />
                            <Icon className={`w-5 h-5 flex-shrink-0 ${on ? "text-accent" : "text-text-2"}`} aria-hidden="true" />
                            <span className="min-w-0 flex-1">
                                <span className="block text-[15px] leading-[22px] font-semibold text-white">{isJa ? a.ja : a.en}</span>
                                <span className="block mt-0.5 text-xs leading-4 text-text-3 [word-break:auto-phrase] [text-wrap:pretty]">{daily && a.value === "everyone" ? (isJa ? "だれでも見られます。検索には出ません。" : "Anyone can see it. It stays out of search.") : isJa ? a.noteJa : a.noteEn}</span>
                            </span>
                            <span aria-hidden="true" className={`flex-shrink-0 flex items-center justify-center w-6 h-6 rounded-full ${on ? "bg-accent text-ink" : "ring-1 ring-inset ring-[#666]"}`}>
                                {on && <CheckIcon className="w-4 h-4" strokeWidth={2} />}
                            </span>
                        </label>
                    );
                })}
            </div>
            {value !== "everyone" && (
                <NoticeBand icon={InformationCircleIcon} role="status" className="mt-3">
                    <p className="m-0">{isJa ? "この投稿はウェブサイトに載らないので、検索からは見つかりません。" : "This post won't be on the website, so it can't be found in search."}</p>
                </NoticeBand>
            )}
            {value === "closeFriends" && <MoreLink href={ROUTES.SETTINGS} label={isJa ? "見られる人を設定で選ぶ" : "Choose who in Settings"} />}
        </fieldset>
    );
}
