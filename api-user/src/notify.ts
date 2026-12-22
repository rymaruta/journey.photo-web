import { GetCommand, UpdateCommand, BatchGetCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { requireEnv } from "./env";
import { isDeletedProfile } from "./types";
import { isBlocked, hiddenUserIds } from "./blockCheck";
import { apnsConfigured, sendPush } from "./apns";
import { deviceTargets, forgetTokens, tokensAtLevel, type DeviceRow } from "./devices";
import { NIGHT_HELD_TYPES, enqueueNightSummary, isQuietHour } from "./nightQueue";
import { dmUnreadConvCount } from "./dmInbox";

// 通知の共通ヘルパー。
// 通知は "notifs#<uid>" 文書に list_append + ADD unread でアトミックに追記する
// （同時書き込みでも失われない）。件数上限の切り詰めは取得時に行う。

export type Notif = {
    // 作られるのは like / comment / follow / storyreply / badge / inspired の6種類。
    //
    // `inspired` は「あなたの写真を見て撮影しました」（`inspired.ts` の
    // `notifyInspiredOnce`）。`photoId` / `photoSrc` は**付けた側の新しい写真**
    // （押すとその写真へ）、`sourcePhotoId` は元になった**自分の写真**。
    // 1枚の写真につき1回だけ（印の文書 `inspiredNotif#<写真の id>`。写真の行には控え）。
    //
    // **種類を足したら `NotificationsBell` にも足すこと。** あちらは
    // 知らない種類を**何も出さない**（既定の文言に落とさない）ので、
    // 片方だけだと**届いているのに画面には何も出ない**通知になる。
    //
    // `badge` はメダル（`badgeStore.ts`）。誰かが起こしたものではないので `byId` を持たず、
    // `byName` にメダルの名前（「朝の光（銀）」）、`key` / `tier` に鍵と段が入る。
    // 写真も持たない（`photoId` / `photoSrc` は空）。
    //
    // `storymention`（2026-11-09・札 #505）は「ストーリーであなたをメンションしました」。
    // `photoId` はそのストーリーの id、`byId` / `byName` は投稿者。**見られる人にしか
    // 作らない**（`storyMentions.ts`）。古いアプリは知らない `type` を `kind: nil` で
    // 読む（一覧は壊れない）。**端末へは鍵を持つアプリにだけ送る**（下の `PUSH_MIN_KEYS`。
    // 鍵が無い古いアプリが `NOTIF_STORY_MENTION` の文字をそのまま出すため）。
    //
    // `storyshare`（2026-11-11・journey.photo-ios#541 の ①）は「あなたの写真をストーリーで紹介しました」。
    // `photoId` / `photoSrc` は**紹介された自分の写真**（持ち主は紹介した人のストーリーを見られない
    // ことがあるので、行き先は写真）。`byId` / `byName` は紹介した人（`stories.ts` の `createStory`）。
    //
    // `commentreply`（2026-11-11・同 ②）は「あなたのコメントに返信しました」。`photoId` はコメントの
    // 付いた写真、`commentId` は**返信のコメント**（押すとそのコメントへ）。`comments.ts` の `postComment`。
    // 返信の相手が写真の持ち主なら、持ち主には `comment` ではなくこちら1つだけを送る（二重にしない）。
    //
    // どちらも古いアプリは `kind: nil` で読む（一覧は壊れない）。端末へは、鍵を持つアプリにだけ送る
    // （`commentreply`・`storymention`、2026-11-15 札 #618・下の `PUSH_MIN_KEYS`）
    //
    // `commentmention`（2026-12-14・journey.photo-ios#901）は「コメントであなたをメンションしました」。`photoId` は
    // コメントの付いた写真、`commentId` は呼んだコメント（押すとそのコメントへ）。`comments.ts` の `postComment`。
    // 写真の持ち主と返信の相手には送らない（同じコメントで2つ届けない）。本文の抜粋は持たない。
    // 端末へは段 4 の鍵を持つアプリにだけ送る（下の `PUSH_MIN_KEYS`）
    type: "like" | "comment" | "follow" | "storyreply" | "badge" | "inspired" | "storymention"
        | "storyshare" | "commentreply" | "commentmention";
    photoId: string;
    photoSrc: string;
    byName: string;
    // 通知を起こした本人の userId。
    // 名前だけだと、名前未設定の人は既定名で表示され、誰なのか辿れない。
    // これがあれば通知からその人のプロフィールへ飛べる。
    byId?: string;
    atLocation?: string;
    // follow 通知は写真を伴わないため、リンク先のユーザーIDを持つ
    targetUserId?: string;
    /** `badge` だけ: メダルの鍵（`badgeKeys.ts` の BADGE_KEYS） */
    key?: string;
    /** `badge` だけ: 手に入れた段（1 銅・2 銀・3 白金） */
    tier?: number;
    /** `inspired` だけ: 元になった（受け取った人の）写真の ID */
    sourcePhotoId?: string;
    /**
     * `storyreply` だけ（2026-11-10 から書く）: 文字の返信（`text`）か、絵文字だけの反応（`reaction`）か。
     * 文字と絵文字の両方を送った回は `text`。**この欄より前の行は持たない**
     */
    replyKind?: "text" | "reaction";
    /**
     * `storyreply` だけ（2026-11-10 判断）: 文字の返信が DM に写り、**受け取った人のふつうの受信箱に
     * 入った**ときの会話 ID。DM の画面を持つアプリは、この行をベルに出さない（受信箱と二重になる）。
     *
     * **ベルには今までどおり積む**（積むのをやめない）。DM の画面を持たない Web（`NotificationsBell`）と
     * 古いアプリには、この行が返信を知る唯一の入口なので、消すと返信が届いたことが分からなくなる。
     * リクエストの棚に入った回（受け取った人が返信した人をフォローしていない）は付けない
     * ——リクエストはバッジに出ないので、ベルの行を隠すと知らせが1つも無くなる。
     * 端末のバッジ（`sendToDevices`）は、この行をベルの側で数えない（DM の未読で1回だけ数える）
     */
    dmConvId?: string;
    /**
     * `commentreply`: 返信のコメントの id。`commentmention`: 呼んだコメントの id。`comment`（2026-11-18 から書く・案 B4）: 付いたコメントの id。
     * どちらも押した先でそのコメントへ寄せる（アプリは返信の欄を開く）。**`comment` のこの欄より前の行は持たない**
     */
    commentId?: string;
    /**
     * `comment` だけ（2026-11-18 から書く・案 B4）: 本文の抜粋（`commentExcerpt.ts`・1行・80字まで）。
     * ベルの行に「：「…」」で出す。**端末への知らせには載せない**（ロック画面に本文を出さない・`deliverPush`）。
     * コメントが消されたら消す（`scrubCommentNotifText`）。**この欄より前の行は持たない**（古い行は今までどおりの文）
     */
    text?: string;
    t: string;
};

export const notifsId = (uid: string) => `notifs#${uid}`;

const USERS_TABLE = requireEnv("USERS_TABLE");
// プロフィール未設定の人に使う表示。人名に見える語（以前は「旅人」）だと
// 「そういう名前の人がいる」と誤解され、検索しても見つからず混乱するため、
// 明らかに未設定と分かる表記にする。
export const DEFAULT_NAME = "名前未設定さん";

/** 退会した人のコメントに出す表示。誰のものだったかは残さない */
export const DELETED_USER_NAME = "退会したユーザー";

/**
 * 渡した userId のうち、退会した人（墓石が立っている行）の集合。
 *
 * **表示に出てくる ID だけを引く**（2026-10-18）。以前は users テーブルを丸ごと
 * Scan して墓石の集合を作っていたが（`deletedUserIds`）、1ページ 500 件 × 10 ページで
 * 打ち切っていた。`Limit` は絞り込み（`attribute_exists(deletedAt)`）の**前**に数える
 * ので、打ち切りは「墓石 5000 件」ではなく「行 5000 件」で効く——**行が 5000 を
 * 超えると、打ち切った先の退会者が伏せられず、未認証のコメント一覧に実名が出た**。
 * 新しい GSI は作らない（承認制）ので、件数に左右されない形に変えた:
 *
 *   - 呼ぶ側が**一覧に出る ID だけ**を渡す（重複は落とす）。`BatchGetItem` で
 *     100 件ずつ引き、`isDeletedProfile`（`deletedAt` が文字列）で判定する。
 *     行が無い人は退会扱いにしない（PostConfirmation の取りこぼしで行の無い
 *     生きた人がいる。前の Scan も同じ判定）
 *   - 引いた結果はコンテナ内で `DELETED_LOOKUP_CACHE_MS`（60 秒・前と同じ）控える。
 *     退会が伏せに効くまでの遅れは前と同じ最大 60 秒
 *
 * 🔴 **読めなかった ID は `deleted` に混ぜず `unread` で別に返す。** どちらに倒すかは
 * 呼ぶ側が決める——漏れ方が口によって違うため:
 *   - **名前を写して持っている口**（コメント・通知の `byName`・ストーリーの返信・
 *     閲覧者）は `withUnreadAsDeleted` で**伏せる側**に倒す。前は空集合＝伏せない側
 *     だったが、「生きている人が一瞬『退会したユーザー』に見える」は次の読み込みで
 *     戻る見た目の傷、「退会した人の実名が未認証の口に出る」は取り消せない漏れ
 *     （コメント一覧は `s-maxage=15` で共有キャッシュにも載る）
 *   - **名前を `lookupListIdentity` で引き直す口**（フォロー・フォロワー・ブロックの
 *     一覧）は `deleted` だけを見る（**生きている扱い**）。墓石からは名前が返らない
 *     （`{}`）ので、そもそも実名は漏れない。伏せる側に倒すと害だけが出る——生きている
 *     人が「退会した」と並び、親しい友達の画面などで本人が誤って外してしまう
 * どちらでも、読めた ID の判定はそのまま使う。読めなかった ID は控えない（次の呼び出しで
 * 引き直す）。見張りとして `console.error` に件数を出す（CloudWatch で
 * `deletedAmong: 読めなかった` を数えれば分かる）。
 *
 * 費用（eventually consistent の読み取り）: `BatchGetItem` は1件ごとに 4KB 単位で
 * 切り上げて 0.5 読み取り単位。1回の呼び出しは**出てくる ID の数**で頭打ち
 * （コメント 200・通知 50・フォロー 50・返信 200・ブロック 500）で、控えに
 * 当たった ID は0。前の Scan は控えが切れるたびに**表の行を最大 5000 件**
 * 読んでいた（`ProjectionExpression` は消費を減らさない）。
 */
const DELETED_LOOKUP_CACHE_MS = 60 * 1000;
/** 控えの上限。超えたら古い順に捨てる（Map は入れた順を保つ） */
const DELETED_LOOKUP_CACHE_MAX = 5000;
/** BatchGetItem の1回の上限 */
const BATCH_GET_MAX = 100;
/** 未処理（UnprocessedKeys）を拾い直す回数。尽きたら読めなかった扱い */
const BATCH_GET_RETRIES = 3;
const deletedLookupCache = new Map<string, { at: number; deleted: boolean }>();

export function resetDeletedUsersCache(): void {
    deletedLookupCache.clear();
}

function remember(uid: string, deleted: boolean, at: number): void {
    deletedLookupCache.delete(uid);
    deletedLookupCache.set(uid, { at, deleted });
    while (deletedLookupCache.size > DELETED_LOOKUP_CACHE_MAX) {
        const oldest = deletedLookupCache.keys().next().value;
        if (oldest === undefined) break;
        deletedLookupCache.delete(oldest);
    }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type DeletedLookup = {
    /** 墓石が立っていた（退会した）人 */
    deleted: Set<string>;
    /** 読めなかった人（判定できなかった）。扱いは呼ぶ側が決める */
    unread: Set<string>;
};

/** 名前を写して持っている口の扱い: 読めなかった人も伏せる（実名を漏らさない側） */
export function withUnreadAsDeleted(r: DeletedLookup): Set<string> {
    return r.unread.size === 0 ? r.deleted : new Set([...r.deleted, ...r.unread]);
}

export async function deletedAmong(ids: Iterable<unknown>): Promise<DeletedLookup> {
    const now = Date.now();
    const gone = new Set<string>();
    const unreadIds = new Set<string>();
    const want: string[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
        // DynamoDB のキーにできない値（空・型違い・長すぎ）は引かない＝誰の ID でもない
        if (typeof id !== "string" || id.length === 0 || id.length > 256 || seen.has(id)) continue;
        seen.add(id);
        const hit = deletedLookupCache.get(id);
        if (hit && now - hit.at < DELETED_LOOKUP_CACHE_MS) {
            if (hit.deleted) gone.add(id);
        } else {
            want.push(id);
        }
    }
    if (want.length === 0) return { deleted: gone, unread: unreadIds };

    await Promise.all(Array.from({ length: Math.ceil(want.length / BATCH_GET_MAX) }, async (_, i) => {
        const chunk = want.slice(i * BATCH_GET_MAX, (i + 1) * BATCH_GET_MAX);
        const pending = new Set(chunk);
        try {
            let keys = chunk.map((userId) => ({ userId }));
            for (let attempt = 0; keys.length > 0 && attempt <= BATCH_GET_RETRIES; attempt++) {
                if (attempt > 0) await sleep(50 * 2 ** (attempt - 1));
                const res = await ddb.send(new BatchGetCommand({
                    RequestItems: {
                        [USERS_TABLE]: {
                            Keys: keys,
                            // 予約語かどうかに左右されないよう名前は置き換えて書く
                            ProjectionExpression: "#u, #d",
                            ExpressionAttributeNames: { "#u": "userId", "#d": "deletedAt" },
                        },
                    },
                }));
                for (const it of res.Responses?.[USERS_TABLE] ?? []) {
                    const uid = (it as { userId?: unknown }).userId;
                    if (typeof uid !== "string" || !pending.has(uid)) continue;
                    pending.delete(uid);
                    const deleted = isDeletedProfile(it);
                    if (deleted) gone.add(uid);
                    remember(uid, deleted, now);
                }
                const un = (res.UnprocessedKeys?.[USERS_TABLE]?.Keys ?? []) as { userId?: unknown }[];
                const unprocessed = new Set(un.map((k) => k.userId).filter((v): v is string => typeof v === "string"));
                // 返ってこず、未処理にも無い＝行が無い（生きている扱い・控える）
                for (const uid of [...pending]) {
                    if (unprocessed.has(uid)) continue;
                    pending.delete(uid);
                    remember(uid, false, now);
                }
                keys = [...pending].map((userId) => ({ userId }));
            }
        } catch (e) {
            console.error("deletedAmong error:", e);
        }
        // ここまで残った ID は読めなかった（控えない。扱いは呼ぶ側が決める）
        for (const uid of pending) unreadIds.add(uid);
    }));
    if (unreadIds.size > 0) {
        console.error(`deletedAmong: 読めなかった ${unreadIds.size} 件（名前を写して持つ口では伏せる）`);
    }
    return { deleted: gone, unread: unreadIds };
}

/**
 * 設定されている表示名だけを引く（未設定・読めない場合は undefined）。
 *
 * 写真の `displayName` はこちらを使う。既定名を入れてしまうと、
 * 名前を設定していない人の写真ページに
 * 「名前未設定さんの他の写真」という導線が新しく出てしまう
 * （今は displayName が無ければ出ない）。表示を勝手に変えない。
 */
export async function lookupDisplayNameIfSet(uid: string): Promise<string | undefined> {
    try {
        const res = await ddb.send(new GetCommand({
            TableName: USERS_TABLE,
            Key: { userId: uid },
            ProjectionExpression: "displayName",
        }));
        return displayNameOf(res.Item);
    } catch {
        return undefined;
    }
}

/** users の行から「設定されている表示名」だけを取る（空・型違いは undefined）。読みは別に済ませた口が使う */
export function displayNameOf(row: Record<string, unknown> | undefined): string | undefined {
    const name = typeof row?.displayName === "string" ? row.displayName.trim() : "";
    return name || undefined;
}

/**
 * 一覧の1行に出す「表示名と @ユーザー名」を1回の読みで引く。
 *
 * ブロックした人・フォロー／フォロワーの一覧（アプリの板 45・34）は
 * 名前の下に `@username` を出す。名前だけ引く `lookupDisplayNameIfSet` を
 * 呼んだあとにもう1回引くと、人数ぶんの往復が倍になる。
 *
 * **どちらも「設定されているときだけ」返す**（空文字・型違いは入れない）。
 * 読めなければ空のオブジェクト——`lookupDisplayNameIfSet` と同じく投げない。
 *
 * 🔴 **墓石（退会した人の行）からは何も返さない。** 墓石には予約をやり直せる
 * ように旧ハンドルが残る（`account.ts`）。一覧は `deletedAmong()` で先に伏せるが、
 * 60秒の控えのあいだに退会した人は**漏れることがある**。
 * 漏れた退会者に解放済みのハンドル（別人が取り直せる）を付けて出さない。
 * 公開プロフィール（`userProfile.ts`）と検索（`userSearch.ts`）と同じ防御
 */
export async function lookupListIdentity(uid: string): Promise<{ name?: string; username?: string }> {
    try {
        const res = await ddb.send(new GetCommand({
            TableName: USERS_TABLE,
            Key: { userId: uid },
            // 予約語かどうかに左右されないよう名前は置き換えて書く
            ProjectionExpression: "#n, #u, #d",
            ExpressionAttributeNames: { "#n": "displayName", "#u": "username", "#d": "deletedAt" },
        }));
        if (isDeletedProfile(res.Item)) return {};
        const name = typeof res.Item?.displayName === "string" ? res.Item.displayName.trim() : "";
        const username = typeof res.Item?.username === "string" ? res.Item.username.trim() : "";
        return { ...(name ? { name } : {}), ...(username ? { username } : {}) };
    } catch {
        return {};
    }
}

/** 表示名を Users テーブルから引く（クライアント申告を信用しない）。無ければ既定名 */
export async function lookupDisplayName(uid: string): Promise<string> {
    return (await lookupDisplayNameIfSet(uid)) ?? DEFAULT_NAME;
}

// 保持する通知の件数。DynamoDB の1アイテム上限（400KB）に達すると
// 以後の書き込みが全部失敗し、しかもこの関数はエラーを握りつぶすため、
// その人には二度と通知が届かなくなる。追記時に必ず切り詰める。
export const NOTIFS_MAX = 50;

/**
 * 持ち主のベルに、同じ人から同じ写真へのいいねが残っているか（いいね以外は読まずに false）。
 *
 * ベルから押し出された（50 件より古い）後のいいねは、もう一度知らせる。**読めなかったら知らせる側**に
 * 倒す——知らせが1回多いより、初めてのいいねが届かない方が困る
 */
async function alreadyLikedInBell(ownerId: string, notif: Notif): Promise<boolean> {
    if (notif.type !== "like" || !notif.byId || !notif.photoId) return false;
    try {
        const res = await ddb.send(new GetCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: notifsId(ownerId) },
            ProjectionExpression: "#items",
            ExpressionAttributeNames: { "#items": "items" },
        }));
        const items = res.Item?.items;
        return Array.isArray(items) && items.some((n: Partial<Notif> | null) =>
            n?.type === "like" && n.byId === notif.byId && n.photoId === notif.photoId);
    } catch (e) {
        console.error("alreadyLikedInBell error:", e);
        return false;
    }
}

