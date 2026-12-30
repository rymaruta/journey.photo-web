// lib/server/photos.ts
// ビルド時（サーバー）に photos.json を読み込む共通ローダー。
// /photo/[id] と同じ方針: app/data/photos.json があればそれを、無ければバンドル済みデータを使う。
// ※ fs を使うためサーバーコンポーネント／ルートからのみ import すること。

import { readFileSync, statSync } from "fs";
import path from "path";
import RAW_PHOTOS from "@/lib/data/photos";
import type { Photo } from "@/lib/data/photos";
import { OVERSEAS_AREAS, OVERSEAS_AREAS_IN_CONTEXT } from "@/lib/utils/placeName";
import { installPlaceTable } from "@/lib/utils/placeParts";

// サーバー（RSC）は海外の地名の表を丸ごと使う。題・説明・索引の頁は水和で直らないので、控え
// （`app/data/place-index.json`）が古くても正しい地域名を書き出す。写真を扱うサーバーの頁は、必ずここを通る
installPlaceTable(OVERSEAS_AREAS, OVERSEAS_AREAS_IN_CONTEXT);

/**
 * 公開してはいけない項目（scripts/sync-photos-from-ddb.js の PRIVATE_FIELDS と対）。
 * ここで読んだものは静的HTML と RSC ペイロードに載る＝全員に配られるため、
 * 古い photos.json が残っていても漏れないように、読み出し側でも落とす。
 * srcOriginal は EXIF を落とす前の原本（GPS 入り）のURL。
 */
// `staticStale`（静的ページの掃除が届いていないという内部の印）も落とす。
// 付くのは非公開の写真だけだが、**再公開の順序次第で公開中の行に残る**
// ——非公開化が届かず印が立ち、そのあとの再公開が畳まれると
// `published: true` のまま印が残り、この口から読める。
// **`publicFeed` も落とす。** 公開一覧用 GSI に載せるための**内部の印**で、
// 段階4のあとは「一覧に載っているかどうか」そのものになる。外に出す理由が
// 無い（`staticStale` を同じ理由で落としているのと対）。
// **`keptFrom` も落とす。** ストーリーから残した写真に付く内部の印
// （元のストーリーのID）で、削除の後始末が辿るためだけにある。
// `api/src/photos.ts` と `scripts/sync-photos-from-ddb.js` は落として
// いるのに**ここだけ落としていなかった**——3つの写しを突き合わせる
// テストが無かったので、ずれても誰も落ちない。いまは書き手（sync）が
// 落とすので実際には漏れていないが、**二重の守りの片方が欠けていた**。
// 3つの一致は `scripts/__tests__/privateFieldsParity.test.ts` が縛る。
// `inspiredNotified`（「この写真を見て撮影」の通知を送った印・`api-user/src/inspired.ts`）も落とす。
// 内部の印で、外に出す理由が無い。**元の写真の ID `inspiredBy` は落とさない**（画面が使う）
// `firstPublishedAt`（初めて公開した時刻・旅のトランクの印・`api-user/src/trunk.ts`）も落とす。
// 2026-10-17 判断を変更: 中の印なので隠す（ラベルを配るかどうかの判定にだけ使う）
const PRIVATE_FIELDS = ["srcOriginal", "key", "staticStale", "publicFeed", "keptFrom", "fromStory", "inspiredNotified", "firstPublishedAt", "hiddenByAdmin"] as const;

export function stripPrivateFields(photos: Photo[]): Photo[] {
    return photos.map((p) => {
        const out = { ...p } as Photo & Record<string, unknown>;
        for (const f of PRIVATE_FIELDS) delete out[f];
        return out;
    });
}

/**
 * **ビルドの中で1回だけ読み、同じ配列を使い回す**（2026-11-29 判断・owner「変更があった箇所だけデプロイ」）。
 *
 * 前は呼ばれるたびに `await readFile` で読み直していた。1つの頁で `generateMetadata` と本文が並んで呼ぶので、
 * **読み終わる順がその回の I/O で揺れ**、RSC の行の番号と並びが変わって、中身が同じ `.html`・`.txt` が
 * 反映のたびに書き直されていた（run 46221557838 の前後で 14,461 件）。
 * 同期で読めば、呼んだ順に答えが返る（読み込みの速さで並びが変わらない）。
 *
 * - 控えの鍵はファイルの更新時刻と大きさ。`next dev` で photos.json を書き換えたら読み直す（ビルドの中では変わらない）
 * - 返す配列は凍らせる。全部の頁が同じ配列を見るので、どこかが `sort()` などで並べ替えると、ほかの頁の中身まで
 *   変わってしまう——黙って変わるより、その場で落ちるほうがよい
 * - 使うのは静的な書き出しだけ。API の Lambda（`api/`・`api-user/`）はこのファイルを読まない
 *   （写真は DynamoDB から都度読む）ので、控えが古い写真を返すことはない
 */
let cached: { key: string; photos: readonly Photo[] } | null = null;

const PHOTOS_JSON = () => path.join(process.cwd(), "app", "data", "photos.json");

function readPhotosOnce(): readonly Photo[] {
    const file = PHOTOS_JSON();
    let key = "bundled";
    try {
        const st = statSync(file);
        key = `${st.mtimeMs}:${st.size}`;
    } catch {
        // 無ければバンドル済み
    }
    if (cached && cached.key === key) return cached.photos;
    let photos: Photo[] | null = null;
    if (key !== "bundled") {
        try {
            photos = stripPrivateFields(JSON.parse(readFileSync(file, "utf-8")) as Photo[]);
        } catch {
            // 破損時はバンドル済みへフォールバック
        }
    }
    const out = Object.freeze(photos ?? stripPrivateFields(RAW_PHOTOS as Photo[]));
    cached = { key, photos: out };
    return out;
}

/** 公開してよい項目だけの写真の一覧（ビルドの中で1回だけ読む・上の注記） */
export async function loadAllPhotos(): Promise<Photo[]> {
    return readPhotosOnce() as Photo[];
}

/** 試験用: 控えを捨てる */
export function resetPhotosCache(): void {
    cached = null;
}

// `resolveOgImage`（一番新しい公開写真を共有カードに出す）は 2026-10-31 に外した。
// トップの共有カードと検索結果が利用者の最新の投稿に左右されていた（#432 の 4）。
// 代わりは `lib/utils/seo.ts` の `SHARE_IMAGE`（固定の代表画像）
