// 投稿画面の「書きかけ」を端末に控える。
//
// **iOS はバックグラウンドのページを黙って捨てる。** カメラや写真の選択から
// 戻ったとき、別のアプリを見ている間に、メモリが足りないとページが破棄され、
// 戻ると読み込み直しになる——選んだ写真も、打った題名・説明も消えていた
// （docs/ios-bug-audit-2026-09-25.md #8）。ホーム画面から起動したアプリでは特に多い。
//
// 画面が隠れる瞬間（visibilitychange → hidden / pagehide）に、まだ上げていない
// 写真と入力を IndexedDB に控え、開き直したときに戻す。写真（File）ごと控える
// ので sessionStorage では足りない。控えは**行き先ごとに1つ**（上書き・`draftSlot`）。

const DRAFT_DB = "journey-photo-draft";
const DRAFT_STORE = "draft";
const DRAFT_KEY = "current";

/** 片付けで「時計が戻った」と見なさない余裕（時刻合わせの小さな戻りで、書いたばかりの控えを消さない） */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

/** これより古い控えは戻さない（翌日に開いて、覚えのない写真が並ぶのを避ける） */
export const DRAFT_MAX_AGE_MS = 6 * 60 * 60 * 1000;

export type DraftItem = {
    file: File;
    title: string;
    description: string;
    location: string;
    focalPoint?: { x: number; y: number };
    dateTimeOriginal?: string;
    latitude?: number;
    longitude?: number;
    /**
     * S3 までは上がったが保存で落ちた写真の置き場所。**控えて戻す**——
     * 押し直したときに同じ置き場所を使い回す（取り直すと、参照されない
     * オブジェクトが S3 に増える。投稿画面の `Item.uploaded` と同じ理由）
     */
    uploaded?: { key: string; publicUrl: string; thumbUrl?: string };
};

export type UploadDraft = {
    t: number;
    /** 控えた人。**別の人には戻さない**（ログアウトを通らずにセッションが切れた端末） */
    userId: string;
    category: string;
    tags: string;
    asOnePost: boolean;
    /**
     * 公開範囲（`lib/utils/audience.ts` の値）。**控えないと、戻ったときに黙って
     * 「全体に公開」になる**——「親しい友達」を選んで設定へ行き、戻って投稿すると
     * ウェブサイトと検索に載った（情報が開く方へ倒れる）。古い控えには無い
     */
    audience?: string;
    /** 日常で書いていたか。無ければ旅。**控えないと、戻ったときに日常のつもりの写真が旅で出る** */
    kind?: "daily";
    /**
     * 書いた画面の行き先（共同アルバム `?album=`・「この写真を見て撮影」`?inspiredBy=`）。
     * **同じ行き先の画面にだけ戻す**（2026-12-10 点検）。覚えていないと、普通の画面で書いた
     * 写真がアルバムの画面に戻ってアルバムに入り（仲間に見える）、逆向きにも取り違えた。
     * 古い控えには無い（＝普通の画面で書いたもの）
     */
    albumId?: string;
    inspiredBy?: string;
    items: DraftItem[];
};

/** 控えの行き先（共同アルバム・「この写真を見て撮影」）。どちらも無ければ普通の画面 */
export type DraftDest = { albumId?: string; inspiredBy?: string };

/**
 * **行き先ごとに置き場を分ける**（2026-12-10 点検）。置き場が1つだと、アルバムの画面の
 * 控えと普通の画面の控えが上書きし合うか、取り違えて別の行き先に戻った（アルバムに
 * 入って仲間に見える・元の写真の作者に通知が届く）。普通の画面は今までどおりの鍵
 */
export function draftSlot(dest: DraftDest): string {
    if (!dest.albumId && !dest.inspiredBy) return DRAFT_KEY;
    return `${DRAFT_KEY}:${dest.albumId ?? ""}:${dest.inspiredBy ?? ""}`;
}

/** 控えを戻してよいか。**時計を巻き戻した端末で、負の経過時間を「新しい」にしない** */
export function isDraftFresh(draft: Pick<UploadDraft, "t">, now: number): boolean {
    const age = now - draft.t;
    return age >= 0 && age < DRAFT_MAX_AGE_MS;
}

function openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DRAFT_DB, 1);
        req.onupgradeneeded = () => { req.result.createObjectStore(DRAFT_STORE); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return openDb().then((db) => new Promise<T>((resolve, reject) => {
        const tx = db.transaction(DRAFT_STORE, mode);
        const req = fn(tx.objectStore(DRAFT_STORE));
        tx.oncomplete = () => { db.close(); resolve(req.result); };
        tx.onerror = () => { db.close(); reject(tx.error); };
        tx.onabort = () => { db.close(); reject(tx.error); };
    }));
}

/**
 * **ログアウト・退会のあとは、次にログインするまで控えない。**
 * 投稿画面はログアウトの直後に閉じる（アンマウントで今の状態を書き直す）ので、
 * 消した控えを前の人の写真で書き戻さないようにする。セッションが切れただけ
 * （ログアウトを通らない）のときは止めない——写真を守っている最中だから。
 */
let blockedAfterSignOut = false;
/**
 * **別のタブでのログアウト・退会にも効かせる。** モジュールの変数はタブごと
 * なので、投稿画面を開いている別のタブは気づかず、前の人の写真を書き戻して
 * いた。印を localStorage にも置く（タブをまたいで読める）
 */
const SIGNED_OUT_KEY = "jp_upload_draft_signed_out";

