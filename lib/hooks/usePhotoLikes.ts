import { useCallback, useEffect, useRef, useState } from "react";
import { useFavorites } from "./useFavorites";
import { userPublicFetch, userFetch, isGoneResponse, sessionErrorMessage, readApiError } from "../utils/api";
import { log } from "../utils/log";
import { track } from "../utils/analytics";

// 写真の「いいね」。塗り（liked）はサーバーの答え、/favorites への収集は端末（useFavorites）、
// likes（全員に見える数）はサーバー。userFetch が失敗しても画面は壊さない。
// authLoading のあいだは押させない（未ログインと取り違えて、サーバーに届かないいいねになる）。
/**
 * いいねの結果。**boolean では理由を運べない**——押し直しても直らない失敗
 * （セッション切れ・通信できない）を「もう一度お試しください」と言い続ける
 * ことになる。`useFollow` / `useComments` は前から文言を運んでいる。
 */
export type LikeResult = {
    ok: boolean;
    message?: string;
    /**
     * 未ログインで押した（**失敗ではなく案内**）。呼び出し側が「いいねするにはログインしてください」＋
     * ログインへのリンクを出す（`useGuestPrompt`）。`usePhotoSave` の `requiresAuth` と同じ形
     */
    requiresAuth?: boolean;
};

/**
 * 一覧（ホームのフォロー中）から使うときの形（journey.photo-ios#796）。
 * 一覧が `GET /user/likes` を1回だけ引いて（`useMyServerLikes`）`knownLiked` で渡し、写真ごとの GET は投げない。
 * `null` は「まだ引けていない／引けなかった」＝未いいねとして描く（付ける口は同じ人の2回目を数えない）。
 */
export type PhotoLikesFromList = { knownLiked: boolean | null };

