"use client";

/**
 * 親しい友達（iOS `CloseFriendsView`・板 `CloseFriends.dc.html`）。
 * 2026-11-04: 設定の中に一覧ごと開いていたのを、iOS と同じく設定の行 → この画面にした。
 * 中身（選ぶ・探す・保存）は今までの部品（`CloseFriends`）をそのまま使う。
 */

import React from "react";
import { useAuth } from "../../../auth/context";
import { useLocale } from "../../../i18n/context";
import { SettingsShell } from "../SettingsParts";
import CloseFriends from "../CloseFriends";

export default function CloseFriendsPage() {
    const { userId } = useAuth();
    const { locale } = useLocale();
    const en = locale === "en";
    return (
        <SettingsShell
            title={en ? "Close friends" : "親しい友達"}
            section="audience"
            lead={en ? "Photos shared with Close friends are visible only to the people you pick. They won't be notified." : "公開範囲を「親しい友達」にした写真は、選んだ人だけが見られます。選んだことは、相手に知らせません。"}
            guest={en ? "Close friends is for people who are logged in." : "親しい友達は、ログインした人だけの画面です。"}
        >
            {userId && <CloseFriends locale={en ? "en" : "ja"} userId={userId} />}
        </SettingsShell>
    );
}
