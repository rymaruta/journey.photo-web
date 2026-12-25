import TERMS from "./data/blockedTerms.json";
import { jsonError } from "./http";

/**
 * 投稿される前に、ひどい言葉を止める（App Store の審査 1.2「不適切な物を取り除く仕組み」）。
 *
 * それまでは通報とブロックだけで、保存の前の判定が無かった。利用者が書いて他人に見える文
 * （コメント・写真の題と説明・プロフィール・DM・ストーリーの文と返信・旅行プランの会話など）を
 * 保存する口は、保存の前に `rejectBlockedText(...)` を通す。当たったら保存せずに
 * **400 `{ error, code: "content_rejected", matched }`** を返す（アプリは `code` で見分け、
 * `matched` で当たった言葉を見せて、利用者が直せるようにする）。
 *
 * - **費用0円。** AWS の有料の判定（Rekognition・Comprehend）は使わない。言葉の一覧
 *   （`data/blockedTerms.json`）との突き合わせだけ
 * - 当てる前に `normalize` で形をそろえる: NFKC（全角英数と半角カナをそろえる）、小文字、
 *   カタカナをひらがなへ、見えない字と制御文字を落とす
 * - **日本語**（`ja`）は、文を語に分け（`Intl.Segmenter`）、一覧の語が**語の境目から始まる**ときだけ当てる。
 *   かなで終わる語は、終わりも語の境目にそろうときだけ（「寒すぎて死ねる」は当てない）。漢字で終わる語
 *   （「ぶっ殺」など）は語の頭なので、後ろに続いてよい。`jaNotAfterKanji` の語は、すぐ前が漢字なら当てない
 *   （「滞在中出して」の「中」は「〜のあいだ」）。`allow` の語（パチンコ・グレイプなど）は先に伏せる
 * - **空白や記号は消さない。** 2026-11-26〜12-01 は空白と記号を全部消して部分一致で探していたため、
 *   語のつなぎ目にまたがって当たり（「キレイ プール」→レイプ、「雰囲気違い」→気違い、「滞在中出して」→中出し）、
 *   ふつうの投稿・ストーリー・コメントを断っていた（journey.photo-ios の「投稿できない」）。
 *   詰めるのは「レ イ プ」「死・ね」のように**1字ずつ区切った並び**だけ
 * - **英語**（`en`）は単語の並びで当てる（Scunthorpe・Essex・cocktail は当たらない）。
 *   `@`→a・`$`→s と、字を含む語の中の数字（0→o・1→i・3→e・4→a・5→s・7→t）を読み替える。
 *   `enNotHashtag` の語は、ハッシュタグ（`#fck` はサッカーのクラブの略）のときは当てない
 */

const KATA_START = 0x30a1;
const KATA_END = 0x30f6;

