import { rejectBlockedText } from "./contentFilter";
import type { APIGatewayProxyHandlerV2WithJWTAuthorizer, APIGatewayProxyHandlerV2 } from "aws-lambda";
import { DynamoDBClient, GetItemCommand, PutItemCommand, DeleteItemCommand, type AttributeValue } from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";
import { getUserId, json, jsonError, NO_STORE, readJsonBody } from "./http";
import { safeSongPreviewUrl, safeSongArtworkUrl, safeSongTrackUrl, safeSongStartSec, safeYoutubeId, safeYoutubeStart, SONG_URL_MAX } from "./mediaHosts";
import { requireEnv } from "./env";
import { isDeletedProfile } from "./types";
import { truncate, isRestrictedRow } from "./sanitize";
import { badgeFields, isBadgeKey, isPro, isProMarkStyle, ownsBadge, showsEarlyMark } from "./badgeKeys";
import type { BadgeKey, BadgeMap, ProMarkStyle } from "./badgeKeys";
import { isConditionFailed } from "./writeResult";
import { stringList } from "./invite";
import { omit } from "./omit";
import { parseSong } from "./songEntry";
import { wrote } from "./writeResult";

const ddb = new DynamoDBClient({ region: process.env.AWS_REGION ?? "ap-northeast-1" });
const USERS_TABLE = requireEnv("USERS_TABLE");
const PHOTOS_TABLE = requireEnv("PHOTOS_TABLE");

/**
 * その写真が今も在って、自分のものか。
 * 消えた写真がピン留めの枠を食うと、画面には出ないので外せず、新しい1枚も留められなくなる。
 * 開きっぱなしのタブが、消えた写真をあとから留めるのをここで止める。
 * 引けなかったときは true（一時的な失敗で「見つかりません」と言わない）。
 */
async function isLivePhotoOf(photoId: string, ownerId: string): Promise<boolean> {
    try {
        const res = await ddb.send(new GetItemCommand({
            TableName: PHOTOS_TABLE,
            Key: marshall({ id: photoId }),
            // userId は古い行に無いことがある（uploadedBy だけの時代の行）
            ProjectionExpression: "id, userId, uploadedBy",
        }));
        if (!res.Item) return false;
        const photo = unmarshall(res.Item) as { userId?: unknown; uploadedBy?: unknown };
        return (photo.userId ?? photo.uploadedBy) === ownerId;
    } catch (e) {
        console.error("isLivePhotoOf error:", e);
        return true;
    }
}

/**
 * 公開プロフィールに出してよいピンだけを残す（順序は保つ）。この口は未認証で読める。
 * **消さずに、読むときに落とす**（非公開にしただけで外すと、再公開のたびに留め直しになる）。
 * `isLivePhotoOf` と違い、公開中か・ストーリーでないか・範囲を絞っていないかまで見る。
 */
async function publicPinnedIds(ids: string[], ownerId: string): Promise<string[]> {
    const ok = await Promise.all(ids.map(async (id) => {
        try {
            const res = await ddb.send(new GetItemCommand({
                TableName: PHOTOS_TABLE,
                Key: marshall({ id }),
                // userId は古い行に無いことがある（uploadedBy だけの時代の行）
                // audience は公開範囲（フォロワーのみ・親しい友達）。下で落とすのに要る
                ProjectionExpression: "id, userId, uploadedBy, published, story, src, audience",
            }));
            if (!res.Item) return false;
            const p = unmarshall(res.Item) as {
                userId?: unknown; uploadedBy?: unknown; published?: unknown; story?: unknown; src?: unknown;
                audience?: unknown;
            };
            if ((p.userId ?? p.uploadedBy) !== ownerId) return false;
            // **公開範囲を絞った写真は出さない**（S-1）。ここは未認証で読める口で、
            // 閲覧者が分からない＝見せてよい相手か判定できない。出すと限定写真の
            // ID が誰にでも渡り、その ID でコメント・いいねの口を叩ける。
            // `isRestrictedRow` に加えて、**空でない文字列は空白だけでも落とす**
            // （判定の解釈が将来ずれても、閉じる側に倒しておく）
            if (isRestrictedRow(p)) return false;
            if (typeof p.audience === "string" && p.audience !== "") return false;
            // 一覧・いいね・コメントと同じ判定（published が無い古い行は公開扱い）
            return Boolean(p.src) && p.published !== false && p.story !== true;
        } catch (e) {
            // **引けなかったら出さない。** ピンが1つ消えるだけで済む方を選ぶ
            // （出す側に倒すと、隠したはずの ID が漏れる）
            console.error("publicPinnedIds error:", e);
            return false;
        }
    }));
    return ids.filter((_, i) => ok[i]);
}

/** 留まっているIDのうち、今も在って自分のものだけを残す（順序は保つ） */
async function livePinnedIds(ids: string[], ownerId: string): Promise<string[]> {
    const alive = await Promise.all(ids.map((id) => isLivePhotoOf(id, ownerId)));
    return ids.filter((_, i) => alive[i]);
}

/**
 * https の URL として**形が整っている**か。**ホストは見ない**（許可は safeSongPreviewUrl が見る）。
 * ホストまで見ると、許可外の古い曲が「形が壊れている」に入り、プレイリストの保存が無言で効かなくなる。
 *
 *   形が整っている + ホストが許可外 → 旧ルール時代のデータ（「消したい意思」の判定に数える）
 *   形が壊れている（URLでない・http・空）→ クライアントの不具合（何も触らない）
 *
 * 長さの切り詰めは safeSongPreviewUrl と揃える（SONG_URL_MAX）。
 */
function isWellFormedHttpsUrl(v: unknown): boolean {
    if (typeof v !== "string" || !v.trim()) return false;
    try {
        return new URL(v.trim().slice(0, SONG_URL_MAX)).protocol === "https:";
    } catch {
        return false;
    }
}

export type SongEntry = {
    title: string;
    artist?: string;
    artwork?: string;
    previewUrl: string;
    trackUrl?: string;
    /**
     * 「好きな部分」＝30秒の試聴の中で鳴らし始める位置（秒・1〜29。無ければ頭から）。
     * 2026-12-15 owner「マイページの曲は好きな部分を設定できないのでできるようにしたい」で、
     * マイページの曲にもストーリーの曲と同じ値を持たせた（`safeSongStartSec`）
     */
    startSec?: number;
    /**
     * フル尺で聴く YouTube の動画の ID と、その中の流し始め（秒）。マイページの曲だけ。
     * 2026-12-16 owner「曲は30秒の中からじゃなくフル尺の中から選べるように」「今のもできるし、フル尺もできる」。
     * 30秒の試聴（previewUrl・startSec）はそのまま。流すのは見える埋め込みの再生器（YouTube の決まり）
     */
    youtubeId?: string;
    youtubeStart?: number;
};