/**
 * 通知を積む。通知は本流の操作（いいね等）を失敗させないよう、
 * エラーはログに残して握りつぶす。
 *
 * 追記は list_append の1回で済ませたいが、それだと際限なく伸びる。
 * 溢れそうなときだけ読み直して切り詰める（通常は追記1回のまま）。
 */
export async function pushNotification(ownerId: string, notif: Notif): Promise<void> {
    try {
        // **ブロックした相手からの通知は積まない。**
        //
        // 塞ぐのは**ここ1か所**。通知を作るのは like / comment / follow /
        // storyreply の4経路で、どれも `byId`（起こした本人）を入れている。
        // 口ごとに配線すると、次に経路が増えたときに必ず1つ漏れる
        // ——実際、ブロックを入れた回はストーリーの返信しか塞いでおらず、
        // **より強い口（公開・500字のコメント）が開いたままだった**。
        // 表示名は本人が自由に変えられるので、通知の輪（50件）を自分の名前で
        // 押し流すこともできた。GetItem 1回で4経路とも閉じる。
        //
        // **落ちたら通知は積まない**（下の catch へ落ちる）。ブロックを
        // 確かめられないまま届けるより、届かない方に倒す
        // ——`pushNotification` は元から「失敗しても本体は成功」の作りで、
        // 呼び出し側はどこも戻り値を見ていない。
        if (notif.byId && await isBlocked(ownerId, notif.byId)) return;

        // **同じ人から同じ写真への2回目のいいねは、積まず鳴らさない**（2026-12-22）。いいねを外すと印
        // （`like#…`）が消えるので、付け外しのたびに「初回」になり、相手の端末を何度でも鳴らせた。
        // ベルの 50 件も1人の分で埋まり、ほかの人の知らせが押し出された
        if (await alreadyLikedInBell(ownerId, notif)) return;

        const res = await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: notifsId(ownerId) },
            UpdateExpression:
                "SET #items = list_append(:new, if_not_exists(#items, :empty)), " +
                "unread = if_not_exists(unread, :z) + :one, uid = :owner, updatedAt = :now",
            ExpressionAttributeNames: { "#items": "items" },
            ExpressionAttributeValues: {
                ":new": [notif],
                ":empty": [],
                ":z": 0,
                ":one": 1,
                ":owner": ownerId,
                ":now": notif.t,
            },
            ReturnValues: "UPDATED_NEW",
        }));

        // 上限を超えたら新しい方から NOTIFS_MAX 件だけ残す。
        //
        // 「読んだときと同じ長さのままなら書く」条件を必ず付ける。
        // 無条件に書いていた頃は、ほぼ同時に2件届くと**片方が消えていた**——
        // 表示されないのではなく DynamoDB から無くなる。
        //   50件のオーナーに A のいいねと B のコメントが同時に届く
        //   → A が51件のスナップショットを持つ
        //   → B が52件を正しく書く
        //   → A の切り詰めが「B を含まない50件」で上書きする
        // comments.ts の切り詰めが同じ理由で `size(#items) = :len` を
        // 付けている（対の実装。片方を直したらもう片方も見ること）。
        // **ただし配列の向きは逆**——こちらは list_append(:new, existing) で
        // 先頭が新しい（切り詰めは slice(0, N)）、comments.ts は
        // list_append(existing, :new) で末尾が新しい（slice(-N)）。
        // 切り詰め処理をそのまま横に移すと**新しい方を捨てる**。
        // 外れたら諦めてよい——次の通知がまた切り詰める。
        // **切り詰めが触るのは `items` だけ。`unread` には手を出さない。**
        //
        // ⚠️ **「生の値を読むのは getNotifications だけ」ではなくなった**
        // ——プッシュのバッジ（`deliverPush`）が2人目の読み手。だから丸めは
        // `visibleUnread` に切り出して**両方が同じ数を出す**ようにしてある。
        // 一度ここで `unread` も NOTIFS_MAX に丸めていたが、それが
        // 「消したはずのバッジが復活する」の原因だった。この書き込みは
        // 「読む → 書き戻す」なので、その隙に通知欄を開かれると
        // （notifications.ts の `SET unread = :z`）既読化を追い越して
        // `unread = 50` を書き戻す。
        //
        // 条件を足して守るのではなく、書き込みごと消した。`unread` の生の値を
        // 読むのは getNotifications だけで、そこが保存件数で丸めるため、
        // ここで丸めても**利用者に見える結果は変わらない**。競合する書き込みは
        // 守るより無くす方が確実で、しかも安い——通知が上限に達した人は
        // 毎回ここを通るので、丸めを残すと書き込みが常時3本になっていた。
        // **端末にも届ける。** ここが通知を作る唯一の場所なので、
        // 送信もここ1か所に置く（口ごとに配線すると、次に経路が増えたときに
        // 必ず1つ漏れる——ブロックの判定が同じ理由でここに在る）。
        // **落ちても通知は積まれたまま**（アプリを開けば読める）
        await deliverPush(ownerId, notif, res.Attributes?.unread, res.Attributes?.items);

        const items = res.Attributes?.items;
        if (Array.isArray(items) && items.length > NOTIFS_MAX) {
            await ddb.send(new UpdateCommand({
                TableName: PHOTOS_TABLE,
                Key: { id: notifsId(ownerId) },
                UpdateExpression: "SET #items = :trimmed",
                ConditionExpression: "size(#items) = :len",
                ExpressionAttributeNames: { "#items": "items" },
                ExpressionAttributeValues: { ":trimmed": items.slice(0, NOTIFS_MAX), ":len": items.length },
            })).catch((e: { name?: string }) => {
                if (e?.name !== "ConditionalCheckFailedException") throw e;
                // 競合。次の通知が切り詰める
            });
        }
    } catch (e) {
        console.error("pushNotification error:", e);
    }
}

