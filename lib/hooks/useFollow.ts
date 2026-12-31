import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { userPublicFetch, userFetch, readApiError, AUTH_REQUIRED_MESSAGE } from "../utils/api";
import { log } from "../utils/log";
import { userFacingError } from "../utils/errorText";
import { track } from "../utils/analytics";

// フォロー。フォロー中の userId 集合はセッション内キャッシュ（useGoTo の goSet と同型）。

let followingCache: Set<string> | null = null;
let followingPromise: Promise<Set<string>> | null = null;
// リセットの世代。取得の途中でリセットをまたいだら、その結果を**キャッシュに書かない**
// （前の人のフォロー一覧が、次にログインした人に使われる）
let cacheGen = 0;

/**
 * フォロー中の userId 集合。**失敗は投げる**（空 Set で誤魔化すと「誰もフォローしていない」と区別できない）。
 *   - `useFollow` のボタン: 失敗しても押せるようにし、押したときに取り直す
 *   - フォロー中フィード: 読み込み失敗＋再試行を出す
 */
export async function fetchFollowingSet(): Promise<Set<string>> {
    if (followingCache) return followingCache;
    if (!followingPromise) {
        const genAtStart = cacheGen;
        // finally 内で自分自身（p）と比較する。async 本体は先頭の await で
        // 必ずサスペンドするため、finally が走る時点で p は初期化済み。
        // ※ const の自己参照は tsc が TS2454 で弾く（実測）ので let + ! を使う
        let p!: Promise<Set<string>>;
        // eslint-disable-next-line prefer-const
        p = (async () => {
            try {
                const res = await userFetch("/user/following");
                if (!res.ok) throw new Error(`following fetch ${res.status}`);
                const data = await res.json() as { userIds?: string[] };
                const set = new Set(Array.isArray(data.userIds) ? data.userIds : []);
                if (genAtStart === cacheGen) followingCache = set;
                return set;
            } finally {
                // 自分がまだ「実行中の取得」である場合だけ下ろす（リセット後に始まった新しい取得の参照を消さない）
                if (followingPromise === p) followingPromise = null;
            }
        })();
        followingPromise = p;
    }
    return followingPromise;
}

/**
 * 「フォロー中の一覧が変わった」の購読口。`GalleryPageClient` は一覧をコピーして持つので、知らせないと
 * ブロックした相手の写真がフィードに出続ける
 */
const followingListeners = new Set<() => void>();

/** 「フォロー中の一覧が変わった」を購読する。解除の関数を返す */
export function subscribeFollowingSet(fn: () => void): () => void {
    followingListeners.add(fn);
    return () => { followingListeners.delete(fn); };
}

function emitFollowingChanged() {
    for (const fn of [...followingListeners]) fn();
}

/**
 * **ログアウト時に必ず呼ぶこと。** ログアウトはクライアント遷移なのでモジュールの状態が残り、
 * 同じタブで次にログインした人に前の人の一覧が使われる
 */
export function resetFollowingCache() {
    cacheGen++;   // 走っている取得の結果を書き戻させない
    followingCache = null;
    followingPromise = null;
    counts.clear();
    // 世代と「走っている取り込み」の札も捨てる（残すと、次の購読者がリセット前の古い取り込みに相乗りする）
    countsGen.clear();
    inflight.clear();
    // **購読は消さない**（マウントされたままの部品が、以後ずっと更新されなくなる）。代わりに、値が変わったと伝える
    for (const [, fns] of listeners) {
        for (const fn of fns) fn();
    }
    // 一覧をコピーして持っている画面にも伝える（認証の状態を変えずにこれを呼ぶ形でも、古いコピーを残さない）
    emitFollowingChanged();
}

// フォロー数の共有ストア。同じ相手について複数の部品が useFollow を呼ぶ（数字のピルとボタンが別）ので、
// targetUserId 単位で1つの値を共有する
type Counts = { followers: number; following: number };

const counts = new Map<string, Counts>();
const listeners = new Map<string, Set<() => void>>();
const inflight = new Map<string, Promise<void>>();
/** フォロー操作の結果。**サーバーの断った理由まで返す** */
export type FollowToggle = {
    /**
     * `already` は、一覧が取れないまま押して取り直したら既にフォロー中だった回。
     * 送っていないので「フォローしました」は出さない（ボタンの姿だけ直す）。
     */
    result: "followed" | "unfollowed" | "already" | "auth-required" | "error";
    /** 断られた理由（サーバーの文、または確かめられなかったという文）。理由が分からない失敗では無い */
    message?: string;
    /** 失敗したのが外す方か（画面が「フォローできませんでした」「フォローを外せませんでした」を言い分ける） */
    unfollowing?: boolean;
};

