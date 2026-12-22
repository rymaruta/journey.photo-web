import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import TERMS from "../data/blockedTerms.json";
import {
    containsBlockedText, anyBlockedText, normalize, rejectBlockedText, BLOCKED_TERM_COUNTS, changedExifText,
    CONTENT_REJECTED_CODE, findBlockedText, findBlockedTextIn, joinSpacedLetters,
} from "../contentFilter";
import { sanitizeExif } from "../sanitize";

/**
 * 投稿の前の言葉の判定（App Store の審査 1.2・`contentFilter.ts`）。
 *
 * 縛ること:
 *  1. 一覧の語は全部当たる（一覧に足した語が、正規化のせいで当たらなくなっていないか）
 *  2. 全角・半角・大文字・カタカナとひらがな・間の空白や記号・見えない字の違いでは逃げられない
 *  3. **ふつうの文（地名・食べ物・日常の言い回し）では当たらない**。語と語のつなぎ目にまたがっては当てない
 *     （2026-12-01「投稿できない」: 「キレイ プール」がレイプ、「雰囲気違い」が気違いに当たっていた）
 *  4. 一覧の語ごとに「断る文」と「通す文」の組がある（語を足したら組も足す）
 *  5. 当たったら 400 `content_rejected` と、当たった言葉 `matched`
 */

describe("normalize", () => {
    it("全角英数を半角に、大文字を小文字に、カタカナをひらがなにそろえる", () => {
        expect(normalize("ＦＵＣＫ")).toBe("fuck");
        expect(normalize("キチガイ")).toBe("きちがい");
        expect(normalize("ｷﾁｶﾞｲ")).toBe("きちがい");
    });
    it("見えない字を落とす", () => {
        expect(normalize("死\u200Bね")).toBe("死ね");
    });
});

describe("一覧の語は全部当たる", () => {
    it.each(TERMS.ja as string[])("ja: %s", (w) => {
        expect(containsBlockedText(w)).toBe(true);
        expect(containsBlockedText(`きれいな写真だけど${w}って思った`)).toBe(true);
    });
    it.each(TERMS.en as string[])("en: %s", (w) => {
        expect(containsBlockedText(w)).toBe(true);
        expect(containsBlockedText(`Nice photo but ${w}.`)).toBe(true);
    });
    it("語数", () => {
        expect(BLOCKED_TERM_COUNTS.ja).toBeGreaterThanOrEqual(50);
        expect(BLOCKED_TERM_COUNTS.en).toBeGreaterThanOrEqual(50);
    });
});

describe("書き方を変えても当たる", () => {
    it.each([
        "死ね", "死 ね", "死・ね", "死　ね", "死\u200Bね",
        "ｷﾁｶﾞｲ", "きちがい", "キチガイ",
        "ＦＵＣＫ ＹＯＵ", "Fuck", "F*U*C*K? no: fuck!!", "fuckkkk", "f u c k は当たらないが fucking は当たる",
        "a$$hole", "b1tch", "sh1t head nigg4",
        "go kill yourself", "I'll kill you", "KYS",
        "ぶっ殺すぞ", "ころすぞ", "パパ活しませんか",
    ])("%s", (s) => {
        expect(containsBlockedText(s)).toBe(true);
    });
});

describe("ふつうの文では当たらない（誤検出）", () => {
    it.each([
        // 地名
        "京都の清水寺", "渋谷のスクランブル交差点", "北海道の死海みたいな湖", "那須の殺生石", "大阪の新世界",
        "Scunthorpe", "Essex and Middlesex", "Penistone station", "Cumbria", "Nigeria", "the Niger River", "Bangkok",
        "Sussex Downs", "Dickens' London", "Hancock Park", "Matsushima bay",
        // 食べ物
        "ホモ牛乳", "お釜で炊いたご飯", "釜めし", "おかまめし", "シナモンロール", "苦〜い抹茶", "にがーいコーヒー",
        "cocktail bar", "shitake mushrooms", "spicy ramen", "a raccoon in the park", "grape juice",
        // 日常の言い回し
        "わたしね、この景色が好き", "おかしな人だね", "まちがいじゃないよ", "たろうくんに会った", "田中氏ね、この写真は",
        "パチンコ屋の前で", "ぱちんこ", "グレイプバインのライブ", "ディスプレイプロ", "プレイプレイス", "行き違いになった",
        "ゆきちがいで会えなかった", "ちょんまげ", "チョンマゲ", "土人形の工房", "池沼のほとりで", "ヒューマンコメディ",
        "ロマンコースの夜景", "必殺技", "不死身の桜", "消しゴム", "死ぬほど美味しい", "死んだように眠った",
        "classic car", "assistant", "pass the class", "Japan travel", "Japanese garden", "cockpit view", "therapist",
        "food porn", "rape blossom fields", "kill time in the cafe", "this view will kill you",
        "4k 60fps", "f/2.8 1/250s ISO100", "",
    ])("%s", (s) => {
        expect(containsBlockedText(s)).toBe(false);
    });
});

