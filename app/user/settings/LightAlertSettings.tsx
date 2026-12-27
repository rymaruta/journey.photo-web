"use client";

/**
 * 設定の **Pro の節の2行**: 光と天気の知らせ（iOS の `LightAlertSettingsRows`・2026-10-11 owner）。
 *
 * 1. 「朝焼けと夕焼けの予報」の行 → 一覧（`/user/light`）
 * 2. 「朝焼けの前の晩に知らせる」の入切 → `PUT /user/profile` の `lightAlert`（既定 受け取る）
 *
 * **Pro でない人には行を出さない。** Web では何も売らない（購入へ案内しない）。Pro かどうかは自分のプロフィールの
 * `pro`（本人の応答は印を外していても資格のまま——`userProfile.ts` の `withBadgeFields`）で見る。
 * 読めなかったときも出さず、節の下の1文で言う（`page.tsx`）。前に Pro と読めた端末では、読む前から場所を取る
 */

import React from "react";
import { ROUTES } from "../../../lib/routes";
import { SettingsRowLink } from "./SettingsParts";
import { OwnToggle, type OwnSettings } from "./ownSettings";

export default function LightAlertSettings({ locale, own }: { locale: "ja" | "en"; own: OwnSettings }) {
    if (!own.pro || own.status === "error") return null;
    const en = locale === "en";
    return (
        <>
            <SettingsRowLink
                href={ROUTES.LIGHT_FORECAST}
                title={en ? "Sunrise and sunset forecast" : "朝焼けと夕焼けの予報"}
                detail={en ? "See this week's forecast for your wishlist places." : "行きたい場所の今週の予報を見ます。"}
                testId="settings-light"
            />
            <OwnToggle
                field="lightAlert" own={own} locale={locale}
                label={en ? "Sunrise alert" : "朝焼けの前の晩に知らせる"}
                detail={en
                    ? "If a wishlist place looks set for a clear, glowing sunrise, we'll tell you the evening before, in the iPhone app."
                    : "行きたい場所が、明日の朝に晴れて朝焼けになりそうなとき、前の晩に知らせます。iPhone のアプリに届きます。"}
            />
        </>
    );
}