/**
 * 消されたコメントの抜粋を、写真の持ち主のベルの行から消す（2026-11-18・案 B4）。
 *
 * 書いた人が消した本文が、持ち主のベルにだけ残らないようにする。**行そのものは残す**
 * （未読は「先頭 n 件」の位置の数なので、行を抜くと未読の数がずれる）。行は「がコメントしました」に戻り、
 * 押すと写真を開く（コメントが無いので、その位置へは送らない）。
 *
 * 添字で消し、「その添字が今もそのコメントの行であること」を条件に付ける（新しい知らせが先頭に
 * 積まれると添字がずれる）。ずれたら読み直す。**best-effort**——落ちてもコメントの削除は成功のまま
 */
export async function scrubCommentNotifText(ownerId: string, commentId: string): Promise<void> {
    try {
        for (let attempt = 0; attempt < 3; attempt++) {
            const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: notifsId(ownerId) } }));
            const items: unknown[] = Array.isArray(res.Item?.items) ? res.Item.items : [];
            const index = items.findIndex((n) => {
                const row = n as { commentId?: unknown; text?: unknown } | null;
                return row?.commentId === commentId && typeof row?.text === "string";
            });
            if (index < 0) return;
            try {
                await ddb.send(new UpdateCommand({
                    TableName: PHOTOS_TABLE,
                    Key: { id: notifsId(ownerId) },
                    UpdateExpression: `REMOVE #items[${index}].#text`,
                    ConditionExpression: `#items[${index}].commentId = :cid`,
                    ExpressionAttributeNames: { "#items": "items", "#text": "text" },
                    ExpressionAttributeValues: { ":cid": commentId },
                }));
                return;
            } catch (e) {
                if ((e as { name?: string }).name !== "ConditionalCheckFailedException") throw e;
                // 添字がずれた（新しい知らせが積まれた・切り詰めた）。読み直す
            }
        }
    } catch (e) {
        console.error("scrubCommentNotifText error:", e);
    }
}

