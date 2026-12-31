import { PREFECTURES } from "../data/prefectures";

/** 「京都府」→「京都」。北海道はそのまま */
export function shortPref(name: string): string {
    return name === "北海道" ? name : name.replace(/[都府県]$/, "");
}

/**
 * 撮影地の文字に書かれた県（正式名）。書かれていなければ null。
 *
 * サーバーの `api-user/src/badges.ts` の `prefectureOfText`、iOS の `PrefectureResolver.prefecture(inText:)` と同じ当て方:
 * 正式名 → 短い名 → 英語（単語として）の順に見て、いちばん前に書かれた県を採る。「東京都」の中の「京都」は当てない。
 *
 * アプリはこの前後で、結んだ観光スポットと座標からも県を引く。Web は台帳を持ち込むと頁が重くなるので文字だけを見る
 * ——**撮影地に県を書いていない写真のぶん、アプリより少なく出ることがある**
 */
export function prefectureInText(text: string | null | undefined): string | null {
    const s = (typeof text === "string" ? text : "").normalize("NFKC");
    if (!s.trim()) return null;
    const lower = s.toLowerCase();
    const finders: ((p: (typeof PREFECTURES)[number]) => number)[] = [
        (p) => s.indexOf(p.name),
        (p) => {
            const short = shortPref(p.name);
            let at = s.indexOf(short);
            while (short === "京都" && at > 0 && s[at - 1] === "東") at = s.indexOf(short, at + 1);
            return at;
        },
        (p) => {
            // 前を見る書き方（`(?<!…)`）は、iOS 16.4 より前の Safari で読み込みごと落ちる
            const m = new RegExp(`(^|[^a-z])${p.slug}($|[^a-z])`).exec(lower);
            return m ? m.index + m[1].length : -1;
        },
    ];
    for (const find of finders) {
        let best: string | null = null, pos = Infinity;
        for (const p of PREFECTURES) {
            const at = find(p);
            if (at >= 0 && at < pos) { pos = at; best = p.name; }
        }
        if (best) return best;
    }
    return null;
}
