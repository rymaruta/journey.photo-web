import type { Photo } from "../data/photos";
import { pickedThisWeek } from "./weeklyPicks";

/**
 * **ホームの最初の画面に、利用者の写真を大きく出す**（2026-12-16 ひゃんさん「できればドカンとユーザの写真とか使いたいね」）。
 *
 * 2026-12-16 夜から、まず管理者の設定で決める（`homeHeroCandidates`。既定は「夕暮れの棚田」を固定）。
 * 下の選び方は、設定の写真が使えないときと、ランダムの範囲が空のときの控え。
 *
 * 控えの選ぶ順:
 *   1. **今週、運営が選んだ写真**（`pickedThisWeek`。「今週の5枚」と同じ見分け方）。いちばん新しく選んだ1枚
 *   2. **いまの季節に撮った公開の写真**（撮った日 `date`、無ければ EXIF の撮影日時の月で見る）。いいねの多い順、同じなら新しく載った順
 *   3. どちらも無ければ `null`（最初の画面は観光スポットの写真に戻る）
 *
 * 季節の合わない写真は使わない（12月の画面に海水浴の写真を出さない）。季節に合う写真が足りない月は、
 * 観光スポットの写真のままにする。
 *
 * 使える写真の決まり:
 *   - 公開の写真だけ（`published === false` は出さない）
 *   - 注意の印（`sensitive`）の付いた写真は出さない（ぼかしの下にある写真を、いちばん大きく出さない）
 *   - 詳細用の小さめの版（`srcAvif`・長い辺 1600 まで）がある写真だけ。無い写真は元の大きなファイルを落とすことになる
 *   - 大きさが分かっていて、長い辺が 1200 に満たない写真は出さない（全面に広げるとぼける）
 */
export type HomeHeroPhoto = {
    photo: Photo;
    /**
     * `fixed` 管理者が選んで固定した写真（既定の1枚もこれ）／`random` 管理者が決めた範囲から開くたびに選ぶ候補／
     * `hand` 今週運営が選んだ写真／`season` いまの季節の写真
     */
    reason: "fixed" | "random" | "hand" | "season";
};

export type HeroSeason = "spring" | "summer" | "autumn" | "winter";

/** 月（1〜12）の季節。台帳の `seasonOfMonth` と同じ区切り（台帳は画面に持ち込めないので、ここに同じ式を置く） */
export function seasonOfMonthNumber(month: number): HeroSeason {
    if (month >= 3 && month <= 5) return "spring";
    if (month >= 6 && month <= 8) return "summer";
    if (month >= 9 && month <= 11) return "autumn";
    return "winter";
}

/** 撮った月（1〜12）。`date`、無ければ EXIF の撮影日時（「2024:10:11 10:00:00」の形）。読めなければ 0 */
export function takenMonth(p: Photo): number {
    const raw = String(p.date || p.exif?.dateTimeOriginal || "").trim();
    const m = /^(\d{4})[-:/](\d{2})/.exec(raw);
    const month = m ? Number(m[2]) : 0;
    return month >= 1 && month <= 12 ? month : 0;
}

/** これより小さい写真は大きく出さない（長い辺） */
export const HERO_MIN_LONG_EDGE = 1200;

function timeOf(s: string | undefined): number {
    const t = s ? Date.parse(s) : NaN;
    return Number.isFinite(t) ? t : 0;
}

export function heroUsable(p: Photo): boolean {
    if (!p || p.published === false || p.sensitive === true) return false;
    if (!p.src || !p.srcAvif) return false;
    const w = p.width ?? 0, h = p.height ?? 0;
    if (w > 0 && h > 0 && Math.max(w, h) < HERO_MIN_LONG_EDGE) return false;
    return true;
}

export function homeHeroPhoto(photos: readonly Photo[] | null | undefined, now: number, season: HeroSeason): HomeHeroPhoto | null {
    const usable = (photos ?? []).filter(heroUsable);

    const hand = usable
        .filter((p) => pickedThisWeek(p, now))
        .sort((a, b) => timeOf(b.featuredAt) - timeOf(a.featuredAt) || a.id.localeCompare(b.id));
    if (hand[0]) return { photo: hand[0], reason: "hand" };

    const seasonal = usable
        .filter((p) => { const m = takenMonth(p); return m > 0 && seasonOfMonthNumber(m) === season; })
        .sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0) || timeOf(b.createdAt) - timeOf(a.createdAt) || a.id.localeCompare(b.id));
    if (seasonal[0]) return { photo: seasonal[0], reason: "season" };

    return null;
}

/** 写真を撮った人の名前（写真の上に「写真: 名前」で出す）。名前が無い人は「旅人」 */
export function heroAuthorName(p: Photo, en: boolean): string {
    return (p.displayName || p.uploaderDisplayName || "").trim() || (en ? "Traveler" : "旅人");
}

// ---------------------------------------------------------------------------------------------
// 管理者の設定（2026-12-16 ひゃんさん「ここの写真は私の写真の中で1番映えるのがいい。管理者だけ変更できる機能も欲しい。
// 選択かランダムにできるのがいい」）
// ---------------------------------------------------------------------------------------------

