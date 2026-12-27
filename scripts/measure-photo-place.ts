/**
 * 写真から撮影地を探す AI（`api-user/src/photoPlace.ts`・2026-12-26 owner 承認）の当たり具合を測り、モデルを比べる。
 *
 * 答えの分かっている公開の写真（観光スポットの作例。代表写真は使わない）280枚の並びを頭から、口とまったく同じ頼み方、
 * 同じ掃除、同じ検査に通して、数と、答えた場所の名前を出す。どのモデルにも同じ写真を見せる。読むだけで、表にも写真の置き場にも触れない。
 *
 *     npx tsx scripts/measure-photo-place.ts           どの写真を使うか（場所とファイル名）と候補の数だけ。AI も画像も呼ばない。0円
 *     npx tsx scripts/measure-photo-place.ts --apply   測る（Maintenance の `photo-place-accuracy`）
 *
 * 環境変数 `PHOTO_PLACE_OPTIONS`（空白区切り・無くてよい）:
 *     models=0,2   比べるモデル。0 が今のモデル、1〜3 が候補1〜3（`tripAiConfig.ts` の `PHOTO_PLACE_CANDIDATES` の順）。既定は全部
 *     from=16      並びの何枚目から使うか（続きを測るとき）。既定は 0
 *     agree        ほかの会社のモデルの利用の契約に、初めて呼ぶことで同意してよい（owner が決めたときだけ）
 *
 * - 画像は Wikimedia から2秒に1回、1本だけで取る（CLAUDE.md の決まり）。429 は `retry-after` のとおり待つ
 * - 費用は、1回の実行の全モデル合わせて素の額（1ドル 160円）で10円を越えないところで止める。AI は1枚に1回だけで、送り直さない
 * - 始めから15分で止め、そこまでの分の結果を出す（段の上限で切られて数が残らないのを避ける）
 * - AI の答え（場所の名前だけ）を `ANSWER` の行に出す。見せるのは公開の作例なので、だれの写真の中身も出ない
 * - 記録にモデルの名前を出さない（「候補1」と書く）。利用者の枠（`aiuse#`）には数えない
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { cleanJpeg } from "../api-user/src/photoPlaceJpeg";
import { photoPlaceRequest, readPlaces, replyText } from "../api-user/src/photoPlaceAi";
import {
    COST_SAFETY, GLOBAL_MONTH_COST_CAP, PHOTO_PLACE_CANDIDATES, PHOTO_PLACE_MAX_EDGE, PHOTO_PLACE_MAX_OUTPUT_TOKENS, PHOTO_PLACE_MODEL,
    PHOTO_PLACE_TIMEOUT_MS, TRIP_AI_REGION, USER_MONTH_COST_CAP, AI_LIMITS, estimateCost, type VisionModel,
} from "../api-user/src/tripAiConfig";
import { checkModel, readOptions } from "./lib/bedrock-model-check";
import { RULES, applyRule, indexByName, pickSamples, scoreOne, type Answer, type LedgerSpot, type Pick, type Sample, type Verdict } from "./lib/photo-place-score";

const read = <T>(name: string): T => JSON.parse(readFileSync(join(__dirname, "..", "content", name), "utf8")) as T;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** 1回の実行の費用の止め（1/1000 円。素の額で数える） */
const BUDGET = 10_000;
const GAP_MS = 2_000;
/** 並びの長さ。頭の80枚は前に測ったので、続き（from=80 から200枚）も測れるように延ばす（頭の並びは変わらない） */
const TOTAL = 280;
/** 時間の止め。1枚の取得で待つのは最大 約8分なので、Maintenance の段の上限（25分）の内に収まる */
const TIME_MS = 15 * 60_000;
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
/** 1モデルの1枚ぶん。`got` が null なら答えなかった */
type Answered = { got: Answer[]; seconds: number; input: number; output: number };
type Row = { pick: Pick; truth: LedgerSpot; by: Map<string, Answered> };
type Runner = { label: string; model: VisionModel; agreement: boolean; failed: number };

/** 素の額（1/1000 円）。口の数え方は、これの `COST_SAFETY` 倍 */
const plain = (r: Runner, input: number, output: number) => estimateCost(input, output, r.model.id) / COST_SAFETY;
/** 1枚で使いうるいちばん多い額（画像と頼みの文で 4,000 トークン、出力は上限いっぱい） */
const worst = (r: Runner) => plain(r, 4000, PHOTO_PLACE_MAX_OUTPUT_TOKENS);
const aws = (args: string[]): unknown =>
    JSON.parse(execFileSync("aws", [...args, "--region", TRIP_AI_REGION, "--output", "json"], { encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "ignore"] }));

