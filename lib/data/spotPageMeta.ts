// lib/data/spotPageMeta.ts
//
// **撮影地ページ（`/spots/<slug>`）と地域のページの title・description。**（2026-10-11）
//
// owner の方針（2026-10-11）「検索で見つけてもらう」「写真が無くても役立つ撮影ガイド」。
// 2026-10-22: GSC で実際に検索されている型（「〈名所〉 写真」「〈名所〉 撮影」「〈名所〉 撮影地」）に合わせ、
// title は名前＋「の写真と撮影の案内」＋地域、description は紹介文（`summary`・Wikipedia 由来）と押す理由（写真の枚数など）。
// 2026-12-05 判断: 「作例」は中の言葉なので、題にも説明にも出さない（CLAUDE.md「内部の言葉を利用者に見せない」）。
//
// 🔴 **書くのは事実だけ。** 載っていないもの（アクセス・駐車場は出典つきで数件しか無い）や、
// していない確認（「運営が調べた」——人が確かめたのは数件で、多くは AI 照合）を宣伝文に書かない。
//
// 2026-10-11 判断: 別の担当（`claude/spot-computed-guide`）が計算の撮影情報の要約を返す関数を作る。
// ここは `computed`（その要約の文）を受け取れる口だけ用意し、今は既存の事実だけで組み立てる。
// `spotSeo.ts`・`SpotGuidePage.tsx` と衝突しないよう、別のファイルに置いた。

import type { Spot } from "./spots";
import { isPublished, isVerified } from "../utils/spotGuide";
import { SEASON_JA } from "./spotTopics";
import { titleWidth } from "../utils/titleWidth";
import { descriptionTrialHead } from "./descriptionTrial";
import { spotTrialDescription } from "./searchTextTrial";

/** 地名の部分（日本は「県 市」、海外は「国 都市」——海外の州名より国名の方が検索に効く） */
export function spotWhere(spot: Pick<Spot, "region">): string {
    const r = spot.region;
    if (!r) return "";
    const overseas = r.country && r.country !== "日本";
    return (overseas ? [r.country, r.city] : [r.prefecture, r.city]).filter(Boolean).join(" ");
}

/**
 * title の長さの上限（全角で数える。半角は 0.5）。
 * 2026-10-22 判断: 検索の題に収まる **全角 30 前後**（33 まで）。サイト名（「 | Journey Photo」）は付けない
 * ——検索結果はサイト名を別の行に出すので、限られた字数を検索される語と「押す理由」に使う
 */
export const SPOT_TITLE_MAX = 33;

/** 全角換算の長さ（半角の英数・記号は 0.5）。テーマの頁の題も使うので `lib/utils/titleWidth.ts` に置いた */
export { titleWidth };

/** ページに在るもの（title・description の材料）。**数えたものだけ**を渡す */
export type SpotPageFacts = {
    /** 「光の時刻」の節に月ごとの表がある（`lightCalendar` が値を返した） */
    light?: boolean;
    /** 作例の枚数（**上の写真の列に入れる作例の枚数**・代表写真と同じ写真は除いたもの） */
    samples?: number;
    /** 代表写真がある。「写真N枚」（`spotPhotoCount`）は作例の数にこの1枚を足す */
    cover?: boolean;
    /**
     * 計算の撮影情報の要約（日の入りの方角・天の川の月）。撮影地ページが `spotSkyDescription(spot)` を渡す
     */
    computed?: string;
};

/**
 * 頁の上の写真の列に並ぶ枚数（代表写真＋作例）。説明の「写真N枚」はこの数（画面の「1 / N」と同じ）。
 * 2026-12-05 判断: それまでは作例だけを「作例N枚」と数えていた（代表写真を足すと作例の節の枚数と食い違ったため・
 * 2026-10-22）。作例の節は上の写真の列にまとめ済みで、「作例」の語も出さなくなったので、列の枚数にそろえた
 */
export function spotPhotoCount(facts: SpotPageFacts): number {
    return Math.max(0, facts.samples ?? 0) + (facts.cover ? 1 : 0);
}

/** ページに写真が1枚でもあるか（作例か代表写真）。無ければ title・description で「写真」と名乗らない */
export function spotHasPhotos(facts: SpotPageFacts): boolean {
    return spotPhotoCount(facts) > 0;
}