/**
 * 端末の `Localizable.strings` の鍵。**文面はサーバーで作らない**
 * ——相手の言語を知らないので、作ると英語の端末にも日本語が届く。
 *
 * **種類を足したら、アプリの `Localizable.strings` にも足すこと。**
 * 足さないと iOS は鍵の文字列（`NOTIF_LIKE`）をそのまま通知に出す。
 */
const LOC_KEYS: Record<Notif["type"] | "dm", string> = {
    like: "NOTIF_LIKE",
    // DM（`dm.ts`）。**`Notif.type` には足さない**（2026-11-09 owner 承認・ベルの通知の輪には書かない）。
    // 引数は送り主の名前だけ。**本文は載せない**（固定文。アプリの文面は「%@ からメッセージが届きました」）
    dm: "NOTIF_DM",
    comment: "NOTIF_COMMENT",
    follow: "NOTIF_FOLLOW",
    storyreply: "NOTIF_STORY_REPLY",
    // 引数はメダルの名前（`byName`）。アプリの文面は「%@のメダルを手に入れました」
    badge: "NOTIF_BADGE",
    // 引数は付けた人の名前。アプリの文面は「%@ があなたの写真を見て撮影しました」
    inspired: "NOTIF_INSPIRED",
    // 引数は投稿者の名前。アプリの文面は「%@ がストーリーであなたをメンションしました」
    storymention: "NOTIF_STORY_MENTION",
    // 引数は紹介した人の名前。アプリの文面は「%@ があなたの写真をストーリーで紹介しました」
    storyshare: "NOTIF_STORY_SHARE",
    // 引数は返信した人の名前。アプリの文面は「%@ があなたのコメントに返信しました」
    commentreply: "NOTIF_COMMENT_REPLY",
    // 引数は呼んだ人の名前。アプリの文面は「%@ がコメントであなたをメンションしました」
    commentmention: "NOTIF_COMMENT_MENTION",
};

