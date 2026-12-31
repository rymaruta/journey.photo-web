"use client";

import { useEffect, useMemo, useState } from "react";
import type { Photo } from "../data/photos";
import { fetchPhotoById } from "../utils/photoById";
import { isDaily } from "../utils/photoKind";

/** 1回に読みに行く数（消えた写真の id も残っているので切る） */
const MAX = 60;
const AT_ONCE = 4;
const NONE: ReadonlyMap<string, Photo> = new Map();

/**
 * いいねと保存の一覧のうち、公開の一覧に無い**日常の写真**を1枚ずつ読む（日常は一覧の口に入らない）。
 * `ids` は一覧が届くまで `null`。`pending` の間は「まだありません」と言わない。読めなかった分は、無いものとして扱う
 */
export function useLoosePhotos(ids: readonly string[] | null): { found: ReadonlyMap<string, Photo>; pending: boolean } {
    const key = useMemo(() => (ids ?? []).slice(0, MAX).join("\n"), [ids]);
    const [result, setResult] = useState<{ key: string; found: ReadonlyMap<string, Photo> }>({ key: "", found: NONE });
    useEffect(() => {
        if (!key) return;
        const controller = new AbortController();
        const queue = key.split("\n");
        const found = new Map<string, Photo>();
        const worker = async () => {
            for (let id = queue.shift(); id !== undefined && !controller.signal.aborted; id = queue.shift()) {
                const p = await fetchPhotoById(id, controller.signal).catch(() => null);
                if (p && isDaily(p)) found.set(id, p);
            }
        };
        void Promise.all(Array.from({ length: AT_ONCE }, worker)).then(() => {
            if (!controller.signal.aborted) setResult({ key, found });
        });
        return () => controller.abort();
    }, [key]);
    const done = result.key === key;
    return { found: done ? result.found : NONE, pending: !done };
}
