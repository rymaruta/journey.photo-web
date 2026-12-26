/** `measure-photo-place.ts` の、試す写真の選び方と当たりの決め方（ネットにも AWS にも出ない） */

export type LedgerSpot = {
    spotId: string; name: string; nameEn?: string; aliases?: string[]; status: string; category: string;
    region: { country: string }; coords?: { lat: number; lng: number };
};
/** `file` の無い作例（Commons のほかから取った物）もある */
export type Sample = { file?: string; thumbUrl: string; pickedBy?: string };
export type Pick = { spotId: string; file: string; where: "国内" | "海外"; fame: "有名" | "無名"; kind: "建物" | "自然" | "街並み" };

const KINDS: Record<Pick["kind"], string[]> = {
    建物: ["建築", "寺社", "寺院", "神社", "教会", "城", "宮殿", "橋", "博物館", "美術館", "劇場"],
    自然: ["山岳", "湖沼", "湖", "海岸", "滝", "渓谷", "峡谷", "火山", "岬", "砂丘", "湿原", "高原"],
    街並み: ["町並み", "街並み", "温泉街", "広場", "市場", "運河", "港", "集落"],
};
const kindOf = (category: string) => (Object.keys(KINDS) as Pick["kind"][]).find((k) => KINDS[k].includes(category)) ?? null;

/** 並びを毎回同じにするための、名前から作る数（FNV-1a） */
export function seedOf(s: string): number {
    let h = 0x811c9dc5;
    for (const c of Buffer.from(s)) h = Math.imul(h ^ c, 0x01000193) >>> 0;
    return h;
}

/**
 * 80枚を選ぶ。国内と海外 × 有名と無名 × 建物、自然、街並みの12の組から均等に。
 * 代表写真（`covers`）は AI が学んだことがある恐れが強いので使わない。1か所から1枚だけ
 */
export function pickSamples(
    spots: LedgerSpot[], samples: Record<string, { samples: Sample[] }>, fame: Record<string, number>, covers: Set<string>, total = 80,
): Pick[] {
    const groups = new Map<string, Pick[]>();
    for (const where of ["国内", "海外"]) for (const f of ["有名", "無名"]) for (const k of Object.keys(KINDS)) groups.set(`${where}/${f}/${k}`, []);
    for (const s of spots) {
        const kind = kindOf(s.category);
        const level = fame[s.spotId] ?? 0;
        if (s.status !== "published" || !kind) continue;
        // 知名度の段（`spot-fame.mjs`）は町が5で頭打ちなので、街並みだけ5から有名に数える。中ほどの段は使わない
        const famous = level >= (kind === "街並み" ? 5 : 6);
        if (!famous && level > 1) continue;
        // 代表でない JPEG だけ。人が見て選んだ物があればそこから、無ければ自動で集めた物から、後ろの物（あまり出てこない写真）を使う
        const usable = (samples[s.spotId]?.samples ?? []).filter((x) => !!x.file && /\.jpe?g$/i.test(x.file) && !covers.has(x.file));
        const last = usable.filter((x) => x.pickedBy === "visual-review").at(-1) ?? usable.at(-1);
        if (!last?.file) continue;
        const where = s.region.country === "日本" ? "国内" : "海外";
        const f = famous ? "有名" : "無名";
        groups.get(`${where}/${f}/${kind}`)!.push({ spotId: s.spotId, file: last.file, where, fame: f, kind });
    }
    const lists = [...groups.values()].map((g) => g.sort((a, b) => seedOf(a.spotId) - seedOf(b.spotId)));
    const out: Pick[] = [];
    for (let i = 0; out.length < total && lists.some((l) => i < l.length); i++) {
        for (const l of lists) if (i < l.length && out.length < total) out.push(l[i]);
    }
    return out;
}

const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{Nd}]/gu, "");
/** 片方がもう片方を含むだけで同じと見る、短い方の長さの下限（「京都」と「京都御所」を同じにしない） */
const enough = (s: string) => s.length >= (/^[\p{Script=Latin}\p{Nd}]+$/u.test(s) ? 6 : 4);

/** 2つの名前が同じ場所を指すか（「伏見稲荷大社」と「伏見稲荷大社 千本鳥居」も当たり。3字までの名前は丸ごと同じときだけ） */
export function sameName(a: string, b: string): boolean {
    const x = norm(a), y = norm(b);
    if (!x || !y) return false;
    if (x === y) return true;
    const [short, long] = x.length < y.length ? [x, y] : [y, x];
    return enough(short) && long.includes(short);
}

const namesOf = (s: LedgerSpot) => [s.name, s.nameEn ?? "", ...(s.aliases ?? [])];
export const isHit = (c: { name: string; nameEn: string }, s: LedgerSpot) =>
    namesOf(s).some((n) => sameName(c.name, n) || sameName(c.nameEn, n));

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
    const r = Math.PI / 180;
    const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
}

export type Verdict = "first" | "listed" | "empty" | "near" | "wrong";
export type Score = { verdict: Verdict; /** 外れのうち、台帳に在る別の場所の名前だった（＝アプリの確かめを通って画面に出る） */ inLedger: boolean };

/**
 * 1枚の結果。first=1つ目が当たり / listed=2つ目より後ろで当たり / empty=候補なし /
 * near=名前は違うが、3km 以内の別の観光スポット / wrong=もっともらしい間違い
 */
export function scoreOne(cands: { name: string; nameEn: string }[], truth: LedgerSpot, byName: Map<string, LedgerSpot[]>): Score {
    if (cands.length === 0) return { verdict: "empty", inLedger: false };
    const at = cands.findIndex((c) => isHit(c, truth));
    if (at >= 0) return { verdict: at === 0 ? "first" : "listed", inLedger: false };
    const others = cands.flatMap((c) => [c.name, c.nameEn]).flatMap((n) => byName.get(norm(n)) ?? []);
    const near = !!truth.coords && others.some((o) => o.coords && km(o.coords, truth.coords!) <= 3);
    return { verdict: near ? "near" : "wrong", inLedger: others.length > 0 };
}

export function indexByName(spots: LedgerSpot[]): Map<string, LedgerSpot[]> {
    const m = new Map<string, LedgerSpot[]>();
    for (const s of spots) {
        if (s.status !== "published") continue;
        for (const k of new Set(namesOf(s).map(norm).filter(Boolean))) m.set(k, [...(m.get(k) ?? []), s]);
    }
    return m;
}
