"use client";

import type { ReactNode } from "react";
import ConfirmSheet from "./ConfirmSheet";

/**
 * **保存していない変更があるまま離れようとしたとき**に聞く
 * （写真の編集、プロフィールの編集、旅行プランの日程）。
 * 同じことを聞くので、文も形もここ1つに置く（2026-12-21）
 *
 * `away` は「戻る」ではない離れ方（設定へ進む、別のプランを開くなど）。何が失われるかを `message` で替えられる
 */
export default function LeaveUnsavedSheet({ open, locale, away = false, message, onLeave, onStay }: {
    open: boolean;
    locale: "ja" | "en";
    away?: boolean;
    message?: ReactNode;
    onLeave: () => void;
    onStay: () => void;
}) {
    const isJa = locale !== "en";
    const text = away
        ? (isJa
            ? "保存していない変更があります。このまま進むと、直した内容は失われます。"
            : "You have unsaved changes. If you continue, your edits will be lost.")
        : (isJa
            ? "保存していない変更があります。戻ると、直した内容は失われます。"
            : "You have unsaved changes. If you go back, your edits will be lost.");
    return (
        <ConfirmSheet
            open={open}
            title={isJa ? "保存していない変更があります" : "You have unsaved changes"}
            message={message ?? text}
            confirmLabel={away
                ? (isJa ? "破棄して進む" : "Discard and continue")
                : (isJa ? "破棄して戻る" : "Discard and go back")}
            cancelLabel={isJa ? "編集を続ける" : "Keep editing"}
            onConfirm={onLeave}
            onCancel={onStay}
        />
    );
}
