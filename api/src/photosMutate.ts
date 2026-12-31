import type { APIGatewayProxyHandlerV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { S3Client, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getPhotoById, updatePhotoFields, deletePhotoById, unmarkKeptStory } from "./ddb-photos";
import { removePhotoFromAlbum } from "./albumCleanup";
import { isAdmin, getCallerUserId } from "./auth";
import { requestSiteRebuild } from "./rebuild";
import { invalidateUploads } from "./cdnInvalidate";
import { requireEnv } from "./env";
import { dropTrunkPlaceOkQuietly } from "./trunkLabelPlaceDrop";
// **言葉の判定は api-user のものを読む**（2026-12-04 判断・札 journey.photo-ios#827）。写すと語の一覧と
// 当て方が2つに割れ、緩い方の口が実際の仕様になる（この口は持ち主も叩ける）。esbuild が束ねるので配る物に入る。
// あちらを直したら両方を配る（`scripts/lib/deployTargets.mjs` の `SHARED`）
import { changedExifText, rejectBlockedText } from "../../api-user/src/contentFilter";
import {
    sanitizeExif, sanitizeText, sanitizeDate, dateWasRejected, sanitizeTags,
    sanitizeTitle, sanitizeDescription, sameStoredValue,
} from "./sanitize";
import { json, jsonError, readJsonBody } from "../../api-user/src/http";
import { dropTripFields, feedKeyOf, hideTripFields, isDaily } from "../../api-user/src/dailyKind";
import { hiddenByAdminError, opensPhoto } from "../../api-user/src/hiddenByAdmin";

const s3 = new S3Client({ region: process.env.AWS_REGION ?? "ap-northeast-1" });
// **未設定なら起動時に止める。** `?? ""` / `!` にしていた頃は、環境変数が
// 空でも S3 の削除を**黙って飛ばして** DynamoDB の行だけ消し、成功を返していた。
// GPS 入りの原本（srcOriginal）を含む実体が公開URLに残り、項目が消えている
// ので**どの削除経路からも二度と辿れない**。
// 取り返しのつかない削除なので「分からないなら止める」に倒す
// （profile.ts と同じ扱い。CLAUDE.md の方針）。
const UPLOAD_BUCKET = requireEnv("UPLOAD_BUCKET");

/**
 * body から書き換えてよい項目だけを取り出し、**値も整える**（undefined は「触らない」）。
 *
 * 通すのは「編集画面で触れるもの」だけ。素性（id / userId / src 系）・
 * 集計値（likes / commentCount）・種別（story / expiresAt）は受け付けない。
 * 以前はリクエストの中身をそのまま SET していたので、自分の写真に
 * {"userId": "他人のsub"} を送るだけで、その写真を他人のギャラリーへ
 * 移せた（userId は GSI のハッシュキー）。
 *
 * キー名だけ見て値を素通ししていた頃は、この経路だけがサニタイズを通らず、
 * ユーザーAPI側（api-user/src/photoUpdate.ts）と保存されるものが違っていた。
 * どちらのホストもクライアントのバンドルに入っているので、利用者はどちらでも
 * 叩ける——つまり「緩い方」が実際の仕様になっていた。具体的には:
 *   - exif に gpsLatitude / gpsLongitude を入れると、そのまま保存され
 *     公開の GET /photos で配られ、静的HTMLにも焼き込まれた
 *     （sanitizeExif は既知のキーだけを通し、GPS を明示的に落とす）
 *   - tags を数千件、title を深くネストしたオブジェクト、なども通った
 */
export function pickEditableFields(
    body: Record<string, unknown>,
    { admin = false }: { admin?: boolean } = {},
): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    const put = (key: string, value: unknown) => {
        // キーが body にあるときだけ触る。値が空になった場合も
        // 「その項目を空にする」意図なので、undefined のまま入れる
        if (key in body && body[key] !== undefined) out[key] = value;
    };
    put("title", sanitizeTitle(body.title));
    put("description", sanitizeDescription(body.description));
    put("location", sanitizeText(body.location, 200));
    put("category", sanitizeText(body.category, 100));
    put("date", sanitizeDate(body.date));
    // 空配列は「そのタグを外す」指定。undefined にしておくと
    // updatePhotoFields が REMOVE を組み立てる（ユーザーAPI側と同じ姿になる）。
    // SET tags = [] にしていた頃は、同じ写真でも叩いたAPIによって
    // 「属性が空配列」と「属性が無い」に分かれ、再ビルドの判定が食い違った。
    const tags = sanitizeTags(body.tags);
    put("tags", Array.isArray(tags) && tags.length === 0 ? undefined : tags);
    put("exif", sanitizeExif(body.exif));
    // 公開状態は真偽値だけ。文字列の "false" などを通さない
    if (typeof body.published === "boolean") out.published = body.published;
    // **おすすめ（運営が選ぶ）は管理者だけ。** 真偽値だけ。`false` は属性ごと落とす
    // ——「印が無い」と「印が false」の2通りを作らない（タグで一度踏んだ型）。
    // 持ち主の回は黙って捨てる（2026-12-04 判断・札 journey.photo-ios#827）。この口は持ち主も通るので、
    // 管理者に限っていなかった頃は、自分の写真に `{"featured": true}` を送るだけでホームの
    // 「おすすめ」の先頭に載せられた。断らずに捨てるのは、ほかの受け付けない項目（userId など）と同じ扱い
    if (admin && typeof body.featured === "boolean") out.featured = body.featured ? true : undefined;
    return out;
}

