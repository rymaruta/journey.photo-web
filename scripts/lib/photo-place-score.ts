/** `measure-photo-place.ts` の、試す写真の選び方と当たりの決め方（ネットにも AWS にも出ない） */

export type LedgerSpot = {
    spotId: string; name: string; nameEn?: string; aliases?: string[]; status: string; category: string;
    region: { country: string; prefecture?: string; city?: string }; coords?: { lat: number; lng: number };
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

/** 題を見て除いた作例（その場所が写っていないか、手がかりの無い物）。先頭が除かれたら次の作例を使う */
const SKIP_FILES = new Set<string>([
    "File:Iya Valley (6551498255).jpg",
    "File:Adorno de Fuente Plaza 25 de Mayo, San Juan, Argentina.jpg",
    "File:Chun Yeung Street Road site in August 2021.jpg",
    "File:Forest in Brusino Arsizio 2022-09-29 11.jpg",
    "File:NunobikiWindFarm with Lake Inawashiro.jpg",
    "File:-artanish mountain near Sevan Lake S-N 01.jpg",
    "File:大年寺寺山公園から国見方面 - panoramio.jpg",
    "File:Baie de Saint Pierre.jpeg",
    "File:Montagem Olinda 2021.jpg",
    "File:Tophane-i Amire Binası Tavanı.JPG",
    "File:Plafons museu de lleida.jpg",
    "File:Taqiyah.jpg",
    "File:Gradska glazba Metkovic.jpg",
    "File:Bâtiments Harnachement Château Vincennes - Vincennes (FR94) - 2020-10-10 - 1.jpg",
    "File:Central district of Murakami.JPG",
    "File:Forest in Brusino Arsizio 2022-09-29 10.jpg",
    "File:Lleida, pati de l'antic hospital.jpg",
    "File:Murakami 2-Aug-2020.jpg",
    "File:Monte San Giorgio world heritage core area in Brusino Arsizio 2022-09-29 09.jpg",
    "File:2021-10-06 08 57 10 Pedestrian bridge leading to the Byodo-In Temple in ʻĀhuimanu, Oahu, Hawaii.jpg",
    "File:Naoetsu Station Gangi Shopping Street May2021.jpg",
    "File:2021-10-06 08 57 33 Forest along the footbridge leading to the Byodo-In Temple in ʻĀhuimanu, Oahu, Hawaii.jpg",
]);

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
        // 代表でない JPEG だけ。人が見て選んだ物があればその後ろ、無ければ自動で集めた物の**先頭**（後ろほど場所と関係の薄い物が混じる）
        const usable = (samples[s.spotId]?.samples ?? []).filter((x) => !!x.file && /\.jpe?g$/i.test(x.file) && !covers.has(x.file) && !SKIP_FILES.has(x.file));
        const chosen = usable.filter((x) => x.pickedBy === "visual-review").at(-1) ?? usable[0];
        if (!chosen?.file) continue;
        const where = s.region.country === "日本" ? "国内" : "海外";
        const f = famous ? "有名" : "無名";
        groups.get(`${where}/${f}/${kind}`)!.push({ spotId: s.spotId, file: chosen.file, where, fame: f, kind });
    }
    const lists = [...groups.values()].map((g) => g.sort((a, b) => seedOf(a.spotId) - seedOf(b.spotId)));
    const out: Pick[] = [];
    for (let i = 0; out.length < total && lists.some((l) => i < l.length); i++) {
        for (const l of lists) if (i < l.length && out.length < total) out.push(l[i]);
    }
    return out;
}

/** 字の揺れをそろえる。ラテン字の記号（ó の点など）は落とし、日本語の濁点は残す */
const norm = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{Nd}]/gu, "");
/** 含むだけで同じと見る、正解の名前の長さの下限 */
const enough = (s: string) => s.length >= (/^[\p{Script=Latin}\p{Nd}]+$/u.test(s) ? 6 : 4);

/**
 * 答えの名前が、正解の名前を指しているか。**答えの方が細かいのは当たり**（正解「伏見稲荷大社」に「伏見稲荷大社 千本鳥居」）、
 * **答えの方が広いのは当たりにしない**（正解「横浜中華街」に「横浜」）
 */