/** 見えない字（ゼロ幅・方向制御・ソフトハイフン）と制御文字 */
const INVISIBLE_OR_CONTROL = /[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

/** NFKC・小文字・見えない字を落とす。カタカナは残す（語に分けるとき、カタカナのほうが正しく分かれる） */
function fold(s: string): string {
    return s.normalize("NFKC").toLowerCase().replace(INVISIBLE_OR_CONTROL, "");
}

/** カタカナ→ひらがな。1字を1字に替えるので、長さと位置は変わらない */
function kataToHira(s: string): string {
    let out = "";
    for (const ch of s) {
        const c = ch.codePointAt(0)!;
        out += c >= KATA_START && c <= KATA_END ? String.fromCodePoint(c - 0x60) : ch;
    }
    return out;
}

/** 形をそろえる（小文字・NFKC・カタカナ→ひらがな・見えない字を落とす） */
export function normalize(s: string): string {
    return kataToHira(fold(s));
}

/** 字・数字の外（空白・記号・句読点・絵文字）。語と語の区切り */
const SEPARATOR = /([^\p{L}\p{N}\p{M}]+)/u;

/**
 * 1字ずつ区切った並び（「レ イ プ」「死・ね」「f u c k」）だけを詰める。
 * 区切りの両側がどちらも1字のときだけ区切りを消す。語と語のあいだの区切りは残す。
 * 詰めるものが無ければ null。
 */
export function joinSpacedLetters(s: string): string | null {
    const parts = s.split(SEPARATOR);
    if (parts.length < 3) return null;
    const isOne = (w: string) => [...w].length === 1;
    let out = parts[0];
    let changed = false;
    for (let i = 1; i + 1 < parts.length; i += 2) {
        if (isOne(parts[i - 1]) && isOne(parts[i + 1])) changed = true;
        else out += parts[i];
        out += parts[i + 1];
    }
    return changed ? out : null;
}

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t" };

type EnToken = { word: string; hashtag: boolean };

/** 英語の単語の並び。`'` は語を分ける（i'll → i ll）。`#` で始まる語はハッシュタグとして印を付ける */
function tokens(s: string): EnToken[] {
    const t = s.replace(/@/g, "a").replace(/\$/g, "s");
    return [...t.matchAll(/(#?)([a-z0-9]+)/g)].map((m) => ({
        word: /[a-z]/.test(m[2]) ? m[2].replace(/[013457]/g, (d) => LEET[d]) : m[2],
        hashtag: m[1] === "#",
    }));
}
const words = (s: string) => tokens(s).map((t) => t.word);

type JaTerm = { text: string; openEnd: boolean; notAfterKanji: boolean };

const HAN = /\p{Script=Han}/u;
const OPEN_END = new Set((TERMS.jaOpenEnd as string[]).map(normalize));
const NOT_AFTER_KANJI = new Set((TERMS.jaNotAfterKanji as string[]).map(normalize));
const JA_TERMS: readonly JaTerm[] = [...new Set((TERMS.ja as string[]).map(normalize).filter(Boolean))]
    .map((text) => ({
        text,
        // 漢字で終わる語（ぶっ殺・住所晒・朝鮮人は死）と `jaOpenEnd` の語は語の頭。後ろに続いてよい
        openEnd: HAN.test([...text].pop()!) || OPEN_END.has(text),
        notAfterKanji: NOT_AFTER_KANJI.has(text),
    }));
const JA_ALLOW: readonly string[] = [...new Set((TERMS.allow as string[]).map(normalize).filter(Boolean))]
    // 長い語から伏せる（短い語が先に一部だけ伏せて、長い語が見つからなくなるのを避ける）
    .sort((a, b) => b.length - a.length);
const EN_TERMS: readonly (readonly string[])[] = (TERMS.en as string[])
    .map((w) => words(normalize(w)))
    .filter((t) => t.length > 0);
const EN_NOT_HASHTAG = new Set((TERMS.enNotHashtag as string[]).map((w) => normalize(w)));

/** 一覧の語数（報告と試験に使う） */
export const BLOCKED_TERM_COUNTS = { ja: JA_TERMS.length, en: EN_TERMS.length, allow: JA_ALLOW.length };

/** 同じ字が3つ以上続くのを1つに縮めた形も見る（fuuuuck → fuck は見ない。fuckkkk → fuck は見る） */
const squeeze = (w: string) => w.replace(/(.)\1{2,}/g, "$1");

function findEnglish(folded: string): string | null {
    const toks = tokens(folded);
    if (toks.length === 0) return null;
    for (const squeezed of [false, true]) {
        const ws = squeezed ? toks.map((t) => squeeze(t.word)) : toks.map((t) => t.word);
        for (const term of EN_TERMS) {
            if (term.length > ws.length) continue;
            outer: for (let i = 0; i + term.length <= ws.length; i++) {
                for (let j = 0; j < term.length; j++) {
                    if (ws[i + j] !== term[j]) continue outer;
                }
                if (term.length === 1 && toks[i].hashtag && EN_NOT_HASHTAG.has(term[0])) continue;
                return term.join(" ");
            }
        }
    }
    return null;
}

const SEGMENTER = new Intl.Segmenter("ja", { granularity: "word" });

/** 語の境目の位置（UTF-16 の位置）。文の頭と終わりも含む */
function wordBoundaries(s: string): Set<number> {
    const b = new Set<number>([0, s.length]);
    for (const { index, segment } of SEGMENTER.segment(s)) {
        b.add(index);
        b.add(index + segment.length);
    }
    return b;
}

/** `folded` は NFKC・小文字にした文（カタカナのまま）。当たったら、その部分（利用者の書いた形）を返す */
function findJapanese(folded: string): string | null {
    let hira = kataToHira(folded);
    // ふつうの語を同じ長さの「\u0000」で伏せる（位置を変えない。「\u0000」は一覧の語に現れない）
    for (const a of JA_ALLOW) {
        if (hira.includes(a)) hira = hira.split(a).join("\u0000".repeat(a.length));
    }
    let bounds: Set<number> | null = null;
    for (const t of JA_TERMS) {
        for (let i = hira.indexOf(t.text); i >= 0; i = hira.indexOf(t.text, i + 1)) {
            bounds ??= wordBoundaries(folded);
            const end = i + t.text.length;
            if (!bounds.has(i)) continue;
            if (!t.openEnd && !bounds.has(end)) continue;
            if (t.notAfterKanji && i > 0 && HAN.test(String.fromCodePoint(folded.codePointAt(i - 1)!))) continue;
            return folded.slice(i, end);
        }
    }
    return null;
}

function findInFolded(folded: string): string | null {
    return findJapanese(folded) ?? findEnglish(folded);
}

/** 1つの文の中で当たった言葉（NFKC・小文字にした形）。当たらなければ null */
export function findBlockedText(s: string): string | null {
    if (typeof s !== "string" || s.length === 0) return null;
    const folded = fold(s);
    const hit = findInFolded(folded);
    if (hit) return hit;
    const joined = joinSpacedLetters(folded);
    return joined ? findInFolded(joined) : null;
}

/** 1つの文がひどい言葉を含むか */
export function containsBlockedText(s: string): boolean {
    return findBlockedText(s) !== null;
}

/**
 * 値の中の文字列を全部見て、最初に当たった言葉を返す（配列・オブジェクトの中も。言語ごとの `{ ja, en }` の題や、
 * タグの配列、ストーリーの文の配列をそのまま渡せる）。深さと数に上限を付ける。
 */
export function findBlockedTextIn(...values: unknown[]): string | null {
    let budget = 2000;
    const walk = (v: unknown, depth: number): string | null => {
        if (budget-- <= 0) return null;
        if (typeof v === "string") return findBlockedText(v);
        if (depth > 5 || v === null || typeof v !== "object") return null;
        const items = Array.isArray(v) ? v : Object.values(v as Record<string, unknown>);
        for (const it of items) {
            const hit = walk(it, depth + 1);
            if (hit) return hit;
        }
        return null;
    };
    for (const v of values) {
        const hit = walk(v, 0);
        if (hit) return hit;
    }
    return null;
}

/** 値の中の文字列のどれかがひどい言葉を含むか */
export function anyBlockedText(...values: unknown[]): boolean {
    return findBlockedTextIn(...values) !== null;
}

export const CONTENT_REJECTED_CODE = "content_rejected";
export const CONTENT_REJECTED_MESSAGE = "不適切な言葉が含まれているため、保存できませんでした。言葉を変えてもう一度お試しください";

/** `sanitizeExif` が文字のまま保存する欄。画面が送るのは数字や機種名だが、口としては100字までの自由な文を書ける */
const EXIF_TEXT_KEYS = ["camera", "lens", "aperture", "exposure", "focalLength", "whiteBalance", "imageSize", "dateTimeOriginal"];

/**
 * 写真の `exif` のうち、言葉の判定に渡す値（文字の欄の全部。写真の頁に出る）。
 * **`stored` から変わった項目だけ**を返す（保存済みの文で、関係の無い保存まで断らない）。新しい保存では `stored` を渡さない。
 * `next` は保存する形（`sanitizeExif` のあと）を渡す
 */
export function changedExifText(next: unknown, stored?: unknown): string[] {
    const at = (v: unknown, k: string): unknown => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined);
    return EXIF_TEXT_KEYS
        .map((k) => [at(next, k), at(stored, k)])
        .filter((p): p is [string, unknown] => typeof p[0] === "string" && p[0] !== p[1])
        .map(([v]) => v);
}

/**
 * 当たったら 400 `content_rejected` の応答、当たらなければ null。
 * 本文は `{ error, code: "content_rejected", matched }`。`matched` は当たった言葉（利用者が直せるように見せる）
 */
export function rejectBlockedText(...values: unknown[]) {
    const matched = findBlockedTextIn(...values);
    if (matched === null) return null;
    return jsonError(400, CONTENT_REJECTED_MESSAGE, CONTENT_REJECTED_CODE, { matched });
}