/**
 * 端末へ送ってよい種類。
 *
 * 文面は端末の `Localizable.strings` の鍵で出す（上）。**鍵を持たない古い
 * アプリは、鍵の文字列そのもの（`NOTIF_STORY_MENTION`）を通知に出す**。
 *
 * 2026-11-15（札 #618）: **`commentreply`・`storymention` を足した。** ただし `PUSH_MIN_KEYS` に入れ、
 * 鍵を持つと名乗ったアプリの端末（`devices.ts` の `PUSH_KEYS_LATEST`）にだけ送る。App Store の
 * 1.0.87 は鍵を持たないので、その端末には今までどおり送らない（一覧には積むので、開けば見える）。
 * `storyshare` は作られなくなった（2026-11-12・`stories.ts`）ので足さない。
 */
const PUSH_READY_TYPES: ReadonlySet<Notif["type"]> = new Set<Notif["type"]>([
    "like", "comment", "follow", "storyreply", "badge", "inspired", "commentreply", "storymention", "commentmention",
]);

/**
 * その段の鍵を持つアプリの端末にだけ送る種類（`devices.ts` の `PUSH_KEYS_LATEST`）。載っていない種類は段 1（全部の端末）。
 * 段 2 は 2026-11-11 の文言、段 4 は 2026-12-14 の `NOTIF_COMMENT_MENTION`
 */
