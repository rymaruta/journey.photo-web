// lib/data/spotTour.ts
//
// **「20スポットの旅」**（2026-12-23・owner「先着より抽選」「元旦から開催」「10じゃなくて20とか30」）。
// 20か所で1口、30か所でもう1口。名前とURLは数に縛られないように `spot-tour`。
//
// 期間、賞品、主催者をここ1か所に置き、ページ（`app/spot-tour`）と応募の決まりが同じ値を読む。
//
// - **主催者の名前と問い合わせ先が無い間は、ページを組み立てない**（`spotTourReady`）。Amazonギフトカードを
//   賞品にするとき、主催者の名前と問い合わせ先の注記が必ず要る（Amazon の商標ガイドライン 2026年6月版の4）。
//   空のまま公開すると、決まりに反したうえ、応募した人が聞く先が無い
// - 賞品は「◯円分」と書く（同 3）。「ギフト券」「アマゾン」とは書かない（同 2）

export const SPOT_TOUR = {
    title: "20スポットの旅",
    /** 日本時間の日付（両端を含む） */
    start: "2027-01-01",
    end: "2027-02-28",
    announce: "2027-03-07",
    /** 抽選に入る数 */
    goal: 20,
    /** もう1口増える数 */
    bonusGoal: 30,
    winners: 10,
    prizeYen: 3000,
    maxEntries: 5,
    /** 主催者の名前（公開のページに出る）。owner が決めるまで空 */
    organizer: "",
    /** 問い合わせ先のメールアドレス（公開のページに出る）。owner が決めるまで空 */
    contact: "",
} as const;

type HostInfo = { organizer: string; contact: string };

/** 公開してよいか（主催者の名前と、メールアドレスの形をした問い合わせ先がそろっている） */
export function spotTourReady(c: HostInfo): boolean {
    return c.organizer.trim() !== "" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.contact.trim());
}

/** 「2027年1月1日」。`withYear` を切ると「2月28日」 */
export function jaDay(ymd: string, withYear = true): string {
    const [y, m, d] = ymd.split("-").map(Number);
    return `${withYear ? `${y}年` : ""}${m}月${d}日`;
}

/** 応募の決まり（1段ずつ。ページはこの順に並べる） */
export function spotTourRules(c: typeof SPOT_TOUR = SPOT_TOUR): { h: string; p: string }[] {
    return [
        { h: "期間", p: `${jaDay(c.start)}から${jaDay(c.end, false)}までの投稿（日本時間）。写真は、昔の旅で撮ったものでも大丈夫です。` },
        { h: "数え方", p: "観光スポットを選んで公開した、自分で撮った写真を数えます。同じ場所は何枚でも1か所です。抽選の日まで公開しておいてください。" },
        { h: "抽選", p: `${c.goal}か所で1口、${c.bonusGoal}か所でもう1口増えます。そのほか、まだ写真がない場所に最初の1枚を投稿すると、1口ずつ増えます。1人${c.maxEntries}口まで。${c.winners}人が当たり、当たるのは1人1回です。${c.goal}か所そろえた人が${c.winners}人までなら、全員に贈ります。Pro かどうかは関係ありません。` },
        { h: "数えない写真", p: "人の写真、画面の写し、生成AIの絵、選んだ場所と違う所の写真。立ち入り禁止の場所で撮った写真も数えません。" },
        { h: "届くまで", p: `運営が写真を確かめて抽選し、${jaDay(c.announce)}に、当たった人へ journey.photo のメッセージでギフトカード番号を送ります。住所は聞きません。` },
        { h: "未成年の人", p: "保護者の同意を得てから応募してください。" },
    ];
}