export function usePhotoLikes(
    photoId: string,
    initialLikes: number,
    isAuthenticated: boolean,
    authLoading = false,
    fromList?: PhotoLikesFromList,
) {
    const listMode = fromList !== undefined;
    const knownLiked = fromList?.knownLiked ?? null;
    const { isFavorite, toggleFavorite } = useFavorites();
    // サーバー側の「いいね済みか」。ログイン中だけ引く。端末のお気に入りだけで決めない
    // （未ログインや別の端末で押した分とずれ、次の一押しが取り消しになる）。
    const [serverLiked, setServerLiked] = useState<boolean | null>(null);
    // 本人がもう押したあとかどうか。サーバーの初期値の到着が遅れると、
    // せっかく押したハートを古い値で上書きしてしまう。
    const touchedRef = useRef(false);
    // 今どの写真を扱っているか。await の後に「まだ同じ写真か」を確かめるのに使う。
    const photoIdRef = useRef(photoId);
    // 未ログイン・判定中はいつも「未いいね」（2026-11-09 owner 承認）。端末に残る古いお気に入りでは塗らない。
    // ログイン中は `serverLiked ?? isFavorite`（サーバーの答えが無いときだけ端末の控え）。
    const guest = authLoading || !isAuthenticated;
    const liked = guest ? false : (serverLiked ?? (listMode ? knownLiked === true : isFavorite(photoId)));
    const [count, setCount] = useState(initialLikes);
    // 写真が変わったときに戻す先。props をそのまま effect の依存に入れると
    // 親の再レンダーごとに件数が巻き戻るので、ref で持つ。
    const initialLikesRef = useRef(initialLikes);
    initialLikesRef.current = initialLikes;
    const [pending, setPending] = useState(false);
    const busyRef = useRef(false);
    // 番人を立てた要求の通し番号。下ろしてよいのは、その番人を立てた要求の着地だけ
    // （`usePhotoSave` の `seqRef` と同じ形。理由はあちらに書いた）
    const seqRef = useRef(0);

    // 最新のサーバーカウントを取得（表示のため）。一覧から使うときは聞かない（上の `PhotoLikesFromList`）
    useEffect(() => {
        if (listMode) return;
        let aborted = false;
        const controller = new AbortController();
        void (async () => {
            try {
                const res = await userPublicFetch(`/photos/${encodeURIComponent(photoId)}/like`, { signal: controller.signal });
                if (!res.ok) return;
                const data = await res.json() as { likes?: number };
                // 押したあとなら書かない（運ぶのは押す前の数なので、確定した数を巻き戻す）。
                if (!aborted && !touchedRef.current && typeof data.likes === "number") setCount(data.likes);
            } catch { /* 初期値のまま */ }
        })();
        return () => { aborted = true; controller.abort(); };
    }, [photoId, listMode]);

    // 写真が変わったら状態を捨てる。
    // モーダルは同じフックのまま次の写真へ進む（コンポーネントを作り直さない）ので、
    // これが無いと1枚目に付けたいいねが2枚目以降にも付いて見え、
    // しかも touchedRef が立ったままなので本当の状態を聞き直しても捨ててしまう。
    // 結果、2枚目のハートを押すと DELETE が飛んで「いいねが付かない」。
    useEffect(() => {
        photoIdRef.current = photoId;
        touchedRef.current = false;
        setServerLiked(null);
        // 件数も写真ごとに戻す。戻さないと、次の写真の件数取得が失敗したときに
        // 前の写真の数がそのまま表示され続ける（42いいねの写真から送ると、
        // 次の写真も42と出たまま直らない）。
        setCount(initialLikesRef.current);
        // **連打止めの番人も下ろす**（`usePhotoSave` と同じ）。下ろさないと、前の写真の
        // 応答が返るまで次の写真のハートが黙って効かない（`toggle` は入口で抜けるので、
        // 何も飛ばず、知らせも出ない）。着地した側が書くことは `stillSamePhoto()` が止める
        busyRef.current = false;
        setPending(false);
    }, [photoId]);

    // ログイン中は自分のいいね状態をサーバーに聞く
    useEffect(() => {
        if (!isAuthenticated || authLoading || !photoId) { setServerLiked(null); return; }
        // 一覧から使うときは、一覧が1回で引いた答え（`knownLiked`）を使う
        if (listMode) return;
        let aborted = false;
        const controller = new AbortController();
        void (async () => {
            try {
                const res = await userFetch(`/user/likes/${encodeURIComponent(photoId)}`, { signal: controller.signal });
                if (!res.ok) return;
                const data = await res.json() as { liked?: boolean; count?: unknown };
                if (aborted || touchedRef.current) return;
                if (typeof data.liked === "boolean") setServerLiked(data.liked);
                // **いいね数も、見てよい相手のときだけ一緒に来る**（S-1）。公開範囲を
                // 絞った写真では未認証の `/photos/{id}/like` が 404 になるので、
                // フォロワーが数を見る道はここだけ。**無いときは 0 と読まず今の値を保つ**
                // （見せない相手・読めなかった回。iOS と同じ扱い）
                if (typeof data.count === "number" && Number.isFinite(data.count) && data.count >= 0) {
                    setCount(data.count);
                }
            } catch { /* 端末のお気に入りのまま */ }
        })();
        return () => { aborted = true; controller.abort(); };
    }, [photoId, isAuthenticated, authLoading, listMode]);

    /**
     * ハートを押す。失敗したら `{ ok: false }`。サーバーが理由を言った回は `message` に載せる
     * （呼び出し元は `message ?? 既定文`）。
     */
    const toggle = useCallback(async (): Promise<LikeResult> => {
        if (busyRef.current) return { ok: true };
        // ログイン状態が確定するまで待つ。確定前に処理すると、ログイン済みでも
        // 「未ログイン」扱いになってサーバーへ届かない。
        if (authLoading) return { ok: true };
        // **未ログインは何も変えない**（ハートを塗らない・端末に保存しない・件数も動かさない）。
        // 2026-11-09 owner 承認: 押した人に「ログインするといいねできる」と伝えて入口にする（呼び出し側が案内を出す）。
        // 端末のお気に入りに入れていた頃の「ログイン直後の最初の一押しが取り消し（DELETE）になる」罠は、
        // 新しい未ログインのいいねが溜まらなくなったので新規には生まれない（古い控えが残る分は上のコメント）
        if (!isAuthenticated) return { ok: false, requiresAuth: true };
        let failed = false;
        /** そのまま画面に出してよい理由（サーバーの文言・セッション切れ・通信できない） */
        let message: string | undefined;
        busyRef.current = true;
        setPending(true);
        const mySeq = ++seqRef.current;

        const wasLiked = liked;
        // 先に見た目を変える。端末のお気に入りはサーバーとずれていることがあるので、既にその状態なら動かさない。
        // 巻き戻しのために「実際に動かしたか」を覚える（あとで読み直すと閉じ込めた古い値を見る）。
        const didToggleFavorite = isFavorite(photoId) !== !wasLiked;
        if (didToggleFavorite) toggleFavorite(photoId);
        setServerLiked(!wasLiked);

        // 番人は、サーバーに書きに行くと決まってから立てる（未ログインの一押しで、件数の取得を止めない）。
        touchedRef.current = true;
        setCount((c) => Math.max(0, c + (wasLiked ? -1 : 1)));

        // 応答が返る頃には別の写真に送られているかもしれない。
        // serverLiked と count は写真ごとの表示なので、
        // 「まだ同じ写真か」を確かめてから書く。確かめずに書いていた頃は、
        // Aで押した結果がBのハートと件数に反映されていた
        // （Bがいいね済みでも空になり、次の一押しが POST になる）。
        const stillSamePhoto = () => photoIdRef.current === photoId;
        /** 失敗した。楽観更新を巻き戻す */
        const undo = () => {
            failed = true;
            if (didToggleFavorite) toggleFavorite(photoId);
            if (!stillSamePhoto()) return;
            setServerLiked(wasLiked);
            setCount((c) => Math.max(0, c + (wasLiked ? 1 : -1)));
            // 「押す前」の姿に戻ったので、番人も下ろす（立てたままだと、遅れて届くサーバーの真値まで弾く）
            touchedRef.current = false;
        };

        try {
            const res = await userFetch(`/photos/${encodeURIComponent(photoId)}/like`, {
                method: wasLiked ? "DELETE" : "POST",
            });
            if (res.ok) {
                // 付けた回だけ数える（外した回は数えない）
                if (!wasLiked) track("like_photo", {});
                const data = await res.json() as { likes?: number };
                if (typeof data.likes === "number" && stillSamePhoto()) setCount(data.likes); // サーバーの真値で確定
            } else if (!wasLiked && await isGoneResponse(res)
                && (await res.clone().json().catch(() => null) as { liked?: unknown } | null)?.liked === true) {
                // 見えなくなった写真でも、いいねの印は残っている（サーバーは 404 に `liked: true` を添える）。
                // 未いいねに戻すと解除の導線が消えるので、いいね済みのまま出す。
                // お気に入りは触らない（上で揃えてある。`isFavorite` は押す前の値なので2回動かすことになる）。
                // 番人も下ろさない（遅れて着く取得に上書きさせない）。
                if (stillSamePhoto()) {
                    setServerLiked(true);
                    // 数字は増えていない（マーカーは前からある）ので楽観の +1 を戻す
                    setCount((c) => Math.max(0, c - 1));
                }
            } else if (wasLiked && await isGoneResponse(res)) {
                // 解除は「もう見えない写真」でも通っている（サーバーは減らしたうえで数字なしの 404 を返す）。
                // 巻き戻すと、押し直しても同じ 404 で直らない。付ける側（POST）はここに入れない。
                if (stillSamePhoto()) setServerLiked(false);
            } else {
                // サーバーの言う理由を捨てない（401 はログインし直す案内になる）。既定文は呼び出し側が持つ。
                message = (await readApiError(res, "")) || undefined;
                undo();
            }
        } catch (e) {
            log.warn("like toggle error:", e);
            // **「もう一度お試しください」で済ませない。** セッションが切れて
            // いる／通信できない回は押し直しても直らない。フォロー・コメントは
            // 前から見分けているのに、いいねだけ戻り値が boolean で
            // 理由を運べず、一律「もう一度お試しください」になっていた
            message = sessionErrorMessage(e) ?? undefined;
            undo();
        } finally {
            // 自分が立てた番人だけ下ろす（あとから押した要求の番人には触らない）
            if (seqRef.current === mySeq) {
                busyRef.current = false;
                setPending(false);
            }
        }
        return { ok: !failed, message };
    }, [liked, photoId, isAuthenticated, authLoading, isFavorite, toggleFavorite]);

    return { liked, count, pending: pending || authLoading, toggle };
}