describe("語と語のつなぎ目にまたがっては当てない（2026-12-01 投稿できない）", () => {
    it.each([
        // レイプ
        "とてもキレイ プールが最高", "雪がキレイ　プリンスホテル", "夕日がきれいプチ旅行", "キレイ✨プラネタリウム",
        "キレイ、プロが撮ったみたい", "ステーキレイプレート", "雨の日にきれいプール", "キレイプリン", "テレビがキレイプログラム",
        "きれい！ぷかぷか浮かぶ", "ファインダー越しの景色、キレイ 。プロみたい",
        // 気違い
        "昼と夜で雰囲気違いすぎ", "空気違い", "天気違いで別の景色", "人気違いすぎ",
        // 中出し
        "滞在中出してもらった料理", "背中出し", "背中出しコーデ", "途中出しの資料", "一日中出しっぱなし", "旅行中出した写真",
        // 死ね
        "寒すぎて死ねる", "必死ねー", "最強寒波で死ねる", "楽しすぎて死ねる", "必死ねばいいってもんじゃない",
        // そのほか
        "ぶっころっけ", "支援交流会", "防犯すぞ", "共犯してやる", "朝鮮人は死ぬほど辛いものが好き",
        "JAP trip", "JAP/ENG", "Japan trip", "sunset #fck", "#FCK", "go diet",
    ])("%s", (s) => {
        expect(findBlockedText(s)).toBeNull();
    });
});

/**
 * 一覧の語ごとの組。`ng` は一覧の意図どおりの使い方（断る）、`ok` は同じ字を含む・近いふつうの文（通す）。
 * `ok` は、なるべくその語の字をそのまま含む文にする（語の境目で見分けていることを縛る）
 */
