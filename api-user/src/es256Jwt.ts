import { createPrivateKey, sign, type KeyObject } from "node:crypto";

/**
 * Apple の鍵（.p8・EC の P-256）で ES256 の JWT を作る。APNs の署名・Apple でサインインの client secret・
 * Apple の地図（MapKit JS）のトークンが同じ作り方なので、ここ1か所にまとめた（2026-12-02 判断）。
 *
 * 🔴 **署名は R||S の生の形**（`ieee-p1363`）。既定の DER で送ると Apple は「鍵が違う」に見える形で断る
 *    （APNs は 403 `InvalidProviderToken`）。
 */
export function signEs256Jwt(header: Record<string, unknown>, payload: Record<string, unknown>, key: KeyObject | string): string {
    const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const head = enc({ alg: "ES256", ...header });
    const body = enc(payload);
    const sig = sign("sha256", Buffer.from(`${head}.${body}`), {
        key: typeof key === "string" ? createPrivateKey(key) : key,
        dsaEncoding: "ieee-p1363",
    });
    return `${head}.${body}.${sig.toString("base64url")}`;
}
