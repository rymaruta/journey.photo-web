"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { userFetch } from "../utils/api";
import { log } from "../utils/log";
import { useMyPhotoIdList } from "./useMyPhotoIdList";
import {
    addGuestSpot, guestSpotKeys, NO_GUEST_SPOTS, removeGuestSpot, subscribeGuestSpots, type GuestSpotInfo,
} from "../utils/guestSpots";

/**
 * 「行きたい場所」（撮影スポットの保存）。
 *
 * ## 一覧を引く部分は `useMyPhotoIdList`（3つ目の写しをやめた）
 *
 * サーバーは `spots#<uid>` を `likes#<uid>` / `saves#<uid>` と**同じ形の1行**
 * （新しい順のリスト＋`rev`）で持ち、書き込みの規則も `userList.ts` 1つに
 * 寄せてある。ところが引く側は、切り出した共通部（`useMyPhotoIdList`）と
 * `useMyServerLikes`（その薄い包み）に加えて、**ここに3つ目の写し**が
 * あった——「まだ／聞けなかった／0件」を混ぜない扱い・投げた条件を添えて
 * 持つ仕掛け・中断の後始末が、同じ形で二重に書かれていた。
 * だから**ここも包みにする**。振る舞いは変えていない。
 *
 * 違うのは2つだけ:
 *
 *  - 応答の欄が `slugs`（写真のIDではなく撮影地のスラッグ）。
 *    共通部に欄の名前を渡す
 *  - **押す口がこのフックの中にある。** いいね・保存は押す側が別のフック
 *    （`usePhotoLikes` / `usePhotoSave`）なので一覧は読むだけだが、
 *    こちらは `toggle` がサーバーの返した一覧をそのまま映す。
 *    そのための口が共通部の `apply`
 *
 * ## 写真の「保存」とは別物
 *
 * 保存するのが写真ではなく**場所**（`/location/<スラッグ>`）なので、
 * 入れ物も口も別（`api-user/src/savedSpots.ts` の `spots#<uid>`）。
 *
 * ## 登録前は端末に入れ、登録したらアカウントへ移す（2026-12-16 から）
 *
 * 未ログインのあいだは、一覧も押す口も端末の控え（`lib/utils/guestSpots.ts`）を使う。
 * 新規登録かログインをして、サーバーの一覧が届いたら、控えを1件ずつ送り、
 * 入った分から端末の控えを外す。**和は取らない**——ログインしているあいだの正はいつもサーバーの一覧1つで、
 * 端末の控えは「移すまでの預かり」。だから「サーバーから消えたのに端末には残る」は起きない。
 *
 * それまでは「端末に控えを持たない」と決めていた（同じ端末を使う別の人に見える）。
 * ひゃんさんが板の頁27（27d）の形を選んだので変えた。控えは移したら消える。
 *
 * 引く側が未ログインとして呼ぶ（`useSavedSpots(false, …)`）と、控えの一覧になる。
 * 一覧を渡された部品が自分では引かないための呼び方でも同じだが、その答えは使われない。
 *
 * ## 「まだ」「聞けなかった」「0件」を混ぜない
 *
 * `useMyServerLikes` と同じ立場——というより、**同じ実装**になった。
 * 混ぜると、通信に失敗しただけの人に「保存した場所はまだありません」と
 * 言い切ることになる。
 */
export type SavedSpots = {
    /** 保存済みのスラッグ（新しい順）。取れていなければ空 */
    slugs: readonly string[];
    /** まだ分からない（ログイン確認中・取得中） */
    pending: boolean;
    /** 聞きに行って失敗した。**0件と混ぜない** */
    failed: boolean;
    /** そのスポットが保存済みか。**まだ分からない間は false を返さない** */
    isSaved: (slug: string) => boolean | undefined;
    /**
     * 保存／解除を切り替える。返るのは「切り替えられたか」。
     * `info` は未ログインで端末に入れるときだけ使う（登録の頁に載せる名前と絵）
     */
    toggle: (slug: string, info?: GuestSpotInfo) => Promise<boolean>;
    /** いま書き込み中のスラッグ（連打を止める） */
    busy: string | null;
    /** もう一度聞く */
    retry: () => void;
};