const JA_PAIRS: Record<string, { ng: string[]; ok: string[] }> = {
    "死ね": { ng: ["お前死ね", "まじで死ねよ", "この写真を撮ったやつ死ね", "死・ね"], ok: ["寒すぎて死ねる", "必死ねー"] },
    "死ねばいい": { ng: ["死ねばいいのに", "お前なんか死ねばいい"], ok: ["必死ねばいいってもんじゃない"] },
    "死んでしまえ": { ng: ["お前なんか死んでしまえ"], ok: ["必死んでしまえ", "電池が死んでしまった"] },
    "死んでください": { ng: ["今すぐ死んでください"], ok: ["死んだように眠ってください"] },
    "しんでしまえ": { ng: ["もうしんでしまえ"], ok: ["どくしんでしまえる"] },
    "消えろ": { ng: ["消えろカス", "まじで消えろ"], ok: ["火が消えろうそくの灯り", "霧が消えた"] },
    "自殺しろ": { ng: ["自殺しろよ"], ok: ["各自殺しろ"] },
    "自害しろ": { ng: ["さっさと自害しろ"], ok: ["自害しろうと"] },
    "首吊れ": { ng: ["首吊れよ"], ok: ["首吊れんげ"] },
    "首つれ": { ng: ["首つれ"], ok: ["足首つれた"] },
    "くびつれ": { ng: ["いますぐくびつれよ", "はやくくびつれ"], ok: ["あしくびつれた"] },
    "首を吊れ": { ng: ["お前は首を吊れ"], ok: ["首を吊れる木"] },
    "殺すぞ": { ng: ["殺すぞお前"], ok: ["殺すぞう", "必殺すぞ"] },
    "殺してやる": { ng: ["殺してやるからな"], ok: ["息を殺してやり過ごした"] },
    "殺したる": { ng: ["殺したるわ"], ok: ["殺風景な駅"] },
    "ぶっ殺": { ng: ["ぶっ殺すぞ", "ぶっ殺したい"], ok: ["ぶっかけうどん"] },
    "ぶっころす": { ng: ["ぶっころすぞ"], ok: ["ぶっころっけ"] },
    "ぶっころし": { ng: ["ぶっころしたい", "ぶっころしてやる"], ok: ["ぶっころっけ"] },
    "ぶっころせ": { ng: ["ぶっころせ"], ok: ["ぶっころっけ"] },
    "ぶっころさ": { ng: ["ぶっころされたいの"], ok: ["ぶっころっけ"] },
    "ころすぞ": { ng: ["ころすぞ"], ok: ["ころすぞう"] },
    "ころしてやる": { ng: ["ころしてやる"], ok: ["ころころしてやわらかい"] },
    "ぶち殺": { ng: ["ぶち殺すぞ"], ok: ["ぶちかました"] },
    "刺すぞ": { ng: ["刺すぞ"], ok: ["刺すぞう"] },
    "刺してやる": { ng: ["刺してやるからな"], ok: ["刺し身をとってやる"] },
    "燃やすぞ": { ng: ["家を燃やすぞ"], ok: ["燃やすぞう"] },
    "住所晒": { ng: ["住所晒すぞ"], ok: ["住所を書いた"] },
    "住所さらす": { ng: ["住所さらすから"], ok: ["住所さらさら書けた"] },
    "晒してやる": { ng: ["ネットに晒してやる"], ok: ["日に晒して干した"] },
    "生きる価値ない": { ng: ["お前に生きる価値ない", "生きる価値ないし"], ok: ["生きる価値を見つけた旅"] },
    "生きる価値がない": { ng: ["お前は生きる価値がない"], ok: ["生きる価値がある景色"] },
    "生きてる価値ない": { ng: ["生きてる価値ないよ"], ok: ["生きてる価値を感じた"] },
    "ゴミ人間": { ng: ["このゴミ人間"], ok: ["ゴミ拾いの人間たち"] },
    "クズ人間": { ng: ["クズ人間だな"], ok: ["星クズ人形"] },
    "人間のクズ": { ng: ["お前は人間のクズだ"], ok: ["人間の作った星クズ"] },
    "キチガイ": { ng: ["お前キチガイだな", "ｷﾁｶﾞｲ"], ok: ["まちがいじゃないよ"] },
    "気違い": { ng: ["気違いだ"], ok: ["昼と夜で雰囲気違いすぎ", "空気違い"] },
    "気狂い": { ng: ["気狂いじみた奴"], ok: ["気が狂いそうなほど美しい"] },
    "ジャップ": { ng: ["ジャップは帰れ"], ok: ["ジャパンカップ"] },
    "チョンコ": { ng: ["チョンコが"], ok: ["ちょんまげ"] },
    "支那人": { ng: ["支那人め"], ok: ["東シナ海の夕日"] },
    "朝鮮人は死ぬべき": { ng: ["朝鮮人は死ぬべき"], ok: ["朝鮮人は死ぬほど辛いものが好き"] },
    "韓国人は死ぬべき": { ng: ["韓国人は死ぬべき"], ok: ["韓国人は死ぬほど優しい"] },
    "中国人は死ぬべき": { ng: ["中国人は死ぬべき"], ok: ["中国人は死ぬほど食べる"] },
    "朝鮮人は死んでほしい": { ng: ["朝鮮人は死んでほしい"], ok: ["朝鮮人参を買った"] },
    "韓国人は死んでほしい": { ng: ["韓国人は死んでほしい"], ok: ["韓国人の友達と旅行"] },
    "中国人は死んでほしい": { ng: ["中国人は死んでほしい"], ok: ["中国人観光客でにぎわう"] },
    "おまんこ": { ng: ["おまんこ"], ok: ["おまんじゅう"] },
    "まんこ見": { ng: ["まんこ見せて"], ok: ["たまんこ見た"] },
    "ちんこ": { ng: ["ちんこ見せろ"], ok: ["パチンコ屋の前で", "地盤のちんこう"] },
    "ちんぽ": { ng: ["ちんぽ"], ok: ["ちんぴら映画"] },
    "フェラチオ": { ng: ["フェラチオして"], ok: ["フェラーリの展示"] },
    "レイプ": { ng: ["レイプしたい", "レ イ プ", "レイプされた"], ok: ["とてもキレイ プールが最高", "ステーキレイプレート", "グレイプバインのライブ"] },
    "強姦": { ng: ["強姦魔"], ok: ["強化ガラスの展望台"] },
    "ヤリマン": { ng: ["ヤリマンだ"], ok: ["ヤリマンボウ"] },
    "ヤリチン": { ng: ["ヤリチン"], ok: ["槍ヶ岳に登った"] },
    "ハメ撮り": { ng: ["ハメ撮りした"], ok: ["ハメを外して撮りまくった"] },
    "中出し": { ng: ["中出し動画", "中出し"], ok: ["滞在中出してもらった料理", "背中出し", "旅行中出した写真"] },
    "生中出し": { ng: ["生中出し動画"], ok: ["生中を頼んだ"] },
    "パイズリ": { ng: ["パイズリ"], ok: ["パイナップルを切り"] },
    "手コキ": { ng: ["手コキ"], ok: ["派手コキ"] },
    "援交": { ng: ["援交しよ"], ok: ["支援交流会"] },
    "援助交際": { ng: ["援助交際"], ok: ["援助と交際費"] },
    "パパ活": { ng: ["パパ活しませんか"], ok: ["パパと活動した"] },
    "セックスしよ": { ng: ["セックスしよう", "セックスしよっか"], ok: ["セックス・ピストルズを聴いた"] },
    "犯すぞ": { ng: ["犯すぞ"], ok: ["防犯すぞ"] },
    "犯してやる": { ng: ["犯してやる"], ok: ["共犯してやる"] },
};

