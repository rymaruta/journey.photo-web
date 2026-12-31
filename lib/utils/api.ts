// lib/utils/api.ts
// API リクエストユーティリティ
// NEXT_PUBLIC_API_BASE_URL が設定されている場合は Lambda、未設定の場合はローカル API Routes を使用

// **薄い入口から引く。** 端末に何も残っていなければ、認証 SDK
// （gzip 28KB）を読み込まずに「ログインしていない」を返す。
// このファイルは API を叩く全画面が読むので、ここが静的に
// `auth/cognito` を掴んでいると SDK が**全ページの共通チャンク**に載る。
import { lookupSession } from "../auth/session";
import { NETWORK_UNREACHABLE_MESSAGE, offlineMessage } from "./networkCopy";

function getBaseUrl(): string {
    const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
    const useLocalApi = process.env.NEXT_PUBLIC_USE_LOCAL_API === "true";

    if (apiBaseUrl && !useLocalApi) {
        return apiBaseUrl.replace(/\/$/, "");
    }
    return "/api";
}

function getUserApiBaseUrl(): string {
    // ローカルAPIを使う指定は管理APIと同じく効かせる。
    // 以前はここだけ見ていなかったので、NEXT_PUBLIC_USE_LOCAL_API=true でも
    // userFetch だけが .env.local に残っている本番のユーザーAPIを叩いていた。
    // ストーリー投稿・プロフィール更新・**退会**まで本番に飛ぶ。
    if (process.env.NEXT_PUBLIC_USE_LOCAL_API === "true") return "/api";
    const userApiBaseUrl = process.env.NEXT_PUBLIC_USER_API_BASE_URL;
    if (userApiBaseUrl) {
        return userApiBaseUrl.replace(/\/$/, "");
    }
    // フォールバック: 管理者APIと同じ（ローカル開発用）
    return getBaseUrl();
}

/**
 * API の打ち切り（ミリ秒）。応答の返らない回線で、画面が待ち続けて固まらないように。
 * API Gateway は29秒で切るので、その手前で諦める。S3 への PUT はこの経路を通らない。
 */
export const REQUEST_TIMEOUT_MS = 20_000;

/**
 * 打ち切りを個別に伸ばす口。退会は最長23秒かかる（`account.ts` の `CLEANUP_RESERVE_MS`）ので20秒では足りない。
 * 先に降りると、写真だけ消えてログインできるアカウントが残る。
 */
export type ApiRequestInit = RequestInit & { timeoutMs?: number };

/**
 * 時間切れの中断を足した `RequestInit` を作る。呼び出し側の `signal` も生かす。
 * 理由は `TimeoutError` にする（`AbortError` は「自分で畳んだ」として各所が黙って捨てる）。
 */
/**
 * トークンの取得（`lookupSession`）にも打ち切りを掛ける。期限切れだと Cognito へ通信し、
 * ライブラリに時間切れが無いので、返らなければ `fetch` に届かない。
 */
/**
 * トークン取得の待ち。**要求ごとの打ち切りとは別に、短く固定する**
 * ——`sessionWithTimeout` → `fetchWithTimeout` は直列なので、同じ値を使うと
 * 最悪で倍かかる（退会の35秒なら70秒。「20秒で諦める」と言えなくなる）。
 * トークンの更新に10秒以上かかる回線では、どのみち本体も通らない。
 */
const SESSION_TIMEOUT_MS = 10_000;