export type UserProfile = {
    userId: string;
    /** サイト内のユーザー名（@ハンドル）。表示用で、URLには使わない。全体で一意。 */
    username?: string;
    displayName?: string;
    bio?: string;
    instagram?: string;
    website?: string;
    // テーマソング。設定方法は2通り:
    //  (A) アプリ内検索(iTunes)で選択 → songPreviewUrl(30秒) + メタデータを保存
    //  (B) Spotify / YouTube / Apple Music のURLを貼付 → songUrl + 開始/終了(YouTubeのみ)
    // 貼ったリンク（独立）。曲(検索)が無いときの再生に使う。
    songUrl?: string;
    songStart?: number;
    songEnd?: number;
    // 検索で選んだ曲（独立）。あればこちらを優先再生。songTrackUrl は Apple 等への外部リンク。
    songTitle?: string;
    songArtist?: string;
    songArtwork?: string;
    songPreviewUrl?: string;
    songTrackUrl?: string;
    // マイBGMプレイリスト（最大5曲・順に再生）。従来の単曲フィールドは後方互換用
    songs?: SongEntry[];
    // 旅アルバムのカスタム名（trip-<epoch> → タイトル）。未設定の旅は自動タイトル。
    tripTitles?: Record<string, string>;
    // 旅アルバムのカバー写真（trip-<epoch> → photoId）。未設定は先頭の写真。
    tripCovers?: Record<string, string>;
    // 旅アルバムごとのBGM（trip-<epoch> → 曲）。旅を開くとその曲を再生できる。
    tripSongs?: Record<string, SongEntry>;
    // マイランキング（自由なお題 + 最大5項目）
    // マイページのパーソナライズ
    themeColor?: string;          // #rrggbb（アバターリング等のアクセント色）
    statusText?: string;          // 名前の下に出る「ひとこと」（絵文字OK・60文字）
    /** 居住地。**自由入力の1行。写真の `location`（撮影地）とは別物**で、集約の頁にも地図にも使わない。 */
    homeLocation?: string;
    pinnedPhotoIds?: string[];    // ピン留め（投稿タブ先頭に固定・最大3枚）
    /**
     * 認証済みの印（名前の横のバッジ）。**本人からは立てられない**——更新の口（`updateProfile`）では受け取らない。
     * 立てるのは運営だけ（`scripts/set-verified.js`）。
     */
    verified?: boolean;
    /**
     * 本人が認証済みの印を**外している**。資格（`verified`）とは別の項目で、本人が書けるのはこちらだけ。
     * 行には `true` のときだけ置く（`false` は項目ごと消す）。
     * 公開プロフィールは `verified && !verifiedMarkOff` を `verified` として返す（`toPublicProfile`）
     */
    verifiedMarkOff?: boolean;
    /**
     * **初期メンバーの印**の本人の設定。`true`（付ける）/ `false`（外す）。**無い＝既定**で、
     * 名前の横に他の印が何も出ていない人にだけ出る（`badgeKeys.ts` の `showsEarlyMark`）。資格は `badges.earlyUser`。
     * 応答には設定ではなく**出すかどうか**を `earlyMark` で載せる（同じ名前にすると、アプリが取り違える）
     */
    earlyMarkOn?: boolean;
    /** 応答だけに載る（行には保存しない）。初期メンバーの印を名前の横に出すか（`showsEarlyMark`） */
    earlyMark?: boolean;
    /**
     * 手に入れたメダル（`badgeKeys.ts`）。**本人からは書けない**（`verified` と同じ）。
     * 書くのはサーバーの数え直し（`badgeStore.ts`）と運営の台本だけ。
     */
    badges?: BadgeMap;
    /** 名前の横に出すメダル。持っている鍵だけ（本人が選ぶ） */
    displayBadge?: BadgeKey | null;
    /** Pro の印の形（本人が選ぶ・既定 iris）。Pro でなければ使われない */
    proMarkStyle?: ProMarkStyle;
    /**
     * サポーター（Pro の購入・`supporter.ts` の形）。**本人からは書けない**。書くのは
     * `supporterStore.ts`（購入と App Store の知らせ）だけ。
     * 応答には `{ number, since, months }` だけ出す（取引の番号・商品・期限は出さない）
     */
    supporter?: unknown;
    /** 応答だけに載る（行には保存しない）。Pro が今有効か（`badgeKeys.ts` の `isPro`） */
    pro?: boolean;
    /**
     * 応答だけに載る（行には保存しない）。**特別な乗車券の券面を見せてよいか**（2026-10-17 owner）。
     * 公開プロフィールだけに載せる（`toPublicProfile`）。値は `pro` と同じ `isPro`（期限も同じ扱い）だが、
     * **名前の横の印を外しても変わらない**——印の有無（`pro`）とは別の項目。詳しくは `toPublicProfile` の注記
     */
    passFace?: boolean;
    /**
     * 光と天気の知らせ（Pro・`lightForecast.ts`）を受け取るか。**既定は受け取る。**
     * 行には「受け取らない」（`false`）のときだけ置く（無い＝受け取る）。
     * 本人の応答には常に真偽で載せる（`withBadgeFields`）。公開プロフィールには出さない
     */
    lightAlert?: boolean;
    /**
     * 検索エンジンにプロフィールを表示しない。行には `true` のときだけ置く（無い＝表示する）。
     * 効くのは静的な `/users/<id>`（noindex・sitemap から外す・構造化データを出さない）で、
     * ビルド時に `scripts/sync-photos-from-ddb.js` が読む。公開プロフィールには出さない
     */
    searchHidden?: boolean;
    updatedAt?: string;
};

// サイト内ユーザー名（@ハンドル）の規則。小文字英数字とアンダースコアのみ。
export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

/**
 * プロフィールのプレイリストに入る曲数。画面のガードと日本語・英語の文言にも同じ数がある。
 * ずれると、画面で足せた曲をサーバーが黙って切る。
 */
export const PROFILE_SONGS_MAX = 5;

/** 誰にも取らせないユーザー名（ルート衝突・なりすまし・紛らわしい語）。 */
export const RESERVED_USERNAMES = new Set([
    // 1) サイトのルート名と衝突する語（将来URLに使う可能性も考えて確保）
    "user", "users", "photo", "photos", "tag", "tags", "location", "locations",
    "category", "categories", "camera", "cameras", "lens", "lenses", "map",
    "favorites", "favorite", "wishlist", "drafts", "draft", "edit", "upload",
    "profile", "settings", "search", "login", "signup", "logout", "api",
    "sitemap", "robots", "assets", "static", "public", "new", "me", "home",

    // 2) 運営・公式を騙れてしまう語（なりすまし防止）
    "admin", "administrator", "root", "system", "moderator", "mod", "staff", "official",
    "support", "help", "contact", "info", "team", "owner", "master",
    "journey", "journeyphoto", "journey_photo", "journeyphotocom",

    // 3) 技術的に紛らわしい語（表示やデバッグで事故りやすい）
    "null", "undefined", "true", "false", "none", "nan",
    "anonymous", "guest", "unknown", "deleted", "test",
]);

/**
 * 静的サイトの頁（`/users/<id>` の title・説明・`@名`・構造化データ・noindex）に焼かれる項目。
 * sync（`scripts/sync-photos-from-ddb.js` の `freshDisplayNames` / `publicProfileFields`）が
 * users テーブルから引くものと同じ並び。
 */
export const STATIC_PROFILE_FIELDS = ["displayName", "username", "bio", "website", "instagram", "searchHidden"] as const;

/**
 * 静的サイトに焼かれる項目が変わったときに呼ぶもの（再ビルドの依頼）。
 * **このファイルは `rebuild.ts` を import しない。** 未認証の口まで「再ビルドに届く」と数えられ、
 * GitHub の書き込みトークンを配ることになる（`rebuildTokenScope.test.ts`）。`profileUpdate.ts` がここへ差し込む。
 */
type StaticChangeHook = (userId: string, change: { becameSearchHidden: boolean }) => Promise<unknown>;
let staticChangeHook: StaticChangeHook | null = null;
export function setStaticChangeHook(hook: StaticChangeHook | null): void {
    staticChangeHook = hook;
}

/** 保存の前後で、静的サイトに焼かれる項目が1つでも変わったか */
export function publicStaticFieldsChanged(
    prev: Partial<Record<(typeof STATIC_PROFILE_FIELDS)[number], unknown>> | null | undefined,
    next: Partial<Record<(typeof STATIC_PROFILE_FIELDS)[number], unknown>> | null | undefined,
): boolean {
    // 真偽（`searchHidden`）は true だけを「ある」と見る（行には true のときだけ置く）
    const norm = (v: unknown) => (v === true ? "\u0001true" : typeof v === "string" ? v.trim() : "");
    return STATIC_PROFILE_FIELDS.some((k) => norm(prev?.[k]) !== norm(next?.[k]));
}

