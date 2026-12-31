import { useEffect, useRef, useState } from "react";
import { userFetch, sessionErrorMessage } from "../../../lib/utils/api";
import { usableObject } from "../../../lib/utils/apiRows";

/**
 * 自分のプロフィールの真偽の項目を1つ、設定の行で入れ切りする（`GET` / `PUT /user/profile`）。
 *
 * @param read 応答から今の値を読む。**行を出さないなら null**（モジュールの外側に置いた関数を渡す）
 * @returns `on` が null の間は何も描かない——まだ・対象でない・読めなかった
 *   （今の値が分からないまま切り替えさせない）
 */
export function useProfileToggle(key: string, read: (profile: Record<string, unknown>) => boolean | null, en: boolean) {
    const [on, setOn] = useState<boolean | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const busy = useRef(false);

    useEffect(() => {
        let live = true;
        void (async () => {
            try {
                const res = await userFetch("/user/profile");
                if (!res.ok || !live) return;
                const profile = usableObject<Record<string, unknown>>(await res.json().catch(() => null), "GET /user/profile");
                if (profile && live) setOn(read(profile));
            } catch { /* 読めなければ行を出さない */ }
        })();
        return () => { live = false; };
    }, [read]);

    const toggle = async () => {
        if (busy.current) return;
        busy.current = true;
        setOn(!on);
        setSaving(true);
        setError(null);
        try {
            const res = await userFetch("/user/profile", { method: "PUT", body: JSON.stringify({ [key]: !on }) });
            if (!res.ok) throw new Error(String(res.status));
        } catch (e) {
            // 送れなければ元に戻す（切り替えたつもりで効いていない、を作らない）
            setOn(on);
            setError(sessionErrorMessage(e)
                ?? (en ? "Couldn't change this. Please try again." : "切り替えられませんでした。もう一度お試しください。"));
        } finally {
            busy.current = false;
            setSaving(false);
        }
    };

    return { on, saving, error, toggle };
}
