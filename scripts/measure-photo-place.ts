/**
 * 写真から撮影地を探す AI（`api-user/src/photoPlace.ts`・2026-12-26 owner 承認）の当たり具合を測る。
 *
 * 答えの分かっている公開の写真（観光スポットの作例。代表写真は使わない）80枚を、口とまったく同じ頼み方、
 * 同じ掃除、同じ検査に通して、**数だけ**を出す。読むだけで、表にも写真の置き場にも触れない。
 *
 *     npx tsx scripts/measure-photo-place.ts           何枚をどの組から選ぶかだけを出す（AI も画像も呼ばない。0円）
 *     npx tsx scripts/measure-photo-place.ts --apply   測る（Maintenance の `photo-place-accuracy`）
 *
 * - 画像は Wikimedia から2秒に1回、1本だけで取る（CLAUDE.md の決まり）。429 は `retry-after` のとおり待つ
 * - 費用は多めの見積もり（口と同じ式）で 10円に届く前に止める。AI は1枚に1回だけで、送り直さない
 * - この分は利用者の枠（`aiuse#`）には数えない
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { cleanJpeg } from "../api-user/src/photoPlaceJpeg";
import { photoPlaceRequest, readPlaces, replyText } from "../api-user/src/photoPlaceAi";
import { COST_SAFETY, PHOTO_PLACE_MAX_EDGE, PHOTO_PLACE_TIMEOUT_MS, TRIP_AI_REGION, estimateCost, reserveCost } from "../api-user/src/tripAiConfig";
import { indexByName, pickSamples, scoreOne, type LedgerSpot, type Pick, type Sample, type Score, type Verdict } from "./lib/photo-place-score";

const read = <T>(name: string): T => JSON.parse(readFileSync(join(__dirname, "..", "content", name), "utf8")) as T;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** 費用の止め（1/1000 円。多めの見積もりで数える） */
const BUDGET = 10_000;
const GAP_MS = 2_000;
const UA = "journey-photo-measure/1.0 (https://journey-photo.com)";

let lastFetch = 0;
async function fetchImage(url: string): Promise<Buffer | null> {
    for (let attempt = 0; attempt < 3; attempt++) {
        await sleep(Math.max(0, lastFetch + GAP_MS - Date.now()));
        try {
            const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30_000) });
            lastFetch = Date.now();
            if (res.ok) return Buffer.from(await res.arrayBuffer());
            if (res.status !== 429 && res.status !== 503) return null;
            await sleep(Math.min(120, Number(res.headers.get("retry-after")) || 30) * 1000);
        } catch {
            lastFetch = Date.now();
        }
    }
    return null;
}

