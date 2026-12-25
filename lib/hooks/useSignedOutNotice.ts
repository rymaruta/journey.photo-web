import { useEffect, useRef } from "react";
import { useToast } from "./useToast";
import type { MemberGate } from "./useMemberGate";

/**
 * 書きかけがあるままログインが切れたことを、一度だけ伝える。
 *
 * 書きかけがあると、画面はログインへ送り返さない（`useMemberGate`、`useLoginRedirect` の注記）。
 * 黙っていると、保存を押しても失敗し続ける画面に取り残されるので、保存できないことと直し方を言う。
 * 写真の編集とプロフィールの編集が同じものを1つずつ書いていたので、ハイライトに足すときにここへ集めた。
 *
 * - **伝えるのは未ログインのときだけ。** 権限が付いていない人（`no-group`）はログインしているので、
 *   「ログインが切れました」は事実と違ううえ、直し方も効かない
 * - **ログインし直したら札を下ろす。** 下ろさないと、もう一度切れたときに無言になる
 */
export function useSignedOutNotice(state: MemberGate, hasUnsavedWork: boolean, locale: string): void {
    const { showToast } = useToast();
    const told = useRef(false);
    useEffect(() => {
        if (state === "ok") { told.current = false; return; }
        if (state !== "anonymous" || !hasUnsavedWork || told.current) return;
        told.current = true;
        showToast(locale === "en"
            ? "You are signed out. This can't be saved yet — sign in again in another tab, then save."
            : "ログインが切れました。この内容は保存できません。別のタブでログインし直してから、もう一度保存してください", "error");
    }, [state, hasUnsavedWork, locale, showToast]);
}