/** 保存で「検索エンジンに表示しない」がオフ（無い）→ オンに変わったか */
export function becameSearchHidden(
    prev: { searchHidden?: unknown } | null | undefined,
    next: { searchHidden?: unknown } | null | undefined,
): boolean {
    return prev?.searchHidden !== true && next?.searchHidden === true;
}

/** 入力を正規化して検証する。不正なら理由を返す。 */
export function normalizeUsername(raw: unknown): { username?: string; error?: string } {
    if (raw === null || raw === "") return {};            // 明示的なクリア
    if (typeof raw !== "string") return { error: "ユーザー名の形式が不正です" };
    const u = raw.trim().toLowerCase().replace(/^@/, "");
    if (!u) return {};
    if (!USERNAME_RE.test(u)) {
        return { error: "ユーザー名は英小文字・数字・_ の3〜20文字で入力してください" };
    }
    if (RESERVED_USERNAMES.has(u)) return { error: "そのユーザー名は使用できません" };
    return { username: u };
}

/** 一意性の予約アイテムのキー（同じ users テーブルに載せる） */
const usernameKey = (u: string) => `username#${u}`;

/**
 * ユーザー名を予約する。既に他人が使っていれば false。
 * GetItem/PutItem だけで完結するので、既存のIAM権限（Query不要）で動く。
 * 条件付き書き込みなので同時実行でも二重取得しない。
 */
/**
 * 保存が競合したときに読み直してやり直す回数。
 * follow.ts の FOLLOWING_WRITE_RETRIES と同じ考え方。
 */
const PROFILE_WRITE_RETRIES = 3;
/** 予約の解放をやり直すときの待ち（指数で延ばす起点）。account.ts の掃除と揃える。 */
const RELEASE_RETRY_BASE_MS = 150;

async function reserveUsername(username: string, ownerId: string): Promise<boolean> {
    try {
        await ddb.send(new PutItemCommand({
            TableName: USERS_TABLE,
            Item: marshall({ userId: usernameKey(username), ownerId, updatedAt: new Date().toISOString() }),
            ConditionExpression: "attribute_not_exists(userId)",
        }));
        return true;
    } catch (e) {
        // 既に存在する場合、それが自分の予約なら OK（付け直し・再保存）
        if (isConditionFailed(e)) {
            const cur = await ddb.send(new GetItemCommand({
                TableName: USERS_TABLE,
                Key: marshall({ userId: usernameKey(username) }),
            }));
            const owner = cur.Item ? (unmarshall(cur.Item) as { ownerId?: string }).ownerId : undefined;
            return owner === ownerId;
        }
        throw e;
    }
}

/**
 * 古いユーザー名の予約を解放する（自分のものだけ）。`account.ts` の releaseOwnUsername と条件を揃える。
 *
 * **一時的な失敗と「そもそも解放不要」を分ける。** まとめて握りつぶすと予約の行が残り、
 * その @名は誰も取れないまま永久に残る（次の保存でも退会でも対象に入らない）。
 * プロフィールはもう保存できているので 500 にはせず、待ってやり直し、駄目なら記録に残す。
 */
async function releaseUsername(username: string, ownerId: string): Promise<void> {
    for (let attempt = 0; attempt <= PROFILE_WRITE_RETRIES; attempt++) {
        try {
            await ddb.send(new DeleteItemCommand({
                TableName: USERS_TABLE,
                Key: marshall({ userId: usernameKey(username) }),
                ConditionExpression: "ownerId = :o",
                ExpressionAttributeValues: marshall({ ":o": ownerId }),
            }));
            return;
        } catch (e) {
            // 他人のものだった / 既に無い → 解放するものが無い（正常）
            if (isConditionFailed(e)) return;
            if (attempt === PROFILE_WRITE_RETRIES) {
                console.error(`releaseUsername: gave up for ${usernameKey(username)} (owner ${ownerId}):`, e);
                return;
            }
            await new Promise((r) => setTimeout(r, RELEASE_RETRY_BASE_MS * 2 ** attempt));
        }
    }
}

/**
 * @param consistent 強い読み（競合したあとの読み直し。`supporterStore.ts` と同じ。結果整合の読みだと
 *   古い rev を読み直して同じ条件で外れ続け、やり直しの回数を使い切る・2026-12-04 判断・札 journey.photo-ios#828）
 */
/**
 * 行をまるごと置き直すときの条件: 読んだときから誰も書いていない、**かつ墓石でない**。
 * rev を持たない古い行も通す。
 *
 * 🔴 **墓石を条件で弾く。** 墓石（退会）は rev を持たないので、外すと、
 * 生きたプロフィールで墓石を上書きして退会を取り消してしまう
 */
function profileGuard(rev: number): string {
    return rev === 0
        ? "(attribute_not_exists(userId) OR attribute_not_exists(rev) OR rev = :rev) AND attribute_not_exists(deletedAt)"
        : "rev = :rev AND attribute_not_exists(deletedAt)";
}

const revOf = (base: unknown): number => {
    const rev = (base as { rev?: unknown } | null)?.rev;
    return typeof rev === "number" ? rev : 0;
};

/** 読んだときの rev のままなら置き直す。誰かが先に書いた・退会していたら false */
const putProfile = (Item: Record<string, AttributeValue>, rev: number) => wrote(ddb.send(new PutItemCommand({
    TableName: USERS_TABLE,
    Item,
    ConditionExpression: profileGuard(rev),
    ExpressionAttributeValues: marshall({ ":rev": rev }),
})));

async function getProfile(userId: string, consistent = false): Promise<UserProfile | null> {
    const res = await ddb.send(new GetItemCommand({
        TableName: USERS_TABLE,
        Key: marshall({ userId }),
        ...(consistent ? { ConsistentRead: true } : {}),
    }));
    if (!res.Item) return null;
    return unmarshall(res.Item) as UserProfile;
}

/**
 * 自分のプロフィール行が無ければ作る（空でよい）。登録のときの api/src/cognitoTrigger.ts の
 * createProfileIfMissing と**対**で、あちらの取りこぼしを本人が開いたときに拾う。
 * 既にある行は絶対に上書きしない。
 */
async function createProfileIfMissing(userId: string): Promise<void> {
    try {
        await ddb.send(new PutItemCommand({
            TableName: USERS_TABLE,
            Item: marshall({ userId, createdAt: new Date().toISOString() }),
            ConditionExpression: "attribute_not_exists(userId)",
        }));
    } catch (e) {
        const name = (e as { name?: string }).name;
        if (name === "ConditionalCheckFailedException") return;   // 競合＝既にある
        console.error("createProfileIfMissing error:", e);
    }
}

/**
 * 消した写真をピン留めから外す（残ると枠を食い、画面には出ないので外せない）。
 * 書き方は updateMyProfile と同じ rev 方式で、触るのは pinnedPhotoIds だけ。
 *
 * 戻り値は「外し終えたか」。呼ぶ側は**写真の行を消す前に**呼び、false なら止めること
 * （消えたあとでは、やり直す手がかりが無い）。
 */
export async function removePinnedPhoto(userId: string, photoId: string): Promise<boolean> {
    try {
        for (let attempt = 0; attempt <= PROFILE_WRITE_RETRIES; attempt++) {
            const base = await getProfile(userId, attempt > 0);
            // 行が無い / 墓石 / そもそも留めていない → やることが無い
            if (!base || isDeletedProfile(base)) return true;
            const cur = stringList(base.pinnedPhotoIds);
            if (!cur.includes(photoId)) return true;
            const next = cur.filter((id) => id !== photoId);
            const rev = revOf(base);
            const profile = {
                ...mergeProfile(base, userId, { pinnedPhotoIds: next.length > 0 ? next : undefined }),
                rev: rev + 1,
            };
            // 競合したら読み直して重ね直す（次の周回）
            if (await putProfile(marshall(profile, { removeUndefinedValues: true }), rev)) return true;
        }
        console.error(`removePinnedPhoto: gave up for ${userId}/${photoId}`);
        return false;
    } catch (e) {
        console.error("removePinnedPhoto error:", e);
        return false;
    }
}

