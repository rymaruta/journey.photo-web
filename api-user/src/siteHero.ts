import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { getUserId, isAdmin, json, jsonError, NO_STORE, decodeBody, parseJsonObject, BAD_REQUEST_MESSAGE } from "./http";
import { listMyPhotos } from "./ddb-photos";
import { requestSiteRebuild } from "./rebuild";
import { assertLiveCaller } from "./liveCaller";
import type { Photo } from "./types";

/**
 * **Web のトップの大きな写真の設定**（2026-12-16 ひゃんさん「管理者だけ変更できる機能も欲しい。選択かランダムにできるのがいい」
 * 「アプリ側から変更できると嬉しい」）。管理者（Cognito の `admin` の組）だけが読み書きできる。ほかの人には 404 を返す（口があることも見せない）。
 *
 *     GET /user/admin/site-hero   今の設定と、選べる写真（自分の公開の写真で、大きく出せるもの）
 *     PUT /user/admin/site-hero   設定を変える。変えたらサイトの作り直しを頼む（静的なトップに焼くため。反映は作り直しのあと）
 *
 * ## 持ち方（2026-12-16 ひゃんさん承認「任せる」）
 *
 * photos テーブルの1行 `sitehero#web`。新しい表と GSI は作らない。行は `userId` も `src` も持たないので、
 * 写真の索引にも一覧にも、ビルドの写真の同期（`src` を持つ行だけ）にも出ない。ビルドは別にこの行を読み、
 * `app/data/site-hero.json` に設定だけを書く（`scripts/sync-photos-from-ddb.js` の `siteHeroFields`）。
 *
 *     mode       "fixed" | "random"
 *     photoId    固定の写真（fixed のとき）
 *     scope      ランダムの範囲 "mine" | "picks" | "season" | "all"（random のとき）
 *     ownerId    「自分の写真」の自分（scope が mine のとき。変えた管理者）
 *     updatedAt  変えた時刻
 *     updatedBy  変えた管理者（ビルドには出さない）
 */
export const SITE_HERO_ID = "sitehero#web";
export const SITE_HERO_SCOPES = ["mine", "picks", "season", "all"] as const;
export type SiteHeroScope = (typeof SITE_HERO_SCOPES)[number];
export type SiteHeroSetting =
    | { mode: "fixed"; photoId: string }
    | { mode: "random"; scope: SiteHeroScope; ownerId?: string };

/** 既定（行が無いとき）。Web の `DEFAULT_HERO_SETTING` と同じ1枚（夕暮れの棚田） */
export const DEFAULT_SITE_HERO: SiteHeroSetting = { mode: "fixed", photoId: "72825bee-906b-4a5c-857d-41fa4a51c8c8" };

/** 大きく出せる写真の長い辺（Web の `HERO_MIN_LONG_EDGE` と同じ） */
export const HERO_MIN_LONG_EDGE = 1200;
/** 選べる写真として返す数の上限 */
export const CHOICES_MAX = 300;

const ID_RE = /^[A-Za-z0-9-]{1,80}$/;

/** 写真の行（型に無い欄も読む: 大きさ、気をつける写真の印、ストーリー、公開範囲） */
type HeroRow = Partial<Photo> & { width?: number; height?: number; sensitive?: boolean; story?: boolean; audience?: unknown };

/** 大きく出せる写真か（Web の `heroUsable` と同じ決まり。加えて、公開の一覧に出ない写真は選ばせない） */
export function heroUsable(p: HeroRow | null | undefined): boolean {
    if (!p || p.published === false || p.sensitive === true) return false;
    if (p.story === true || p.audience) return false;
    if (!p.src || !p.srcAvif) return false;
    const w = p.width ?? 0, h = p.height ?? 0;
    if (w > 0 && h > 0 && Math.max(w, h) < HERO_MIN_LONG_EDGE) return false;
    return true;
}

