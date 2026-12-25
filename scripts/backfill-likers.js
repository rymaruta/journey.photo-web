/**
 * backfill-likers.js — 既にあるいいねから `likers#<写真ID>`（その写真にいいねした人）を作る
 *
 * 何が問題か:
 *   「いいねした人」の一覧（`api-user/src/likers.ts`・`GET /user/photos/{id}/likers`）は、
 *   いいね・解除のときに `likers#<写真ID>` を書く。**それより前のいいねは行に入っていない**
 *   ので、持ち主の画面は「このほか N人（前のいいねは名前が出ません）」と数だけを出していた。
 *   ここで、その前のいいねを足す。
 *
 * どこから読むか（**`likes#<uid>` ではなく、いいねの印 `like#<写真ID>#<人>`**）:
 *   - 「いいね済みかどうか」を決めているのは印（`GET /user/likes/{id}`・`likes.ts`）。
 *     `likes#<uid>` は表示用の索引で、上限（1000）で古い方が落ち、`backfill-likes.js` が
 *     書いた行には「走っている間の解除」の幽霊が残りうる（そのスクリプトの注記）
 *   - 印は `createdAt`（いいねした時刻）を持つ。並べる材料になる
 *   どちらも全表 Scan でしか引けない（ソートキーが無い）ので、読む量は同じ
 *
 * 書く形（`likers.ts` の `noteLiker` → `userList.ts` の `updateUserRow` と同じ）:
 *   `{ id: "likers#<写真ID>", uid: <写真ID>, list: [人の id…（新しい順）], rev, updatedAt }`
 *   - **今ある並びは1つも動かさない。** 足りない人を**後ろ**へ足す（今ある人は
 *     仕組みを入れたあとに押した＝新しい側）。足す人どうしは印の `createdAt` の新しい順、
 *     `createdAt` の無い古い印はさらに後ろ
 *   - 行は人ごとの時刻を持たない形（いいね時も持たない）なので、時刻をでっち上げる欄は無い。
 *     行の `updatedAt` は書いた時刻（いいね時と同じ意味）
 *   - 上限は `likers.ts` の `LIKERS_MAX`（試験が突き合わせる）
 *
 * 飛ばすもの:
 *   - 写真の行が無い（消えた写真）・`src` が無い。**写真を消すと `likers#` も消える**
 *     （`photoUpdate.ts`・`account.ts`）が、印は残るので、ここで足すと消えた写真に
 *     人の id の並びが置き去りになる
 *   - ストーリー（`story: true`）。一覧の口が 404 を返す相手
 *   - 印の形が違う（`backfill-likes.js` の `parseMarker` と同じ判定）
 *   飛ばさないもの（一覧の口が読むときに扱う）: ブロックの関係（`hiddenUserIds`）・
 *   退会した人（`deleted: true`）・持ち主自身のいいね。いいねの時も行に入る
 *
 * 使い方:
 *   node scripts/backfill-likers.js            # 下見（既定・1行も書かない）
 *   node scripts/backfill-likers.js --apply    # 書く
 *
 * 環境変数: AWS_REGION (default: ap-northeast-1) / PHOTOS_TABLE (必須)
 *
 * 冪等: 足りない人だけ足す。2回目は「足す 0 人」になる。
 * 書くときは `rev` を条件にする（読んでから書くまでの間のいいね・解除を上書きしない）。
 * 書く直前に、足す人の印を強い整合で読み直す（Scan のあとに解除された人を足さない）。
 *
 * **ログに人の id・写真の id・名前を出さない**（数だけ）。
 */

const { requireEnv } = require("./lib/env");
// 印の分解は `backfill-likes.js` のものを使う（同じ印・同じ規則を2つ書かない）
const { parseMarker, SKIP_REASONS: MARKER_SKIP } = require("./backfill-likes");

/** `api-user/src/likers.ts` の `LIKERS_MAX` と同じでなければならない（試験が突き合わせる） */
const LIKERS_MAX = 1000;

/** 写真の側で飛ばした理由 */
const PHOTO_SKIP = {
    GONE: "写真の行が無い（消えた写真）",
    STORY: "ストーリー",
};

/** 書き込みの競合で読み直す回数（`userList.ts` の `WRITE_RETRIES` と同じ） */
const WRITE_RETRIES = 3;

/**
 * 印を写真ごとにまとめる。**新しい順**（`noteLiker` の `unshift` と同じ並び）。
 * @returns Map<写真ID, 人の id[]>。`.skipped` に理由ごとの件数
 */