export const getMyProfile: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const userId = getUserId(event);
    // sub 欠落の "" で進むと userId="" のプロフィールを読み書きする
    // （notifications.ts と同じ話。E-5 の横展開でここだけ漏れていた）
    if (!userId) {
        return jsonError(401, "認証が必要です");
    }
    try {
        const profile = await getProfile(userId);
        if (isDeletedProfile(profile)) {
            // 退会済み。行を作り直さない（作ると退会が取り消される）。
            // 410 Gone——「もう無い」であって、通信の失敗でも権限でもない。
            return jsonError(410, "このアカウントは削除されています");
        }
        if (!profile) {
            // 行が無いまま放置しない。PostConfirmation トリガー
            // （api/src/cognitoTrigger.ts）は失敗しても登録を成功させるので、
            // 行が無い人が生まれる。その人は誰からもフォローできず
            // （follow.ts の実在判定）、本人にも直す手段が無かった。
            // 自分のプロフィールを開いた時点で作れば、そこから回復する。
            // ベストエフォート——失敗しても取得自体は返す。
            await createProfileIfMissing(userId);
        }
        // 本人向け（設定も入る）。共有キャッシュに載せない
        return json(200, withBadgeFields(profile ?? { userId }), NO_STORE);
    } catch (e) {
        console.error("getMyProfile error:", e);
        return jsonError(500, "取得に失敗しました");
    }
};

/**
 * 保存済みのプロフィールに、今回指定された項目だけを重ねる。
 *
 * changes に載っているキーだけを触る。値が undefined なら消す。
 * 載っていない項目は既存のまま残す（送り忘れで消えないようにするのが目的）。
 */
export function mergeProfile(
    prev: UserProfile | null,
    userId: string,
    changes: Record<string, unknown>,
): UserProfile {
    const merged: Record<string, unknown> = { ...(prev ?? {}) };
    for (const [key, value] of Object.entries(changes)) {
        if (value === undefined) delete merged[key];
        else merged[key] = value;
    }
    // userId は書き換えさせない。更新時刻は必ず今にする。
    merged.userId = userId;
    merged.updatedAt = new Date().toISOString();
    // 再生区間の整合はマージ後の姿で見る。ハンドラ側の検証は「今回
    // 送られてきた songStart」としか比べられないため、{ songUrl, songEnd }
    // だけ送ると保存済みの songStart=30 と組んで end <= start が保存できた
    // （終了が開始より前の区間は再生されない）。成立しない songEnd は落とす。
    if (typeof merged.songStart === "number" && typeof merged.songEnd === "number"
        && merged.songEnd <= merged.songStart) {
        delete merged.songEnd;
    }
    return merged as UserProfile;
}