/** 一覧が取れないまま送らない、と伝えたときの文言（iOS の人のページと同じ） */
const FOLLOW_STATUS_UNKNOWN = "フォローの状態を確かめられませんでした";

const EMPTY: Counts = { followers: 0, following: 0 };

function emit(userId: string) {
    for (const fn of listeners.get(userId) ?? []) fn();
}

function setCounts(userId: string, next: Counts) {
    const cur = counts.get(userId);
    if (cur && cur.followers === next.followers && cur.following === next.following) return;
    counts.set(userId, next);
    emit(userId);
}

function subscribe(userId: string, fn: () => void): () => void {
    let set = listeners.get(userId);
    if (!set) { set = new Set(); listeners.set(userId, set); }
    set.add(fn);
    return () => { set?.delete(fn); };
}

/**
 * 相手のフォロー数を取り込む。同時に複数から呼ばれても問い合わせは1回。
 * **中断（signal）は受け取らない**——共有しているので、1人の片付けで他の購読者の分ごと止まる
 */
/** 取り込みのやり直し。数は「取れるまで出さない」ので、待ってから撃ち直さないと、一度落ちたきり出ない */
const COUNTS_RETRIES = 2;
const COUNTS_RETRY_BASE_MS = 400;

/** 取り込みの世代。押したあとに、遅れて着地した「押す前の数」で上書きしない */
const countsGen = new Map<string, number>();

/**
 * 取り込みを古くする。**潰したかどうかを返す**——潰したなら、誰かが取り直さないと数が永久に出ない。
 * `withCounts` では判断しない（押す部品と、数を描く部品は別）
 */
function bumpCountsGen(userId: string): boolean {
    countsGen.set(userId, (countsGen.get(userId) ?? 0) + 1);
    // 走っている取り込みは**もう古い**ので、次の呼び出しが待たされない
    // ように札を外す（走っている方の書き込みは世代で弾かれる）
    return inflight.delete(userId);
}

/**
 * **ブロックでお互いのフォローが切れた**ことを共有ストアへ反映する。
 *
 * ここで `resetFollowingCache()` を撃たない——あちらはログアウト用で、数のピルが消えたまま戻らず、
 * `isFollowing`（部品の state）は「フォロー中」のまま残る。切れた相手を一覧から外し、数は**消さずに取り直す**
 * （3回とも落ちたら古い数が残る。消えるより穏当なので、承知のうえで残す）。
 *
 * **ボタンの見た目は呼び出し側の仕事**（`UserProfileClient` はブロック中の相手にボタンを出さない）
 */
export function noteFollowSevered(targetUserId: string): void {
    if (!targetUserId) return;
    followingCache?.delete(targetUserId);
    // 取得中の一覧・飛んでいるフォローの POST は「押す前」のものなので、`cacheGen` で書き戻しを止める。
    // もう待っている購読者には古い一覧がそのまま届く——それは下の `emitFollowingChanged` が取り直させる
    cacheGen++;
    followingPromise = null;
    // 走っている取り込みは押す前の数なので、書き戻させない
    bumpCountsGen(targetUserId);
    void loadCounts(targetUserId);
    // 一覧をコピーして持っている画面（ギャラリーのフォロー中フィード）に
    // 取り直させる。ここが無いと、ブロックした相手の写真が出続ける
    emitFollowingChanged();
}

function loadCounts(userId: string): Promise<void> {
    const running = inflight.get(userId);
    if (running) return running;
    const gen = countsGen.get(userId) ?? 0;
    // 自分の札かどうかを `finally` で見るため、先に入れ物を用意する
    const self: { p?: Promise<void> } = {};
    const p = (async () => {
        try {
            for (let attempt = 0; attempt <= COUNTS_RETRIES; attempt++) {
                try {
                    const res = await userPublicFetch(`/users/${encodeURIComponent(userId)}/follow`);
                    if (!res.ok) throw new Error(`status ${res.status}`);
                    const data = await res.json() as { followers?: number; following?: number };
                    // 押されたあとなら書かない（上の countsGen を見よ）
                    if ((countsGen.get(userId) ?? 0) !== gen) return;
                    setCounts(userId, {
                        followers: typeof data.followers === "number" ? data.followers : 0,
                        following: typeof data.following === "number" ? data.following : 0,
                    });
                    return;
                } catch {
                    // 押されて古くなったら、撃ち直す意味も無い
                    if ((countsGen.get(userId) ?? 0) !== gen) return;
                    if (attempt === COUNTS_RETRIES) return;   // 取れなければ出さない（0 とは言わない）
                    await new Promise((r) => setTimeout(r, COUNTS_RETRY_BASE_MS * 2 ** attempt));
                    // **誰も見ていなければ、そこでやめる**（画面を離れたあとも撃ち直しが飛び続けないように）
                    if ((listeners.get(userId)?.size ?? 0) === 0) return;
                }
            }
        } finally {
            // 自分の札だけ外す（`bumpCountsGen` のあとに始まった取り直しの札を消さない）
            if (inflight.get(userId) === self.p) inflight.delete(userId);
        }
    })();
    self.p = p;
    inflight.set(userId, p);
    return p;
}