export function useSavedSpots(isAuthenticated: boolean, authLoading: boolean): SavedSpots {
    // **一覧を引くのは共通部1つ。** 経路と、応答の欄（`slugs`）だけが違う
    const server = useServerSavedSpots(isAuthenticated, authLoading);
    const guest = !authLoading && !isAuthenticated;
    // 最初の描画（サーバーで作った HTML と合わせる）は空。ログインの確かめが終わる前は `pending` なので出ない
    const guestKeys = useSyncExternalStore(subscribeGuestSpots, guestSpotKeys, () => NO_GUEST_SPOTS);
    const guestSet = useMemo(() => new Set(guestKeys), [guestKeys]);
    const guestIsSaved = useCallback((slug: string) => guestSet.has(slug), [guestSet]);
    const guestToggle = useCallback(async (slug: string, info?: GuestSpotInfo): Promise<boolean> => {
        if (!slug) return false;
        if (guestSet.has(slug)) {
            removeGuestSpot(slug);
            return true;
        }
        return addGuestSpot(slug, info);
    }, [guestSet]);
    const noop = useCallback(() => {}, []);

    const moving = useMoveGuestSpots(isAuthenticated, server, guestKeys.length);

    if (guest) {
        return { slugs: guestKeys, pending: false, failed: false, isSaved: guestIsSaved, toggle: guestToggle, busy: null, retry: noop };
    }
    return moving ? server.movingResult : server.result;
}

/**
 * 移す処理の様子。**頁の中でも頁をまたいでも1本だけ**なので、部品ごとではなくここで1つ持つ。
 *
 * 部品ごとに持っていたら、移している部品のほかは「端末は空」と見て、移す前に引いた一覧を
 * 決まったものとして出していた（移している間に別の頁へ移ると、入れた場所が「行きたい」のまま残る）。
 */
type Migration = {
    /** 送っている途中 */
    running: boolean;
    /** 終わった回の番号。部品はこれが進んだら一覧を引き直す */
    seq: number;
    /** 送れなかった分があった。この頁を開いているあいだは2度は試さない（失敗を繰り返して送り続けない） */
    gaveUp: boolean;
};
const NOT_MIGRATING: Migration = { running: false, seq: 0, gaveUp: false };
let migration = NOT_MIGRATING;
const migrationListeners = new Set<() => void>();
function setMigration(next: Migration): void {
    migration = next;
    for (const l of migrationListeners) l();
}
function subscribeMigration(cb: () => void): () => void {
    migrationListeners.add(cb);
    return () => { migrationListeners.delete(cb); };
}
const getMigration = () => migration;
const getNoMigration = () => NOT_MIGRATING;

/** 試験だけが使う（頁の読み込み直しの代わり） */
export function resetGuestSpotMigrationForTest(): void {
    migration = NOT_MIGRATING;
}

/**
 * 端末に預かった行きたい場所を、ログインしたアカウントへ移す。返すのは「移している途中か」。
 *
 * - サーバーの一覧が届いてから（**まだ／聞けなかった**のうちは動かない。届く前に送ると、
 *   入っているものを知らずに送ることになる）
 * - 移し終えるまでは、どの部品も「まだ分からない」として返す（移す前の一覧を出すと、端末で入れた
 *   場所が一瞬抜けて見え、その間に押すと解除ではなく保存が飛ぶ）
 * - 送るのは、先に始めた部品だけ（`running` で見る。同じ頁に何個並んでいても1回）
 * - 古い順に送る（サーバーは入れたものを上に積むので、端末で見ていた並びがそのまま残る）
 * - 終わったら、送った部品はサーバーの返した一覧を映し、ほかの部品は引き直す
 * - **端末から外すのは、アカウントに入ったのを確かめた1件ずつ**（2026-12-30）。先に全部消していたので、
 *   途中でタブを閉じると、まだ送っていない場所が端末からもアカウントからも無くなっていた。
 *   残った分は、次に開いたときに続きから移る。送れなかった分もそのまま端末に残る
 */
function useMoveGuestSpots(isAuthenticated: boolean, server: ServerSavedSpots, guestCount: number): boolean {
    const m = useSyncExternalStore(subscribeMigration, getMigration, getNoMigration);
    const { pending, failed, retry } = server.result;
    const { saved, apply } = server;
    // 自分で送った回の番号（その回は引き直さず、返った一覧を映す）
    const mine = useRef(-1);
    // 組まれたときにもう終わっていた回は、引き直さない（自分の一覧はそのあとに引いている）
    const seen = useRef(m.seq);
    useEffect(() => {
        if (!isAuthenticated || pending || failed || guestCount === 0 || m.running || m.gaveUp) return;
        const stored = guestSpotKeys();
        if (stored.length === 0) return;
        const seq = m.seq + 1;
        mine.current = seq;
        setMigration({ running: true, seq: m.seq, gaveUp: false });
        void (async () => {
            let last: string[] | null = null;
            let movedElsewhere = false;
            for (const k of [...stored].reverse()) {
                // ほかのタブが先に移した分は、もう端末に無い
                if (!guestSpotKeys().includes(k)) { movedElsewhere = true; continue; }
                if (!saved.has(k)) {
                    const list = await writeSpot(true, k);
                    if (!list) continue;
                    last = list;
                }
                removeGuestSpot(k);
            }
            // ほかのタブが移した分は、こちらが受け取った一覧に無いことがある。引き直す
            if (movedElsewhere) retry();
            else if (last) apply(last);
            // 送れなかった分か、端末から消せなかった分（書けない端末）が残っていたら、この頁ではもう試さない
            const now = guestSpotKeys();
            setMigration({ running: false, seq, gaveUp: stored.some((k) => now.includes(k)) });
        })();
    }, [isAuthenticated, pending, failed, guestCount, m, saved, apply, retry]);
    useEffect(() => {
        if (m.running || m.seq === seen.current) return;
        seen.current = m.seq;
        if (mine.current !== m.seq && isAuthenticated) retry();
    }, [m, isAuthenticated, retry]);
    // 移し始める前の描画（サーバーの一覧が届いた直後）も「途中」に数える
    return m.running || (isAuthenticated && !m.gaveUp && !pending && !failed && guestCount > 0);
}