export const updateMyProfile: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const userId = getUserId(event);
    if (!userId) {
        return jsonError(401, "認証が必要です");
    }

    const parsed = readJsonBody<{
        username?: unknown;
        displayName?: string; bio?: string; instagram?: string; website?: string;
        songUrl?: string; songStart?: number; songEnd?: number;
        songTitle?: string; songArtist?: string; songArtwork?: string; songPreviewUrl?: string; songTrackUrl?: string;
        tripTitles?: Record<string, string>;
        tripCovers?: Record<string, string>;
        tripSongs?: unknown;
        themeColor?: string; statusText?: string; homeLocation?: string; pinnedPhotoIds?: string[];
        pinPhotoId?: unknown; pin?: unknown;
        songs?: unknown;
        displayBadge?: unknown; proMarkStyle?: unknown;
        lightAlert?: unknown;
        searchHidden?: unknown;
        verifiedMarkOff?: unknown;
        earlyMarkOn?: unknown;
    }>(event);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;

    const displayName = truncate(body.displayName?.trim() ?? "", 100) || undefined;
    const bio = truncate(body.bio?.trim() ?? "", 300) || undefined;
    const instagram = body.instagram?.trim().slice(0, 100) || undefined;
    const website = body.website?.trim().slice(0, 200) || undefined;
    // **実行できるスキームを保存しない**（表示側の判定だけを砦にしない）。
    // **判定はパーサに任せる。** 正規表現で切り出すと `java<TAB>script:` が素通りする。
    // **`:` を含まないもの（`example.com`）は通す**——弾くと、入れていた人が保存できなくなる。
    // （`example.com:8080` は URL の仕様ではスキームなので断る）
    if (website) {
        let parsed: URL | null = null;
        try { parsed = new URL(website); } catch { parsed = null; }
        if (parsed && parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            return jsonError(400, "ウェブサイトは http:// か https:// で始まるリンクを入れてください");
        }
    }

    // サイト内ユーザー名（@ハンドル）。形式・予約語を検証し、一意性は予約アイテムで担保する。
    //
    // 検証は「username を指定してきたとき」だけ行う。この API は部分更新なので、
    // キーが無いリクエスト（ピン留めだけ、表示名だけ）が普通に来る。
    // normalizeUsername は null と "" をクリアとして通す一方 undefined は
    // 「形式が不正」として弾くため、無条件に呼ぶとそれらが全部 400 になる。
    const hasUsernameKey = "username" in body;
    const { username, error: usernameError } = hasUsernameKey
        ? normalizeUsername(body.username)
        : {};
    if (usernameError) {
        return jsonError(400, usernameError);
    }
    const songUrl = body.songUrl?.trim().slice(0, 500) || undefined;
    // 開始・終了位置は 0〜24時間(秒)の範囲に丸める。songUrl が無ければ無視。
    const clampSec = (v: unknown): number | undefined => {
        const n = typeof v === "number" ? v : Number(v);
        if (!Number.isFinite(n) || n <= 0) return undefined;
        return Math.min(Math.floor(n), 86400);
    };
    const songStart = songUrl ? clampSec(body.songStart) : undefined;
    const songEnd = songUrl ? clampSec(body.songEnd) : undefined;

    // アプリ内検索で選んだ曲。プレビュー音源・アートワークは Apple のホストのみ許可。
    //
    // ……とコメントには書いてあったが、実装は https かどうかしか見ていなかった。
    // プロフィールは未認証でも読めるので、任意のURLを1つ入れるだけで
    // 訪問者の IP を集められた。写真の thumbUrl で塞いだのと同じ穴。
    const songPreviewUrl = safeSongPreviewUrl(body.songPreviewUrl);
    const songArtwork = safeSongArtworkUrl(body.songArtwork);
    const songTrackUrl = safeSongTrackUrl(body.songTrackUrl);
    const songTitle = truncate(body.songTitle?.trim() ?? "", 200) || undefined;
    const songArtist = truncate(body.songArtist?.trim() ?? "", 200) || undefined;

    // マイBGMプレイリスト: 各曲 previewUrl(https) と title 必須・最大5曲
    let songs: SongEntry[] | undefined;
    // 全曲弾かれたときに「送られてきた件数」を覚えておく（0 は該当なし）。
    // 保存済みより少なければ削除の意思とみなす（下の prev 読み込み後）。
    let songsAllRejected = 0;
    // 形そのものが壊れている曲があったか（null・題名なし・音源URLなし）。
    // 「許可ホストでない」とは別に数える——前者はクライアントの不具合、
    // 後者は旧ルール時代のデータで、取るべき対応が正反対だから。
    let songsMalformed = false;
    if (Array.isArray(body.songs)) {
        const cleaned: SongEntry[] = [];
        for (const raw of body.songs.slice(0, PROFILE_SONGS_MAX)) {
            if (!raw || typeof raw !== "object") { songsMalformed = true; continue; }
            const o = raw as Record<string, unknown>;
            const title = typeof o.title === "string" ? truncate(o.title.trim(), 200) : "";
            // 「旧ルール時代のデータ」と言えるのは、**ホストだけが許可外**のとき。題名が無い・URL でない・https でないのは
            // クライアントの不具合なので、下で「触らない」に倒す。混ぜると、有効な曲まで全部消える
            if (!title || !isWellFormedHttpsUrl(o.previewUrl)) { songsMalformed = true; continue; }
            const song = parseSong(o);
            if (!song) continue;
            const youtubeId = safeYoutubeId(o.youtubeId);
            const youtubeStart = youtubeId ? safeYoutubeStart(o.youtubeStart) : undefined;
            cleaned.push({
                ...song,
                ...(youtubeId ? { youtubeId } : {}),
                ...(youtubeStart ? { youtubeStart } : {}),
            });
        }
        // 全部弾かれたとき:
        // (a) 形が壊れている曲が混ざっていた → **何も触らない**（クライアントの不具合）
        // (b) 許可外のホストだけで、保存済みと同じ件数 → 画面がそのまま送り返しただけ。触らない
        // (c) 許可外のホストだけで、件数が減っている → 消したい意思。空にする（prev が要るので判断は下）
        if (cleaned.length > 0) songs = cleaned;
        else if (body.songs.length === 0) songs = [];
        else if (!songsMalformed) songsAllRejected = body.songs.length;
    }

    // マイページのパーソナライズ
    const themeColor = typeof body.themeColor === "string" && /^#[0-9a-fA-F]{6}$/.test(body.themeColor.trim())
        ? body.themeColor.trim().toLowerCase()
        : undefined;
    const statusText = truncate(body.statusText?.trim() ?? "", 60) || undefined;
    // 居住地。ひとことと同じ長さ・同じ扱い（空なら消す）
    const homeLocation = truncate(body.homeLocation?.trim() ?? "", 60) || undefined;
    let pinnedPhotoIds: string[] | undefined;
    if (Array.isArray(body.pinnedPhotoIds)) {
        const cleaned = body.pinnedPhotoIds
            .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
            .map((x) => x.trim().slice(0, 64));
        const uniq = Array.from(new Set(cleaned)).slice(0, 3);
        if (uniq.length > 0) pinnedPhotoIds = uniq;
    }

    /**
     * ピン留めは**1枚単位の増減**で受ける（`{ pinPhotoId, pin }`）。
     * 配列まるごとだと、開きっぱなしの別の端末が古い配列で上書きする（rev では防げない）。
     * 増減なら、**その瞬間に読んだ配列**の上で足し引きできる。
     * 配列の形も残す（古いタブはそちらを送る）。
     */
    const pinPhotoId = typeof body.pinPhotoId === "string" && body.pinPhotoId.trim()
        ? body.pinPhotoId.trim().slice(0, 64)
        : undefined;
    if (pinPhotoId && typeof body.pin !== "boolean") {
        return jsonError(400, "不正なリクエスト");
    }
    const pinOp = pinPhotoId ? { id: pinPhotoId, pin: body.pin === true } : undefined;

    /**
     * 名前の横に出すメダル（`displayBadge`）と Pro の印の形（`proMarkStyle`）。
     *
     * - `displayBadge`: `null` / `""` で外す。鍵は**本人が持っているものだけ**
     *   （持っているかは下の書き込みループで、**そのとき読んだ行**の `badges` で見る）。
     *   知らない鍵・持っていない鍵は 400——黙って落とすと「選んだのに出ない」になる
     * - `proMarkStyle`: `"iris"` / `"plate"` / `"none"`（印を外す）だけ。`null` / `""` で既定（iris）に戻す
     * - **`badges` そのものは受け取らない**（`verified` と同じ。受け取ると誰でも自分に付けられる）
     */
    const hasDisplayBadgeKey = "displayBadge" in body;
    const clearDisplayBadge = body.displayBadge === null || body.displayBadge === "";
    if (hasDisplayBadgeKey && !clearDisplayBadge && !isBadgeKey(body.displayBadge)) {
        return jsonError(400, "そのメダルは選べません");
    }
    const displayBadge: BadgeKey | undefined = hasDisplayBadgeKey && !clearDisplayBadge && isBadgeKey(body.displayBadge)
        ? body.displayBadge : undefined;
    const hasProMarkStyleKey = "proMarkStyle" in body;
    if (hasProMarkStyleKey && body.proMarkStyle !== null && body.proMarkStyle !== "" && !isProMarkStyle(body.proMarkStyle)) {
        return jsonError(400, "Pro の印の形が不正です");
    }
    const proMarkStyle = isProMarkStyle(body.proMarkStyle) ? body.proMarkStyle : undefined;
    /**
     * 光と天気の知らせ（`lightAlert`）。**真偽だけ受ける**（文字の "false" は 400——
     * 黙って「受け取る」に倒すと、止めたつもりの人に届き続ける）。
     * `true` は行から消す（既定に戻す）、`false` だけ置く
     */
    const hasLightAlertKey = "lightAlert" in body;
    if (hasLightAlertKey && typeof body.lightAlert !== "boolean") {
        return jsonError(400, "知らせの設定が不正です");
    }
    /**
     * 検索エンジンにプロフィールを表示しない（`searchHidden`・#526）。**真偽だけ受ける**
     * （文字の "true" を黙って読み替えない——載せたくない人が載ったままになる）。
     * `true` だけ行に置き、`false` は消す（既定の「表示する」に戻す）
     */
    const hasSearchHiddenKey = "searchHidden" in body;
    if (hasSearchHiddenKey && typeof body.searchHidden !== "boolean") {
        return jsonError(400, "検索エンジンの設定が不正です");
    }
    /**
     * 認証済みの印を外す（`verifiedMarkOff`）。**真偽だけ受ける**（`lightAlert` と同じく、文字の
     * "true" を黙って読み替えない）。`true` だけ行に置き、`false` は消す（付け直す）。
     * `verified` そのものは受け取らない——印を外せても、資格を自分に付けることはできない
     */
    const hasVerifiedMarkOffKey = "verifiedMarkOff" in body;
    if (hasVerifiedMarkOffKey && typeof body.verifiedMarkOff !== "boolean") {
        return jsonError(400, "認証済みの印の設定が不正です");
    }
    /**
     * 初期メンバーの印の本人の設定（`earlyMarkOn`）。**真偽と `null` だけ受ける**（`null` は既定に戻す
     * ＝項目を消す）。文字の "false" は 400（`verifiedMarkOff` と同じく、黙って読み替えない）。
     * 結果の `earlyMark` は受け取らない（送られても無視する）
     */
    const hasEarlyMarkKey = "earlyMarkOn" in body;
    if (hasEarlyMarkKey && body.earlyMarkOn !== null && typeof body.earlyMarkOn !== "boolean") {
        return jsonError(400, "初期メンバーの印の設定が不正です");
    }
    const PIN_MAX = 3;
    /** 保存済みの配列に増減を重ねる。上限超過は null（呼び出し側が 409） */
    const applyPinOp = (stored: unknown): string[] | null => {
        const cur = stringList(stored);
        if (!pinOp) return cur;
        if (!pinOp.pin) return cur.filter((id) => id !== pinOp.id);
        if (cur.includes(pinOp.id)) return cur;          // 二度押しは冪等
        if (cur.length >= PIN_MAX) return null;
        return [...cur, pinOp.id];
    };

    // 旅アルバムのカスタム名/カバー: キーは trip-<epoch> 形式のみ・最大100件
    const sanitizeTripMap = (input: unknown, maxLen: number): Record<string, string> | undefined => {
        if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
        const entries = Object.entries(input as Record<string, unknown>)
            .filter(([k, v]) => /^trip-\d+$/.test(k) && typeof v === "string" && (v as string).trim())
            .slice(0, 100)
            .map(([k, v]) => [k, (v as string).trim().slice(0, maxLen)] as const);
        return entries.length > 0 ? Object.fromEntries(entries) : undefined;
    };
    const tripTitles = sanitizeTripMap(body.tripTitles, 80);
    const tripCovers = sanitizeTripMap(body.tripCovers, 64);

    // 旅アルバムのBGM: キーは trip-<epoch>、曲は songs と同じ検証（title + https preview 必須）
    let tripSongs: Record<string, SongEntry> | undefined;
    if (body.tripSongs && typeof body.tripSongs === "object" && !Array.isArray(body.tripSongs)) {
        const out: Record<string, SongEntry> = {};
        for (const [k, raw] of Object.entries(body.tripSongs as Record<string, unknown>).slice(0, 100)) {
            const song = /^trip-\d+$/.test(k) ? parseSong(raw) : undefined;
            if (song) out[k] = omit(song, "startSec");
        }
        // songs と同じく、全部弾かれたときに「消す」と読まない。消したいときは空のオブジェクトが来る。
        // いまこの項目を送る画面は無いので、songs にある「件数が減ったら削除の意思」は付けていない
        if (Object.keys(out).length > 0) tripSongs = out;
        else if (Object.keys(body.tripSongs as Record<string, unknown>).length === 0) tripSongs = {};
    }

    // 送られてきた項目だけを反映する（部分更新）。画面も変えた項目だけを送る。
    // 「body にキーがある」＝その項目を指定した。値が空なら消す、キーが無ければ触らない。
    const changes: Record<string, unknown> = {};
    const apply = (key: string, addressed: boolean, value: unknown) => {
        if (addressed) changes[key] = value; // undefined は「消す」
    };
    apply("username", hasUsernameKey, username);
    apply("displayName", "displayName" in body, displayName);
    apply("bio", "bio" in body, bio);
    apply("instagram", "instagram" in body, instagram);
    apply("website", "website" in body, website);
    // 貼ったリンク（独立）
    apply("songUrl", "songUrl" in body, songUrl);
    // **songUrl を触らないリクエストでは、開始・終了位置も触らない。**
    // songUrl が無いと songStart は undefined に落ちるので、位置だけ送られた回に保存済みの値を消してしまう
    const songTouched = "songUrl" in body;
    apply("songStart", songTouched && "songStart" in body, songStart);
    apply("songEnd", songTouched && "songEnd" in body, songEnd && (!songStart || songEnd > songStart) ? songEnd : undefined);
    // 検索で選んだ曲（独立）
    apply("songPreviewUrl", "songPreviewUrl" in body, songPreviewUrl);
    apply("songArtwork", "songArtwork" in body, songArtwork);
    apply("songTitle", "songTitle" in body, songTitle);
    apply("songArtist", "songArtist" in body, songArtist);
    apply("songTrackUrl", "songTrackUrl" in body, songTrackUrl);
    // songs の最終判断は prev を読んだあと。「触る」のは songs が決まったときだけ——
    // 上の (a)(b) で true にすると「消す」と読まれ、有効な曲が全部消える
    let songsAddressed = songs !== undefined;
    apply("tripTitles", "tripTitles" in body, tripTitles);
    apply("tripCovers", "tripCovers" in body, tripCovers);
    // songs と同じく「決まったときだけ触る」。undefined のまま apply すると
    // mergeProfile が「消す」と読む。
    apply("tripSongs", tripSongs !== undefined, tripSongs);
    apply("themeColor", "themeColor" in body, themeColor);
    apply("statusText", "statusText" in body, statusText);
    apply("homeLocation", "homeLocation" in body, homeLocation);
    // 増減（pinOp）で来たときは、**下の書き込みループが必ず上書きする**。
    // ここで `!pinOp &&` のガードを足したくなるが、効かないので置かない
    // （置くと「守っているつもりの死にコード」になる。実際に一度書いて、
    //  レビューで両方消しても全テストが通ることを実測された）。
    // 同じリクエストで配列と増減が両方来たら増減が勝つのは、その帰結。
    apply("pinnedPhotoIds", "pinnedPhotoIds" in body, pinnedPhotoIds);
    apply("displayBadge", hasDisplayBadgeKey, displayBadge);
    apply("proMarkStyle", hasProMarkStyleKey, proMarkStyle);
    apply("lightAlert", hasLightAlertKey, body.lightAlert === false ? false : undefined);
    apply("searchHidden", hasSearchHiddenKey, body.searchHidden === true ? true : undefined);
    apply("verifiedMarkOff", hasVerifiedMarkOffKey, body.verifiedMarkOff === true ? true : undefined);
    apply("earlyMarkOn", hasEarlyMarkKey, typeof body.earlyMarkOn === "boolean" ? body.earlyMarkOn : undefined);

    // この呼び出しで新しく押さえたユーザー名（失敗したら戻す）
    let usernameReserved: string | null = null;
    try {
        const prev = await getProfile(userId);
        if (isDeletedProfile(prev)) {
            // 読みだけでなく書きも塞ぐ。mergeProfile は prev が無ければ
            // 新しい姿を組むので、ここを通すと保存で行が生き返る。
            return jsonError(410, "このアカウントは削除されています");
        }

        // ひどい言葉は保存しない（App Store 1.2・`contentFilter.ts`）。名前・@ユーザー名・自己紹介・ひとこと・拠点・旅の題。
        // **変えた項目だけを見る**——画面は保存のたびに全部の項目を送るので、保存済みの文で断ると、
        // 「検索エンジンに表示しない」のような関係の無い保存まで止まる。ユーザー名を押さえる（書く）前に見る
        {
            const prevRow = (prev ?? {}) as Record<string, unknown>;
            const changedText: unknown[] = ["username", "displayName", "bio", "statusText", "homeLocation"]
                .filter((k) => k in changes && changes[k] !== prevRow[k])
                .map((k) => changes[k]);
            // 旅の題は旅ごと（1つ足しただけの保存で、前からある題まで見直さない）
            const prevTrips = (prevRow.tripTitles ?? {}) as Record<string, unknown>;
            const nextTrips = changes.tripTitles;
            if (nextTrips && typeof nextTrips === "object") {
                for (const [trip, t] of Object.entries(nextTrips as Record<string, unknown>)) {
                    if (t !== prevTrips[trip]) changedText.push(t);
                }
            }
            const rejected = rejectBlockedText(...changedText);
            if (rejected) return rejected;
        }

        // 上の (c)。**件数だけを見る。** 「保存済みに有効な曲があれば触らない」と絞ると、
        // 有効な曲と古い曲が混ざっている人が消せなくなる
        if (songsAllRejected > 0) {
            const storedCount = Array.isArray(prev?.songs) ? prev.songs.length : 0;
            if (songsAllRejected < storedCount) {
                songs = [];
                songsAddressed = true;
            }
        }
        apply("songs", songsAddressed, songs);

        // ユーザー名の一意性を先に確保する（他人が使っていれば 409 で中断）。
        // 押さえた名前は控えておく。本体の保存が落ちたら戻す（下の catch）。
        if (hasUsernameKey && username && username !== prev?.username) {
            const ok = await reserveUsername(username, userId);
            if (!ok) {
                return jsonError(409, "そのユーザー名は既に使われています");
            }
            usernameReserved = username;
        }

        // **同時の保存で先の変更が消えないようにする**（rev 方式）。書き手は2つある（プロフィール編集・ピン留めと旅アルバム）。
        // 競合したら読み直して、この呼び出しの changes を最新の上に重ねる。
        //
        // ここでの値は**ピンを含まない**ので、そのまま返してはいけない（下のループが必ず1回は再代入する）。
        //
        // 留める側は**入口で1回だけ**確かめる（もう無い写真を留めさせない）。
        // 外す側は確かめない（消えた写真を外せなくなる）
        if (pinOp?.pin && !await isLivePhotoOf(pinOp.id, userId)) {
            if (usernameReserved) { await releaseUsername(usernameReserved, userId); }
            return jsonError(404, "その写真は見つかりません。すでに削除された可能性があります");
        }
        let profile = mergeProfile(prev, userId, changes);
        let base = prev;
        let saved = false;
        let pinLimitHit = false;
        // 上限で断るときに返す「今の一覧」。これを返さないと、手元が
        // サーバーとずれているタブは断られ続けるだけで直せない。
        let pinLimitCurrent: string[] = [];
        // 選んだメダルを持っていなかった（そのとき読んだ行で見る）
        let badgeNotOwned = false;
        // 読み直したら墓石だった（保存の途中で退会した）
        let deletedMidway = false;
        for (let attempt = 0; attempt <= PROFILE_WRITE_RETRIES; attempt++) {
            if (displayBadge && !ownsBadge((base as { badges?: unknown } | null)?.badges, displayBadge)) {
                badgeNotOwned = true;
                break;
            }
            // ピン留めの増減は、**いま読んだ配列**の上で決める。
            // 再試行のたびに base が新しくなるので、ここで組み直す。
            if (pinOp) {
                const storedPins = (base as { pinnedPhotoIds?: unknown } | null)?.pinnedPhotoIds;
                let nextPins = applyPinOp(storedPins);
                if (nextPins === null) {
                    // 上限に当たった。**断る前に、死んだピンを掃除する。**
                    // 既に枠を食い潰されている人はここでしか直せない
                    // （この確認を入れる前に消した写真のぶんが残っている）。
                    // 読むのは最大3件で、しかもこの稀な経路だけ。
                    const cur = stringList(storedPins);
                    const alive = await livePinnedIds(cur, userId);
                    nextPins = alive.length < cur.length ? applyPinOp(alive) : null;
                    if (nextPins === null) {
                        pinLimitHit = true;
                        pinLimitCurrent = alive;
                        break;
                    }
                }
                changes.pinnedPhotoIds = nextPins.length > 0 ? nextPins : undefined;
            }
            const rev = revOf(base);
            profile = {
                ...mergeProfile(base, userId, changes),
                // **行が無い人の行を作るときは、作った時刻を書く**（`createProfileIfMissing` と同じ）。
                // 書かないと「createdAt の無い行＝2026-08-19 より前の古い利用者」と読まれ、
                // 登録のトリガーが落ちた新しい人が先にこの口を打つと、はじめての硬貨（`trunk.ts` の
                // `welcomeVerdictOf`）の対象に入ってしまう。既にある行の createdAt は変えない（無ければ無いまま）
                ...(base ? {} : { createdAt: new Date().toISOString() }),
                rev: rev + 1,
            } as typeof profile;
            if (await putProfile(marshall(profile), rev)) {
                saved = true;
                break;
            }
            base = await getProfile(userId, true);   // 競合。読み直して重ね直す
            // 途中で退会していたら止める（重ね直すと墓石の上に生きた行を組む。条件でも弾くが、回数を使い切らせない）
            if (isDeletedProfile(base)) { deletedMidway = true; break; }
        }
        if (deletedMidway) {
            if (hasUsernameKey && username && username !== prev?.username) {
                await releaseUsername(username, userId);
            }
            return jsonError(410, "このアカウントは削除されています");
        }
        if (badgeNotOwned) {
            if (usernameReserved) { await releaseUsername(usernameReserved, userId); }
            return jsonError(400, "まだ手に入れていないメダルは選べません");
        }
        if (pinLimitHit) {
            // 黙って落とさない。落とすと「ピン留めしました」と出て元どおりになる。
            // 予約だけ残さないのは下の !saved と同じ理由。
            if (usernameReserved) { await releaseUsername(usernameReserved, userId); }
            // 現在の一覧を添える。手元が古いまま断られ続けるのを断ち切る。
            return json(409, { error: "ピン留めは3枚までです", pinnedPhotoIds: pinLimitCurrent });
        }
        if (!saved) {
            // **諦めたことを黙って飲み込まない。** ここで 200 を返すと
            // 「保存しましたと出るのに元どおり」になる。
            // ユーザー名を新しく予約していたら、それも戻す（下と同じ理由）。
            if (hasUsernameKey && username && username !== prev?.username) {
                await releaseUsername(username, userId);
            }
            return jsonError(409, "他の変更と重なりました。もう一度お試しください");
        }

        // 保存できたら古いユーザー名の予約を解放する（付け替え・クリア時）
        if (hasUsernameKey && prev?.username && prev.username !== username) {
            await releaseUsername(prev.username, userId);
        }

        // **他人に見える静的な面が変わったら、サイトを作り直してもらう**（静的な `/users/<id>` はビルド時に作る）。
        // 何度でも起こせる操作なので `coalesce`（10分に1回へ束ねる）。失敗しても保存は成功のまま返す。
        // `searchHidden` を**オンにした**回だけは束ねない——見送られた分は後から実行されず、
        // 隠したつもりの頁が検索に残り続ける
        if (staticChangeHook && publicStaticFieldsChanged(prev, profile)) {
            await staticChangeHook(userId, { becameSearchHidden: becameSearchHidden(prev, profile) });
        }

        // **写真の行に焼かれた表示名は、ここでは直さない**（この口は6秒で切れ、途中までの書き換えになる）。
        // 直すのはビルド時（`scripts/sync-photos-from-ddb.js`）。
        // 実行時の `GET /photos` の写しには、次のビルドまで古い名前が残る
        return json(200, withBadgeFields(profile), NO_STORE);
    } catch (e) {
        // **予約だけ残さない。** ユーザー名の予約は本体の保存より先に押さえるので、保存が落ちたら戻す。
        // 残ると、その名前は誰も取れなくなる
        if (usernameReserved) {
            await releaseUsername(usernameReserved, userId);
        }
        console.error("updateMyProfile error:", e);
        return jsonError(500, "更新に失敗しました");
    }
};