/**
 * 撮影地ページの title（**サイトの template を外した完全な形**・`title: { absolute }` に渡す）。
 *
 * 2026-10-22 判断（GSC で実際に検索されている型に合わせた）: 「〈名所〉 写真」「〈名所〉 撮影」
 * 「〈名所〉 撮影地」。名前のすぐ後に「の写真と撮影の案内」（2026-11-23・#701。それまでは
 * 「の写真と観光スポット情報」）、後ろに地域。
 * 2026-12-05 判断: 「｜作例6枚」を外した。「作例」は中の言葉で、「写真6枚」に替えると題に「写真」が2度出る。
 * 枚数は説明（`spotPageDescription`）の「写真N枚」で言う。
 *
 * **短くする規則**（全角 33 を超えたら上から順に試す。検索される語「写真」は最後まで落とさない）:
 *   1. 〇〇の見どころと写真、撮影の案内（県 市）  … 見どころ（`highlights`）がある頁だけ（2026-12-21）
 *   2. 〇〇の見どころと写真、撮影の案内           … 同。地域を落とす
 *   3. 〇〇の写真と撮影の案内（県 市）
 *   4. 〇〇の写真と撮影の案内                 … 地域を落とす
 *   5. 〇〇の写真                             … 名前そのものが長いとき（33 を超えてもこれ）
 * 写真が1枚も無いスポットは「写真」「撮影の案内」と名乗らない: 〇〇の観光スポット情報（県 市）→ 〇〇の観光スポット情報
 * 🔴 「撮りどき」は使わない（2026-10-22 owner: 検索語としてはよいが、ページの文章に出ると腹が立つ）
 */
export function spotPageTitle(
    spot: Pick<Spot, "name" | "region"> & Partial<Pick<Spot, "highlights">>,
    facts: SpotPageFacts = {},
): string {
    const where = spotWhere(spot);
    const fit = (cands: string[], last: string) => cands.find((t) => titleWidth(t) <= SPOT_TITLE_MAX) ?? last;
    if (!spotHasPhotos(facts)) {
        const head = `${spot.name}の観光スポット情報`;
        return fit([...(where ? [`${head}（${where}）`] : []), head], head);
    }
    // 2026-11-23（#701）: 「観光スポット情報」→「撮影の案内」。題の「撮影スポット」を「観光スポット」に替えた
    // 11-13 から順位が約11位 → 20〜22位に落ちた。検索語の約17%（表示）が「写真」「撮影」を含み「観光」は約3%。
    // 「撮影スポット」には戻さず、本文で使っている「撮影の案内」にする（「撮影地ガイド」は使わない語）。
    // 写真の無い頁は「撮影の案内」と名乗らず今のまま（上の分岐）
    const head = `${spot.name}の写真と撮影の案内`;
    // 2026-12-21 判断（札 #701、12/21 の検索の比較のあと・owner「出す」）: 見どころ（`highlights`）を載せている頁は
    // 「〇〇の見どころと写真、撮影の案内」。28日で表示は落ちる前より増えたが、クリック率は 2.6% → 1.3% のまま。
    // 検索される語「写真」「撮影」は残し、頁の「この観光スポットの魅力」の節に並ぶ見どころがあることを題で言う。
    // 収まらなければ地域を落とし、それでも収まらなければ今までの題に戻る
    const sights = (spot.highlights ?? []).length > 0 ? `${spot.name}の見どころと写真、撮影の案内` : "";
    return fit([
        ...(sights && where ? [`${sights}（${where}）`] : []),
        ...(sights ? [sights] : []),
        ...(where ? [`${head}（${where}）`] : []),
        head,
    ], `${spot.name}の写真`);
}

const SEASON_ORDER = ["spring", "summer", "autumn", "winter"] as const;

/**
 * 季節の案内が**閉鎖・運休・見学できない**ことを言っているか（2026-10-22 レビュー）。
 * そういう季節を「季節ごとの景色」に並べると、行けない季節を勧めることになる
 */
export function isClosureSeasonText(text: string): boolean {
    return /閉鎖|運休|休館|閉館|閉園|見学できない|見学できません|見学不可|通行止め|入れません|入場できません|立入禁止|立ち入り禁止/.test(text);
}