export const PUSH_MIN_KEYS: Partial<Record<Notif["type"], number>> = {
    commentreply: 2,
    storymention: 2,
    commentmention: 4,
};

/**
 * 通知を端末へ送る。**best-effort**（落ちても本体は成功）。
 *
 * ブロックの判定は呼び出し元（`pushNotification`）で済んでいる
 * ——積まない相手には、ここまで来ない。
 */
/**
 * 画面に出る未読数。**`getNotifications` とプッシュのバッジで同じ数を出す**
 * ための1か所。
 *
 * 素のカウンタ（DynamoDB の `unread`）はそのままでは使えない:
 *
 *   - **保存件数を超えて伸びる**（開かずに溜めると 53 になるが中身は50件）
 *   - **ブロックした相手のぶんを含む**。人がブロックを押すのは「その人から
 *     立て続けに通知が来た直後」なので、**未読がまるごとブロック相手のもの**が
 *     いちばん起きる形
 *
 * 未読は「先頭 `stored` 件」＝**位置の意味を持つ数**なので、全体の長さで
 * 丸めるだけでは足りない（落ちたのが先頭側だったことを見ていない）。
 * `min(stored, items.length)` だと `[B,B,B,X,Y] / unread=3` で**2**が残り、
 * 「バッジ2 → 開くと『まだ届いていません』」に戻る。
 */
export function visibleUnread(
    storedUnread: unknown, items: unknown, hidden: ReadonlySet<string>,
    opts: { skipDmMirrored?: boolean } = {},
): number {
    const all = Array.isArray(items) ? items : [];
    const stored = typeof storedUnread === "number" ? storedUnread : 0;
    const headCount = Math.max(0, Math.min(stored, all.length));
    if (hidden.size === 0 && !opts.skipDmMirrored) return headCount;
    return all.slice(0, headCount).filter((n) => {
        const by = (n as { byId?: unknown })?.byId;
        if (typeof by === "string" && hidden.has(by)) return false;
        // 端末のバッジだけ: DM の受信箱に入った返信は、DM の未読で数える（二重に数えない・`Notif.dmConvId`）
        if (opts.skipDmMirrored && typeof (n as { dmConvId?: unknown })?.dmConvId === "string") return false;
        return true;
    }).length;
}

