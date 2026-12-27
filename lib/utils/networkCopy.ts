/**
 * **届かなかったときの文を1つに**（板 Errors_failed の「送れなかったとき」・2026-12-26）。
 *
 * 端末が圏外と言っているときだけ「電波が届いていません」と言い、つながっているのに届かなかったときは
 * 「通信できませんでした」と言う（ホテルの Wi-Fi やサーバーの不調を、電波のせいにしない）。
 * 書いた物、入れた物が残っている画面では、残っていることも添える（`kept`）
 */

/** 書いた文（コメント、意見）／入れた内容（ログイン、設定） */
export type Kept = "written" | "filled";

const COPY = {
    offline: {
        ja: { none: "電波が届いていません。電波が戻ったら、もう一度お試しください。",
              written: "電波が届いていません。書いた文は残してあります。\n電波が戻ったら、もう一度送ってください。",
              filled: "電波が届いていません。入れた内容は残っています。電波が戻ったら、もう一度押してください。" },
        en: { none: "You're offline. Try again when you're back online.",
              written: "You're offline. What you wrote is still here.\nSend it again when you're back online.",
              filled: "You're offline. What you entered is still here. Try again when you're back online." },
    },
    failed: {
        ja: "通信できませんでした。通信を確かめて、もう一度お試しください。",
        en: "Couldn't connect. Check your connection and try again.",
    },
} as const;

/** 端末が圏外と言っているか（サーバー側と、分からない端末では false）。型を緩めるのは、画面の型を持たない api-user からも読まれるため */
export const isOffline = (): boolean => typeof navigator !== "undefined" && (navigator as { onLine?: boolean }).onLine === false;

/** 圏外のときの文。圏外でなければ null（呼ぶ側が「（何）できませんでした」を言う） */
export function offlineMessage(kept?: Kept, en = false): string | null {
    return isOffline() ? COPY.offline[en ? "en" : "ja"][kept ?? "none"] : null;
}

/** 届かなかったときの文（圏外なら電波のこと、そうでなければ通信のこと） */
export function connectionMessage(en = false, kept?: Kept): string {
    return offlineMessage(kept, en) ?? COPY.failed[en ? "en" : "ja"];
}

/** 「届かなかった」の印を兼ねる文（`userFetch` が投げ、`sessionErrorMessage` が見分ける） */
export const NETWORK_UNREACHABLE_MESSAGE = COPY.failed.ja;
