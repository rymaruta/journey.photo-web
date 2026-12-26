"use client";

import React from "react";
import type { Photo, Locale } from "@/lib/data/photos";
import ConfirmSheet from "./ConfirmSheet";

type Props = {
    /** 題の無い写真（題の行は出さない）は、`title` が空で来る */
    photo: Pick<Photo, "title"> | null;
    isOpen: boolean;
    onClose: () => void;
    onConfirm: () => void;
    locale: Locale;
    /** 消している間は閉じさせない（閉じても消えるので、「やめた」つもりになる） */
    deleting: boolean;
    /** ストーリーから作った写真のとき、ストーリーも一緒に消す道（主は「写真だけ削除する」） */
    onConfirmWithStory?: () => void;
};

/**
 * **写真を消す前に聞く**（板 Mypage_own_sp_delete_confirm）。自分の頁の「…」と、写真の編集の下の両方がこれを使う。
 */
export default function DeleteConfirmModal({ photo, isOpen, onClose, onConfirm, locale, deleting, onConfirmWithStory }: Props) {
    if (!photo) return null;
    const en = locale === "en";
    const title = typeof photo.title === "string"
        ? photo.title
        : (photo.title?.[locale] ?? photo.title?.ja ?? photo.title?.en ?? "");
    const gone = en ? "The image and comments will be deleted. This can't be undone." : "画像とコメントも消え、元に戻せません。";
    const what = onConfirmWithStory
        ? (en ? "This photo was made from a story. Choose whether to delete the story too." : "この写真はストーリーから作りました。ストーリーも一緒に削除するか、選んでください。")
        : title.trim() ? (en ? `Deletes “${title}”.` : `「${title}」を削除します。`) : "";
    return (
        <ConfirmSheet
            open={isOpen}
            title={en ? "Delete this photo?" : "この写真を削除しますか"}
            message={[what, gone].filter(Boolean).join("\n")}
            confirmLabel={onConfirmWithStory ? (en ? "Delete photo only" : "写真だけ削除する") : (en ? "Delete" : "削除する")}
            cancelLabel={en ? "Cancel" : "やめる"}
            also={onConfirmWithStory && { label: en ? "Delete the story too" : "ストーリーも一緒に削除する", onClick: onConfirmWithStory }}
            busy={deleting}
            onConfirm={onConfirm}
            onCancel={onClose}
        />
    );
}
