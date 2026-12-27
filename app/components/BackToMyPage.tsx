"use client";

import React from "react";
import { useAuth } from "../auth/context";
import { useLocale } from "../i18n/context";
import { ROUTES } from "../../lib/routes";
import { BackLink } from "./formParts";

/**
 * 自分だけの一覧（行きたい場所、保存した写真、いいねした写真、旅行プラン）のいちばん上の「マイページに戻る」
 * （板 Saved_changes の4、Trips_changes の8・2026-12-26）。スマホの段は高さ 48、PC は 64。字 15・当たり 44。
 *
 * ログインしていない人には出さず、代わりに頭の上の余白だけを取る（頭の `pt-2` と合わせて 24、PC は 32）（行き先のマイページが無い）
 */
export default function BackToMyPage() {
    const { isAuthenticated, userId, loading } = useAuth();
    const { locale } = useLocale();
    // 確かめている間も段の高さを取る（ログイン中の人の画面が、あとから下がらない）
    if (loading) return <div aria-hidden="true" className="h-[48px] lg:h-[64px]" />;
    if (!isAuthenticated || !userId) return <div aria-hidden="true" className="h-[16px] lg:h-[32px]" />;
    return <BackLink href={ROUTES.USER_PROFILE(userId)} testId="back-to-mypage">{locale === "en" ? "Back to My page" : "マイページに戻る"}</BackLink>;
}