/** アプリと同じ大きさにそろえてから、口と同じ掃除に通す */
async function prepare(raw: Buffer) {
    const small = await sharp(raw).rotate().resize(PHOTO_PLACE_MAX_EDGE, PHOTO_PLACE_MAX_EDGE, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
    return cleanJpeg(small);
}

const pct = (n: number, all: number) => `${n}枚（${all ? Math.round((n / all) * 100) : 0}%）`;
type Row = { pick: Pick; score: Score; high: Score };

function report(label: string, scores: Score[]): void {
    const n = (v: Verdict) => scores.filter((s) => s.verdict === v).length;
    const all = scores.length;
    console.log(`${label}（${all}枚）: 1つ目が当たり ${pct(n("first"), all)} / 8つの中に当たり ${pct(n("first") + n("listed"), all)} / 空 ${pct(n("empty"), all)}`
        + ` / 3km 以内の別の場所 ${pct(n("near"), all)} / もっともらしい間違い ${pct(n("wrong"), all)}（うち台帳に在る名前 ${scores.filter((s) => s.verdict === "wrong" && s.inLedger).length}枚）`);
}

async function main() {
    const spots = read<LedgerSpot[]>("spots.json");
    const samples = read<Record<string, { samples: Sample[] }>>("spot-samples.json");
    const covers = new Set(Object.values(read<Record<string, { file?: string }>>("spot-images.json")).map((v) => v.file ?? ""));
    const picks = pickSamples(spots, samples, read<Record<string, number>>("spot-fame.json"), covers);
    const groups = new Map<string, number>();
    for (const p of picks) for (const k of [p.where, p.fame, p.kind]) groups.set(k, (groups.get(k) ?? 0) + 1);
    console.log(`試す写真 ${picks.length}枚: ${[...groups].map(([k, n]) => `${k} ${n}`).join("、")}`);
    if (!process.argv.includes("--apply")) {
        console.log(`下見だけ（AI も画像も呼んでいません）。測るときは --apply。費用は多くても ${BUDGET / 1000}円で止めます`);
        return;
    }

    const byId = new Map(spots.map((s) => [s.spotId, s]));
    const byName = indexByName(spots);
    const ai = new BedrockRuntimeClient({ region: TRIP_AI_REGION, maxAttempts: 1 });
    const rows: Row[] = [];
    const seconds: number[] = [];
    let cost = 0, inTokens = 0, outTokens = 0, noImage = 0, failed = 0;
    for (const pick of picks) {
        if (cost + reserveCost("photo") > BUDGET) { console.log("費用の止めに近づいたので、ここまでにします"); break; }
        const url = samples[pick.spotId].samples.find((s) => s.file === pick.file)!.thumbUrl;
        const raw = await fetchImage(url);
        const jpeg = raw && (await prepare(raw).catch(() => null));
        if (!jpeg) { noImage++; continue; }
        const t = Date.now();
        try {
            const res = await ai.send(new ConverseCommand(photoPlaceRequest(jpeg.bytes, "ja")), { abortSignal: AbortSignal.timeout(PHOTO_PLACE_TIMEOUT_MS) });
            seconds.push((Date.now() - t) / 1000);
            const i = res.usage?.inputTokens ?? 0, o = res.usage?.outputTokens ?? 0;
            inTokens += i; outTokens += o;
            cost += i ? estimateCost(i, o) : reserveCost("photo");
            const got = readPlaces(replyText(res), "ja");
            const truth = byId.get(pick.spotId)!;
            rows.push({ pick, score: scoreOne(got, truth, byName), high: scoreOne(got.filter((c) => c.confidence === "high"), truth, byName) });
        } catch (e) {
            const name = (e as Error)?.name;
            // 権限が無いときは、ほかの道を探さずにここで終える
            if (name === "AccessDeniedException") {
                console.error("AI を呼ぶ権限がありません（この鍵に bedrock:InvokeModel が要ります）。何も測らずに止めます");
                process.exit(1);
            }
            failed++;
            cost += reserveCost("photo");
            console.error(`AI が答えませんでした: ${name}`);
            if (failed >= 5) { console.error("5回答えなかったので、ここで止めます"); break; }
        }
    }

    if (rows.length === 0) { console.error("1枚も測れませんでした"); process.exit(1); }
    console.log("");
    report("全部", rows.map((r) => r.score));
    report("自信「high」だけを出した場合", rows.map((r) => r.high));
    for (const key of ["where", "fame", "kind"] as const) {
        for (const v of new Set(rows.map((r) => r.pick[key]))) report(`  ${v}`, rows.filter((r) => r.pick[key] === v).map((r) => r.score));
    }
    const sorted = [...seconds].sort((a, b) => a - b);
    const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))].toFixed(1);
    console.log(`秒数: 真ん中 ${at(0.5)}秒、遅い方の1割 ${at(0.9)}秒、最大 ${at(1)}秒`);
    console.log(`トークン: 1枚あたり 入力 ${Math.round(inTokens / seconds.length)}、出力 ${Math.round(outTokens / seconds.length)}`);
    console.log(`費用: 全部で 約${(cost / 1000 / COST_SAFETY).toFixed(2)}円（止めに使う多めの見積もりでは ${(cost / 1000).toFixed(2)}円）、1枚 約${(cost / 1000 / COST_SAFETY / (rows.length + failed)).toFixed(3)}円`);
    if (noImage || failed) console.log(`測れなかった: 画像を取れない ${noImage}枚、AI が答えない ${failed}枚`);
}

main().catch((e) => { console.error("測れませんでした:", (e as Error)?.name); process.exit(1); });
