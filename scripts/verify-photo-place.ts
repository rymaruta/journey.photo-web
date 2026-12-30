/**
 * 写真から撮影地を探す口（`api-user/src/photoPlace.ts`）が、**staging の Lambda の中で**本当に AI を呼べるか確かめる（2026-12-26）。
 *
 * 口は AI に断られても（権限、契約、混雑）200 の空の答えを返す。手元の試験でも反映の成功でも分からないので、
 * リポジトリにある公開の写真を1枚だけ見せて、答えと数えた額を見る。
 *
 *     npx tsx scripts/verify-photo-place.ts           何をするかだけ
 *     npx tsx scripts/verify-photo-place.ts --apply   呼ぶ（Maintenance の `verify-photo-place`。AI は1回・1円より下）
 *
 * 利用者は居ない人の ID。その人の回数の行は、終わったら消す（全体の月の額には残る）。
 */
import { join } from "node:path";
import sharp from "sharp";
import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DeleteCommand, DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";
import { aiUseKey, jstMonth } from "../api-user/src/tripAiKeys";
import { AI_LIMITS, PHOTO_PLACE_MAX_EDGE } from "../api-user/src/tripAiConfig";

const TABLE = process.env.PHOTOS_TABLE ?? "";
const FN = process.env.PHOTO_PLACE_FUNCTION ?? "";
const PHOTO = "kinkakuji.jpg";
const EXPECT = /金閣|鹿苑寺/;

// 本番と staging は同じアカウントで、区別は名前だけ
if (!TABLE.startsWith("staging-") || !FN.includes("-staging-")) {
    console.error("[verify] staging の表と関数でなければ動かしません");
    process.exit(1);
}

const lambda = new LambdaClient({});
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

async function call(uid: string | null, body: unknown) {
    const event = { body: JSON.stringify(body), requestContext: { authorizer: { jwt: { claims: uid ? { sub: uid } : {} } } } };
    const res = await lambda.send(new InvokeCommand({ FunctionName: FN, Payload: Buffer.from(JSON.stringify(event)) }));
    const out = JSON.parse(Buffer.from(res.Payload ?? []).toString() || "{}") as { statusCode?: number; body?: string };
    return { failed: res.FunctionError ?? null, status: out.statusCode, body: JSON.parse(out.body || "{}") as Record<string, unknown> };
}

async function main() {
    if (!process.argv.includes("--apply")) {
        console.log(`[verify] ${FN} に、公開の写真（${PHOTO}）を1枚見せる。--apply で呼ぶ`);
        return;
    }
    const uid = `verify-photo-place-${Date.now()}`;
    const key = { id: aiUseKey(uid, jstMonth(Date.now())) };
    const bad: string[] = [];
    const check = (ok: boolean, what: string) => { console.log(`[verify] ${ok ? "OK" : "NG"} ${what}`); if (!ok) bad.push(what); };
    try {
        check((await call(null, {})).status === 401, "ログインしていない人は 401");
        check((await call(uid, { lang: "ja", image: "aGVsbG8=" })).status === 400, "写真でない物は 400");

        const image = (await sharp(join(__dirname, "..", "public", "images", "spots", PHOTO))
            .resize(PHOTO_PLACE_MAX_EDGE, PHOTO_PLACE_MAX_EDGE, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()).toString("base64");
        const started = Date.now();
        const r = await call(uid, { lang: "ja", image });
        const names = ((r.body.candidates ?? []) as { name: string; confidence: string }[]).map((c) => `${c.name}(${c.confidence})`);
        console.log(`[verify] ${r.status} ${Date.now() - started}ms 候補: ${names.join("、") || "無し"} 残り: ${JSON.stringify(r.body.remaining ?? null)}`);
        check(r.failed === null && r.status === 200, "200 で返る");
        check(names.some((n) => EXPECT.test(n)), "写真の場所が候補にある（空なら、AI に断られている）");
        check((r.body.remaining as { day?: number } | undefined)?.day === AI_LIMITS.photo.free.day - 1, "残りの枚数が1枚減る");

        const row = (await ddb.send(new GetCommand({ TableName: TABLE, Key: key, ConsistentRead: true }))).Item ?? {};
        console.log(`[verify] 数えた額: ${row.costMilliYen}（1/1000円） 枚数: ${row.photo}`);
        check(row.photo === 1 && Number(row.costMilliYen) > 0, "枚数と額が数えられている");
    } finally {
        try { await ddb.send(new DeleteCommand({ TableName: TABLE, Key: key })); console.log("[verify] 後始末しました"); }
        catch (e) { bad.push("後始末"); console.error(`[verify] 後始末に失敗しました（${key.id}）: ${(e as Error).name}`); }
    }
    if (bad.length) { console.error(`[verify] 確かめられなかった: ${bad.join("、")}`); process.exit(1); }
    console.log("[verify] 全部 OK");
}

main().catch((e) => { console.error("[verify] 失敗しました", (e as Error)?.name); process.exit(1); });