/**
 * @param withCounts フォロワー/フォロー中の数を取りに行くか。
 *   数を描かない呼び出し元（FollowAction＝ボタン単体）は false を渡す。
 *   以前は無条件に GET /users/<id>/follow を投げていて、ユーザー検索の
 *   結果一覧では**検索1回につき結果の件数ぶん**の問い合わせが飛んでいた
 *   （結果は画面のどこにも描かれない）。プロフィールでは数のピル
 *   （FollowButton）が別に true で呼ぶので、そちらの表示は変わらない。
 */
export function useFollow(targetUserId: string | undefined, isAuthenticated: boolean, withCounts = true) {
    const [isFollowing, setIsFollowing] = useState(false);
    const [pending, setPending] = useState(false);
    // フォロー中かどうかが**まだ分かっていない**間を表す。初期値の false を「未フォロー」と同じに扱うと、
    // 既にフォロー済みの相手に「フォロー」と出る。分かるまでは押させない
    const [resolved, setResolved] = useState(false);
    const busyRef = useRef(false);
    // 一覧の取得に失敗した回。初期値の false（未フォロー）のまま押させると、
    // 既にフォロー中の相手へ POST が飛び、冪等の成功で「フォローしました」と出る。
    // ボタンは押せるまま（resolved は立てる）。送る前に取り直す。
    const followUnknownRef = useRef(false);

    // 数は共有ストアから読む。**「まだ分からない」と「0人」を混ぜない**——未取得は undefined のまま返し、
    // 描くかどうかは呼び出し側が決める
    const known = useSyncExternalStore(
        useCallback((fn) => (targetUserId ? subscribe(targetUserId, fn) : () => {}), [targetUserId]),
        useCallback(() => (targetUserId ? counts.get(targetUserId) : undefined), [targetUserId]),
        useCallback(() => undefined, []),
    );
    const { followers, following } = known ?? EMPTY;

    // **落ちたままの数を、「戻ってきた／回線が戻った」で取り直す。** 数が未取得のときだけ走るので、
    // 取れている人の画面では問い合わせは増えない
    useEffect(() => {
        if (!targetUserId || !withCounts || known !== undefined) return;
        const retry = () => {
            if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
            void loadCounts(targetUserId);
        };
        window.addEventListener("online", retry);
        document.addEventListener("visibilitychange", retry);
        return () => {
            window.removeEventListener("online", retry);
            document.removeEventListener("visibilitychange", retry);
        };
    }, [targetUserId, withCounts, known]);

    useEffect(() => {
        if (!targetUserId) return;
        let aborted = false;
        setResolved(false);
        followUnknownRef.current = false;
        if (withCounts) void loadCounts(targetUserId);
        if (isAuthenticated) {
            void fetchFollowingSet()
                .then((set) => {
                    if (aborted) return;
                    followUnknownRef.current = false;
                    setIsFollowing(set.has(targetUserId));
                })
                // 失敗しても resolved は立てる（永久に押せないボタンにしない）。
                // 未フォローとは書かない。押したときに取り直す（followUnknownRef）
                .catch(() => { if (!aborted) followUnknownRef.current = true; })
                .finally(() => { if (!aborted) setResolved(true); });
        } else {
            // 未ログインなら「フォローしていない」が確定している
            setIsFollowing(false);
            setResolved(true);
        }
        return () => { aborted = true; };
    }, [targetUserId, isAuthenticated, withCounts]);

    const toggle = useCallback(async (): Promise<FollowToggle> => {
        if (!targetUserId) return { result: "error" };
        if (!isAuthenticated) return { result: "auth-required" };
        if (busyRef.current) return { result: "error", unfollowing: isFollowing };
        busyRef.current = true;
        setPending(true);

        // **分からないままフォローを送らない。** 取り直して、既にフォロー中なら
        // 送らずに姿だけ直す（「フォローしました」と出さない）。
        // 外す方は取り直さない（外すのは何度送っても同じ。画面は未フォローの
        // 姿なので、分からない回に外すボタンは出ていない）
        if (followUnknownRef.current && !isFollowing) {
            try {
                const set = await fetchFollowingSet();
                followUnknownRef.current = false;
                if (set.has(targetUserId)) {
                    setIsFollowing(true);
                    busyRef.current = false;
                    setPending(false);
                    return { result: "already" };
                }
            } catch (e) {
                log.error("follow status recheck error:", e);
                busyRef.current = false;
                setPending(false);
                const msg = e instanceof Error ? e.message : "";
                if (msg === AUTH_REQUIRED_MESSAGE) return { result: "auth-required", message: msg };
                return { result: "error", message: FOLLOW_STATUS_UNKNOWN };
            }
        }

        const was = isFollowing;
        // **知らない数を書かない。** 0/0 を土台にすると、数を描かない画面からフォローしただけで
        // 共有ストアに `following: 0` が焼き付く
        const before = counts.get(targetUserId);
        // 押している間に一覧が無効になったか（ブロックで切れた・ログアウト）。
        // 下の書き戻しで見る
        const genAtPress = cacheGen;
        setIsFollowing(!was);
        // 楽観的更新。共有ストア経由なので数字のピルもその場で動く
        // 押した＝取り込み中の「押す前の数」はもう古い。
        // 潰したなら、このあと必ず取り直す（下の2か所）
        const killedLoad = bumpCountsGen(targetUserId);
        // 押した時点の世代。着地したときに「まだ自分の番か」を見る
        const genCountsAtPress = countsGen.get(targetUserId) ?? 0;
        if (before) {
            setCounts(targetUserId, { ...before, followers: Math.max(0, before.followers + (was ? -1 : 1)) });
        }

        try {
            const res = await userFetch(`/users/${encodeURIComponent(targetUserId)}/follow`, {
                method: was ? "DELETE" : "POST",
            });
            // サーバーは断る理由を返し分けているので、番号ではなくその文を投げる
            if (!res.ok) throw new Error(await readApiError(res, ""));
            const data = await res.json() as { followers?: number };
            // ここも同じ——`following` を知らないまま `followers` だけ書くと、
            // 知らない方が 0 として残る
            const cur = counts.get(targetUserId) ?? before;
            // 数の書き戻しにも札を見せる（フォローの POST 中にブロックすると、切れたあとの数を押す前の数が上書きする）
            const countsStale = (countsGen.get(targetUserId) ?? 0) !== genCountsAtPress;
            if (countsStale) {
                // 押した結果はもう古い。**`noteFollowSevered` が直後に撃つ
                // 取り直しに任せる**（それも3回とも落ちたら、次に画面へ
                // 戻ったとき＝`online` / `visibilitychange` まで待つ）
            } else if (typeof data.followers === "number" && cur) {
                setCounts(targetUserId, { ...cur, followers: data.followers });
            } else if (killedLoad || withCounts) {
                // **数を知らないまま押したときは、押したあとに取り直す。** サーバーが返すのは `followers` だけなので、
                // 片方だけ書くと知らない方が 0 で残る
                void loadCounts(targetUserId);
            }
            // **押している間に一覧が無効になっていたら書き戻さない**（ブロックで切れたのに「フォロー中」が戻る）
            if (followingCache && genAtPress === cacheGen) {
                if (was) followingCache.delete(targetUserId); else followingCache.add(targetUserId);
            }
            // フォローした回だけ数える（外した回は数えない）
            if (!was) track("follow_user", {});
            return { result: was ? "unfollowed" : "followed" };
        } catch (e) {
            log.error("follow toggle error:", e);
            setIsFollowing(was);
            if (before) setCounts(targetUserId, before);
            // **失敗しても、潰した取り込みは取り直す。** 巻き戻しで戻せるのは
            // 「知っていた数」だけ。知らないまま潰していたら、ここで
            // 取り直さないと永久に出ない（`c035f02` で番人を下ろしたのと同じ話）。
            else if (killedLoad) void loadCounts(targetUserId);
            // トークンが取れない（別タブでログアウト・リフレッシュ失効）は
            // 「うまくいきませんでした」では直らない。押し直させない
            const msg = e instanceof Error ? e.message : "";
            if (msg === AUTH_REQUIRED_MESSAGE) return { result: "auth-required", message: msg };
            // 通信できないだけの回はログインの案内にしない（ログインし直す通信も通らない）。
            // 英語の技術の文（"Failed to fetch"）は理由として渡さない
            return { result: "error", message: userFacingError(e, "") || undefined, unfollowing: was };
        } finally {
            busyRef.current = false;
            setPending(false);
        }
    }, [targetUserId, isFollowing, isAuthenticated, withCounts]);

    // `countsKnown` が false の間は followers/following を描かないこと
    // （0 と言い切らない）。
    return { isFollowing, followers, following, countsKnown: known !== undefined, pending, resolved, toggle };
}
