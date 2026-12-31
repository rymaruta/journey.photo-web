"use client";

/**
 * 設定の、**光と天気の知らせの2行**（Pro・iOS と同じ置き場所）。
 *
 * 1. 「旅と写真」の先頭: 「朝焼けと夕焼けの予報」 → 一覧（`/user/light`）
 * 2. 「通知」の節: 「朝焼けの前の晩に知らせる」の入切 → `PUT /user/profile` の `lightAlert`（既定 受け取る）
 *
 * **Pro でない人には出さない。** Web では何も売らない（購入へ案内しない）。Pro かどうかは自分のプロフィールの
 * `pro`（本人の応答は印を外していても資格のまま——`userProfile.ts` の `withBadgeFields`）で見る。
 * 読めなかったときも出さず、Pro の節の下の1文で言う（`page.tsx`）。前に Pro と読めた端末では、読む前から場所を取る
 */

import React from "react";
import { ROUTES } from "../../../lib/routes";
import { SettingsGroup, SettingsRowLink } from "./SettingsParts";
import { OwnToggle, type OwnSettings } from "./ownSettings";

type Props = { locale: "ja" | "en"; own: OwnSettings };

/** この2行を出す人か */
export const showsLight = (own: OwnSettings) => own.pro && own.status !== "error";

export function LightForecastRow({ locale, own }: Props) {
    if (!showsLight(own)) return null;
    const en = locale === "en";
    return (
        <SettingsRowLink
            href={ROUTES.LIGHT_FORECAST}
            title={en ? "Sunrise and sunset forecast" : "朝焼けと夕焼けの予報"}
            detail={en ? "See this week's forecast for your wishlist places." : "行きたい場所の今週の予報を見ます。"}
            testId="settings-light"
        />
    );
}

/** 「通知」の節。中身がこれだけなので、出さない人には見出しも出さない */
export function NotificationSettings({ locale, own }: Props) {
    if (!showsLight(own)) return null;
    const en = locale === "en";
    return (
        <SettingsGroup id="notifications" testId="settings-notifications-group">
            <OwnToggle
                field="lightAlert" own={own} locale={locale}
                label={en ? "Sunrise alert" : "朝焼けの前の晩に知らせる"}
                detail={en
                    ? "If a wishlist place looks set for a clear, glowing sunrise, we'll tell you the evening before, in the iPhone app."
                    : "行きたい場所が、明日の朝に晴れて朝焼けになりそうなとき、前の晩に知らせます。iPhone のアプリに届きます。"}
            />
        </SettingsGroup>
    );
}