// 公開プロフィールとして返してよい項目だけを抜き出す（内部用の項目を公開しない）。
/**
 * 曲の URL は**返すときにも**確かめる。許可リストより前に保存された外部の URL が残っていて、
 * 訪問者のブラウザが先読みすると IP を集められる。
 */
function withCheckedSongUrls(p: Partial<UserProfile>): Partial<UserProfile> {
    const cleanSong = (s: SongEntry): SongEntry | null => {
        const previewUrl = safeSongPreviewUrl(s?.previewUrl);
        if (!previewUrl || !s?.title) return null;
        return {
            ...s,
            previewUrl,
            ...(safeSongArtworkUrl(s.artwork) ? { artwork: safeSongArtworkUrl(s.artwork) } : { artwork: undefined }),
            ...(safeSongTrackUrl(s.trackUrl) ? { trackUrl: safeSongTrackUrl(s.trackUrl) } : { trackUrl: undefined }),
            startSec: safeSongStartSec(s.startSec),
            youtubeId: safeYoutubeId(s.youtubeId),
            youtubeStart: safeYoutubeId(s.youtubeId) ? safeYoutubeStart(s.youtubeStart) : undefined,
        } as SongEntry;
    };
    const trips = p.tripSongs
        ? Object.fromEntries(
            Object.entries(p.tripSongs)
                .map(([k, v]) => [k, cleanSong(v as SongEntry)])
                .filter(([, v]) => v !== null) as [string, SongEntry][])
        : undefined;
    return {
        ...p,
        songPreviewUrl: safeSongPreviewUrl(p.songPreviewUrl),
        songArtwork: safeSongArtworkUrl(p.songArtwork),
        songTrackUrl: safeSongTrackUrl(p.songTrackUrl),
        ...(Array.isArray(p.songs)
            ? { songs: p.songs.map(cleanSong).filter((x): x is SongEntry => x !== null) }
            : {}),
        ...(trips ? { tripSongs: trips } : {}),
    };
}