function report(label: string, verdicts: Verdict[]): void {
    const n = (v: Verdict) => verdicts.filter((x) => x === v).length;
    const all = verdicts.length;
    console.log(`${label}（${all}枚）: 1つ目が当たり ${pct(n("first"), all)} / 出した中に当たり ${pct(n("first") + n("listed"), all)} / 空 ${pct(n("empty"), all)}`
        + ` / 市や県だけ合う ${pct(n("area"), all)} / 3km 以内の別の場所 ${pct(n("near"), all)} / もっともらしい間違い ${pct(n("wrong"), all)}`);
}

async function main() {
    const all: Runner[] = [{ ...PHOTO_PLACE_MODEL, agreement: false }, ...PHOTO_PLACE_CANDIDATES]
        .map(({ agreement, ...model }, i) => ({ label: i === 0 ? "今のモデル" : `候補${i}`, model, agreement, failed: 0 }));
    const options = readOptions(process.env.PHOTO_PLACE_OPTIONS ?? "", all.length);
    if (!options) { console.error("PHOTO_PLACE_OPTIONS の形が違います（例: models=0,2 from=16）"); process.exit(1); }

    const spots = read<LedgerSpot[]>("spots.json");
    const samples = read<Record<string, { samples: Sample[] }>>("spot-samples.json");
    const covers = new Set(Object.values(read<Record<string, { file?: string }>>("spot-images.json")).map((v) => v.file ?? ""));
    const picks = pickSamples(spots, samples, read<Record<string, number>>("spot-fame.json"), covers, TOTAL).slice(options.from);
    const byId = new Map(spots.map((s) => [s.spotId, s]));
    let runners = options.models.map((i) => all[i]);
    if (!process.argv.includes("--apply")) {
        for (const [i, p] of picks.entries()) console.log(`  ${options.from + i} ${p.where} ${p.fame} ${p.kind}  ${byId.get(p.spotId)!.name}  <-  ${p.file}`);
        console.log(`並び ${picks.length}枚、比べるモデル ${runners.map((r) => r.label).join("、")}`);
        console.log(`下見だけ（AI も画像も呼んでいません）。測るときは --apply。1回の実行は、全モデル合わせて ${BUDGET / 1000}円までで止めます`);
        return;
    }

    runners = runners.filter((r) => {
        const c = checkModel({ id: r.model.id, agreement: r.agreement }, aws, options.agree);
        console.log(`${r.label}: ${c.ok ? "比べる" : "外す"}（${c.note}）`);
        return c.ok;
    });
    const byName = indexByName(spots);
    const ai = new BedrockRuntimeClient({ region: TRIP_AI_REGION, maxAttempts: 1 });
    const rows: Row[] = [];
    let cost = 0, noImage = 0, used = 0;
    const started = Date.now();
    for (const pick of picks) {
        if (runners.length === 0) break;
        if (Date.now() - started > TIME_MS) { console.log("時間の止めに近づいたので、ここまでにします"); break; }
        if (cost + runners.reduce((s, r) => s + worst(r), 0) > BUDGET) { console.log("費用の止めに近づいたので、ここまでにします"); break; }
        used++;
        const url = samples[pick.spotId].samples.find((s) => s.file === pick.file)!.thumbUrl;
        const raw = await fetchImage(url);
        const jpeg = raw && (await prepare(raw).catch(() => null));
        if (!jpeg) { noImage++; continue; }
        const row: Row = { pick, truth: byId.get(pick.spotId)!, by: new Map() };
        for (const r of [...runners]) {
            const t = Date.now();
            try {
                const res = await ai.send(new ConverseCommand(photoPlaceRequest(jpeg.bytes, "ja", r.model)), { abortSignal: AbortSignal.timeout(PHOTO_PLACE_TIMEOUT_MS) });
                const input = res.usage?.inputTokens ?? 4000, output = res.usage?.outputTokens ?? PHOTO_PLACE_MAX_OUTPUT_TOKENS;
                cost += plain(r, input, output);
                row.by.set(r.label, { got: readPlaces(replyText(res), "ja"), seconds: (Date.now() - t) / 1000, input, output });
            } catch (e) {
                const name = (e as Error)?.name ?? "unknown";
                // 断られたら記録して次のモデルへ（ほかの道は探さない）
                const refused = ["AccessDeniedException", "ResourceNotFoundException"].includes(name);
                if (!refused) cost += worst(r);
                r.failed++;
                console.error(`${r.label}: 答えませんでした（${name}）`);
                if (refused || r.failed >= 3) {
                    runners = runners.filter((x) => x !== r);
                    console.error(`${r.label}: ${refused ? "この鍵かこのアカウントでは使えない" : "3回答えなかった"}ので、ここから外します`);
                }
            }
        }
        rows.push(row);
        // アプリの照合の決まりを、AI を呼び直さずに試せるように（公開の作例の、場所の名前だけ）
        for (const [label, x] of row.by) console.log(`ANSWER ${JSON.stringify({ label, spotId: pick.spotId, file: pick.file, truth: row.truth.name, got: x.got })}`);
    }

    // 残ったモデルの全部が答えた写真だけで比べる（同じ写真でそろえる）
    const same = rows.filter((row) => runners.length > 0 && runners.every((r) => row.by.has(r.label)));
    if (same.length === 0) { console.error("比べられる写真が1枚もありませんでした"); process.exit(1); }
    console.log(`\n同じ写真 ${same.length}枚で比べる（並びの ${options.from}〜${options.from + used - 1}。続きは from=${options.from + used}）。枚数が少ないので、1枚で ${Math.round(100 / same.length)}% 動く`);
    for (const r of runners) {
        const list = same.map((row) => ({ ...row, ...row.by.get(r.label)! }));
        console.log(`\n■ ${r.label}`);
        const verdicts = (l: typeof list) => l.map((x) => scoreOne(x.got, x.truth, byName));
        report("全部（AI の答えのまま）", verdicts(list));
        for (const key of ["where", "fame", "kind"] as const) {
            for (const v of new Set(list.map((x) => x.pick[key]))) report(`  ${v}`, verdicts(list.filter((x) => x.pick[key] === v)));
        }
        console.log("画面に出す条件ごと（「台帳に在る名前だけ」は、アプリの照合の近似。地図でも確かめる分は入っていない。試す場所は全部台帳に在るので、当たりは多めに出る）");
        for (const rule of RULES) {
            const shown = list.map((x) => applyRule(x.got, rule, byName));
            const mean = shown.flat().length / list.length;
            report(`  ${rule.ledger ? "台帳に在る名前だけ" : "照合なし"}、${rule.highOnly ? "high だけ" : "mid も"}、${rule.max}つまで、平均${mean.toFixed(1)}つ`, list.map((x, i) => scoreOne(shown[i], x.truth, byName)));
        }
        const secs = list.map((x) => x.seconds).sort((a, b) => a - b);
        const at = (q: number) => secs[Math.min(secs.length - 1, Math.floor(secs.length * q))].toFixed(1);
        console.log(`秒数: 真ん中 ${at(0.5)}秒、遅い方の1割 ${at(0.9)}秒、最大 ${at(1)}秒`);
        const input = list.reduce((s, x) => s + x.input, 0) / list.length, output = list.reduce((s, x) => s + x.output, 0) / list.length;
        const one = plain(r, input, output);
        const counted = one * COST_SAFETY;
        console.log(`費用: 1枚 素の額 約${(one / 1000).toFixed(3)}円、止めの数え方で 約${(counted / 1000).toFixed(3)}円（入力 ${Math.round(input)}、出力 ${Math.round(output)} トークン）`
            + `\n  全体の止め 月${GLOBAL_MONTH_COST_CAP / 1000}円で 約${Math.floor(GLOBAL_MONTH_COST_CAP / counted)}枚、1人の止め 月${USER_MONTH_COST_CAP / 1000}円で 約${Math.floor(USER_MONTH_COST_CAP / counted)}枚（ほかの AI を使わない場合）`
            + `\n  1人が月${AI_LIMITS.photo.free.month}枚を使い切ると 素の額 約${((one * AI_LIMITS.photo.free.month) / 1000).toFixed(1)}円、止めの数え方で 約${((counted * AI_LIMITS.photo.free.month) / 1000).toFixed(1)}円`);
    }
    console.log(`\nこの実行の費用: 素の額で 約${(cost / 1000).toFixed(2)}円${noImage ? `。画像を取れなかった ${noImage}枚` : ""}`);
}

main().catch((e) => { console.error("測れませんでした:", (e as Error)?.name); process.exit(1); });