/**
 * description の長さ（文字数）。**2026-11-09 判断**: 約120字に収める。
 * 実測（ビルド前の台帳 3,555 頁）で 160 字超が 37%（最大 228）あり、検索結果で後ろが切れていた
 * （検索結果に出るのは PC で約 120〜160 字・スマホで約 100〜120 字）。
 * `SPOT_DESCRIPTION_TARGET` を超えない範囲で文を足し、**文の途中では切らない**。
 * 最初の紹介文だけで超える頁は `SPOT_DESCRIPTION_MAX` まで許し、それでも超えれば読点で区切る
 */
export const SPOT_DESCRIPTION_TARGET = 120;
export const SPOT_DESCRIPTION_MAX = 140;

const closeSentence = (t: string): string => (/[。.!?！？]$/.test(t) ? t : `${t}。`);

/** 「。」で文に分ける（区切りは文に残す）。空の文は捨てる */
function sentencesOf(text: string): string[] {
    return (text.match(/[^。！？!?]+[。！？!?]?/gu) ?? []).map((x) => x.trim()).filter(Boolean);
}

const len = (t: string): number => [...t].length;

/** 1文が `room` 字に収まらないとき、読点（、）で区切って「…」で終える。区切れる所が無ければ空 */
function clipAtComma(sentence: string, room: number): string {
    const head = [...sentence].slice(0, Math.max(0, room - 1)).join("");
    const i = Math.max(head.lastIndexOf("、"), head.lastIndexOf("，"));
    return i > 8 ? `${head.slice(0, i)}…` : "";
}

/**
 * 撮影地ページの description。頭に「〇〇の写真と撮影の案内。」（写真が無ければ「〇〇の観光スポット情報。」）、続けて**紹介文（`summary`）の最初の1文**、
 * 押す理由（写真の枚数・季節ごとの景色・光の表）、計算の要約、紹介文の残り（2026-11-11・#527 で順を変えた。
 * それまでは 2026-10-22 判断で押す理由を紹介文より前に置いていた）。
 * 季節は価値判断を含まない「季節ごとの景色」と言い、閉鎖・運休を書いた季節は並べない。
 * 写真が1枚も無いスポットは「写真」と名乗らない。
 * 下書きは頭に「【下書き・運営未確認】」（共有のプレビューで確認済みに見せない）
 *
 * **長さ（2026-11-09）**: 約120字（`SPOT_DESCRIPTION_TARGET`）。入れる優先は
 * 頭の1文 → 写真の枚数・案内の列挙 → 紹介文の最初の1文（必ず）→ 計算の要約（日の入りの方角・天の川）→ 紹介文の2文目以降。
 * 収まらない文は入れない（**文の途中で切らない**）。説明が薄い頁を水増しせず、無いものは書かない。
 * 書く順は 頭 → 紹介文の最初の1文 → 列挙 → 計算の要約 → 紹介文の残り（2026-11-11）
 */