/**
 * 自分のプロフィールの応答に、メダルと Pro の項目を整えて載せる（公開プロフィールと同じ `badgeFields`）。
 * **行の `supporter` は生のまま出さない**（取引の番号・期間が入っている）。
 * 公開と違うのは、Sandbox（TestFlight）の記録も `sandbox: true`・`months: 0` で載せること。
 */
function withBadgeFields<T extends object>(p: T): T & ReturnType<typeof badgeFields> {
    // 行の生の項目は落としてから、整えた値を載せる（`badges` が無い人に生の値を残さない）
    const rest = { ...p } as Record<string, unknown>;
    delete rest.badges;
    delete rest.displayBadge;
    delete rest.proMarkStyle;
    // Apple でサインインの結び付け（`appleSignin.ts`）。中の印なので本人の答えにも出さない（札 journey.photo-ios#601）
    delete rest.appleSub;
    // Google でログイン（#715）・「サインインの方法」（外した印・外のアカウントで作った印）も中の印（2026-11-23）
    delete rest.googleSub;
    delete rest.appleUnlinkedAt;
    delete rest.googleUnlinkedAt;
    delete rest.federatedSignup;
    delete rest.appleUnlinkedSub;
    delete rest.googleUnlinkedSub;
    // 生の `supporter` は本人向けの形（`owner: true`）に置き換える。下の公開の形の `badgeFields` は、
    // 載せるときは同じ値・Sandbox のときは項目ごと出さないので、ここの値がそのまま残る。
    // 2026-10-10 判断: 下の return の行を変えないのは、別の枝（`claude/removable-name-marks`）が
    // そのすぐ上に行を足していて、同じ所を触ると合わせるときにぶつかるから
    rest.supporter = badgeFields(p as { supporter?: unknown }, Date.now(), { owner: true }).supporter;

    // 光と天気の知らせ: 行に無ければ「受け取る」。本人の応答には常に真偽で載せる
    rest.lightAlert = (p as { lightAlert?: unknown }).lightAlert !== false;
    // 検索エンジンにプロフィールを表示しないか（#526）: 行に無ければ「表示する」。常に真偽で載せる
    rest.searchHidden = (p as { searchHidden?: unknown }).searchHidden === true;
    // 認証済みの印を外しているか: 本人の応答には常に真偽で載せる（名前の横の画面の初期値）。
    // 本人の応答の `verified` は資格のまま（外していても true）——画面は両方を見て決める
    rest.verifiedMarkOff = (p as { verifiedMarkOff?: unknown }).verifiedMarkOff === true;
    // 初期メンバーの印: 本人の設定（`earlyMarkOn`）は `true` / `false` / `null`（既定）で常に載せ、
    // 出すかどうか（`earlyMark`）も常に真偽で載せる（名前の横はこちらを出す）
    const early = (p as { earlyMarkOn?: unknown }).earlyMarkOn;
    rest.earlyMarkOn = typeof early === "boolean" ? early : null;
    rest.earlyMark = showsEarlyMark(p as Parameters<typeof showsEarlyMark>[0]);
    return { ...(rest as unknown as T), ...badgeFields(p as { badges?: unknown }) };
}