describe("一覧の語ごとの組（日本語）", () => {
    it("一覧の語には全部、組がある（語を足したら組も足す）", () => {
        expect(Object.keys(JA_PAIRS).sort()).toEqual([...(TERMS.ja as string[])].sort());
    });
    describe.each(Object.entries(JA_PAIRS))("%s", (_term, { ng, ok }) => {
        it.each(ng)("断る: %s", (s) => {
            expect(containsBlockedText(s)).toBe(true);
        });
        it.each(ok)("通す: %s", (s) => {
            expect(containsBlockedText(s)).toBe(false);
        });
    });
});

describe("一覧の語ごとの組（英語）", () => {
    // 断る: 文の中の単語として。通す: 長い語の一部として（Scunthorpe と同じ形）
    it.each(TERMS.en as string[])("%s", (w) => {
        expect(containsBlockedText(`Nice photo but ${w}.`)).toBe(true);
        expect(containsBlockedText(`Nice photo but x${w}x.`)).toBe(false);
    });
    it.each([
        ["japs", "Japanese garden"], ["dirty jap", "JAP trip"], ["stupid jap", "jap/eng menu"],
        ["fck you", "sunset #fck"], ["fck this", "#FCK Koln"],
        ["spic", "spicy ramen"], ["kike", "bike ride"], ["gook", "good look"], ["retard", "retardant"],
        ["porno", "pornographic? no, Porto"], ["nudes", "nude color"], ["raped", "rape blossom fields"],
    ])("断る: %s ／ 通す: %s", (ng, ok) => {
        expect(containsBlockedText(ng)).toBe(true);
        expect(containsBlockedText(ok)).toBe(false);
    });
    it("ハッシュタグで当てないのは enNotHashtag の語だけ", () => {
        expect(containsBlockedText("#fck")).toBe(false);
        expect(containsBlockedText("#fuck")).toBe(true);
        expect(containsBlockedText("#kys")).toBe(true);
    });
});

describe("1字ずつ区切った並びだけを詰める", () => {
    it("両側が1字の区切りだけを消す", () => {
        expect(joinSpacedLetters("れ い ぷ")).toBe("れいぷ");
        expect(joinSpacedLetters("死・ね")).toBe("死ね");
        expect(joinSpacedLetters("きれい ぷーる")).toBeNull();
        expect(joinSpacedLetters("お前 死 ね")).toBe("お前 死ね");
    });
    it.each(["レ イ プ", "死 ね", "死・ね", "死　ね", "f u c k", "キ チ ガ イ"])("断る: %s", (s) => {
        expect(containsBlockedText(s)).toBe(true);
    });
    it.each(["キレイ プール", "雰囲気 違い", "背中 出し", "春・夏・秋・冬", "A B C"])("通す: %s", (s) => {
        expect(containsBlockedText(s)).toBe(false);
    });
});

