/**
 * 写真を見たことを1回だけ送る（2027-01-02 owner「iOSとWeb足した数、会員とかは関係なし」）。
 * 人数は投稿した本人だけが iPhone アプリで見る。サーバーは `api-user/src/photoViews.ts` と `photoViewsPublic.ts`。
 *
 * ログイン中はサーバーが1人1回に数えるので、端末には何も残さない（誰が何を見たかを共用のブラウザに置かない）。
 * ログインしていない人は、このブラウザの控え（`SENT_KEY`）だけで2回目を送らない。
 * 送れなくても画面には何も出さない
 */
export const SENT_KEY = "journey-photo-sent-views";
/** 見たと数えるまでの時間。iPhone アプリの `PhotoViews.watchSeconds` と同じ */
export const WATCH_MS = 1_000;
const SENT_LIMIT = 500;

/** ログインしていない人が見た写真の ID。壊れている、使えない（プライベートな窓）ときは空 */
function readSent(): string[] {
    try {
        const v: unknown = JSON.parse(localStorage.getItem(SENT_KEY) ?? "[]");
        return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
        return [];
    }
}

/** この画面を開いている間に送ったもの（控えを書けないブラウザで、行き来のたびに送らない） */
const inFlight = new Set<string>();

/** 前のログインが端末に残っているか（通信が届かず「ログインしていない」と出ている会員を、もう1人と数えない） */
function hasSavedLogin(): boolean {
    try {
        return Object.keys(localStorage).some((k) => k.startsWith("CognitoIdentityServiceProvider.") && k.endsWith(".LastAuthUser"));
    } catch {
        return false;
    }
}

export async function sendPhotoView(photoId: string, userId: string | null): Promise<void> {
    const key = `${userId ?? ""}|${photoId}`;
    // 自動で動かしているブラウザ（試験、機械）は人ではない
    if (navigator.webdriver || inFlight.has(key) || (!userId && (readSent().includes(photoId) || hasSavedLogin()))) return;
    inFlight.add(key);
    try {
        const { userFetch, userPublicFetch } = await import("./api");
        const path = `/photos/${encodeURIComponent(photoId)}/view`;
        const res = userId
            ? await userFetch(`/user${path}`, { method: "POST" })
            : await userPublicFetch(path, { method: "POST" });
        if (!res.ok) throw new Error(String(res.status));
        if (userId) return;
        try {
            localStorage.setItem(SENT_KEY, JSON.stringify([...readSent(), photoId].slice(-SENT_LIMIT)));
        } catch { /* 控えられなくても数えてある */ }
    } catch {
        inFlight.delete(key);
    }
}
