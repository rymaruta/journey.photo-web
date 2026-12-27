"use client";

/**
 * 設定の「プライバシー」の節: **Google などの検索に出さない**
 * （2026-11-11 owner 承認・journey.photo-ios#526。iOS の設定の同じ行と対。呼び名は 2026-12-10 に iOS とそろえた）。
 *
 * - `PUT /user/profile` の `searchHidden`（真偽だけ）。**既定はオフ＝表示する**
 * - 効くのは静的サイトの `/users/<id>`（noindex・sitemap から外す・構造化データを出さない）。
 *   保存でサイトの作り直しが走る（`api-user/src/profileUpdate.ts`）
 * - 確かめのダイアログは出さない（取り消せる操作。CLAUDE.md「聞く・選ばせるのは最小に」）
 * - 節はいつも出す（2026-12-26）。読む前は場所だけ取り、読めなければ入切の代わりに訳と「もう一度読み込む」
 */

import React from "react";
import { ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import { RetryButton } from "../../components/StateViews";
import { SettingsGroup } from "./SettingsParts";
import { OwnToggle, type OwnSettings } from "./ownSettings";

export default function SearchHiddenSetting({ locale, own }: { locale: "ja" | "en"; own: OwnSettings }) {
    const en = locale === "en";
    const label = en ? "Hide from Google and other search" : "Google などの検索に出さない";
    return (
        <SettingsGroup id="privacy" testId="settings-privacy">
            {own.status === "error" ? (
                <div className="py-4 lg:flex lg:gap-6">
                    <p className="m-0 text-base text-white lg:w-[272px] lg:shrink-0">{label}</p>
                    <div className="mt-1 lg:mt-0.5">
                        <p className="m-0 flex items-start gap-2 text-sm text-text-2" role="status">
                            <ExclamationTriangleIcon aria-hidden="true" className="mt-px h-4 w-4 shrink-0 text-text-3" />
                            <span className="whitespace-pre-line">{en ? "Couldn't load your current setting.\nNothing has changed." : "今の設定を読み込めませんでした。\n設定は変わっていません。"}</span>
                        </p>
                        <RetryButton onRetry={own.reload} locale={locale} inline className="mt-3" />
                    </div>
                </div>
            ) : (
                <OwnToggle field="searchHidden" own={own} locale={locale} testId="settings-search-hidden" label={label}
                           detail={en
                               ? "Keeps your profile page out of search results.\nYour photos keep their own sharing settings."
                               : "プロフィールのページを、検索結果に出さないようにします。\n写真ごとの公開の設定は変わりません。"} />
            )}
        </SettingsGroup>
    );
}