export function spotPageDescription(
    spot: Pick<Spot, "name" | "summary" | "seasonalGuide" | "timeOfDayGuide"> & Partial<Spot>,
    facts: SpotPageFacts = {},
): string {
    const draft = isPublished(spot as Spot) ? "" : "【下書き、運営未確認】";
    // 2026-11-09（Web 入口ページ監査の案A）: 頭の言い方から「撮影地ガイド」を外した（`PlaceTermWordingTests`）。URL・識別子は変えない
    // 2026-11-23（#701）: 写真のある頁の頭は「〇〇の写真と撮影の案内。」（`spotPageTitle` の注記）。
    // 2026-12-21: 題は見どころのある頁で「〇〇の見どころと写真、撮影の案内」に替えたが、説明はここで変えない
    // （題の効き目だけを 2 週間後に Search Console で比べるため・札 #701）
    const lead = `${draft}${spotHasPhotos(facts) ? `${spot.name}の写真と撮影の案内。` : `${spot.name}の観光スポット情報。`}`;
    const parts: string[] = [];
    const n = spotPhotoCount(facts);
    if (n > 0) parts.push(`写真${n}枚`);
    const seasons = SEASON_ORDER.filter((k) =>
        spot.seasonalGuide?.some((g) => g.season === k && !isClosureSeasonText(g.text ?? "")));
    if (seasons.length) parts.push(`季節ごとの景色（${seasons.map((k) => SEASON_JA[k]).join("、")}）`);
    if (spot.timeOfDayGuide?.length) parts.push("時間帯ごとの撮り方");
    if (facts.light) parts.push("月ごとの日の出と日の入り、ゴールデンアワー");
    const list = parts.length ? `${parts.join("、")}。` : "";
    const computedRaw = facts.computed?.trim();
    const computed = computedRaw ? closeSentence(computedRaw) : "";
    const summaryRaw = spot.summary?.trim();
    const sums = summaryRaw ? sentencesOf(closeSentence(summaryRaw)) : [];

    // 説明文の実験の頁（札 #987・`descriptionTrial.ts`）: 頭 → 計算の要約 → 列挙 → 紹介文。目標に収まる文だけ足す
    const trial = descriptionTrialHead(`/spots/${spot.slug}`);
    if (trial) {
        return [computed, list, ...sums].reduce(
            (out, x) => (len(out) + len(x) <= SPOT_DESCRIPTION_TARGET ? out + x : out), `${draft}${trial}`);
    }

    // 題と説明の実験の頁（`searchTextTrial.ts`）: 台帳から書いた全文
    const text = draft ? undefined : spotTrialDescription(`/spots/${spot.slug}`, n);
    if (text) return text;

    let used = len(lead);
    // 1. 列挙（押す理由）。紹介文の最初の1文が入る余地を残すため、先に入れて超えるなら列挙を短くする
    let listOut = list;
    const first = sums[0] ?? "";
    if (listOut && first && used + len(listOut) + len(first) > SPOT_DESCRIPTION_MAX) {
        // 列挙と紹介の最初の1文が両方は入らない。件数・光の表だけの短い形に落とす
        const short = parts.filter((x) => x.startsWith("写真") || x.startsWith("月ごと"));
        listOut = short.length ? `${short.join("、")}。` : "";
        if (used + len(listOut) + len(first) > SPOT_DESCRIPTION_MAX) listOut = "";
    }
    used += len(listOut);
    // 2. 紹介文: 最初の1文は必ず（長すぎれば読点で区切る）。2文目以降は収まるときだけ
    const sumOut: string[] = [];
    if (first) {
        if (used + len(first) <= SPOT_DESCRIPTION_MAX) sumOut.push(first);
        else {
            const clipped = clipAtComma(first, SPOT_DESCRIPTION_MAX - used);
            if (clipped) sumOut.push(clipped);
        }
        used += len(sumOut.join(""));
    }
    // 3. 計算の要約: 紹介文の最初の1文の次の優先。目標に収まるときだけ
    const computedOut = computed && used + len(computed) <= SPOT_DESCRIPTION_TARGET ? computed : "";
    used += len(computedOut);
    // 4. 紹介文の2文目以降: 目標に収まるときだけ（文ごと）
    for (const sent of sums.slice(1)) {
        if (!sumOut.length || used + len(sent) > SPOT_DESCRIPTION_TARGET) break;
        sumOut.push(sent);
        used += len(sent);
    }
    // 2026-11-11（#527）: 書く順を 頭 → **紹介文の最初の1文** → 列挙 → 計算の要約 → 紹介文の残り に変えた。
    // GSC（過去3か月）で、10位以内に出ていても押されていない語に「〈名所〉とは」「〈名所〉 意味」「〈名所〉 場所」
    // 「〈名所〉 写真」が並び、検索結果に出る頭の約100字（スマホ）が全頁でほぼ同じ列挙（作例N枚、月ごとの日の出・…）
    // だった（3,555 頁で同じ形）。その名所が何か・どこにあるかに答える紹介文を名前のすぐ後に置き、列挙は後ろへ。
    // 入れる優先（何を入れるか）は変えていない
    const [firstOut, ...restOut] = sumOut;
    return `${lead}${firstOut ?? ""}${listOut}${computedOut}${restOut.join("")}`;
}

/**
 * 「内容をどう確かめたか」の1文（地域・索引のページの説明）。**実際の確認の仕方に合わせる**:
 *   - 公開の行が全部人の確認（`isVerified`）なら「運営が確かめています」
 *   - AI 照合の行が混ざれば「出典（Wikipedia など）と照らして確かめています（AI による照合を含む）」
 *   - 公開の行が無ければ空
 */
export function spotCheckedClaim(spots: readonly Spot[]): string {
    const published = spots.filter(isPublished);
    if (published.length === 0) return "";
    return published.every(isVerified)
        ? "内容は運営が確かめています。"
        : "内容は出典（Wikipedia など）と照らして確かめています（AI による照合を含む）。";
}