/**
 * 公開プロフィール。**名前の横の印は、本人が外していれば出さない形で返す**:
 * - `verifiedMarkOff` → `verified` を出さない
 * - `proMarkStyle: "none"` → `pro: false`・`proMarkStyle: "iris"`
 * 外した値をそのまま渡さない（古いアプリ・Web はその値を知らず、印を出してしまう）。
 *
 * `pro` は**名前の横の印を出すか**の意味に限る。券面を見せてよいかは **`passFace`**（`isPro` と同じで、
 * 印を外しても変わらない）を使う。他人の機能の判定に使ってよいのはこの項目だけ。
 * この項目で「いま Pro か」は他人に分かる（owner の判断）。番号・期限・商品は増やさない。
 *
 * `owner: true` は**本人に返すとき**（`purchases.ts`）。資格をそのまま返す（外していても Pro は Pro）
 */
export function toPublicProfile(p: UserProfile, opts: { owner?: boolean } = {}): Partial<UserProfile> {
    const {
        userId, username, displayName, bio, instagram, website, themeColor,
        songUrl, songStart, songEnd, songTitle, songArtist, songArtwork,
        songPreviewUrl, songTrackUrl, songs, pinnedPhotoIds, updatedAt,
        tripTitles, tripCovers, tripSongs, statusText, homeLocation, verified,
    } = p;
    return withCheckedSongUrls({
        userId, username, displayName, bio, instagram, website, themeColor,
        songUrl, songStart, songEnd, songTitle, songArtist, songArtwork,
        songPreviewUrl, songTrackUrl, songs, pinnedPhotoIds, updatedAt,
        // **印は公開してよい**（バッジとして出すためのもの）。
        // 立てられるのは運営だけ（型の注記）
        tripTitles, tripCovers, tripSongs, statusText, homeLocation, verified,
        // メダルと Pro（`badgeKeys.ts` の形）。`supporter` は公開してよい3項目だけ
        ...badgeFields(p),
        // 特別な乗車券の券面を見せてよいか（上の注記）。印を外しても変わらない
        passFace: isPro(p),
        // 本人が外した印（上の注記）。`passFace` には触らない
        ...(opts.owner ? {} : withoutRemovedMarks(p)),
        // 初期メンバーの印は**出すときだけ** `true`（項目ごと載せない＝出さない）。本人の設定
        // （`earlyMarkOn`）は載せない——既定の人と外した人を他人に見分けさせない
        ...(showsEarlyMark(p) ? { earlyMark: true } : {}),
    });
}

/** 本人が外した印を、公開の形から落とす分（`toPublicProfile` の注記） */
function withoutRemovedMarks(p: UserProfile): Partial<UserProfile> {
    const out: Partial<UserProfile> = {};
    if (p.verifiedMarkOff === true) out.verified = undefined;
    if (p.proMarkStyle === "none") {
        out.pro = false;
        out.proMarkStyle = "iris";
    }
    return out;
}

export const getPublicProfile: APIGatewayProxyHandlerV2 = async (event) => {
    const userId = event.pathParameters?.userId;
    if (!userId) {
        return jsonError(400, "userIdが必要です");
    }
    // ユーザー名の予約の行（username#<handle>）は引かせない（中身を公開 API から読ませない）。
    // sub は秘密ではない（`GET /users/search` や公開の頁の道から分かる）ので、
    // 「ハンドルから sub は辿れない」を前提にしないこと
    if (userId.includes("#")) {
        return jsonError(404, "見つかりません");
    }
    try {
        const profile = await getProfile(userId);
        // 墓石は「未設定の人」と同じ見え方にする。toPublicProfile に
        // 通しても今は何も漏れないが、項目が増えたときに漏れうるので
        // ここで止める。
        if (!profile || isDeletedProfile(profile)) {
            return json(200, { userId });
        }
        const pub = toPublicProfile(profile);
        // 今は見えない写真の ID を返さない（上の publicPinnedIds を見よ）
        const pins = Array.isArray(pub.pinnedPhotoIds)
            ? pub.pinnedPhotoIds.filter((x): x is string => typeof x === "string")
            : [];
        if (pins.length > 0) {
            const visible = await publicPinnedIds(pins, userId);
            pub.pinnedPhotoIds = visible.length > 0 ? visible : undefined;
        }
        return json(200, pub);
    } catch (e) {
        console.error("getPublicProfile error:", e);
        return jsonError(500, "取得に失敗しました");
    }
};