/** 持ち主だけが書き換えられる項目（管理者でも、ほかの人の写真では触れない） */
export const OWNER_ONLY_KEYS = ["title", "description", "location", "category", "date", "tags", "exif"] as const;

/** 読んでから書くまでに、ほかの保存がこの写真を変えた（読み直してやり直す合図） */
const CONFLICT = Symbol("conflict");
/** やり直す回数の上限（1回目を含む。`api-user/src/photoUpdate.ts` と同じ） */
const UPDATE_ATTEMPTS = 3;
type Event = Parameters<APIGatewayProxyHandlerV2WithJWTAuthorizer>[0];

/** `once` が `CONFLICT` を返す間、読み直しからやり直す */
const retryOnConflict = (
    once: (event: Event) => Promise<APIGatewayProxyStructuredResultV2 | typeof CONFLICT>,
): APIGatewayProxyHandlerV2WithJWTAuthorizer => async (event) => {
    for (let attempt = 0; attempt < UPDATE_ATTEMPTS; attempt++) {
        const res = await once(event);
        if (res !== CONFLICT) return res;
    }
    return jsonError(409, "ほかの保存と重なりました。もう一度お試しください");
};

/**
 * PUT /photos/{id}（管理の側）。**読んだときのままの行にだけ書く**（2026-12-30）。一覧の印は読んだ行の公開範囲から
 * 決めるので、読んだあとに持ち主が「フォロワーのみ」へ変えると、絞った写真に「全体に公開」の印を付けていた。
 * 重なったら読み直してやり直す（対の `api-user/src/photoUpdate.ts` と同じ）
 */