function signedOutElsewhere(): boolean {
    try { return localStorage.getItem(SIGNED_OUT_KEY) === "1"; } catch { return false; }
}

/** ログアウト・退会で呼ぶ。控えを消し、次にログインするまで書かせない */
export async function forgetUploadDraftOnSignOut(): Promise<void> {
    blockedAfterSignOut = true;
    try { localStorage.setItem(SIGNED_OUT_KEY, "1"); } catch { /* 使えない端末ではこのタブだけ止める */ }
    await clearUploadDraft();
}

/** ログインが分かったら呼ぶ（書いてよい状態に戻す） */
export function allowUploadDraft(): void {
    blockedAfterSignOut = false;
    try { localStorage.removeItem(SIGNED_OUT_KEY); } catch { /* 無くてよい */ }
}

/** 控える。**失敗しても投げない**（プライベートモード・容量不足。画面は止めない） */
export async function saveUploadDraft(draft: UploadDraft): Promise<void> {
    if (typeof indexedDB === "undefined" || blockedAfterSignOut || signedOutElsewhere()) return;
    try { await run("readwrite", (s) => s.put(draft, draftSlot(draft))); } catch { /* 控えられなくても続ける */ }
}

/** 戻せる控えを読む。無い・古い・別の人の・読めないは null。消すのは先に走る片付け（`sweepStaleDrafts`）の役目 */
export async function readUploadDraft(userId: string, now = Date.now(), dest: DraftDest = {}): Promise<UploadDraft | null> {
    if (typeof indexedDB === "undefined") return null;
    // **先に片付けてから読む**（7db50d54 のレビュー）。片付けが、期限切れ・別の人の控えを全部の置き場から
    // 消す（読む置き場も含む）。以前は読んだあとに「その置き場を中身を見ずに消す」をしていたので、
    // 間に別タブが書き直した新しい控えまで消えた
    await sweepStaleDrafts(userId);
    try {
        const d = await run<UploadDraft | undefined>("readonly", (s) => s.get(draftSlot(dest)));
        if (!d || !Array.isArray(d.items) || d.items.length === 0) return null;
        // 戻さないだけで消さない（消すのは片付けの役目。ここで消すと、その間に書かれた控えを巻き込む）
        if (!isDraftFresh(d, now) || !userId || d.userId !== userId) return null;
        // 置き場の鍵と中身の行き先が食い違う控えは戻さない（念のため・取り違えない側へ倒す）
        if (draftSlot(d) !== draftSlot(dest)) return null;
        return d;
    } catch {
        return null;
    }
}

/**
 * **ほかの行き先の古い控え・別の人の控えを消す**（2026-12-10 点検・17492df2 のレビュー）。
 * 置き場を行き先ごとに分けたので、「この写真を見て撮影」の画面のように開き直さない置き場の
 * 控えは、ログアウトまで消えなかった。今の人の新しい控えは残す。
 *
 * **判定と削除は1本の書き込みのトランザクションの中で、時刻もその中で取る**（7db50d54 のレビュー）。
 * 以前は読んでから別のトランザクションで消し、時刻も呼んだ瞬間の値だったので、その間に別タブが
 * 書いた新しい控え（`t` が判定の時刻より後＝経過時間がマイナス）を「期限切れ」として消した。
 * 1本のトランザクションにまとめたので、あとから書かれた控えはカーソルから見えない。
 * 経過時間のマイナスは時計が戻ったときだけ起き、5分（`CLOCK_SKEW_MS`）を超えたら消す
 * （残すと、戻さないのに消えもせず原本の写真ごと残る・3360b77b）。時刻が壊れた控えも消す。
 * 誰の控えか分からない（`userId` が空）ときは何もしない——全員の控えを消してしまうので
 */
export async function sweepStaleDrafts(userId: string): Promise<void> {
    if (typeof indexedDB === "undefined" || !userId) return;
    try {
        const db = await openDb();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(DRAFT_STORE, "readwrite");
            const now = Date.now();
            const req = tx.objectStore(DRAFT_STORE).openCursor();
            req.onsuccess = () => {
                const cursor = req.result;
                if (!cursor) return;
                const d = cursor.value as UploadDraft | undefined;
                const age = d && Number.isFinite(d.t) ? now - d.t : Infinity;
                // 時計の戻り（経過時間がマイナス）も、少しの余裕（時刻合わせの小さな戻り）を超えたら消す。
                // 残すと、戻さない（`isDraftFresh` が偽）のに消えもせず、原本の写真ごと残り続ける。
                // 別タブとの競合は、判定と削除を1本のトランザクションにまとめたことで防げている
                // （このトランザクションより後に書かれた控えは、カーソルからそもそも見えない）
                if (!d || d.userId !== userId || age >= DRAFT_MAX_AGE_MS || age < -CLOCK_SKEW_MS) cursor.delete();
                cursor.continue();
            };
            tx.oncomplete = () => { db.close(); resolve(); };
            tx.onerror = () => { db.close(); reject(tx.error); };
            tx.onabort = () => { db.close(); reject(tx.error); };
        });
    } catch { /* 片付けられなくても続ける */ }
}

/**
 * 控えを消す。**行き先を渡せばその置き場だけ、渡さなければ全部**（ログアウト・退会は
 * 全部消す——前の人の写真をどの行き先にも残さない）
 */
export async function clearUploadDraft(dest?: DraftDest): Promise<void> {
    if (typeof indexedDB === "undefined") return;
    try {
        await run("readwrite", (s) => (dest ? s.delete(draftSlot(dest)) : s.clear()));
    } catch { /* 無ければそれでよい */ }
}
