import type { Photo, LocalizedParagraphs } from "@/lib/data/photos";
import { isPlaceholderTitle } from "../../../lib/utils/photoTitle";

// **サーバーの上限と同じ数字を入れる。** 入れないと、超えた分は
// `sanitizeText` / `sanitizeTitle` が黙って切る——保存は成功したように見えて、
// あとで開くと末尾が無い。上限を告げる文言も出していなかった。
//
// 説明とタグには入れていない。タグはカンマ区切りの1入力で、上限は
// **タグ1つあたり** 50 なので、欄全体に入れると
// 「サーバーは受け付けるのに入力できない」が生まれる。
//
// 説明は**送る形で上限が変わる**ので、`maxLength` を1つ選べない
// （文字列＝全体2000字 / `{ja,en}`＝段落ごと2000字・50段落まで）。
// 英語説明を持つ写真では 2000 を入れると短すぎる。
// **ここは `describeOverLimit` が保存の前に告げる側で受けている。**
// **黙って切られる上限のうち、画面に出す先が無いもの。**
//
// すぐ上のコメントは「説明とタグに `maxLength` を入れない」理由を書いて
// いるが、それは**1件あたりの文字数**（タグ50字）の話。件数と全体量の
// 上限は別にあり、そちらは画面側に対応物も警告も無かった。
//
// **説明の上限は、送る形で変わる**（`sanitizeDescription`）:
//   文字列で送る       → **全体で 2000字**（段落数は一切見ない）
//   {ja:[],en:[]} で送る → 段落ごと2000字 かつ **50段落まで**
// `mergeLocalizedDescription` は、元の写真に英語説明が無ければ**文字列を
// そのまま返す**。日本語だけの写真（このサイトの大半）は文字列経路。
//
// **一度ここを取り違えた。** 文字列経路にも50段落が効くと思い込んで
// 「50段落まで」と警告を出したが、文字列では段落数を見ていないので
// **ほぼ常に誤報**で、しかも本物の上限（全体2000字）は野放しのままだった
// ——直したかった形をそのまま残して、嘘の警告を足していた。
//
// 入力は塞がない（塞ぐと「サーバーは受け付けるのに入力できない」に倒れる）。
// **送る形を見てから、その形に効く上限だけ**を告げる。値は
// `api-user/src/sanitize.ts` と対で、`scripts/__tests__/limitParity.test.ts`
// がずれを止める。
export const TAGS_MAX = 30;
export const TAG_LEN_MAX = 50;
const DESC_PARAGRAPHS_MAX = 50;
const DESC_STRING_MAX = 2000;

// title/description は string か {ja,en}/{ja:[],en:[]} の両対応。
// 編集欄は日本語だけを扱うが、保存時に英語側を残す（消すと JSON-LD と
// sr-only の英語併記まで失われるため）。
//
// **旧い既定値の「無題」/ Untitled は入力欄に入れない**（題なし＝空の欄）。入れると、
// 本人は自分で付けた題だと思ってそのまま保存し、「無題」が題として残り続ける
// （サーバーは題の無い投稿に `{ ja: "無題" }` を入れていた・`photoTitle.ts`）
export function titleToText(t: Photo["title"]): string {
    if (!t) return "";
    const keep = (v: unknown) => (typeof v === "string" && !isPlaceholderTitle(v) ? v : "");
    if (typeof t === "string") return keep(t);
    const o = t as Record<string, unknown>;
    return keep(o.ja) || keep(o.en);
}
/**
 * その項目が「英語しか無い」状態か。
 *
 * `titleToText` は `ja || en` なので、日本語が無い写真を開くと**英語が
 * 日本語欄に入る**。そのまま保存すると、英語がそのまま日本語タイトルとして
 * 定着する（本人は「元からこう入っていた」と思っている）。欄を空にすると
 * 中身が画面から見えなくなり、英語を消す手段はどこにも無いので、
 * **見せたうえで注記する**。
 */
export function isEnglishOnly(v: Photo["title"] | Photo["description"], isTitle = false): boolean {
    if (!v || typeof v === "string") return false;
    const o = v as Record<string, unknown>;
    // **`titleToText` / `descToText` と同じ数え方にする。** あちらは
    // `o.ja || o.en` で、空白だけの `ja` は truthy なので**日本語として
    // 採用される**。ここだけ `trim()` して見ていたので、欄には空白が
    // 入っているのに「英語しか持っていません」という**事実と違う注記**が
    // 出ていた。
    // 題の「無題」は無いものとして数える（`titleToText` が欄に入れないのと同じ）
    const has = (x: unknown) => (Array.isArray(x) ? x.length > 0
        : typeof x === "string" && x.length > 0 && !(isTitle && isPlaceholderTitle(x)));
    return !has(o.ja) && has(o.en);
}

export function descToText(d: Photo["description"]): string {
    if (!d) return "";
    if (typeof d === "string") return d;
    const o = d as LocalizedParagraphs;
    const arr = o.ja && o.ja.length ? o.ja : o.en;
    return Array.isArray(arr) ? arr.join("\n") : "";
}

