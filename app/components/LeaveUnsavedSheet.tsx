"use client";

import ConfirmSheet from "./ConfirmSheet";

/** 離れ方。言い方だけが変わる（戻る／ほかへ進む／閉じる／上げていない写真を置いて進む） */
export type LeaveKind = "back" | "continue" | "close" | "post";

const COPY: Record<LeaveKind, { ja: { message: string; confirm: string }; en: { message: string; confirm: string } }> = {
    back: {
        ja: { message: "保存していない変更があります。戻ると、直した内容は失われます。", confirm: "保存せずに戻る" },
        en: { message: "You have unsaved changes. If you go back, your edits will be lost.", confirm: "Discard and go back" },
    },
    continue: {
        ja: { message: "保存していない変更があります。このまま進むと、直した内容は失われます。", confirm: "保存せずに進む" },
        en: { message: "You have unsaved changes. If you continue, your edits will be lost.", confirm: "Discard and continue" },
    },
    close: {
        ja: { message: "保存していない変更があります。閉じると、直した内容は失われます。", confirm: "保存せずに閉じる" },
        en: { message: "You have unsaved changes. If you close this, your edits will be lost.", confirm: "Discard and close" },
    },
    // 投稿の画面は、離れるときに書きかけを端末に控える（`uploadDraft`）。**「失われます」とは言わない**——
    // 控えられない端末もあるので「残ります」とも言わない
    post: {
        ja: { message: "まだ投稿していない写真があります。このまま進むと、投稿の画面を離れます。", confirm: "このまま進む" },
        en: { message: "You have photos you haven't posted yet. If you continue, you'll leave this page.", confirm: "Continue anyway" },
    },
};

/**
 * **保存していない変更があるまま離れようとしたとき**に聞く
 * （写真の編集、プロフィールの編集、旅行プランの日程、下のタブの「投稿」からストーリーを選んだとき）。
 * 同じことを聞くので、文も形もここ1つに置く（2026-12-21）
 */
export default function LeaveUnsavedSheet({ open, locale, kind = "back", onLeave, onStay }: {
    open: boolean;
    locale: "ja" | "en";
    kind?: LeaveKind;
    onLeave: () => void;
    onStay: () => void;
}) {
    const en = locale === "en";
    const copy = COPY[kind][en ? "en" : "ja"];
    return (
        <ConfirmSheet
            open={open}
            title={kind === "post"
                ? (en ? "Your post isn't finished" : "投稿がまだ終わっていません")
                : (en ? "You have unsaved changes" : "保存していない変更があります")}
            message={copy.message}
            confirmLabel={copy.confirm}
            cancelLabel={en ? "Keep editing" : "編集を続ける"}
            onConfirm={onLeave}
            onCancel={onStay}
        />
    );
}
