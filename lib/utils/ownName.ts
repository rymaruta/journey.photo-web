import { useSyncExternalStore } from "react";

/**
 * ログインしている人の表示名と @ユーザー名を、ページをまたいで覚える（顔写真の無い自分の顔の頭文字に使う）。
 *
 * 2026-12-01 確かめ役の指摘: ストーリーの列の自分の顔に名前を渡しておらず、顔写真の無い人は自分だけ人型のままだった。
 * 名前のためだけに `GET /user/profile` を増やさない（Lambda の往復が1本増える）。すでに読んでいる所
 * （名前を決める案内 `ProfileSetupBanner`、プロフィールの編集）が読んだ値をここに置き、顔はそれを使う。
 * 誰の名前かを一緒に持ち、ログインの人が替わったら使わない（`useOwnName`）
 */
export type OwnName = { userId: string; displayName: string | null; username: string | null };

let current: OwnName | null = null;
const listeners = new Set<() => void>();

export function setOwnName(next: OwnName | null): void {
    if (current?.userId === next?.userId && current?.displayName === next?.displayName
        && current?.username === next?.username) return;
    current = next;
    listeners.forEach((l) => l());
}

export function getOwnName(): OwnName | null {
    return current;
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

/** いまログインしている人（`userId`）の名前。まだ読んでいない、または別の人の名前なら null */
export function useOwnName(userId: string | null | undefined): OwnName | null {
    const value = useSyncExternalStore(subscribe, getOwnName, () => null);
    return value && userId && value.userId === userId ? value : null;
}