/**
 * 端末の知らせの種類の名前（2026-12-21・最高の案 21b・ひゃんさんの「まかせる」）。アプリの
 * `NotificationActions.Category` に同じ名前があり、知らせを押さえると、その場で返すボタンが出る。
 * 名前は表に出ない（`aps.category`）。古いアプリは名前を知らないので、ボタン無しのいつもの知らせのまま
 */
export const PUSH_CATEGORIES = {
    /** コメント、コメントへの返信、コメントで呼ばれた: 返信、コメントにいいね、写真を開く */
    comment: "JP_COMMENT",
    /** フォローされた: フォローを返す、プロフィールを開く */
    follow: "JP_FOLLOW",
    /** メッセージが届いた: 返信、会話を開く */
    dm: "JP_DM",
} as const;

/**
 * 知らせの種類の名前を選ぶ。**ボタンの先に要る値が揃っているときだけ**付ける
 * （コメントは写真とコメントの id、フォローは相手の id）。揃っていなければ付けない＝ボタンの無い知らせ
 */
export function pushCategory(notif: Pick<Notif, "type" | "photoId" | "commentId" | "byId">): string | undefined {
    switch (notif.type) {
        case "comment":
        case "commentreply":
        case "commentmention":
            return notif.photoId && notif.commentId ? PUSH_CATEGORIES.comment : undefined;
        case "follow":
            return notif.byId ? PUSH_CATEGORIES.follow : undefined;
        default:
            return undefined;
    }
}

async function deliverPush(ownerId: string, notif: Notif, storedUnread?: unknown, items?: unknown): Promise<void> {
    if (!apnsConfigured()) return;
    if (!PUSH_READY_TYPES.has(notif.type)) return;
    const bell = { unread: storedUnread, items };
    const message = {
        minPushKeys: PUSH_MIN_KEYS[notif.type] ?? 1,
        locKey: LOC_KEYS[notif.type],
        locArgs: [notif.byName],
        category: pushCategory(notif),
        // 押したときの行き先。**写真が無い通知（follow）もある**
        data: {
            type: notif.type,
            ...(notif.photoId ? { photoId: notif.photoId } : {}),
            ...(notif.byId ? { byId: notif.byId } : {}),
            ...(notif.targetUserId ? { targetUserId: notif.targetUserId } : {}),
            // メダル: 押したら棚のそのメダルへ。APNs の data は文字列だけ
            ...(notif.key ? { key: notif.key } : {}),
            ...(typeof notif.tier === "number" ? { tier: String(notif.tier) } : {}),
            // 「この写真を見て撮影」: 押した先は新しい写真（`photoId`）。元の写真も添える
            ...(notif.sourcePhotoId ? { sourcePhotoId: notif.sourcePhotoId } : {}),
            // ストーリーへの文字の返信が DM の受信箱に入った: 押した先に会話を選べるよう会話 ID を添える
            ...(notif.dmConvId ? { convId: notif.dmConvId } : {}),
            // コメント・コメントへの返信: 押した先でそのコメントへ寄せる。**本文（`text`）は載せない**
            ...(notif.commentId ? { commentId: notif.commentId } : {}),
        },
    };
    if (!NIGHT_HELD_TYPES.has(notif.type)) {
        await sendToDevices(ownerId, bell, message);
        return;
    }
    // いいねとフォロー: 夜は、まとめの文言を持つ端末（段 3）にだけ止める（`nightQueue.ts`）。
    // 端末の行は送る側と同じ1回の読みで、段と時間帯もいっしょに引く
    const row = await deviceTargets(ownerId);
    await sendToDevices(ownerId, bell, message, { row, tokens: await tokensNotHeld(ownerId, notif, row) });
}

/**
 * いいねとフォローを、いま送る端末。夜なら段 3 の端末を外し、朝のまとめを待つ人として控える。
 *
 * - 段 3 より下の端末（古いアプリ）は、夜でも今までどおりすぐ送る（まとめの文言を持たないので、
 *   朝のまとめを送れない。止めると知らせが無くなる）
 * - 控えに書けなかったら、止めずにすぐ送る（朝に何も来ないより、夜に鳴る方がまし）
 */
async function tokensNotHeld(ownerId: string, notif: Notif, row: DeviceRow): Promise<string[]> {
    const now = new Date();
    const held = new Set(tokensAtLevel(row, 3));
    if (held.size === 0 || !isQuietHour(now, row.tz)) return row.tokens;
    try {
        // 朝のまとめは「この時刻より後の知らせ」を数えるので、知らせの時刻そのものを控える
        await enqueueNightSummary(ownerId, Number.isFinite(Date.parse(notif.t)) ? notif.t : now.toISOString());
    } catch (e) {
        console.error(`deliverPush: 朝のまとめに控えられませんでした。すぐ送ります（${ownerId}）:`, e);
        return row.tokens;
    }
    return row.tokens.filter((t) => !held.has(t));
}

/**
 * 夜のいいねとフォローを朝にまとめる知らせの鍵（2026-12-12）。アプリの `Localizable.strings` に同じ鍵がある
 * （iOS の `Tools/check-config.py` がこのファイルの `"NOTIF_..."` を読んで突き合わせる。だから鍵はここに書く）。
 *
 * 引数は、いいねとフォローそれぞれの「いちばん新しい人の名前」と「ほかの人数」（数は文字列）:
 * - いいねだけ: `L1` は [名前]、`LN` は [名前, ほかの人数]
 * - フォローだけ: `F1` は [名前]、`FN` は [名前, ほかの人数]
 * - 両方: いいねの分を先に、フォローの分を後に並べる（`LN_FN` は [いいねの名前, ほか, フォローの名前, ほか]）
 *
 * 送るのは段 3 の端末だけ（`devices.ts` の `PUSH_KEYS_LATEST`）。選ぶのは `nightSummary.ts` の `nightLocKey`
 */