export function sameName(answer: string, truth: string): boolean {
    const a = norm(answer), t = norm(truth);
    if (!a || !t) return false;
    return a === t || (enough(t) && a.includes(t));
}

/** 台帳の地域の名前（県、市）。語尾を外した形も */
function regionNames(s: LedgerSpot): string[] {
    return [s.region.prefecture ?? "", ...(s.region.city ?? "").split(/[\s、,・/]+/), s.region.city ?? ""]
        .flatMap((r) => [norm(r), norm(r.replace(/(特別市|広域市|[都道府県州市区町村郡])$/u, ""))]).filter(Boolean);
}

/**
 * 正解に数える名前。名前、英語名、別名と、かっこ書きを外した形、空白で区切った細かい方の名前
 * （「内子 八日市護国の町並み」の「八日市護国の町並み」）。県や市の名前そのものは、別名にあっても入れない
 */
export function truthNames(s: LedgerSpot): string[] {
    const region = new Set(regionNames(s));
    const bare = s.name.replace(/[（(].*?[）)]/g, "").trim();
    const parts = bare.split(/\s+/);
    const all = [bare, s.nameEn ?? "", (s.nameEn ?? "").replace(/\(.*?\)/g, ""), ...(s.aliases ?? []), ...(parts.length > 1 ? parts.slice(-1) : [])];
    return [s.name, ...all.filter((n) => norm(n).length > 1 && !region.has(norm(n)))];
}
export const isHit = (c: Answer, s: LedgerSpot) => truthNames(s).some((n) => sameName(c.name, n) || sameName(c.nameEn, n));

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
    const r = Math.PI / 180;
    const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
}

export type Answer = { name: string; nameEn: string; confidence?: string };
export type Verdict = "first" | "listed" | "empty" | "area" | "near" | "wrong";
export type Index = Map<string, LedgerSpot[]>;

/** 台帳で、その名前か別名を持つ場所（名前は丸ごと同じときだけ） */
const inLedger = (c: Answer, index: Index) => [c.name, c.nameEn].flatMap((n) => index.get(norm(n)) ?? []);

/**
 * 1枚の結果。first=1つ目が当たり / listed=2つ目より後ろで当たり / empty=候補なし / area=市や県の名前だけは合っている /
 * near=名前は違うが、3km 以内の別の観光スポット / wrong=もっともらしい間違い
 */
export function scoreOne(cands: Answer[], truth: LedgerSpot, index: Index): Verdict {
    if (cands.length === 0) return "empty";
    const at = cands.findIndex((c) => isHit(c, truth));
    if (at >= 0) return at === 0 ? "first" : "listed";
    const region = new Set(regionNames(truth));
    if (cands.some((c) => region.has(norm(c.name)))) return "area";
    const near = cands.flatMap((c) => inLedger(c, index)).some((o) => o.coords && truth.coords && km(o.coords, truth.coords) <= 3);
    return near ? "near" : "wrong";
}

/** 画面に出す条件 */
export type Rule = { ledger: boolean; highOnly: boolean; max: number };
export const RULES: Rule[] = [false, true].flatMap((ledger) => [true, false].flatMap((highOnly) => [1, 3, 8].map((max) => ({ ledger, highOnly, max }))));

/**
 * 条件に通したあとに残る候補。`ledger` はアプリの照合（実在の名前だけ出す）の近似で、台帳の名前か別名に当たる物だけを残す
 * ——本物は地図でも確かめるので、実際に残る数はこれより多い
 */
export function applyRule(cands: Answer[], rule: Rule, index: Index): Answer[] {
    return cands.filter((c) => (!rule.highOnly || c.confidence === "high") && (!rule.ledger || inLedger(c, index).length > 0)).slice(0, rule.max);
}

export function indexByName(spots: LedgerSpot[]): Index {
    const m: Index = new Map();
    for (const s of spots) {
        if (s.status !== "published") continue;
        for (const k of new Set([s.name, s.name.replace(/[（(].*?[）)]/g, ""), s.nameEn ?? "", ...(s.aliases ?? [])].map(norm).filter(Boolean))) {
            m.set(k, [...(m.get(k) ?? []), s]);
        }
    }
    return m;
}