export const updatePhoto = retryOnConflict(async (event) => {
    const id = event.pathParameters?.id;
    if (!id) {
        return jsonError(400, "IDが必要です");
    }
    // このテーブルには写真以外（通知 notifs#... / コメント comments#... /
    // フォロー関係 following#... など）も同じキー空間に入っている。
    // 読み側（api/src/photos.ts の getPhoto）は同じ理由で弾いているのに、
    // 書き側だけ素通りだった。所有権の判定は `!isAdmin && ownerId !== callerId`
    // なので、**管理者だけ**が `PUT /photos/notifs%23<sub>` で他人の通知文書に
    // title を生やしたり、`DELETE` で丸ごと消したりできた（元に戻せない）。
    if (id.includes("#")) {
        return jsonError(404, "写真が見つかりません");
    }

    const parsed = readJsonBody<Record<string, unknown>>(event);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;

    // 読めない撮影日は断る（ユーザーAPI側と同じ。理由はあちらのコメント）。
    // **写真を読みに行く前**——api-user と位置を揃える（片方だけ後ろだと、
    // 同じリクエストが 400 と 404/403 に割れる）
    if (dateWasRejected(body.date)) {
        return jsonError(400, "撮影日が正しくありません（日付として読み取れないか、1990年より前・未来の日付です）");
    }

    try {
        const photo = await getPhotoById(id, true);
        if (!photo) {
            return jsonError(404, "写真が見つかりません");
        }

        const callerId = getCallerUserId(event);
        const ownerId = (photo.userId ?? photo.uploadedBy) as string | undefined;
        // !ownerId まで見る（対の api-user/src/photoUpdate.ts:109 と同じ）。
        // 無いと「持ち主が空の行 × sub の無いトークン」で "" === "" が
        // 成立して所有チェックを通過する（callerId の "" 化で薄くなった一枚）
        if (!isAdmin(event) && (!ownerId || ownerId !== callerId)) {
            return jsonError(403, "編集権限がありません");
        }
        // ストーリーはこのAPIの対象外。published:true を書き込むと
        // 永久の写真ページになり、24時間後の期限切れ掃除が実体だけ消して
        // 壊れたページとサイトマップの項目が残る。しかもストーリーは動画も
        // 許しているので、写真ギャラリーに動画を差し込む経路にもなる。
        // ユーザーAPI側（api-user/src/photoUpdate.ts）と同じ扱いにする。
        if (photo.story === true) {
            return jsonError(404, "写真が見つかりません");
        }

        // ひどい言葉は保存しない（App Store 1.2・`contentFilter.ts`）。対の `api-user/src/photoUpdate.ts` と同じ線:
        //   - **変えた項目だけを見る**——保存済みの文で断ると、その写真を非公開にする保存まで止まる
        //   - 見るのは保存する形（整えたあと）。題・説明・撮影地・カテゴリ・タグ、exif のカメラとレンズ
        //   - **管理者も見る**（api-user は管理者を言葉の判定から外していない。外すのは枚数の上限だけ）
        // **管理者がほかの人の写真に触れるのは、公開とおすすめだけ**（2026-12-21 ひゃんさん承認「まかせる」。
        // Web の管理画面を消したときに狭めた）。ほかの人の写真はその人のもの（CLAUDE.md「他人の写真は、その人のもの」）。
        // 題・説明・撮影地などは持ち主だけが直す。アプリの管理画面が送るのは published と featured だけ
        const othersPhoto = !ownerId || ownerId !== callerId;
        if (othersPhoto && OWNER_ONLY_KEYS.some((k) => k in body && body[k] !== undefined)) {
            return jsonError(403, "ほかの人の写真は、公開とおすすめだけ変えられます");
        }
        const daily = isDaily(photo);
        // 日常の写真では、場所も題も受け取らない（`api-user/src/photoUpdate.ts` と同じ）
        if (daily) dropTripFields(body);
        const fields = pickEditableFields(body, { admin: isAdmin(event) });
        // **運営が非公開にした写真は、投稿した人が公開に戻せない**（`api-user/src/hiddenByAdmin.ts`。この口は持ち主も叩ける）
        const ownerOpens = opensPhoto(fields, photo) && !isAdmin(event);
        if (ownerOpens && photo.hiddenByAdmin) return hiddenByAdminError();
        const changedText = ["title", "description", "location", "category", "tags"]
            .filter((k) => k in fields && !sameStoredValue(fields[k], (photo as Record<string, unknown>)[k]))
            .map((k) => fields[k]);
        const rejectedText = rejectBlockedText(...changedText, ...changedExifText(fields.exif, photo.exif));
        if (rejectedText) return rejectedText;
        const now = new Date().toISOString();
        const updates: Record<string, unknown> = { ...fields, updatedAt: now };
        // **おすすめを付けた日**（2026-12-16 ひゃんさん承認・トップの「今週の5枚」と大きな写真）。
        // `updatedAt` は持ち主の編集でも動くので、「今週選んだ」は見分けられない。
        // 書くのは**付けた回だけ**——保存済みと比べる（古いタブは毎回 `featured: true` を同梱してくるので、
        // 「送られてきたら書く」だと、題を直すだけで選んだ日が今日に動く）。外したら日も落とす
        const featuredBefore = (photo as Record<string, unknown>).featured === true;
        const featuredChanged = "featured" in fields && (fields.featured === true) !== featuredBefore;
        if (featuredChanged) updates.featuredAt = fields.featured === true ? now : undefined;
        // 公開一覧用 GSI の印（対の api-user/src/photoUpdate.ts と同じ）。
        // `updatePhotoFields` は undefined を REMOVE に倒すので、
        // 非公開にしたら索引から落ちる。
        if ("published" in fields) {
            // 管理画面は `audience` を送らない。`pickEditableFields` も受け取らないので、
            // 範囲は保存済みの行を見る。保存のたびに `published: true` を同梱するので、
            // 無条件に全体公開の印へ戻すと、フォロワーのみの写真が限定一覧から消える
            // （`photoUpdate.ts` は保存済みの範囲を見て決めている）
            const audience = photo.audience;
            const restricted = audience === "followers" || audience === "closeFriends";
            updates.publicFeed = fields.published === false
                ? undefined
                : feedKeyOf(restricted, daily);
            // 運営の印: ほかの人の写真を非公開にしたら付ける（もう非公開の写真でも、もう一度送れば付く＝
            // 前に隠した写真に後から付ける口）。公開に戻したら消す。ここで他人の写真に触れるのは管理者だけ
            if (othersPhoto && fields.published === false) updates.hiddenByAdmin = true;
            else if (fields.published === true && photo.hiddenByAdmin) updates.hiddenByAdmin = undefined;
        }
        // 地名から補った座標（geoApprox）は地名に付随する。地名を直したら
        // 座標ごと捨てる（ユーザーAPI側 api-user/src/photoUpdate.ts と同じ扱い。
        // 管理画面は座標を送らないので、残すと嘘のピンを直す手段が無い）
        if (photo.geoApprox === true && "location" in fields && !sameStoredValue(fields.location, photo.location)) {
            updates.coords = undefined;
            updates.geoApprox = undefined;
        }
        let updated: Awaited<ReturnType<typeof updatePhotoFields>>;
        try {
            updated = await updatePhotoFields(id, updates, { updatedAt: photo.updatedAt, notHiddenByAdmin: ownerOpens });
        } catch (e) {
            if ((e as { name?: string }).name !== "ConditionalCheckFailedException") throw e;
            // 自分の書き込みが届いていた回（SDK が応答を取り逃して送り直した）は、書けたものとして先へ進む。
            // それ以外は、消えたのか重なったのかを、読み直した次の回で決める（消えていれば 404）
            updated = await getPhotoById(id, true);
            if (updated?.updatedAt !== now) return CONFLICT;
        }
        // **旅のトランクのラベルの地名を人に見せてよい印を外す**（2026-10-18・`trunkLabelPlaceDrop.ts`）: 非公開にした・撮影地を
        // 変えた（消した）とき。付け直しは本人の編集に任せる（ここは外すだけ＝見せない側に倒す）。投げない
        const hidingNow = fields.published === false && photo.published !== false;
        const locationChanged = "location" in fields && !sameStoredValue(fields.location, photo.location);
        if (hidingNow || locationChanged) {
            await dropTrunkPlaceOkQuietly(photo as Record<string, unknown>, `updatePhoto(${id})`);
        }

        // 静的ページに焼かれる内容が変わったら作り直しを頼む。
        // 「公開状態が変わったときだけ」では狭い——本文や撮影地を消しても
        // 静的HTMLに残ってしまう。連打は coalesce で畳む
        // （ユーザーAPI側 api-user/src/photoUpdate.ts と同じ扱い）。
        //
        // 「キーが fields にあるか」で見ていた時期があるが、それは
        // 「毎回」と同じだった——当時の /admin/edit は保存のたびに全項目
        // （exif を含む）を送っていたので、何も変えずに保存を押すだけで
        // ビルドが走った（1本8分・月2,000分）。値そのものを突き合わせる。
        //
        // **画面は今、変えた項目だけ送る**（9df0ec2）。それでも値で見るのは
        // やめない——`published` は毎回同梱されるし、古いタブが読み込んだ
        // ままの JS は今も全項目を送ってくる。
        const visibilityChanged = "published" in fields && fields.published !== (photo.published !== false);
        // 比べるのは**書いたあとの姿**。pickEditableFields が空を undefined に
        // 揃えてあり、updatePhotoFields はそれを REMOVE にする。
        // **一覧は1つ。** 「変わったか」と「消えたか」で書き写すと静かにずれる
        const META_FIELDS = ["title", "description", "location", "category", "date", "tags", "exif"];
        const stored = photo as Record<string, unknown>;
        const metaChanged = META_FIELDS
            .some((k) => k in fields && !sameStoredValue(fields[k], stored[k]));
        // **項目まるごとの削除だけを拾う**（`api-user` の `applyMeta` と同じ線）。
        // 説明の一文だけ消す・タグを1つ外すは値が非空のままなので数えない。
        //
        // **空配列は見ない。** `pickEditableFields` が `tags: []` を
        // undefined に潰すので、ここへ空配列が来る筋が無い（`api-user` の
        // `applyMeta` は生の sanitize 結果を見るので、あちらでは要る）。
        // 一度書いたが死にコードだった
        const isRemoval = (v: unknown) => v === undefined || v === null;
        const metaRemoved = META_FIELDS
            .some((k) => k in fields && isRemoval(fields[k]) && !sameStoredValue(fields[k], stored[k]));
        // **届かなかったら行に印を残す**（api-user 側と同じ）。畳まれた・
        // 予算切れ・dispatch 失敗のどれでも false が返る。印が無いと、
        // 非公開 →（依頼が届かない）→ 削除 で `/photo/<id>` の静的HTML が
        // 誰にも消されないまま残る（削除側は「非公開だった写真には静的
        // ページが無い」と決め打ちして掃除を省く経路がある）。
        // **presign が3か所あったのと同じで、ここだけ抜けていた。**
        // おすすめの出し入れもトップの静的HTMLに焼かれる（今週の5枚と大きな写真）。非公開の写真は載らないので数えない
        const featuredShows = featuredChanged && (fields.published ?? photo.published) !== false;
        // 日常には静的な頁が無い（掃除が届いていない印が残っている間だけは頼む・`api-user/src/photoUpdate.ts` と同じ）
        const pageless = daily && stored.staticStale !== true;
        const hiding = !pageless && visibilityChanged && fields.published === false;
        const dispatched = !pageless && (visibilityChanged || metaChanged || featuredShows)
            ? await requestSiteRebuild(`photo updated: ${id}`, { coalesce: true, cleanup: hiding || metaRemoved })
            : false;
        if (hiding && !dispatched) {
            try {
                // `updatePhotoFields` を通す（`attribute_exists(id)` 付き。
                // Get → Update の間に写真が消えたときに幽霊行を作らない）
                await updatePhotoFields(id, { staticStale: true });
            } catch (e) {
                console.error(`updatePhoto: staticStale の記録に失敗 (${id}):`, e);
            }
        }

        // **管理画面にも「個別ページは残る」を伝える。**
        // 印は行に書いていたのに応答に載せていなかったので、
        // 管理者だけが「消えた／隠れた」と思い込む状態だった
        // （利用者側の3画面は `toastWithStaticPage` で毎回言っている）。
        // 本番はトークン未設定なので、実際には毎回残る。
        //
        // **`staticOutdated` も返す。** 一度 `staticStale` だけ載せて
        // 「利用者側と同じことを言うようにした」と書いたが、
        // 「公開のまま、消した項目がページに残る」側が抜けていた
        // ——本文や撮影地を消した回は今までどおり黙っていた。
        // 判定と順番は `api-user/src/photoUpdate.ts` に揃える
        // （両方立つときは強い方＝隠せていない方を出す）。
        const staticPageExists = (stored.published !== false && !daily) || stored.staticStale === true;
        const staticOutdated = metaRemoved && staticPageExists && !dispatched;
        const shown = updated && hideTripFields(updated);
        return json(200,
            hiding && !dispatched ? { success: true, photo: shown, staticStale: true }
                : staticOutdated ? { success: true, photo: shown, staticOutdated: true }
                    : { success: true, photo: shown });
    } catch (e) {
        console.error("updatePhoto error:", e);
        return jsonError(500, "更新に失敗しました");
    }
});

