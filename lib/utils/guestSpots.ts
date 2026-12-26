/**
 * **登録前の「行きたい場所」**（2026-12-16・デザインの板 頁27 の 27d。ひゃんさん「他にも待ち有れば進めて」で
 * おすすめの「ブラウザに残して作る」に決まった）。
 *
 * 未ログインで「行きたい」を押すと、登録の頁へ送らずに、この端末（`localStorage`）に入れる。
 * 新規登録かログインをしたら、今のサーバーの口（`POST /user/spots`）で1件ずつアカウントへ移し、
 * 端末からは消す（`useSavedSpots` の移す処理）。**サーバーの形は変えていない。**
 *
 * それまでの決まりは「端末に控えを持たない」だった（同じ端末を使う別の人に見える）。
 * 置くのは場所の鍵と、登録の頁に載せる名前と絵だけ。上限は 50 件（いっぱいなら入れない）。
 * 読み書きは必ず try/catch（読めなければ空、書けなければ入らないだけ）。
 */

const STORAGE_KEY = "jp.guestSpots";
/**
 * 払う画面（`/swipe`）が前に別に持っていた控え（撮影スポットの鍵だけ・古い順）。
 * 2026-12-16 からは払う画面もこちらに入れる。残っている端末のために読むときに合わせ、次に書いたときに消す
 */
const LEGACY_SWIPE_KEY = "jp-swipe-wants";
export const GUEST_SPOTS_MAX = 50;
/** サーバーが受ける鍵の長さ（`api-user/src/savedSpots.ts` の `MAX_SLUG_BYTES`） */
const MAX_KEY_BYTES = 200;

/** 登録の頁に載せる名前と絵（押した頁が知っている分だけ） */
export type GuestSpotInfo = { name?: string; image?: string; place?: string };
export type GuestSpot = GuestSpotInfo & { k: string };

const enc = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
const keyOk = (k: unknown): k is string =>
    typeof k === "string" && k.length > 0 && !k.includes("#") && (enc ? enc.encode(k).length : k.length) <= MAX_KEY_BYTES;
// 絵はサイトの中の道か https だけ（`javascript:` などを img に渡さない）
const imageOk = (s: unknown): s is string => typeof s === "string" && (/^\/(?!\/)/.test(s) || /^https:\/\//.test(s));
const text = (s: unknown): string | undefined => (typeof s === "string" && s.trim() ? s.slice(0, 120) : undefined);

function clean(raw: unknown): GuestSpot | null {
    if (!raw || typeof raw !== "object") return null;
    const o = raw as Record<string, unknown>;
    if (!keyOk(o.k)) return null;
    const name = text(o.name);
    const place = text(o.place);
    return { k: o.k, ...(name ? { name } : {}), ...(imageOk(o.image) ? { image: o.image } : {}), ...(place ? { place } : {}) };
}

function store(): Storage | null {
    try {
        return typeof localStorage !== "undefined" ? localStorage : null;
    } catch {
        return null;
    }
}

function getItem(key: string): string | null {
    try {
        return store()?.getItem(key) ?? null;
    } catch {
        return null;
    }
}

/** 今の控えと前の払う画面の控えを、1つの文字列にして返す（中身が同じなら同じ文字列） */
function rawValue(): string | null {
    const now = getItem(STORAGE_KEY);
    const legacy = getItem(LEGACY_SWIPE_KEY);
    return now === null && legacy === null ? null : `${now ?? ""}\u0000${legacy ?? ""}`;
}

function arrayOf(json: string): unknown[] {
    if (!json) return [];
    try {
        const v = JSON.parse(json) as unknown;
        return Array.isArray(v) ? v : [];
    } catch {
        return [];
    }
}

function parse(raw: string | null): GuestSpot[] {
    if (!raw) return [];
    const [now = "", legacy = ""] = raw.split("\u0000");
    // 前の払う画面の控えは鍵の文字列だけで古い順。新しい順に直して後ろへ
    const v = [...arrayOf(now), ...arrayOf(legacy).reverse().map((k) => ({ k }))];
    const seen = new Set<string>();
    const out: GuestSpot[] = [];
    for (const x of v) {
        const g = clean(x);
        if (!g || seen.has(g.k)) continue;
        seen.add(g.k);
        out.push(g);
        if (out.length >= GUEST_SPOTS_MAX) break;
    }
    return out;
}

/** 新しい順の一覧 */
export function readGuestSpots(): GuestSpot[] {
    return parse(rawValue());
}

const listeners = new Set<() => void>();
function emit(): void {
    for (const l of listeners) l();
}

function write(list: readonly GuestSpot[]): void {
    try {
        const s = store();
        if (!s) return;
        if (list.length === 0) s.removeItem(STORAGE_KEY);
        else s.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, GUEST_SPOTS_MAX)));
        s.removeItem(LEGACY_SWIPE_KEY);
    } catch { /* 書けなければ入らないだけ */ }
    emit();
}