/**
 * 日本語だけ差し替え、英語側は元のまま残す。
 *
 * **ただし日本語を空にしたら、英語ごと消す。** 残していた頃は
 * `{ en: "Morning Sea" }` が保存され、表示は `getLocalized` の
 * フォールバックで**英語が出た**（`lib/data/photos.ts`。日本語が無ければ
 * 英語に落ちる）。消したつもりの説明が英訳のまま出続けるので、
 * 個人情報を消す目的だと実害になる。しかも**英語を編集・削除する画面は
 * どこにも無い**（この画面も /admin/edit も日本語欄しか描かない）ので、
 * 利用者には直す手段が無かった。
 *
 * 言語切替の UI は `6d72bfb` で削除済み。英語が出るのは
 * **写真ページの `sr-only` ブロックと、JSON-LD の `alternateName`（題）だけ**
 * ——説明の日英併記は JSON-LD からも画像サイトマップからも外した
 * （`8644e451`）。「消した」の方を優先する、の判断は変わらない。
 */
export function mergeLocalizedTitle(original: Photo["title"], ja: string): Photo["title"] {
    if (!ja) return "";   // 空にした＝消したい（サーバーは空を REMOVE に倒す）
    const rawEn = original && typeof original === "object" ? (original as Record<string, string>).en : undefined;
    // 旧い既定値の "Untitled" は英語の題として持ち越さない
    const en = rawEn && !isPlaceholderTitle(rawEn) ? rawEn : undefined;
    if (!en) return ja;
    return { ja, en };
}

/**
 * サーバーが黙って切る分があれば、その文言を返す（無ければ null）。
 *
 * **送る形に効く上限だけを見る。** 文字列は全体2000字（段落数は見ない）、
 * 配列は50段落。`api-user/src/sanitize.ts` の `sanitizeDescription` と対。
 */
export function describeOverLimit(
    tags: string[] | undefined,
    description: Photo["description"] | undefined,
    isJa: boolean,
): string | null {
    const say = (ja: string, en: string) =>
        isJa ? `${ja}。超えた分は保存されません` : `${en}. The rest won't be saved`;

    if (tags && tags.length > TAGS_MAX) {
        return say(`タグは${TAGS_MAX}個までです（${tags.length}個）`,
            `Up to ${TAGS_MAX} tags (${tags.length})`);
    }
    // **タグ1つの長さも切られる。** 件数（30）だけ見ていたので、長いタグを
    // 1つ書くと**警告なしで 50 字に切られていた**（`sanitizeTags` の
    // `truncate(..., 50)`）。欄には `maxLength` を置けない——上限は
    // **タグ1つあたり**で、カンマ区切りの1入力に当てると
    // 「サーバーは受け付けるのに入力できない」に倒れる。
    // だから「黙って切られる上限のうち、画面に出す先が無いもの」として
    // ここで告げる（件数・説明の文字数と同じ扱い）
    if (tags) {
        const longest = tags.reduce((n, t) => Math.max(n, t.trim().length), 0);
        if (longest > TAG_LEN_MAX) {
            return say(`タグ1つは${TAG_LEN_MAX}字までです（${longest}字）`,
                `Up to ${TAG_LEN_MAX} characters per tag (${longest})`);
        }
    }
    if (typeof description === "string") {
        if (description.trim().length > DESC_STRING_MAX) {
            return say(`説明は${DESC_STRING_MAX}字までです（${description.trim().length}字）`,
                `Up to ${DESC_STRING_MAX} characters (${description.trim().length})`);
        }
    } else if (description && typeof description === "object" && !Array.isArray(description)) {
        const ja = Array.isArray(description.ja) ? description.ja : [];
        if (ja.length > DESC_PARAGRAPHS_MAX) {
            return say(`説明は${DESC_PARAGRAPHS_MAX}段落までです（${ja.length}段落）`,
                `Up to ${DESC_PARAGRAPHS_MAX} paragraphs (${ja.length})`);
        }
        // **段落ごとの文字数も切られる。** 件数だけ見ていたので、英語説明を
        // 持つ写真で長い段落を1つ書くと**警告なしで黙って切られた**
        // ——同じ文章でも、英語を持たない写真（文字列経路）なら
        // 「2000字までです」と出る。**写真によって言ったり言わなかったり**
        // していた。「効く上限を見ていなかった」の残り半分。
        const longest = ja.reduce((n, p) => Math.max(n, p.trim().length), 0);
        if (longest > DESC_STRING_MAX) {
            return say(`説明は1段落${DESC_STRING_MAX}字までです（${longest}字）`,
                `Up to ${DESC_STRING_MAX} characters per paragraph (${longest})`);
        }
    }
    return null;
}

/** 説明も同様。日本語を空にしたら英語ごと消す */
export function mergeLocalizedDescription(original: Photo["description"], ja: string): Photo["description"] {
    const lines = ja.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return "";
    const en = original && typeof original === "object" && !Array.isArray(original)
        ? (original as LocalizedParagraphs).en
        : undefined;
    if (!en || en.length === 0) return ja;
    return { ja: lines, en };
}
