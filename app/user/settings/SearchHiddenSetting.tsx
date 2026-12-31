"use client";

/**
 * 設定の「プライバシー」の節: **Google などの検索に出さない**
 * （2026-11-11 owner 承認・journey.photo-ios#526。iOS の設定の同じ行と対。呼び名は 2026-12-10 に iOS とそろえた）。
 *
 * - `PUT /user/profile` の `searchHidden`（真偽だけ）。**既定はオフ＝表示する**
 * - 効くのは静的サイトの `/users/<id>`（noindex・sitemap から外す・構造化データを出さない）。
 *   保存でサイトの作り直しが走る（`api-user/src/profileUpdate.ts`）
 * - 確かめのダイアログは出さない（取り消せる操作。CLAUDE.md「聞く・選ばせるのは最小に」）
 * - 読めなかったときは節ごと出さない（今の値が分からないまま切り替えさせない。見出しだけの空の札も作らない）
 */

import React from "react";
import { SettingsGroup, SettingsNote, SettingsToggleRow } from "./SettingsParts";
import { useProfileToggle } from "./useProfileToggle";

/** 既定は「出す」 */
const readSearchHidden = (p: Record<string, unknown>) => p.searchHidden === true;

export default function SearchHiddenSetting({ locale }: { locale: "ja" | "en" }) {
    const en = locale === "en";
    const { on, saving, error, toggle } = useProfileToggle("searchHidden", readSearchHidden, en);
    if (on === null) return null;

    return (
        <SettingsGroup title={en ? "Privacy" : "プライバシー"} testId="settings-privacy">
            <SettingsToggleRow
                label={en ? "Hide from Google and other search" : "Google などの検索に出さない"}
                detail={en
                    ? "Your profile page won't appear in Google and other search results. Your photos keep their own sharing settings."
                    : "Google などの検索結果に、あなたのプロフィールのページを出さないようにします。写真ごとの公開の設定は変わりません。"}
                on={on}
                disabled={saving}
                onToggle={() => void toggle()}
                testId="settings-search-hidden"
            />
            {error && <SettingsNote role="alert" tone="danger">{error}</SettingsNote>}
        </SettingsGroup>
    );
}