function buildLikers(items) {
    const byPhoto = new Map();
    const skipped = new Map();
    for (const item of items) {
        const m = parseMarker(item);
        if (m.skip) {
            skipped.set(m.skip, (skipped.get(m.skip) ?? 0) + 1);
            continue;
        }
        if (!byPhoto.has(m.photoId)) byPhoto.set(m.photoId, []);
        byPhoto.get(m.photoId).push(m);
    }
    const out = new Map();
    for (const [photoId, list] of byPhoto) {
        list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
        const seen = new Set();
        out.set(photoId, list.map((m) => m.uid).filter((u) => (seen.has(u) ? false : (seen.add(u), true))));
    }
    out.skipped = skipped;
    return out;
}

/**
 * 今ある並びの後ろへ、足りない人だけ足す。**今ある並びは中身も順序も変えない。**
 * @returns { list, added: 足した人の id[] }。足す人がいなければ added は空
 */
function mergeLikers(existing, scanned) {
    const list = Array.isArray(existing) ? [...existing] : [];
    const have = new Set(list);
    const added = [];
    for (const uid of scanned) {
        if (list.length >= LIKERS_MAX) break;
        if (typeof uid !== "string" || !uid || have.has(uid)) continue;
        have.add(uid);
        list.push(uid);
        added.push(uid);
    }
    return { list, added };
}

function bump(map, key, n = 1) {
    map.set(key, (map.get(key) ?? 0) + n);
}

