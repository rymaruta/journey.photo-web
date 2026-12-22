import { expect } from "vitest";

/**
 * 口が返した応答の形を照らす（共通の関数に寄せたときの付け忘れの見張り、2026-12-10）。
 *
 * - 成功（2xx）のヘッダーは `ok` と完全に同じ（既定は Content-Type だけ）
 * - 失敗（4xx・5xx）のヘッダーは Content-Type だけで、本文は `{ error }` だけ。
 *   `code` やほかの欄を持ってよいのは `allowed` に書いた組み合わせだけ。
 *   `allowed` に書いた code を持つ失敗は、そこに書いた欄を**ちょうど**持つ（足りなくても多くても落ちる）
 *
 * 試験の `invoke` をこれで包むと、既存の試験が通る道すべてで形を見張れる。
 */
export type ShapeRules = {
    /** 成功のときのヘッダー（既定は Content-Type だけ） */
    ok?: Record<string, string>;
    /**
     * 失敗の本文に `error` のほかに持つ欄（`code` の値ごと。`""` は code なし）。
     * その code を持つ失敗は、この欄を**ちょうど**持つ（足りなくても多くても落ちる）
     */
    allowed?: Record<string, string[]>;
};

export const JSON_ONLY = { "Content-Type": "application/json" };

export function expectShape<T>(res: T, rules: ShapeRules = {}): T {
    const r = res as unknown as { statusCode?: number; headers?: Record<string, string>; body?: string } | undefined;
    if (!r || typeof r.statusCode !== "number") return res;
    if (r.statusCode < 400) {
        expect(r.headers, `${r.statusCode} のヘッダー`).toStrictEqual(rules.ok ?? JSON_ONLY);
        return res;
    }
    expect(r.headers, `${r.statusCode} のヘッダー`).toStrictEqual(JSON_ONLY);
    const body = JSON.parse(r.body ?? "") as Record<string, unknown>;
    expect(typeof body.error, `${r.statusCode} の本文に error が無い`).toBe("string");
    const code = typeof body.code === "string" ? body.code : "";
    const extra = Object.keys(body).filter((k) => k !== "error" && k !== "code").sort();
    if (code === "" && extra.length === 0 && !("code" in body)) return res;
    const allowed = rules.allowed ?? {};
    expect(Object.keys(allowed), `${r.statusCode} の知らない code: ${JSON.stringify(body.code)}`).toContain(code);
    expect(extra, `${r.statusCode}（${code}）の知らない欄`).toStrictEqual([...(allowed[code] ?? [])].sort());
    return res;
}

/** 口を包み、返った応答の形を毎回照らす（`expectShape`） */
export function shaped<H>(handler: H, rules?: ShapeRules): H {
    const h = handler as unknown as (...args: unknown[]) => Promise<unknown>;
    return (async (...args: unknown[]) => expectShape(await h(...args), rules)) as unknown as H;
}

/** 本人向けの答えと、署名つき URL の答えのヘッダー（共有キャッシュに載せない） */
export const JSON_NO_STORE = { ...JSON_ONLY, "Cache-Control": "private, no-store" };

/**
 * 自分のプロフィールの口（`userProfile.ts` の GET と PUT）の決まり。成功は共有キャッシュに載せない。失敗で `error` のほかに持ってよいのは、
 * ひどい言葉の断り（`content_rejected` と `matched`）と、ピン留めの上限（code なしで `pinnedPhotoIds`）だけ
 */
export const PROFILE_RULES: ShapeRules = {
    ok: JSON_NO_STORE,
    allowed: { content_rejected: ["matched"], "": ["pinnedPhotoIds"] },
};

/** 公開のプロフィールの口（`getPublicProfile`）の決まり。だれが見ても同じ答えなので Content-Type だけ */
export const PUBLIC_PROFILE_RULES: ShapeRules = { ...PROFILE_RULES, ok: JSON_ONLY };
