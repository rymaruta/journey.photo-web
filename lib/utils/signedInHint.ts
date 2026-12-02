/**
 * **ログインしていそうな端末の印**（ホームのちらつき止め・2026-12-02 札 journey.photo-ios#796 の確かめ役）。
 *
 * ホームは静的な HTML（＝ログインの前の形。検索の入口なので h1・写真・地図のリンクを持つ）を先に出し、
 * ログインを確かめてからログインのあとの形へ替える。そのままだとログインしている人に、ログインの前のホームが一瞬出る。
 *
 * そこで HTML を描く前に、端末にログインの控え（Cognito の `LastAuthUser`）があるかだけを見て、`<html>` に印を付ける。
 * 印がある間は、ログインの前のホームを隠して、ログインのあとの形の骨組みを出す（どちらでもない同じ形の空き）。
 * 確かめ終わってログインしていなかったら印を外す（`clearSignedInHint`）——控えが古いだけの人にも、すぐ元のホームが出る。
 *
 * - 控えの中身（鍵）は読まない。あるかどうかだけ
 * - 検索のクローラーには控えが無いので、いつもログインの前の HTML がそのまま見える
 */
export const SIGNED_IN_HINT_ATTR = "data-signed-in-hint";
/** 印がある間は隠す（ログインの前のホーム） */
export const HIDE_WHEN_SIGNED_IN_ATTR = "data-hide-when-signed-in";
/** 印がある間だけ出す（ログインのあとの形の骨組み） */
export const SHOW_WHEN_SIGNED_IN_ATTR = "data-show-when-signed-in";

export const SIGNED_IN_HINT_CSS =
    `[${SHOW_WHEN_SIGNED_IN_ATTR}]{display:none}`
    + `html[${SIGNED_IN_HINT_ATTR}] [${SHOW_WHEN_SIGNED_IN_ATTR}]{display:block}`
    + `html[${SIGNED_IN_HINT_ATTR}] [${HIDE_WHEN_SIGNED_IN_ATTR}]{display:none!important}`;

/** 描く前に走らせる1行（`clientId` は形を確かめてから埋める・`lib/auth/config.ts` と同じ形） */
export function signedInHintScript(clientId: string): string {
    if (!/^[\w+]+$/.test(clientId)) return "";
    return `try{if(localStorage.getItem("CognitoIdentityServiceProvider.${clientId}.LastAuthUser"))document.documentElement.setAttribute("${SIGNED_IN_HINT_ATTR}","")}catch(e){}`;
}

/** 確かめ終わってログインしていなかったら外す */
export function clearSignedInHint(): void {
    try { document.documentElement.removeAttribute(SIGNED_IN_HINT_ATTR); } catch { /* 無ければそのまま */ }
}