export const deletePhoto: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const id = event.pathParameters?.id;
    if (!id) {
        return jsonError(400, "IDが必要です");
    }
    // このテーブルには写真以外（通知 notifs#... / コメント comments#... /
    // フォロー関係 following#... など）も同じキー空間に入っている。
    // 読み側（api/src/photos.ts の getPhoto）は同じ理由で弾いているのに、
    // 書き側だけ素通りだった。所有権の判定は `!isAdmin && ownerId !== callerId`
    // なので、**管理者だけ**が `PUT /photos/notifs%23<sub>` で他人の通知文書に
    // title を生やしたり、`DELETE` で丸ごと消したりできた（元に戻せない）。
    if (id.includes("#")) {
        return jsonError(404, "写真が見つかりません");
    }

    try {
        const photo = await getPhotoById(id);
        if (!photo) {
            return jsonError(404, "写真が見つかりません");
        }

        const callerId = getCallerUserId(event);
        const ownerId = (photo.userId ?? photo.uploadedBy) as string | undefined;
        // !ownerId まで見る（対の api-user/src/photoUpdate.ts:109 と同じ）。
        // 無いと「持ち主が空の行 × sub の無いトークン」で "" === "" が
        // 成立して所有チェックを通過する（callerId の "" 化で薄くなった一枚）
        if (!isAdmin(event) && (!ownerId || ownerId !== callerId)) {
            return jsonError(403, "削除権限がありません");
        }

        // S3 から画像ファイルを削除する。**消せなければ行も消さない。**
        //
        // ここは一度「失敗しても DynamoDB レコードは削除する」だった。
        // 行は S3 キーの唯一の手がかりなので、消し残したまま行を消すと、
        // GPS 入りの原本（srcOriginal）が公開URLに孤児で残り、
        // **どの削除経路からも二度と辿れない**。同じ理由で UPLOAD_BUCKET を
        // requireEnv にしたのに（設定ミスには倒したのに）、S3 の一時失敗には
        // 倒していなかった。api-user の deleteMyPhoto と deleteAccount は
        // 既に 500 で止めている——同じ写真でも、本人が消すと守られ、
        // 管理者に頼むと守られない、という食い違いだった。
        //
        // 本体だけでなく派生画像も消す。特に srcOriginal は EXIF を落とす前の原本で
        // GPS が入ったままなので、消し残すと削除後も公開URLで取得できてしまう。
        // api-user/src/mediaKeys.ts の MEDIA_FIELDS と**対**。派生を足すときは
        // 両方を直すこと（片方だけ直すと admin 削除だけ消し残す）。
        // "key" と生キー（"uploads/..."）も受けるのはあちらと同じ理由。
        // **並びは「機微なものから」。** 途中で失敗すると 500 で止まるので、
        // src を先に消すと「公開ページは割れた画像／GPS 入りの原本は生きたまま」
        // ——一番避けたい形が部分失敗のときに出る。srcOriginal を先頭に置けば、
        // 部分失敗しても「見た目は無事・機微なものは消えている」に倒れる。
        const mediaFields = [
            "srcOriginal", "key", "src", "srcAvif", "src256",
            "thumbSrc", "thumbSm", "thumbAvif", "thumbSmAvif", "thumbMdAvif",
        ] as const;
        const keys = new Set<string>();
        // **ギャラリーに残した1枚の実体は消さない**（`api-user/src/stories.ts`
        // の `storyMediaKeys` と**対**）。`keptAs` が立っているストーリーは、
        // その S3 オブジェクトの持ち主が写真の行に移っている。ここで消すと、
        // 投稿者が残したはずの写真が**割れた画像**になる——行は残るので、
        // 下書き一覧にも個別ページにも壊れた枠が並び、本人には直す手段が無い。
        // **`updatePhoto` にはある `story === true` の門が、ここには無い**ので
        // 管理者の削除はストーリーの行をそのまま対象にする。
        const keptAs = (photo as Record<string, unknown>).keptAs;
        // **写して切り離したストーリー（`keptCopy`・自分用に残すストーリーから写真にしたもの）は
        // 共有していない**ので、ストーリーの画像は消す（2026-11-11・`api-user/src/storyKeptMedia.ts` の
        // `sharesKeptMedia` と**対**）。写真は自分の画像（`kept-…`）を持つ
        const keepMedia = typeof keptAs === "string" && !!keptAs && (photo as Record<string, unknown>).keptCopy !== true;
        // **写真側の印（`keptFrom`）も見る。** `keptAs` はストーリーの行に
        // しか立たないので、上の分岐は「管理者がストーリーを直に消しに来た」
        // ときしか効かない。**残した写真**を管理画面から消すと、共有している
        // S3 の実体は消えるのに元のストーリーの行が生きたまま残り、
        //   - 期限切れまで最大24時間、**全員のトレイに割れた画像**が出続ける
        //   - `keptAs` が死んだIDを指したままなので、押し直しても
        //     `keepStory` の冪等分岐が死んだIDを返す＝**二度と残せない**
        // api-user の `deleteMyPhoto` は同じ場面を `keptFrom` で塞いでいる。
        const keptFrom = (photo as Record<string, unknown>).keptFrom;
        const sourceStory = typeof keptFrom === "string" && keptFrom ? keptFrom : "";
        // **導出は1か所。** 以前はここに直に書いていたが、2枚目以降
        // （`extraImages`）からも同じ導出が要る。写すと片方だけ直す形になる。
        const addKeyOf = (v: unknown): void => {
            if (typeof v !== "string" || !v) return;
            // **`private/` は公開範囲を絞った写真の置き場**（api-user の
            // `privateMove.ts`）。ここが `uploads/` だけだと、移した写真は
            // 管理者が消しても実体が残る。api-user の `mediaKeys` と対
            if (v.startsWith("uploads/") || v.startsWith("private/")) {
                let raw = v;
                try { raw = decodeURIComponent(v); } catch { /* 不正な % はそのまま */ }
                if (!raw.includes("..")) keys.add(raw);
                return;
            }
            if (!v.startsWith("http")) return;
            try {
                // パスはデコードしてから見る。生のままだと、保存時の検証
                // （デコードして判定している）と食い違い、
                // https://cdn/up%6Coads/... のようなURLが「保存はできるが
                // 削除では対象外」になる。CloudFront は %6C をデコードして
                // 解決するので、実体だけが公開URLに残り続ける。
                let key = new URL(v).pathname.substring(1);
                try { key = decodeURIComponent(key); } catch { /* 不正な % はそのまま */ }
                // 消してよいのはアップロード領域だけ。src は過去に検証なしで保存された
                // ものがあり、そのままキーにすると他人のアイコン（profiles/...）まで
                // 消せてしまう。
                if ((key.startsWith("uploads/") || key.startsWith("private/")) && !key.includes("..")) keys.add(key);
                else console.warn(`deletePhoto: skip S3 delete for unexpected key ${key}`);
            } catch { /* URL でなければ無視 */ }
        };
        for (const field of keepMedia ? [] : mediaFields) {
            addKeyOf((photo as Record<string, unknown>)[field]);
        }
        // **2枚目以降（`extraImages`）も消す。** `api-user/src/photoImages.ts`
        // の `extraImageUrls` と**対**——あちらを直したらこちらも直すこと
        // （片方だけだと管理者の削除のときだけ実体が残り、行が消えたあとは
        // どの経路からも辿れない）。`keepMedia` は表紙と同じく尊重する。
        const extraImages = (photo as Record<string, unknown>).extraImages;
        if (!keepMedia && Array.isArray(extraImages)) {
            for (const e of extraImages) {
                if (!e || typeof e !== "object") continue;
                const r = e as Record<string, unknown>;
                for (const f of ["src", "srcAvif", "thumbSrc", "thumbAvif", "thumbSm", "thumbSmAvif", "thumbMdAvif"] as const) {
                    addKeyOf(r[f]);
                }
            }
        }
        let s3Failures = 0;
        // **消せたキーだけをエッジの掃除に回す。** 消えていない実体の
        // キャッシュを捨てても取り直されるだけで、無効化は**パス単位で課金**される
        const deleted: string[] = [];
        for (const key of keys) {
            try {
                await s3.send(new DeleteObjectCommand({ Bucket: UPLOAD_BUCKET, Key: key }));
                deleted.push(key);
            } catch (s3Err) {
                console.error(`deletePhoto: S3 delete failed for ${key}:`, s3Err);
                s3Failures++;
            }
        }
        // **エッジからも消す（LEFT-4）。** S3 から消しただけでは、
        // `/uploads/*` の maxTTL（本番実測 31536000秒＝365日）と実体の
        // `max-age=31536000` のぶん、**URL を知っていれば取れ続ける**
        // ——GPS 入りの原本（`srcOriginal`）も同じ。退会・ストーリー掃除は
        // 前から通っていて（`deleteMyPhoto` は直前の `8b23757d` で塞いだ）、
        // **ここだけ抜けていた**。
        // 失敗しても削除は成功として扱う（`invalidateUploads` は投げない）。
        await invalidateUploads(deleted, `deletePhoto(${id})`);
        if (s3Failures > 0) {
            return jsonError(500, "画像の削除を完了できませんでした。時間をおいてもう一度お試しください");
        }

        // 元のストーリーも消す（返信と票の文書は `deletePhotoById` が先に消す。`deleteMyPhoto` と同じ順序）。
        // 消せなくても写真の削除は成功で返す——実体はもう消えている
        if (sourceStory) {
            try {
                await deletePhotoById(sourceStory);
            } catch (e) {
                console.error(`deletePhoto: 元のストーリーを消せませんでした（${sourceStory}）:`, e);
            }
        }
        // **写した写真（`fromStory`・自分用に残すストーリーから）はストーリーを消さない**——画像を共有して
        // いない。代わりにストーリーの「写真にした」印を外す（死んだ id を指したまま「写真にしました ›」を
        // 出さない・もう一度写真にできる。2026-11-11・`api-user/src/storyKeptDelete.ts` と同じ）
        const copiedFrom = (photo as Record<string, unknown>).fromStory;
        if (!sourceStory && typeof copiedFrom === "string" && copiedFrom) {
            await unmarkKeptStory(copiedFrom, id).catch((e) => {
                console.error(`deletePhoto: 元のストーリーの印を外せませんでした（${copiedFrom}）:`, e);
            });
        }

        await deletePhotoById(id);
        // 旅のトランクのラベルの地名を人に見せてよい印を外す（`trunkLabelPlaceDrop.ts`・投げない）
        await dropTrunkPlaceOkQuietly(photo as Record<string, unknown>, `deletePhoto(${id})`);

        // **共同アルバムからも取り除く。**
        //
        // `removePhotoFromAlbum` の docstring が「呼ばれないと何が困るか」を
        // 自分で書いている——500枚の枠を食う／招待ページの窓を死んだ ID で
        // 埋めて「生きている写真があるのに空」に見える。それでも呼んで
        // いたのは `deleteMyPhoto` だけで、**退会とここが素通り**だった
        // （`api/src` には `album` の文字が1つも無かった）。
        //
        // **行を消したあとに呼び、失敗は握る**（`deleteMyPhoto`・
        // `deleteAccount` と同じ形）。写真はもう消えているので、掃除の
        // 失敗で 500 を返すのは嘘になる。
        // 写真の行が `albumId` の唯一の手がかりなので、取りこぼすと永久
        const albumId = (photo as Record<string, unknown>).albumId;
        if (typeof albumId === "string" && albumId) {
            await removePhotoFromAlbum(albumId, id).catch((e) => {
                console.error(`deletePhoto: アルバムから取り除けませんでした（${id}）:`, e);
            });
        }

        // 静的ページの掃除を頼む。実体を消しても、既に配ってある
        // /photo/<id> の HTML はそのまま残る（本文・撮影地・EXIF・
        // 表示名入りの JSON-LD まで焼き込まれている）。定期ビルドは
        // 止めてあるので、頼まないと誰かが push するまで消えない。
        // **「そもそも静的ページがあったか」を見る**（`api-user` の
        // `deleteMyPhoto` と同じ条件・同じ位置）。
        //
        // 一度、**依頼は無条件に出したまま応答の印だけ抑える**形にした。
        // 印の嘘（一度も公開していない下書きに「ページが残る」と言う）は
        // 消えるが、**依頼は出たまま**——`rebuild.ts` が明記しているとおり
        // 月次の予算は coalesce に関わらず1本使うので、下書きを1枚消す
        // たびに8分のビルドが1本走る（トークンを登録した日から）。
        // あちらは**依頼そのものを飛ばして**いる。揃える
        let staticStale = false;
        if (((photo as Record<string, unknown>).published !== false && !isDaily(photo))
            || (photo as Record<string, unknown>).staticStale === true) {
            // **戻り値を捨てない。** 捨てていたので「頼めたか」を返しようが
            // なく、管理画面は削除のたびに「削除しました。」とだけ言っていた
            staticStale = !await requestSiteRebuild(`photo deleted: ${id}`);
        }

        return json(200, staticStale ? { success: true, staticStale: true } : { success: true });
    } catch (e) {
        console.error("deletePhoto error:", e);
        return jsonError(500, "削除に失敗しました");
    }
};