/** `useSyncExternalStore` 用。ほかのタブの書き込み（`storage`）でも知らせる */
export function subscribeGuestSpots(cb: () => void): () => void {
    listeners.add(cb);
    const onStorage = (e: StorageEvent) => { if (e.key === STORAGE_KEY || e.key === LEGACY_SWIPE_KEY || e.key === null) cb(); };
    if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
    return () => {
        listeners.delete(cb);
        if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
    };
}

/** 鍵だけの一覧。**同じ中身なら同じ配列を返す**（`useSyncExternalStore` が描き直しを繰り返さないように） */
let cacheRaw: string | null | undefined;
let cacheKeys: readonly string[] = [];
export function guestSpotKeys(): readonly string[] {
    const raw = rawValue();
    if (raw !== cacheRaw) {
        cacheRaw = raw;
        cacheKeys = parse(raw).map((g) => g.k);
    }
    return cacheKeys;
}
export const NO_GUEST_SPOTS: readonly string[] = [];

/**
 * 入れる（いちばん上へ）。入っているか（もう入っていれば true のまま）。
 * **上限なら入れずに false**——黙って古いものを消さない（押した人の知らないところで1件減る）
 */
export function addGuestSpot(k: string, info: GuestSpotInfo = {}): boolean {
    const g = clean({ k, ...info });
    if (!g) return false;
    const list = readGuestSpots();
    if (list.some((x) => x.k === k)) return true;
    if (list.length >= GUEST_SPOTS_MAX) return false;
    write([g, ...list]);
    return readGuestSpots().some((x) => x.k === k);
}

export function removeGuestSpot(k: string): void {
    write(readGuestSpots().filter((x) => x.k !== k));
}

/** アカウントへ移すために、全部取り出して端末から消す（取り出した方だけが送る） */
export function takeGuestSpots(): GuestSpot[] {
    const list = readGuestSpots();
    if (list.length > 0) write([]);
    return list;
}

/** 送れなかった分を戻す（今ある分の後ろへ） */
export function restoreGuestSpots(list: readonly GuestSpot[]): void {
    if (list.length === 0) return;
    const now = readGuestSpots();
    const have = new Set(now.map((g) => g.k));
    write([...now, ...list.filter((g) => !have.has(g.k))]);
}

/** 登録の頁に載せる、いちばん新しく入れた場所（名前のあるもの） */
export function newestGuestSpot(): GuestSpot | null {
    return readGuestSpots().find((g) => !!g.name) ?? null;
}

/** 上限で入れられなかったときの知らせを2段で（太字の文と、下の小さい説明） */
export function guestSpotsFullParts(en: boolean): { title: string; detail: string } {
    return en
        ? { title: `This device can keep up to ${GUEST_SPOTS_MAX} places`, detail: "Sign up to keep more." }
        : { title: `この端末に残せるのは${GUEST_SPOTS_MAX}か所までです`, detail: "新規登録すると、もっと残せます。" };
}

/** 同じ知らせの1文の形（払う画面） */
export function guestSpotsFullMessage(en: boolean): string {
    const { title, detail } = guestSpotsFullParts(en);
    return en ? `${title}. ${detail}` : `${title}。${detail}`;
}