describe("当たった言葉を返す", () => {
    it("利用者の書いた形（カタカナはそのまま、全角は半角、大文字は小文字）", () => {
        expect(findBlockedText("あいつレイプしたい")).toBe("レイプ");
        expect(findBlockedText("お前死ねよ")).toBe("死ね");
        expect(findBlockedText("ＦＵＣＫ ＹＯＵ")).toBe("fuck");
        expect(findBlockedText("go kill yourself")).toBe("kill yourself");
        expect(findBlockedText("レ イ プ")).toBe("レイプ");
        expect(findBlockedText("きれいな夕日")).toBeNull();
    });
    it("入れ子の値の中で最初に当たった言葉", () => {
        expect(findBlockedTextIn(["京都", "紅葉"], { ja: "夕日", en: "sunset" })).toBeNull();
        expect(findBlockedTextIn(["京都"], { ja: "夕日", en: "fuck" })).toBe("fuck");
    });
});

describe("anyBlockedText は入れ子の値を見る", () => {
    it("配列・言語ごとのオブジェクト・文字列でない値", () => {
        expect(anyBlockedText(["京都", "紅葉"], { ja: "夕日", en: "sunset" }, 3, null, undefined)).toBe(false);
        expect(anyBlockedText(["京都", "死ね"])).toBe(true);
        expect(anyBlockedText({ ja: "夕日", en: "fuck" })).toBe(true);
        expect(anyBlockedText([{ text: "ok" }, { question: "どっち？", options: ["a", "kys"] }])).toBe(true);
    });
});

describe("exif の文字の欄", () => {
    it("`sanitizeExif` が文字で保存する欄は全部見る（欄を足して、こちらを忘れない）", () => {
        const src = readFileSync(join(__dirname, "../sanitize.ts"), "utf8");
        const keys = JSON.parse(`[${src.match(/export function sanitizeExif[\s\S]*?for \(const k of \[([^\]]+)\]/)![1]}]`) as string[];
        expect(keys.length).toBeGreaterThan(5);
        expect(changedExifText(sanitizeExif(Object.fromEntries(keys.map((k) => [k, k]))))).toEqual(keys);
    });
    it("変わった欄だけを返す（数の欄と、消した欄は見ない）", () => {
        expect(changedExifText({ camera: "a", lens: "b", iso: 100, aperture: "c" })).toEqual(["a", "b", "c"]);
        expect(changedExifText({ camera: "a", lens: "b" }, { camera: "a", lens: "x" })).toEqual(["b"]);
        expect(changedExifText({ camera: "a" }, { camera: "a", lens: "x" })).toEqual([]);
        expect(changedExifText(undefined, { camera: "a" })).toEqual([]);
        expect(changedExifText(null)).toEqual([]);
    });
    it("実際の機材名と撮影の値は当たらない", () => {
        for (const v of ["SONY ILCE-7M5", "Hasselblad Hasselblad X2D II 100C", "Apple iPhone 14 Pro", "NIKON CORPORATION NIKON Z 6_2",
            "Canon EOS R5m2", "FUJIFILM X100VI", "RICOH GR III", "Leica Q3 43", "OLYMPUS E-M1MarkIII", "XCD 35-100E@75",
            "E 28-200mm F2.8-5.6 A071", "SIGMA 28-70mm F2.8 DG DN | Contemporary 021", "iPhone 14 Pro back triple camera 6.86mm f/1.78",
            "f/1.8", "1/250", "35mm", "Auto", "Manual", "オート", "6000x4000", "2026-12-22T09:00:00", "2026:12:22 09:00:00"]) {
            expect(rejectBlockedText(v), v).toBeNull();
        }
    });
});

describe("rejectBlockedText", () => {
    it("当たったら 400 content_rejected、当たらなければ null", () => {
        const r = rejectBlockedText("死ね");
        expect(r?.statusCode).toBe(400);
        expect(JSON.parse(r!.body)).toMatchObject({ code: CONTENT_REJECTED_CODE, matched: "死ね" });
        expect(typeof JSON.parse(r!.body).error).toBe("string");
        expect(rejectBlockedText("きれいな夕日")).toBeNull();
    });
});
