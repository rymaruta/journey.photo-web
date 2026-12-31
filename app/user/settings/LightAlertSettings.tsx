"use client";

/**
 * 設定の **Pro の節**: 光と天気の知らせ（iOS の `LightAlertSettingsRows`・2026-10-11 owner）。
 *
 * 1. 「朝焼けと夕焼けの予報」の行 → 一覧（`/user/light`）
 * 2. 「朝焼けの前の晩に知らせる」の入切 → `PUT /user/profile` の `lightAlert`（既定 受け取る）
 *
 * **Pro でない人には行を出さない**（節「Pro」は設定の画面が組む・2026-11-04）。 Web では何も売らない（購入へ案内しない）ので、
 * iOS の「Pro でなければ案内を開く」は持ってこない。Pro かどうかは自分のプロフィールの
 * `pro`（`GET /user/profile`。本人の応答は印を外していても資格のまま——`userProfile.ts` の
 * `withBadgeFields`）で見る。読めなかったときも出さない（出して 403 を踏ませない）。
 *
 * 2026-10-11 判断: 設定の板（Settings）では入切は「お知らせ」の節にあるが、Web の設定には
 * お知らせの節が無い（ファイル冒頭の「置かなかった節」）。iOS と同じく一覧を開く行と並べて
 * Pro の節に置いた。設定の画面（`page.tsx`）への変更は1行にとどめる（別の枝が同じ画面を触るため）。
 */

import React from "react";
import { ROUTES } from "../../../lib/routes";
import { SettingsNote, SettingsRowLink, SettingsToggleRow } from "./SettingsParts";
import { useProfileToggle } from "./useProfileToggle";

/** Pro でない人には出さない。知らせの既定は「受け取る」 */
const readLightAlert = (p: Record<string, unknown>) => (p.pro === true ? p.lightAlert !== false : null);

export default function LightAlertSettings({ locale }: { locale: "ja" | "en" }) {
    const en = locale === "en";
    const { on, saving, error, toggle } = useProfileToggle("lightAlert", readLightAlert, en);
    if (on === null) return null;

    // 2026-12-10: 呼び名を iOS の新しい設定（`LightForecastText.screenTitle`・`LightAlertSettingsRows`）とそろえた
    const label = en ? "Sunrise alert" : "朝焼けの前の晩に知らせる";
    // 2026-11-04: 設定の「Pro」の札（`page.tsx`）の中の2行として描く（iOS `LightAlertSettingsRows`）。
    // 板 v2 は行の絵を外した（Pro の行の Pro マークだけ）ので、光の絵と2行目の字下げもやめた
    return (
        <>
            <SettingsRowLink
                href={ROUTES.LIGHT_FORECAST}
                title={en ? "Sunrise and sunset forecast" : "朝焼けと夕焼けの予報"}
                detail={en ? "See this week's forecast for your wishlist places" : "行きたい場所の今週の予報を見る"}
                testId="settings-light"
            />
            <SettingsToggleRow
                label={label}
                detail={en
                    ? "If a wishlist place looks set for a clear, glowing sunrise, we'll tell you the evening before (in the iPhone app)."
                    : "行きたい場所が、明日の朝に晴れて朝焼けになりそうなら前の晩に（iPhone のアプリに届きます）。"}
                on={on}
                disabled={saving}
                onToggle={() => void toggle()}
            />
            {error && <SettingsNote role="alert" tone="danger">{error}</SettingsNote>}
        </>
    );
}