/** @param deps 試験の差し込み口（`backfill-likes.js` と同じ形） */
async function main(deps) {
    const apply = process.argv.includes("--apply");
    const REGION = process.env.AWS_REGION ?? "ap-northeast-1";
    const TABLE = requireEnv("PHOTOS_TABLE");

    const lib = deps?.lib ?? require("@aws-sdk/lib-dynamodb");
    const { ScanCommand, GetCommand, PutCommand } = lib;
    let ddb = deps?.ddb;
    if (!ddb) {
        const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
        const raw = new DynamoDBClient({ region: REGION });
        ddb = lib.DynamoDBDocumentClient.from(raw, { marshallOptions: { removeUndefinedValues: true } });
    }

    // 費用を実測で出す（読み・書きの消費量の合計）
    let readUnits = 0;
    let writeUnits = 0;
    const send = async (cmd, kind) => {
        const res = await ddb.send(cmd);
        const u = res?.ConsumedCapacity?.CapacityUnits;
        if (typeof u === "number") {
            if (kind === "w") writeUnits += u; else readUnits += u;
        }
        return res;
    };

    console.log(`[likers] テーブル: ${TABLE}`);
    console.log(`[likers] モード: ${apply ? "実行" : "下見（--apply で実行）"}\n`);

    const markers = [];
    let lastKey;
    let scanned = 0;
    do {
        const res = await send(new ScanCommand({
            TableName: TABLE,
            FilterExpression: "#l = :t",
            ExpressionAttributeValues: { ":t": true },
            ProjectionExpression: "id, createdAt, #l",
            ExpressionAttributeNames: { "#l": "like" },
            ExclusiveStartKey: lastKey,
            ReturnConsumedCapacity: "TOTAL",
        }));
        scanned += res.ScannedCount ?? 0;
        for (const item of res.Items ?? []) markers.push(item);
        lastKey = res.LastEvaluatedKey;
    } while (lastKey);

    const byPhoto = buildLikers(markers);
    console.log(`[likers] 走査 ${scanned} 行 / いいねの印 ${markers.length} 件 / 写真 ${byPhoto.size} 枚`);
    for (const [reason, count] of byPhoto.skipped) {
        console.log(`[likers]   飛ばした印: ${count} 件（${reason}）`);
    }

    const skippedPhotos = new Map(); // 理由 → 写真の枚数
    const skippedLikes = new Map();  // 理由 → いいねの件数
    let photosToWrite = 0;
    let likesToAdd = 0;
    let alreadyListed = 0;
    let photosUnchanged = 0;
    let written = 0;
    let addedWritten = 0;
    let goneDuringRun = 0;
    let overCap = 0;
    let conflicts = 0;

    for (const [photoId, uids] of byPhoto) {
        const photo = await send(new GetCommand({
            TableName: TABLE,
            Key: { id: photoId },
            ProjectionExpression: "src, story",
            ReturnConsumedCapacity: "TOTAL",
        }));
        const reason = !photo.Item?.src ? PHOTO_SKIP.GONE : photo.Item.story === true ? PHOTO_SKIP.STORY : null;
        if (reason) {
            bump(skippedPhotos, reason);
            bump(skippedLikes, reason, uids.length);
            continue;
        }

        let done = false;
        for (let attempt = 0; attempt <= WRITE_RETRIES && !done; attempt++) {
            const cur = await send(new GetCommand({
                TableName: TABLE,
                Key: { id: `likers#${photoId}` },
                ConsistentRead: true,
                ReturnConsumedCapacity: "TOTAL",
            }));
            const existing = Array.isArray(cur.Item?.list) ? cur.Item.list : [];
            const rev = typeof cur.Item?.rev === "number" ? cur.Item.rev : 0;
            let { list, added } = mergeLikers(existing, uids);
            if (attempt === 0) {
                const missing = uids.filter((u) => !existing.includes(u)).length;
                alreadyListed += uids.length - missing;
                overCap += missing - added.length;
            }
            if (added.length === 0) {
                if (attempt === 0) photosUnchanged++;
                done = true;
                break;
            }
            if (attempt === 0) {
                photosToWrite++;
                likesToAdd += added.length;
            }
            if (!apply) { done = true; break; }

            // Scan のあとに解除された人を足さない（印を強い整合で読み直す）
            const still = [];
            for (const uid of added) {
                const m = await send(new GetCommand({
                    TableName: TABLE,
                    Key: { id: `like#${photoId}#${uid}` },
                    ProjectionExpression: "#l",
                    ExpressionAttributeNames: { "#l": "like" },
                    ConsistentRead: true,
                    ReturnConsumedCapacity: "TOTAL",
                }));
                if (m.Item?.like === true) still.push(uid);
                else if (attempt === 0) goneDuringRun++;
            }
            if (still.length === 0) { done = true; break; }
            ({ list, added } = mergeLikers(existing, still));

            try {
                await send(new PutCommand({
                    TableName: TABLE,
                    Item: { id: `likers#${photoId}`, uid: photoId, list, rev: rev + 1, updatedAt: new Date().toISOString() },
                    // `userList.ts` の `updateUserRow` と同じ条件
                    ConditionExpression: rev === 0
                        ? "attribute_not_exists(id) OR attribute_not_exists(rev) OR rev = :rev"
                        : "rev = :rev",
                    ExpressionAttributeValues: { ":rev": rev },
                    ReturnConsumedCapacity: "TOTAL",
                }), "w");
                written++;
                addedWritten += added.length;
                done = true;
            } catch (e) {
                if (e?.name !== "ConditionalCheckFailedException") throw e;
                // 読んでから書くまでの間に、いいね・解除が入った。読み直してやり直す
            }
        }
        if (!done) {
            conflicts++;
            console.log("[likers] ある写真: 競合が続いたので飛ばしました（もう一度流すと入ります）");
        }
    }

    console.log("");
    console.log(`[likers] 足す: ${likesToAdd} 人ぶん / 写真 ${photosToWrite} 枚`);
    console.log(`[likers] 既に一覧にある: ${alreadyListed} 人ぶん / 足す人のいない写真 ${photosUnchanged} 枚`);
    for (const [r, n] of skippedPhotos) {
        console.log(`[likers] 飛ばした写真: ${n} 枚・いいね ${skippedLikes.get(r)} 件（${r}）`);
    }
    if (overCap > 0) console.log(`[likers] 上限（${LIKERS_MAX}人）で入らない: ${overCap} 人ぶん`);
    if (apply) {
        console.log(`[likers] 書いた: 写真 ${written} 枚・${addedWritten} 人ぶん / 走っている間に解除されたので足さなかった: ${goneDuringRun} 人ぶん / 競合で飛ばした写真: ${conflicts} 枚`);
    } else {
        console.log("[likers] 下見です。1行も書いていません。--apply で書きます。");
    }
    console.log(`[likers] 消費した容量: 読み ${readUnits} / 書き ${writeUnits}（単位: キャパシティユニット）`);
    if (conflicts > 0) {
        console.error(`[likers] 写真 ${conflicts} 枚ぶんが競合で入っていません。もう一度流してください。`);
        process.exitCode = 1;
    }
}

module.exports = { main, buildLikers, mergeLikers, LIKERS_MAX, PHOTO_SKIP, MARKER_SKIP };

if (require.main === module) {
    main().catch((e) => { console.error(e); process.exit(1); });
}
