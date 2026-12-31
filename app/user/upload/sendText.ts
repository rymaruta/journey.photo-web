import type { Audience } from "../../../lib/utils/audience";
import { userFacingUploadError } from "./errorText";

/** 端末が圏外と言っているか（送り終えた瞬間に見る） */
export const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

/** 5xx の答え。API Gateway の 504 のように、サーバーでは保存が通っていることがある */
export class SaveUnclearError extends Error {}

/**
 * 保存で落ちた写真の理由と、**通ったか分からない回か**。`sent` は保存の要求を出したか。
 * 素の `Error` は、ログイン切れなど要求の前に止めた物と 4xx（通っていない）。通信断と時間切れは名前が違う
 */
export function saveFailure(err: unknown, sent: boolean, locale: string): { error: string; inDoubt: boolean } {
    const inDoubt = sent && (err instanceof SaveUnclearError || (err as { name?: string } | null)?.name !== "Error");
    // 5xx の文は「保存できませんでした」と言い切るので、分からない回には出さない
    return inDoubt
        ? { error: locale === "en" ? "Couldn't confirm it was saved." : "保存できたか確かめられませんでした。", inDoubt }
        : { error: userFacingUploadError(err), inDoubt };
}

/**
 * 送れなかったときの「何が起きたか」と「次にする事」（板 Upload_post_sp_error の1と4）。
 * 押したボタンのすぐ下に残す。数秒で消えるトーストには出さない
 */
export function sendFailureText({ failed, sent, total, nothingSaved, inDoubt = false, published, offline, locale }: {
    failed: number;
    /** 投稿（下書き）まで済んだ数 */
    sent: number;
    total: number;
    /** 1件にまとめる回。1枚でも落ちたら、まだ何も投稿していない */
    nothingSaved: boolean;
    /** 保存が通ったか分からない。「まだ投稿していません」と言わず、外すことも勧めない（外すと2件目ができうる） */
    inDoubt?: boolean;
    published: boolean;
    offline: boolean;
    locale: string;
}): { message: string; note: string } {
    const en = locale === "en";
    const none = nothingSaved || sent === 0;
    const verb = published ? "投稿" : "保存";
    const press = published ? "「投稿する」" : "「下書きに保存する」";
    if (inDoubt) {
        const some = !none && total > 1;
        return en
            ? { message: `${offline ? "You're offline. " : ""}We couldn't confirm whether ${some ? `${failed} of ${total}` : "this"} was ${published ? "posted" : "saved"}.`,
                note: `Keep the photos as they are and press the button again${offline ? " when you're back online" : ""}.\nIt won't be ${published ? "posted" : "saved"} twice.` }
            : { message: `${offline ? "電波が届いていません。" : ""}${some ? `${total}件のうち${failed}件は、` : ""}${verb}できたか確かめられませんでした。`,
                note: `写真を外さずに、${offline ? "電波が戻ったら" : ""}もう一度${press}を押してください。\n押し直しても、2件にはなりません。` };
    }
    if (offline) {
        return en
            ? { message: `You're offline. ${none ? `Nothing has been ${published ? "posted" : "saved"} yet.` : `${failed} of ${total} couldn't be ${published ? "posted" : "saved"}.`}`,
                note: "Your photos and text are still here. Try again when you're back online." }
            : { message: `電波が届いていません。${none ? `まだ${verb}していません。` : `${total}件のうち${failed}件を${verb}できませんでした。`}`,
                note: `写真と書いた内容は残っています。電波が戻ったら、もう一度${press}を押してください。` };
    }
    if (!none) {
        return en
            ? { message: `${failed} of ${total} couldn't be ${published ? "posted" : "saved"}.`,
                note: `The other ${sent} went through. Press the button again to send only what's left.` }
            : { message: `${total}件のうち${failed}件を${verb}できませんでした。`,
                note: `${sent}件は${verb}できています。${press}をもう一度押すと、残りの${total - sent}件だけを送ります。` };
    }
    return en
        ? { message: `${failed} photo(s) couldn't be sent, so nothing has been ${published ? "posted" : "saved"} yet.`,
            note: `Try again${total > 1 ? ", or remove the photos that failed" : ""}.\nWhat you wrote is still here.` }
        : { message: `${failed}枚を送れなかったため、まだ${verb}していません。`,
            note: `もう一度押す${total > 1 ? "か、送れなかった写真を外してください" : "と、続きから送ります"}。\n書いた内容は残っています。` };
}

/** 終わった知らせ（トースト）の2行 */
export function sentText({ count, grouped, published, audience, daily = false, locale }: {
    count: number; grouped: boolean; published: boolean; audience: Audience; daily?: boolean; locale: string;
}): { message: string; detail?: string } {
    const en = locale === "en";
    if (!published) {
        return en
            ? { message: grouped ? `Saved 1 draft (${count} photos)` : count > 1 ? `Saved ${count} drafts` : "Saved as a draft", detail: "You can edit and publish it later." }
            : { message: grouped ? `${count}枚を1件の下書きに保存しました` : count > 1 ? `${count}件を下書きに保存しました` : "下書きに保存しました", detail: "あとで編集して公開できます。" };
    }
    if (daily) {
        const n = !grouped && count > 1 ? count : 0;
        return { message: en ? (n ? `Posted ${n} photos to Daily` : "Posted to Daily") : `日常に${n ? `${n}枚` : ""}投稿しました` };
    }
    if (audience !== "everyone") {
        const who = audience === "followers" ? (en ? "your followers" : "フォロワーのみ") : (en ? "your close friends" : "親しい友達だけ");
        return en ? { message: `Shared with ${who}`, detail: "It won't appear on the website." }
            : { message: `${who}に公開しました`, detail: "ウェブサイトには載りません。" };
    }
    return { message: grouped ? (en ? `Posted ${count} photos as one post` : `${count}枚を1件の投稿にしました`)
        : count > 1 ? (en ? `Posted ${count} photos` : `${count}件を投稿しました`)
        : (en ? "Posted" : "投稿しました") };
}
