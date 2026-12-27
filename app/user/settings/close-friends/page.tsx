"use client";

/** 親しい友達（iOS `CloseFriendsView`）。「保存する」が頁の上の帯に載るので、頁の入れ物ごと `CloseFriends` が描く */

import React from "react";
import { useAuth } from "../../../auth/context";
import { useLocale } from "../../../i18n/context";
import CloseFriends from "../CloseFriends";

export default function CloseFriendsPage() {
    const { userId } = useAuth();
    const { locale } = useLocale();
    return <CloseFriends locale={locale === "en" ? "en" : "ja"} userId={userId} />;
}
