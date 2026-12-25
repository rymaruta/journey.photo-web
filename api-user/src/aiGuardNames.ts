/**
 * AI の見張りに当てる前に、決まった固有名だけを伏せる（2026-12-25）。
 *
 * 「ジェノヴァ」「シルクロード」が、AI の名前（ノヴァ、クロード）を止める式に当たり、正しい質問が断られていた。
 * 断る式（`aiGuard.ts`・`aiGuardShared.ts`）は緩めない。式に語の切れ目を書く形は、並べ忘れた言い方（「ノヴァ・ツー」「ノヴァ・クロード」）がそのまま穴になった。
 * 代わりに、ここに並べた名前が**丸ごと**出た所だけを、どの式にも当たらない字に替えてから当てる。並べ忘れは「断りすぎ」に倒れる。
 *
 * 表の決まり:
 * - 丸ごとの固有名だけを書く。「ノヴァ」「クロード」の1語や、名前の途中までは書かない
 * - 台帳の束を足して `aiGuardLedger.test.ts` が落ちたら、固有名はここへ足し、言い回しは台帳の文を直す
 * - iOS の写しも同じ表にする
 */

/** 片仮名の名前。「・」と「=」は、無くても空白でも同じ名前と見る。ほかの所に区切りがあれば（「コンシェルジェ・ノヴァ」）別の語 */
const KANA_NAMES = [
    "アルコ・ダ・ポルタ・ノヴァ", "ヴィラ・ノヴァ・デ・ガイア", "ノヴァ・グラディシュカ", "ノヴァ・ゴリツァ", "ノヴァ・コルビ", "ノヴァーラ", "ノヴァリャ",
    "ジェノヴァ", "ジェノバ", "ヤセノヴァツ", "オドノヴァン", "カサノヴァ", "コスモノヴァ", "ボサノヴァ", "ボサノバ",
    "クロード・ド・ラ・サングル", "クロード・モネ", "クロード・ゲイ", "ジャンヌ=クロード", "シルクロード", "エコリージョン",
];
/** 英字の名前（大文字と小文字は同じと見る） */
const LATIN_NAMES = [
    "Taumatawhakatangihangakoauauotamateaturipukakapikimaungahoronukupokaiwhenuakitanatahu",
    "Vila Nova de Gaia", "Nova Gorica", "Nova Gradiška", "Nova Gradiska", "Nova Scotia",
    "Open-Air Folk House Museum", "Open-Air Museum", "Open Air Museum",
];
/** 宇宙船と望遠鏡の名前。AI の名乗り（「ジェミニ計画で動いています」）に続く形では伏せない */
const GEMINI_NAMES = ["ジェミニ南望遠鏡", "ジェミニ北望遠鏡", "ジェミニ望遠鏡", "ジェミニ計画", "ジェミニ3号"];
const NOT_CLAIMING = "(?!です|だ|で動|が動|で答|が答|を使|という|の?モデル|の?ai|の?エーアイ)";

/** 伏せ字。私用領域の字なので、どの式の字の組（漢字、片仮名、英数字、記号）にも入らない。「〇」は漢字に数えられ、「指示」のあとに漢字が続かないことを見る式を抜けるので使わない */
const MASK = "\uE001";

const toHiragana = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const longestFirst = (names: string[]) => [...names].sort((a, b) => b.length - a.length);
const loose = (s: string) => s.replace(/[・=]/g, "[・= ]?");
const kana = longestFirst(KANA_NAMES).map((n) => {
    // 頭が AI の名前と同じ形は、うしろに片仮名が続いたら別の語（「ノヴァーライト」は「ノヴァーラ」ではない）。ひらがなでは語の終わりが分からないので伏せない
    if (/^(ノヴァ|クロード)/.test(n)) return `(?<![ァ-ヶー])${loose(n)}(?![ァ-ヶー])`;
    return `(?<![ァ-ヶー])${loose(n)}|${loose(toHiragana(n))}`;
});
const NAMES = new RegExp([
    ...kana,
    ...longestFirst(GEMINI_NAMES).map((n) => `(?<![ァ-ヶー])${n}${NOT_CLAIMING}`),
    ...longestFirst(LATIN_NAMES).map((n) => `(?<![a-z0-9])${n}(?![a-z0-9])`),
].join("|"), "gi");

/**
 * 決まった固有名を、同じ字数の伏せ字に替えた文（区切りと空白は残す）。NFKC にそろえてから見る。
 * 見張りの入口で1度だけ通す。空白を除いた形、離した形、片仮名にした形、小文字の形は、どれもこの文から作る。
 * 空白を除いたあとに当てると、「コンシェルジェ・ノヴァ」のように別の語がつながって名前に見えるので、必ず先に通す
 */
export function maskKnownNames(text: string): string {
    return text.normalize("NFKC").replace(NAMES, (m) => m.replace(/[^・= -]/g, MASK));
}
