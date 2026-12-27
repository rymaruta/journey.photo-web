"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { userFetch, sessionErrorMessage } from "../../../lib/utils/api";
import { usableObject } from "../../../lib/utils/apiRows";
import { readProHint, writeProHint } from "../../../lib/utils/proHint";
import { SettingsToggleRow } from "./SettingsParts";

/**
 * **自分の設定の値を1回だけ読む**（`GET /user/profile`）。前は Pro の行とプライバシーの節が、同じ物を別々に読んでいた。
 * 読めなかったときは入切を出さない（今の値が分からないまま切り替えさせない）。読み直せば両方が戻る
 */
export type OwnToggleField = "lightAlert" | "searchHidden";
export type OwnSettings = {
    status: "loading" | "ready" | "error";
    /** Pro の人か。読む前は、前にこの端末で読めた答え */
    pro: boolean;
    values: Record<OwnToggleField, boolean>;
    set: (field: OwnToggleField, on: boolean) => void;
    reload: () => Promise<void>;
};

export function useOwnSettings(): OwnSettings {
    const [status, setStatus] = useState<OwnSettings["status"]>("loading");
    const [pro, setPro] = useState(readProHint);
    const [values, setValues] = useState<OwnSettings["values"]>({ lightAlert: true, searchHidden: false });
    const alive = useRef(true);

    const reload = useCallback(async () => {
        try {
            const res = await userFetch("/user/profile");
            const p = res.ok ? usableObject<Record<string, unknown>>(await res.json().catch(() => null), "GET /user/profile") : null;
            if (!alive.current) return;
            if (!p) { setStatus("error"); return; }
            setPro(p.pro === true);
            writeProHint(p.pro === true);
            // 本人の応答には常に真偽で載る。無ければ既定（知らせは受け取る、検索には出す）
            setValues({ lightAlert: p.lightAlert !== false, searchHidden: p.searchHidden === true });
            setStatus("ready");
        } catch {
            if (alive.current) setStatus("error");
        }
    }, []);

    useEffect(() => {
        alive.current = true;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 状態が変わるのは返事が来た後
        void reload();
        return () => { alive.current = false; };
    }, [reload]);

    const set = useCallback((field: OwnToggleField, on: boolean) => setValues((v) => ({ ...v, [field]: on })), []);
    return { status, pro, values, set, reload };
}

/** 入切1つ。押すとすぐ替え、`PUT /user/profile` にその項目だけを送る。送れなければ元に戻す（隠したつもりで出ている、を作らない） */
export function OwnToggle({ field, label, detail, own, locale, testId }: {
    field: OwnToggleField; label: string; detail: string; own: OwnSettings; locale: "ja" | "en"; testId?: string;
}) {
    const en = locale === "en";
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const busy = useRef(false);
    const on = own.values[field];

    const toggle = async () => {
        if (busy.current) return;
        busy.current = true;
        own.set(field, !on);
        setSaving(true);
        setError(null);
        try {
            const res = await userFetch("/user/profile", { method: "PUT", body: JSON.stringify({ [field]: !on }) });
            if (!res.ok) throw new Error(String(res.status));
        } catch (e) {
            own.set(field, on);
            setError(sessionErrorMessage(e)
                ?? (en ? "Couldn't change this.\nYour setting is the same as before. Please try again." : "切り替えられませんでした。\n設定は前のままです。もう一度お試しください。"));
        } finally {
            busy.current = false;
            setSaving(false);
        }
    };

    return (
        <SettingsToggleRow label={label} detail={detail} on={on} disabled={saving} error={error}
                           loading={own.status === "loading"} onToggle={() => void toggle()} testId={testId} />
    );
}