async function sessionWithTimeout(ms: number) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            // **`lookupSession` で引く。** `getCurrentSession` は「確かめられ
            // なかった」を捨てて null にするので、通信できないだけの回まで
            // 「ログインしてください」と言うことになる
            lookupSession(),
            new Promise<never>((_res, rej) => {
                timer = setTimeout(
                    () => rej(new DOMException(`応答がありません（${Math.round(ms / 1000)}秒）`, "TimeoutError")),
                    ms,
                );
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}

function withTimeout(options?: ApiRequestInit): { init: RequestInit; done: () => void } {
    const ms = options?.timeoutMs ?? REQUEST_TIMEOUT_MS;
    const controller = new AbortController();
    const timer = setTimeout(
        () => controller.abort(new DOMException(`応答がありません（${Math.round(ms / 1000)}秒）`, "TimeoutError")),
        ms,
    );
    const caller = options?.signal;
    const relay = () => controller.abort(caller?.reason);
    if (caller) {
        if (caller.aborted) controller.abort(caller.reason);
        else caller.addEventListener("abort", relay, { once: true });
    }
    const rest = { ...options };
    delete rest.timeoutMs;   // 素の `fetch` に知らない項目を渡さない
    return {
        init: { ...rest, signal: controller.signal },
        done: () => {
            clearTimeout(timer);
            caller?.removeEventListener("abort", relay);
        },
    };
}

/**
 * 本文の読み取りにも時間切れを掛ける。中断ではなく読み取り側を競走させる
 * （本文の途中で `abort` すると理由が捨てられて `AbortError` になり、読む前だと応答が二度と読めない）。
 */
function guardBody(res: Response, ms: number): Response {
    const race = <T,>(run: () => Promise<T>): Promise<T> => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        return Promise.race([
            run(),
            new Promise<never>((_r, rej) => {
                timer = setTimeout(
                    () => rej(new DOMException(`応答がありません（${Math.round(ms / 1000)}秒）`, "TimeoutError")),
                    ms,
                );
            }),
        ]).finally(() => clearTimeout(timer));
    };
    const json = res.json.bind(res);
    const text = res.text.bind(res);
    Object.defineProperty(res, "json", { configurable: true, value: () => race(json) });
    Object.defineProperty(res, "text", { configurable: true, value: () => race(text) });
    return res;
}

/**
 * 打ち切り付きで投げる。ヘッダまでは中断で、本文は読み取り側の競走で守る。
 * **ヘッダが来たらタイマーは必ず片付ける**——残すと、応答を受け取ってから
 * 他の待ち事を挟む経路（`Promise.all`）で本文が読めなくなる（実測）。
 */
async function fetchWithTimeout(url: string, options?: ApiRequestInit): Promise<Response> {
    const { init, done } = withTimeout(options);
    try {
        const res = await fetch(url, init);
        return guardBody(res, options?.timeoutMs ?? REQUEST_TIMEOUT_MS);
    } finally {
        done();
    }
}

/**
 * 認証不要のリクエスト（写真一覧取得など）
 */
export async function publicFetch(path: string, options?: ApiRequestInit): Promise<Response> {
    const base = getBaseUrl();
    const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;
    return fetchWithTimeout(url, options);
}

/**
 * 一般ユーザーAPI向け認証付きリクエスト（アップロードのみ）
 */
export async function userFetch(path: string, options?: ApiRequestInit): Promise<Response> {
    const base = getUserApiBaseUrl();
    const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;

    const { session, unreachable } = await sessionWithTimeout(SESSION_TIMEOUT_MS);
    const token = session?.getIdToken()?.getJwtToken();

    if (!token) {
        // 確かめられなかっただけの回に「ログインしてください」と言わない
        throw new Error(unreachable ? NETWORK_UNREACHABLE_MESSAGE : AUTH_REQUIRED_MESSAGE);
    }

    return fetchWithTimeout(url, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            ...(options?.headers ?? {}),
            Authorization: `Bearer ${token}`,
        },
    });
}

/**
 * 一般ユーザーAPI向けの認証不要リクエスト（ユーザー検索・公開プロフィールなど）。
 *
 * publicFetch は管理APIを向いているため、ユーザーAPI にしか無いエンドポイントは
 * こちらを使う（間違えると 404 になり、その失敗は握り潰されて表示が空になる）。
 */
export async function userPublicFetch(path: string, options?: ApiRequestInit): Promise<Response> {
    const base = getUserApiBaseUrl();
    const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;
    return fetchWithTimeout(url, options);
}