export const NIGHT_LOC_KEYS = {
    L1: "NOTIF_NIGHT_L1",
    LN: "NOTIF_NIGHT_LN",
    F1: "NOTIF_NIGHT_F1",
    FN: "NOTIF_NIGHT_FN",
    L1_F1: "NOTIF_NIGHT_L1_F1",
    L1_FN: "NOTIF_NIGHT_L1_FN",
    LN_F1: "NOTIF_NIGHT_LN_F1",
    LN_FN: "NOTIF_NIGHT_LN_FN",
} as const;

/**
 * 朝のまとめを端末へ送る（`nightSummary.ts` が呼ぶ）。**段 3 の端末にだけ**送る。
 * バッジはほかの知らせと同じ数え方（`sendToDevices`）。朝の仕事が読んだもの（端末の行、ブロック、ベル）を
 * そのまま渡して、読み直さない。押した先は通知の一覧（`type: "nightsummary"`）
 */
export async function pushNightSummary(
    ownerId: string,
    message: { locKey: string; locArgs: string[] },
    read: { row: DeviceRow; hidden: Set<string>; bell: { unread?: unknown; items?: unknown } },
): Promise<void> {
    if (!apnsConfigured()) return;
    await sendToDevices(ownerId, read.bell, { ...message, minPushKeys: 3, data: { type: "nightsummary" } },
        { row: read.row, hidden: read.hidden });
}

/**
 * DM が届いたことを端末へ送る（`dm.ts` が呼ぶ）。**ベルの通知（`notifs#`）には積まない**——
 * 受信箱が別の入口で、ベルの輪（50件）を会話で押し流さない（2026-11-09 owner 承認）。
 *
 * **本文は載せない。** 渡すのは送り主の名前と会話の ID だけ（ロック画面に本文を出さない・
 * 端末の文面は `NOTIF_DM` の固定文）。**リクエストでは呼ばない**（呼ぶ側が決める）。
 * best-effort——落ちても送信は成功のまま。
 */
export async function pushDmMessage(ownerId: string, p: { byName: string; byId: string; convId: string }): Promise<void> {
    if (!apnsConfigured()) return;
    await sendToDevices(ownerId, undefined, {
        locKey: LOC_KEYS.dm,
        locArgs: [p.byName],
        category: PUSH_CATEGORIES.dm,
        data: { type: "dm", convId: p.convId, byId: p.byId },
    });
}

/**
 * 端末への送信の共通部分。**バッジは「ベルの未読 ＋ 受信箱の未読会話数」**（リクエストは含めない）で、
 * ベルの通知もDMも同じ数を出す——片方だけが自分の数を送ると、もう片方のぶんを消してしまう。
 *
 * `bell` を渡せばそれを使う（ベルの通知は追記の応答に持っている）。無ければ `notifs#` を1回読む。
 */
async function sendToDevices(
    ownerId: string,
    bell: { unread?: unknown; items?: unknown } | undefined,
    message: { locKey: string; locArgs: string[]; data: Record<string, string>; minPushKeys?: number; category?: string },
    // 読み済みのもの（読み直さない）。`tokens` を渡したら、それだけに送る（夜に止めた端末を外した残り）
    read: { row?: DeviceRow; tokens?: string[]; hidden?: Set<string> } = {},
): Promise<void> {
    try {
        const tokens = read.tokens
            ?? tokensAtLevel(read.row ?? await deviceTargets(ownerId), message.minPushKeys ?? 1);
        if (tokens.length === 0) return;
        // **ブロック一覧を引くのはここまで来たときだけ。** 上の2つの門
        // （設定が無い／端末が1つも無い）で落ちる人には1回も払わせない
        // ——`visibleReplyCount` が「ブロックしていなければ読まない」で
        // 往復を抑えているのと同じ形。
        // **読めなければ空集合**＝丸めだけ効く（`getNotifications` と同じ判断。
        // 倒しすぎると通知が誰にも出なくなる側なので、ここは出す側に倒す）
        const hidden = read.hidden ?? await hiddenUserIds(ownerId).catch((e) => {
            console.error(`deliverPush: ブロック一覧を読めませんでした（${ownerId}）:`, e);
            return new Set<string>();
        });
        let bellUnread = bell?.unread;
        let bellItems = bell?.items;
        if (!bell) {
            const row = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: notifsId(ownerId) } }))
                .catch((e) => { console.error(`deliverPush: ベルを読めませんでした（${ownerId}）:`, e); return undefined; });
            bellUnread = row?.Item?.unread;
            bellItems = row?.Item?.items;
        }
        const badge = visibleUnread(bellUnread, bellItems, hidden, { skipDmMirrored: true }) + await dmUnreadConvCount(ownerId, hidden);
        const result = await sendPush(tokens, {
            locKey: message.locKey,
            locArgs: message.locArgs,
            badge,
            data: message.data,
            ...(message.category ? { category: message.category } : {}),
        });
        // **無効だった宛先だけ外す**（送信の失敗では外さない）
        if (result.invalid.length > 0) await forgetTokens(ownerId, result.invalid);
    } catch (e) {
        console.error(`deliverPush: 送れませんでした（${ownerId}）:`, e);
    }
}
