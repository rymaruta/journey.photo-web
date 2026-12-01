/**
 * 顔写真の無い人の顔に置く**名前の頭文字**（2026-12-01 owner「推奨でお願い」・案の頁「顔写真が無い人の顔」の案A）。
 *
 * 決め方は**アプリの `FaceInitial`（`Sources/JourneyPhoto/Features/Common/FaceInitial.swift`）と同じ答え**。
 * 同じ入力の表（`lib/utils/__tests__/faceInitial.cases.json`、アプリは `Tests/Fixtures/face-initials.json`）を両方の試験に置いている。
 * - 表示名の最初の1字（書記素で1字。絵文字や記号で始まる名前は、その1字をそのまま）
 * - 表示名が無ければ、@ユーザー名の最初の1字
 * - どちらも、ラテン文字などは大文字にする（大文字にすると2字になる字は、そのまま）
 * - 前の空白と見えない字（ゼロ幅の空白など）と、頭の「@」「＠」は飛ばす（表示名に @ を付ける人がいる）
 * - 濁点が分かれた字（か＋U+3099）は1字にまとめて返す（NFC。分かれたままだと崩れて出る）
 * - 名前の代わりに入る言葉（`PLACEHOLDER_NAMES`）は名前として扱わない
 * - どちらも無ければ null（今の人型のまま）。**退会した人は呼ぶ側が名前を渡さない**
 */

/**
 * 名前の代わりに入る言葉。サーバーがコメント、お知らせ、メッセージの名前の欄に入れるもの
 * （`api-user/src/notify.ts` の `DEFAULT_NAME`、`DELETED_USER_NAME`）と、アプリと Web が名前の無い人に出す言い換え。
 * 頭文字にすると、名前の無い人がみんな「名」や「ユ」になる
 */
export const PLACEHOLDER_NAMES: ReadonlySet<string> = new Set([
    "名前未設定さん", "退会したユーザー", "ユーザー", "メンバー", "User", "Deleted user", "A member",
]);

/** 顔の丸の直径に対する字の大きさの比（案の頁: 72pt で約 30、32pt で約 14）。アプリも同じ比 */
export const FACE_INITIAL_SIZE_RATIO = 0.42;

const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

function graphemes(text: string): string[] {
    if (segmenter) return Array.from(segmenter.segment(text), (s) => s.segment);
    return Array.from(text);
}

/** 書記素の中が空白と見えない字（書式の字、制御の字）だけか */
const INVISIBLE = /^[\s\p{Cf}\p{Cc}]+$/u;

/** 頭に付いていても飛ばす字（半角と全角の @） */
const AT_SIGNS: ReadonlySet<string> = new Set(["@", "＠"]);

/** 前の空白、見えない字、頭の @ を飛ばした、最初の1字（書記素） */
function firstCharacter(text: string): string | null {
    const chars = graphemes(text);
    let i = 0;
    while (i < chars.length && (INVISIBLE.test(chars[i]) || AT_SIGNS.has(chars[i]))) i++;
    return chars[i] ?? null;
}

/** 大文字にする。**1字のままのときだけ**（「ß」は「SS」の2字になるので、そのまま）。返す字は NFC にまとめる */
function upper(c: string): string {
    const one = c.normalize("NFC");
    const up = one.toUpperCase();
    return graphemes(up).length === 1 ? up : one;
}

export function faceInitial(displayName?: string | null, username?: string | null): string | null {
    if (displayName != null && !PLACEHOLDER_NAMES.has(displayName.trim())) {
        const first = firstCharacter(displayName);
        if (first) return upper(first);
    }
    if (username != null) {
        const first = firstCharacter(username);
        if (first) return upper(first);
    }
    return null;
}