/**
 * API のエラー応答から、利用者に見せる一文を取り出す（このAPIは日本語の理由を `{ error }` で返す）。
 * 読めなければ渡された既定文。
 */
/**
 * トークンが取れないときに userFetch / userPublicFetch が投げるエラーの文言。
 * 呼び出し側の catch はこれと比較して「通信の失敗」と「未ログイン」を
 * 見分ける（文字列の重複比較を散らばらせない）。
 */
export const AUTH_REQUIRED_MESSAGE = "認証が必要です。ログインしてください。";

/**
 * セッションを確かめられなかったときの文言（機内モード、ホテルや空港の Wi-Fi など）。
 * ログインし直す案内は出さない（その通信も通らない）。
 */
export { NETWORK_UNREACHABLE_MESSAGE };

/**
 * こちらが組み立てた「そのまま画面に出してよい」失敗の文言。
 * 違うもの（`TypeError: Failed to fetch` など）なら null。
 */
export function sessionErrorMessage(e: unknown): string | null {
    const m = e instanceof Error ? e.message : "";
    if (m === AUTH_REQUIRED_MESSAGE) return m;
    // 圏外は、`fetch` が技術文字列で落ちた回も同じ文で言う（「（何）できませんでした」だけだと何度も押す）
    return offlineMessage() ?? (m === NETWORK_UNREACHABLE_MESSAGE ? m : null);
}

/** 期限切れトークンで API Gateway が返す 401 定型に対する置き換え文言 */
export const SESSION_EXPIRED_MESSAGE = "セッションの有効期限が切れています。ログインし直してください";

/**
 * 「消そうとしたものが既に無い」と読める 404 か。サーバーが返した 404（日本語の `{ error }` を持つ）だけを見る。
 * ルートが無いときの API Gateway の 404（`{ message: "Not Found" }`）は成功にしない。
 */
export async function isGoneResponse(res: Response): Promise<boolean> {
    if (res.status !== 404) return false;
    try {
        const data = await res.clone().json() as { error?: unknown };
        return typeof data.error === "string" && data.error.length > 0;
    } catch {
        return false;   // JSON でない＝うちの API の応答ではない
    }
}

/**
 * 「その道がまだ無い」404 か（API Gateway の `{ message: "Not Found" }`）。
 * 新しい口へ切り替える途中で、古い口に戻ってよい回だけを見分ける。
 */
export async function isMissingRouteResponse(res: Response): Promise<boolean> {
    if (res.status !== 404) return false;
    try {
        const data = await res.clone().json() as { error?: unknown; message?: unknown };
        return data.error === undefined && data.message === "Not Found";
    } catch {
        return false;
    }
}

export async function readApiError(res: Response, fallback: string): Promise<string> {
    let ours = "";
    try {
        const data = await res.json() as { error?: unknown; message?: unknown };
        // **うちの API は必ず `{ error }` で返す**（api-user/src/http.ts の
        // jsonError）。`message` しか無い応答は API Gateway 由来＝英語の定型で、
        // これを見分ける目印に使える（isGoneResponse も同じ論法）。
        ours = typeof data.error === "string" ? data.error : "";
    } catch { /* JSON でなければ既定文 */ }
    // API Gateway の JWT オーソライザは期限切れトークンに
    // {"message":"Unauthorized"} を返す。英語の定型を生で出さず、
    // 何が起きたか（再ログインで直る）が伝わる文言に置き換える。
    // 自前の API が返す日本語の error（「認証が必要です」等）はそのまま通す。
    if (res.status === 401 && !ours) return SESSION_EXPIRED_MESSAGE;
    // **401 以外も同じ扱いにする。** `message` をどのステータスでも通していた
    // ので、Lambda がタイムアウトすると「Internal Server Error」が、
    // オーソライザが弾くと「Forbidden」がそのままトーストに出ていた
    // （401 だけ置き換えても、他が素通しでは同じこと）。
    return ours || fallback;
}
