/**
 * ログイン・登録の入口に付ける `via`（「何を押してここへ来たか」）と、その理由の文言。
 * 2026-11-09 owner 承認「未ログインの反応を登録の入口にする」。
 *
 * 🔴 **許可リスト方式。** `via` は URL から来る（誰でも好きな文字列を付けられる）ので、
 * 画面に出すのは**ここに載せた値に対応する文だけ**。載っていない値は無かったことにして汎用の1行を出す
 * （`loginReason`）。文は全部このファイルに固定で置き、URL の文字列を一度も画面に流さない。
 *
 * `routes.ts`（`loginWithNext`）・ログイン画面・登録画面・トースト（`useGuestPrompt`）が共有する。
 * 依存を持たない（循環させない）。
 */

/**
 * `wish` は「行きたい」（登録の数え方 `signupFromVia` が見る値。変えない）。
 * `swipe` は撮影スポットを払う画面（`/swipe`・2026-11-11）の挟む札・足元の「地図で見る」から
 */
export const LOGIN_VIAS = ["wish", "like", "save", "follow", "comment", "upload", "swipe"] as const;
export type LoginVia = (typeof LOGIN_VIAS)[number];

/** URL の値が許可リストに在るときだけ返す（無ければ null） */
export function parseLoginVia(v: string | null | undefined): LoginVia | null {
    return v != null && (LOGIN_VIAS as readonly string[]).includes(v) ? (v as LoginVia) : null;
}

/** 途中から来た人への案内（板 Auth_login_sp_via）。`need` は要る理由、`get` は得られる事 */
export type LoginReason = { need: string | null; get: string };

/**
 * ログイン画面に出す「要る理由」と「得られる事」の2行。`via` が無い・許可外は `get` だけの汎用の1行。
 * 言い方は「〜にはログインが要ります」に揃える（2026-12-26）。ログイン前に開いた投稿の画面とも同じ。
 * ログイン・登録の画面は日本語だけなので、画面用は日本語。英語はトースト側（`GUEST_PROMPT_COPY`）が持つ。
 */
const LOGIN_REASON_JA: Record<LoginVia, { need: string; get: string }> = {
    wish: { need: "行きたい場所の保存にはログインが要ります", get: "ログインすると、あとで見返せます。" },
    like: { need: "いいねにはログインが要ります", get: "ログインすると、好きな写真をあとで見返せます。" },
    save: { need: "写真の保存にはログインが要ります", get: "ログインすると、あとで見返せます。" },
    follow: { need: "フォローにはログインが要ります", get: "ログインすると、フォロー中の人の写真が見られます。" },
    comment: { need: "コメントにはログインが要ります", get: "ログインすると、撮った人に感想を届けられます。" },
    upload: { need: "投稿にはログインが要ります", get: "ログインすると、あなたの写真を公開できます。" },
    swipe: { need: "選んだ場所を地図で見るにはログインが要ります", get: "ログインすると、選んだ場所が行きたい場所に入ります。" },
};
export const LOGIN_REASON_GENERIC_JA = "ログインすると、いいね、コメント、投稿ができます。";

export function loginReason(via: string | null | undefined): LoginReason {
    const v = parseLoginVia(via);
    return v ? LOGIN_REASON_JA[v] : { need: null, get: LOGIN_REASON_GENERIC_JA };
}

/** 登録画面の1行（便益）。`via` ごとには変えない */
export const SIGNUP_BENEFIT_JA = "登録すると、いいね、フォロー、コメント、保存、投稿ができるようになります。";