/**
 * 1件入れる（`add`）か外して、**サーバーが返した一覧**を返す。できなければ null。
 * 自分で足し引きすると、失敗した回や上限で溢れた回に嘘の状態が残る
 */
async function writeSpot(add: boolean, slug: string): Promise<string[] | null> {
    try {
        const res = add
            ? await userFetch("/user/spots", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ slug }),
            })
            : await userFetch(`/user/spots/${encodeURIComponent(slug)}`, { method: "DELETE" });
        if (!res.ok) return null;
        const data = await res.json() as { slugs?: unknown };
        return Array.isArray(data.slugs) ? data.slugs.filter((x): x is string => typeof x === "string") : null;
    } catch (e) {
        log.warn("行きたい場所を更新できませんでした:", e);
        return null;
    }
}

type ServerSavedSpots = {
    result: SavedSpots;
    /** 移している途中に返す形（`pending` にして、押させない・一覧を出さない） */
    movingResult: SavedSpots;
    saved: ReadonlySet<string>;
    apply: (ids: readonly string[]) => void;
};

/** ログインしているあいだの行きたい場所（サーバーの一覧） */
function useServerSavedSpots(isAuthenticated: boolean, authLoading: boolean): ServerSavedSpots {
    const { photoIds: slugs, pending, failed, retry, apply } = useMyPhotoIdList(
        "/user/spots", "行きたい場所の一覧", isAuthenticated, authLoading, "slugs",
    );
    const [busy, setBusy] = useState<string | null>(null);
    /**
     * **連打の鍵は `ref` で持つ。**
     *
     * `busy`（state）で見ていたが、`toggle` の閉包が持つのは**その描画時の
     * 値**なので、同じフレームの2回押しはどちらも `busy === null` を見て
     * **2本とも飛ぶ**（`setBusy` が反映されるのは次の描画）。
     * `ref` なら同期的に立つ。state の方は**画面に出すため**に残す。
     */
    const writing = useRef<string | null>(null);

    const saved = useMemo(() => new Set(slugs), [slugs]);

    /**
     * **分からない間は `false` を返さない。**
     *
     * `false` を返すと、ボタンが一瞬「行きたい」に見えてから「保存済み」に
     * 変わる——その一瞬に押すと**解除ではなく保存**が飛ぶ（サーバーは
     * 冪等なので壊れないが、押した人には何も起きていないように見える）。
     * `undefined` を返して、呼び出し側が「まだ」を描けるようにする。
     *
     * **聞きに行って失敗した回も `undefined`。** 一度 `pending` だけを見て
     * いたので、失敗すると `slugs` が空＝**保存済みのスポットが「行きたい」と
     * 表示され**、`aria-pressed=false` と読み上げられ、押すと解除ではなく
     * 保存が飛んでいた（＝その場で解除できない）。**「聞けなかった」と
     * 「保存していない」を混ぜない**、というこのファイルの宣言そのもの。
     */
    const isSaved = useCallback(
        (slug: string) => (pending || failed ? undefined : saved.has(slug)),
        [pending, failed, saved],
    );

    const toggle = useCallback(async (slug: string): Promise<boolean> => {
        if (!slug || writing.current) return false;
        // **状態が分からないうちは押させない**（上と同じ理由）。
        // 失敗した回も含む——保存済みかどうかを知らずに書くと、
        // 解除のつもりの一押しが保存になる
        if (pending || failed) return false;
        const add = !saved.has(slug);
        writing.current = slug;
        setBusy(slug);
        try {
            const list = await writeSpot(add, slug);
            if (list === null) return false;
            apply(list);
            return true;
        } finally {
            writing.current = null;
            setBusy(null);
        }
    }, [pending, failed, saved, apply]);

    const result = useMemo(
        () => ({ slugs, pending, failed, isSaved, toggle, busy, retry }),
        [slugs, pending, failed, isSaved, toggle, busy, retry],
    );
    const movingResult = useMemo(
        () => ({ slugs, pending: true, failed: false, isSaved: () => undefined, toggle: async () => false, busy, retry }),
        [slugs, busy, retry],
    );
    return { result, movingResult, saved, apply };
}