/** 保存された行（か、送られた本文）から設定を読む。読めなければ null */
export function readSetting(raw: unknown): SiteHeroSetting | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (r.mode === "fixed" && typeof r.photoId === "string" && ID_RE.test(r.photoId)) return { mode: "fixed", photoId: r.photoId };
    if (r.mode === "random" && typeof r.scope === "string" && (SITE_HERO_SCOPES as readonly string[]).includes(r.scope)) {
        const ownerId = typeof r.ownerId === "string" && ID_RE.test(r.ownerId) ? r.ownerId : undefined;
        if (r.scope === "mine") return ownerId ? { mode: "random", scope: "mine", ownerId } : null;
        return { mode: "random", scope: r.scope as SiteHeroScope };
    }
    return null;
}

/** 選ぶ画面に返す写真の形（小さい版と題と撮影地だけ） */
export function choiceOf(p: HeroRow & { id: string }) {
    return {
        id: p.id,
        thumb: p.thumbSrc ?? p.src ?? "",
        // 題は日本語と英語の両方を持つことがある。選ぶ画面には日本語（無ければ英語）
        title: typeof p.title === "string" ? p.title : (p.title?.ja ?? p.title?.en ?? ""),
        location: p.location ?? "",
        width: p.width ?? 0,
        height: p.height ?? 0,
    };
}

async function readRow(): Promise<{ setting: SiteHeroSetting; updatedAt: string | null }> {
    const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: SITE_HERO_ID }, ConsistentRead: true }));
    const setting = readSetting(res.Item);
    return { setting: setting ?? DEFAULT_SITE_HERO, updatedAt: setting && typeof res.Item?.updatedAt === "string" ? res.Item.updatedAt : null };
}

async function readPhoto(id: string): Promise<(HeroRow & { id: string }) | null> {
    const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id } }));
    // 写真でない行（`src` を持たない）を写真として扱わない
    return res.Item && typeof res.Item.src === "string" ? (res.Item as HeroRow & { id: string }) : null;
}

export const handler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const uid = getUserId(event);
    if (!uid) return jsonError(401, "認証が必要です");
    // 管理者でなければ、口が無いのと同じ答え（ほかの人に見せない）
    if (!isAdmin(event)) return jsonError(404, "見つかりません", "notFound");
    const gone = await assertLiveCaller(uid);
    if (gone) return gone;
    const route = event.routeKey;
    try {
        if (route === "GET /user/admin/site-hero") {
            const [{ setting, updatedAt }, mine] = await Promise.all([readRow(), listMyPhotos(uid)]);
            const choices = mine.filter(heroUsable).slice(0, CHOICES_MAX).map(choiceOf);
            // 固定の写真が自分の写真でなくても、何を固定しているかは見せる
            let current = setting.mode === "fixed" ? choices.find((c) => c.id === setting.photoId) ?? null : null;
            if (setting.mode === "fixed" && !current) {
                const p = await readPhoto(setting.photoId);
                current = p && heroUsable(p) ? choiceOf(p) : null;
            }
            return json(200, { setting, updatedAt, current, choices }, NO_STORE);
        }
        if (route === "PUT /user/admin/site-hero") {
            const body = parseJsonObject(decodeBody(event));
            if (!body) return jsonError(400, BAD_REQUEST_MESSAGE);
            // 「自分の写真」の自分は、送られた値ではなく変えた管理者
            const next = readSetting(body.mode === "random" && body.scope === "mine" ? { ...body, ownerId: uid } : body);
            if (!next) return jsonError(400, "設定の形が正しくありません", "badSetting");
            if (next.mode === "fixed") {
                const p = await readPhoto(next.photoId);
                if (!p || !heroUsable(p)) return jsonError(400, "この写真は大きく出せません（公開で、長い辺が1200以上の写真を選んでください）", "notUsable");
            }
            const updatedAt = new Date().toISOString();
            await ddb.send(new PutCommand({ TableName: PHOTOS_TABLE, Item: { id: SITE_HERO_ID, ...next, updatedAt, updatedBy: uid } }));
            const rebuild = await requestSiteRebuild("site hero updated", { coalesce: true }).catch(() => false);
            return json(200, { setting: next, updatedAt, rebuild }, NO_STORE);
        }
        return jsonError(404, "見つかりません", "notFound");
    } catch (e) {
        console.error("site hero failed:", e instanceof Error ? e.name : "unknown");
        return jsonError(500, "設定を読み書きできませんでした");
    }
};