/**
 * **既定の大きな写真**: 「夕暮れの棚田（土谷棚田）」。2026-12-16 に、運営の主アカウントの公開写真を見比べて選んだ
 * （空のピンクから田んぼの水面の夕焼けまで色が強く、横長で、見出しが乗る左下の海が暗く文字が読める）。
 * 管理者がまだ何も決めていないとき（設定の行が無いとき）はこの1枚を固定で出す。
 */
export const DEFAULT_HERO_PHOTO_ID = "72825bee-906b-4a5c-857d-41fa4a51c8c8";

/**
 * ランダムで選ぶ範囲。
 *   - `mine`   設定した管理者の公開写真（`ownerId`）
 *   - `picks`  運営のおすすめ（`featured`）を付けた写真
 *   - `season` いまの季節に撮った写真（12/16 の前の選び方: 今週運営が選んだ写真 → いまの季節の写真）
 *   - `all`    みんなの公開写真
 */
export const HERO_SCOPES = ["mine", "picks", "season", "all"] as const;
export type HeroScope = (typeof HERO_SCOPES)[number];

export type HeroSetting =
    | { mode: "fixed"; photoId: string }
    | { mode: "random"; scope: HeroScope; ownerId?: string };

export const DEFAULT_HERO_SETTING: HeroSetting = { mode: "fixed", photoId: DEFAULT_HERO_PHOTO_ID };

/**
 * ランダムの候補の数の上限。候補は全部 HTML に焼き、開いたときに1枚を見せる（`HomeHero`）ので、
 * 増やすほど HTML が重くなる（1枚 約0.7KB）。見せない候補の画像は読まない
 */
export const HERO_RANDOM_MAX = 8;

const ID_RE = /^[A-Za-z0-9-]{1,80}$/;

/**
 * 保存された設定（ビルドで `app/data/site-hero.json` に書かれたもの）を読む。形が崩れていたら既定に戻す
 * （設定の読み違いでトップが空にならないように）
 */
export function parseHeroSetting(raw: unknown): HeroSetting {
    if (!raw || typeof raw !== "object") return DEFAULT_HERO_SETTING;
    const r = raw as Record<string, unknown>;
    if (r.mode === "fixed" && typeof r.photoId === "string" && ID_RE.test(r.photoId)) {
        return { mode: "fixed", photoId: r.photoId };
    }
    if (r.mode === "random" && typeof r.scope === "string" && (HERO_SCOPES as readonly string[]).includes(r.scope)) {
        const ownerId = typeof r.ownerId === "string" && ID_RE.test(r.ownerId) ? r.ownerId : undefined;
        if (r.scope === "mine" && !ownerId) return DEFAULT_HERO_SETTING;
        return ownerId ? { mode: "random", scope: r.scope as HeroScope, ownerId } : { mode: "random", scope: r.scope as HeroScope };
    }
    return DEFAULT_HERO_SETTING;
}

function byLikesThenNew(a: Photo, b: Photo): number {
    return (b.likes ?? 0) - (a.likes ?? 0) || timeOf(b.createdAt) - timeOf(a.createdAt) || a.id.localeCompare(b.id);
}

/**
 * **最初の画面に出す大きな写真の候補**（先頭が、スクリプトの動かない所と検索のロボットに見える1枚）。
 *
 *   - 固定: その1枚。使えない（消された、非公開になった、小さい）ときは前の選び方（`homeHeroPhoto`）に戻る
 *   - ランダム: 範囲の中から、いいねの多い順に `HERO_RANDOM_MAX` 枚まで。範囲が空なら前の選び方に戻る
 *   - どちらも出せなければ空（観光スポットの写真）
 */
export function homeHeroCandidates(
    photos: readonly Photo[] | null | undefined, now: number, season: HeroSeason, setting: HeroSetting = DEFAULT_HERO_SETTING,
): HomeHeroPhoto[] {
    const usable = (photos ?? []).filter(heroUsable);
    const legacy = (): HomeHeroPhoto[] => { const h = homeHeroPhoto(photos, now, season); return h ? [h] : []; };

    if (setting.mode === "fixed") {
        const p = usable.find((x) => x.id === setting.photoId);
        return p ? [{ photo: p, reason: "fixed" }] : legacy();
    }

    let pool: Photo[];
    switch (setting.scope) {
        case "mine":
            pool = usable.filter((p) => !!setting.ownerId && p.userId === setting.ownerId).sort(byLikesThenNew);
            break;
        case "picks":
            pool = usable.filter((p) => p.featured === true)
                .sort((a, b) => timeOf(b.featuredAt) - timeOf(a.featuredAt) || byLikesThenNew(a, b));
            break;
        case "season":
            pool = usable.filter((p) => { const m = takenMonth(p); return m > 0 && seasonOfMonthNumber(m) === season; }).sort(byLikesThenNew);
            break;
        case "all":
        default:
            pool = usable.slice().sort(byLikesThenNew);
    }
    const picked = pool.slice(0, HERO_RANDOM_MAX).map((photo): HomeHeroPhoto => ({ photo, reason: "random" }));
    return picked.length > 0 ? picked : legacy();
}
