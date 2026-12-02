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

/**
 * **JS が読めなかったときに骨組みのままにしない。** 描く前のスクリプト（インラインなので JS の束が読めなくても走る）が
 * 時計を掛け、この時間が過ぎても頁が組み上がっていなければ（`HINT_READY_FLAG` が立っていなければ）印を外して、
 * ログインの前のホームに戻す。組み上がったあとはログインを確かめる側（`clearSignedInHint`）に任せる。
 * CSS の animation で `display` を戻す形は、`display` の移り変わりを扱えない古い Safari で効かないので採らなかった
 */
export const HINT_FALLBACK_MS = 6000;
/** 頁が組み上がった印（`window` の上・ホームの部品が付ける） */
export const HINT_READY_FLAG = "__jpHomeReady";

export const SIGNED_IN_HINT_CSS =
    `[${SHOW_WHEN_SIGNED_IN_ATTR}]{display:none}`
    + `html[${SIGNED_IN_HINT_ATTR}] [${SHOW_WHEN_SIGNED_IN_ATTR}]{display:block}`
    + `html[${SIGNED_IN_HINT_ATTR}] [${HIDE_WHEN_SIGNED_IN_ATTR}]{display:none!important}`;

/** 描く前に走らせる1行（`clientId` は形を確かめてから埋める・`lib/auth/config.ts` と同じ形） */
export function signedInHintScript(clientId: string): string {
    if (!/^[\w+]+$/.test(clientId)) return "";
    return `try{if(localStorage.getItem("CognitoIdentityServiceProvider.${clientId}.LastAuthUser")){var d=document.documentElement;d.setAttribute("${SIGNED_IN_HINT_ATTR}","");`
        + `setTimeout(function(){if(!window.${HINT_READY_FLAG})d.removeAttribute("${SIGNED_IN_HINT_ATTR}")},${HINT_FALLBACK_MS})}}catch(e){}`;
}

/** 頁が組み上がった（JS が読めた）。これより後は、描く前のスクリプトの時計は印を外さない */
export function markSignedInHintReady(): void {
    try { (window as unknown as Record<string, unknown>)[HINT_READY_FLAG] = true; } catch { /* 無ければそのまま */ }
}

/** 確かめ終わってログインしていなかったら外す */
export function clearSignedInHint(): void {
    try { document.documentElement.removeAttribute(SIGNED_IN_HINT_ATTR); } catch { /* 無ければそのまま */ }
}
