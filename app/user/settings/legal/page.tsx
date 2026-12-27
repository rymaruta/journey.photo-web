"use client";

/** 利用規約とプライバシーポリシー（iOS `LegalLinksView`）。設定の「ヘルプ」の1行から開く。中身はサイトの頁（`/terms`・`/privacy`） */

import React from "react";
import { useLocale } from "../../../i18n/context";
import { ROUTES } from "../../../../lib/routes";
import { SETTINGS_CARD, SettingsRowLink, SettingsShell } from "../SettingsParts";

export default function LegalLinksPage() {
    const { locale } = useLocale();
    const en = locale === "en";
    return (
        <SettingsShell
            title={en ? "Terms & Privacy" : "利用規約とプライバシーポリシー"}
            lead={en ? "The rules for using this site, and how we handle your information." : "このサイトを使うときの決まりと、情報の扱いです。"}
            guest={en ? "This settings page is for people who are logged in." : "この設定の画面は、ログインした人だけの画面です。"}
        >
            <div className={SETTINGS_CARD}>
                <SettingsRowLink href={ROUTES.TERMS} title={en ? "Terms of Use" : "利用規約"}
                                 detail={en ? "What you can post, what isn't allowed, and rights to your photos" : "投稿できるもの、禁止事項、投稿した写真の権利"} />
                <SettingsRowLink href={ROUTES.PRIVACY} title={en ? "Privacy Policy" : "プライバシーポリシー"}
                                 detail={en ? "What we collect, how photo locations are handled, and deleting your data" : "取得する情報、写真の位置情報の扱い、データの削除"} />
            </div>
        </SettingsShell>
    );
}
