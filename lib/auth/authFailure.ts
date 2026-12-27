import { isOffline } from "../utils/networkCopy";

/**
 * **ログインと登録で同じ、失敗の文**（板 Auth_login_sp_error、Auth_signup_sp_error）。
 * 同じ失敗を、2つの頁で違う言い方にしない。置き場所は、欄のせいならその欄のすぐ下、そうでなければボタンのすぐ上
 */

/** 欄のせいではない失敗。`note` は次にする事 */
export type AuthFailure = { message: string; note?: string };

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** 送る前に分かる、メールアドレスの誤り */
export const emailProblem = (v: string): string | undefined =>
    !v.trim() ? "メールアドレスを入れてください。" : !EMAIL_SHAPE.test(v.trim()) ? "メールアドレスの形が正しくありません。" : undefined;

/** 文の終わりに「。」が無ければ足す（サーバーの一文は付いていないことがある） */
export const sentence = (m: string) => (/[。！？.]$/.test(m) ? m : `${m}。`);

/** 通信と、そのほかの失敗。圏外は、端末がつながっていないと分かるときだけ言う */
export function failureOf(what: string, button: string, network: boolean): AuthFailure {
    if (isOffline()) return { message: "電波が届いていません。", note: `入れた内容は残してあります。電波が戻ったら、もう一度「${button}」を押してください。` };
    return network
        ? { message: what, note: `入れた内容は残っています。通信を確かめて、もう一度「${button}」を押してください。` }
        : { message: what, note: "しばらく時間をおいてから、もう一度お試しください。" };
}

/** 回数の上限に当たった */
export const LIMIT: AuthFailure = { message: "しばらく時間をおいてから、もう一度お試しください。" };

/** もう使われているメールアドレス。同じ物をもう一度送っても変わらないので、ログインへ案内する */
export const REGISTERED: AuthFailure = {
    message: "このメールアドレスは登録済みです。",
    note: "そのアカウントでログインしてください。\nパスワードを忘れたときは、ログインの画面で決め直せます。",
};
