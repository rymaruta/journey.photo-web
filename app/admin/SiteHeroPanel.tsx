"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocale } from "../i18n/context";
import { useToast } from "../../lib/hooks/useToast";
import { readApiError } from "../../lib/utils/api";
import { publicImageUrl } from "@/lib/utils/seo";
import { HERO_SCOPES, type HeroScope } from "../../lib/utils/homeHeroPhoto";

/**
 * **トップの大きな写真の設定**（管理者だけ。2026-12-16 ひゃんさん「管理者だけ変更できる機能も欲しい。選択かランダムにできるのがいい」）。
 *
 * 読み書きは利用者 API の `/user/admin/site-hero`（管理者でなければ 404）。トップは静的なので、
 * 保存したらサーバーがサイトの作り直しを頼み、作り直しのあとに出る。アプリのメニューの管理者の欄からも同じ口で変えられる。
 */
type Choice = { id: string; thumb: string; title: string; location: string; width: number; height: number };
type Setting = { mode: "fixed"; photoId: string } | { mode: "random"; scope: HeroScope; ownerId?: string };
type Loaded = { setting: Setting; updatedAt: string | null; current: Choice | null; choices: Choice[] };

export const SCOPE_LABELS: Record<HeroScope, { ja: string; en: string }> = {
    mine: { ja: "自分の写真", en: "My photos" },
    picks: { ja: "運営のおすすめ", en: "Our picks" },
    season: { ja: "いまの季節", en: "This season" },
    all: { ja: "みんなの写真", en: "Everyone's photos" },
};

export default function SiteHeroPanel() {
    const { locale } = useLocale();
    const en = locale === "en";
    const { showToast } = useToast();
    const [data, setData] = useState<Loaded | null>(null);
    const [error, setError] = useState(false);
    const [mode, setMode] = useState<"fixed" | "random">("fixed");
    const [photoId, setPhotoId] = useState<string | null>(null);
    const [scope, setScope] = useState<HeroScope>("mine");
    const [saving, setSaving] = useState(false);
    const alive = useRef(true);
    useEffect(() => () => { alive.current = false; }, []);

    const apply = useCallback((d: Loaded) => {
        setData(d);
        setMode(d.setting.mode);
        if (d.setting.mode === "fixed") setPhotoId(d.setting.photoId);
        else setScope(d.setting.scope);
    }, []);

    const load = useCallback(async () => {
        setError(false);
        try {
            const { userFetch } = await import("../../lib/utils/api");
            const res = await userFetch("/user/admin/site-hero", { cache: "no-store" });
            if (!res.ok) throw new Error(String(res.status));
            const d = (await res.json()) as Loaded;
            if (alive.current) apply(d);
        } catch {
            if (alive.current) setError(true);
        }
    }, [apply]);

    useEffect(() => { void load(); }, [load]);

    const saved = data?.setting;
    const changed = !!saved && (mode !== saved.mode
        || (mode === "fixed" && saved.mode === "fixed" && photoId !== saved.photoId)
        || (mode === "random" && saved.mode === "random" && scope !== saved.scope));
    const canSave = changed && !saving && (mode === "random" || !!photoId);

    const save = async () => {
        if (!canSave) return;
        setSaving(true);
        try {
            const { userFetch } = await import("../../lib/utils/api");
            const body = mode === "fixed" ? { mode, photoId } : { mode, scope };
            const res = await userFetch("/user/admin/site-hero", { method: "PUT", body: JSON.stringify(body) });
            if (!res.ok) {
                showToast(await readApiError(res, en ? "Could not save." : "保存できませんでした"), "error");
                return;
            }
            const r = (await res.json()) as { rebuild?: boolean };
            showToast(r.rebuild === false
                ? (en ? "Saved. It will show after the next site rebuild." : "保存しました。次にサイトを作り直したときにトップに出ます")
                : (en ? "Saved. It will show on the home page in a few minutes." : "保存しました。数分でトップに出ます"), "success");
            await load();
        } catch {
            showToast(en ? "Could not save. Check your connection." : "保存できませんでした。通信を確かめてください", "error");
        } finally {
            if (alive.current) setSaving(false);
        }
    };

    // 固定している写真が自分の写真でなくても、一覧の先頭に出す
    const choices = data
        ? (data.current && !data.choices.some((c) => c.id === data.current!.id) ? [data.current, ...data.choices] : data.choices)
        : [];
    const pill = (on: boolean) =>
        `px-4 py-2 rounded-full text-sm transition active:scale-95 motion-reduce:active:scale-100 ${on ? "bg-primary text-ink font-semibold" : "bg-surface ring-1 ring-line text-white/70 hover:text-white"}`;

    return (
        <section aria-labelledby="site-hero-title" className="mb-8 rounded-2xl bg-surface ring-1 ring-line p-4 sm:p-5" data-testid="site-hero-panel">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                <h2 id="site-hero-title" className="text-lg font-semibold">{en ? "Home page photo" : "トップの大きな写真"}</h2>
                {data && (
                    <p className="text-xs text-white/55" data-testid="site-hero-now">
                        {data.setting.mode === "fixed"
                            ? `${en ? "Now: fixed" : "いま: 固定"}${data.current?.title ? `「${data.current.title}」` : ""}`
                            : `${en ? "Now: random" : "いま: ランダム"}（${SCOPE_LABELS[data.setting.scope][en ? "en" : "ja"]}）`}
                    </p>
                )}
            </div>

            {error ? (
                <div className="flex items-center gap-3 py-2">
                    <p className="text-sm text-white/70">{en ? "Could not load the setting." : "設定を読み込めませんでした"}</p>
                    <button onClick={() => void load()} className="px-4 py-2 rounded-full text-sm bg-accent-fill text-ink font-semibold" style={{ minHeight: 44 }}>
                        {en ? "Retry" : "もう一度"}
                    </button>
                </div>
            ) : !data ? (
                <div className="h-28 rounded-xl bg-surface-2 animate-pulse motion-reduce:animate-none" aria-label={en ? "Loading" : "読み込み中"} />
            ) : (
                <>
                    <div className="flex gap-2 mb-4" role="radiogroup" aria-label={en ? "How to choose" : "選び方"}>
                        <button role="radio" aria-checked={mode === "fixed"} onClick={() => setMode("fixed")} className={pill(mode === "fixed")}>
                            {en ? "Pick one" : "選んで固定"}
                        </button>
                        <button role="radio" aria-checked={mode === "random"} onClick={() => setMode("random")} className={pill(mode === "random")}>
                            {en ? "Random" : "ランダム"}
                        </button>
                    </div>

                    {mode === "fixed" ? (
                        choices.length === 0 ? (
                            <p className="text-sm text-white/60 py-2">
                                {en ? "No photos large enough yet (published, long edge 1200px or more)." : "大きく出せる写真がまだありません（公開で、長い辺が1200以上の写真）"}
                            </p>
                        ) : (
                            <ul className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1 snap-x" aria-label={en ? "Your photos" : "自分の写真"}>
                                {choices.map((c) => {
                                    const on = c.id === photoId;
                                    return (
                                        <li key={c.id} className="snap-start shrink-0">
                                            <button
                                                onClick={() => setPhotoId(c.id)}
                                                aria-pressed={on}
                                                aria-label={c.title || c.location || (en ? "Untitled" : "無題")}
                                                className={`relative block w-28 h-20 rounded-lg overflow-hidden transition active:scale-95 motion-reduce:active:scale-100 ${on ? "ring-2 ring-accent" : "ring-1 ring-line opacity-80 hover:opacity-100"}`}
                                            >
                                                {/* eslint-disable-next-line @next/next/no-img-element -- 管理者の画面の小さい版。最適化の経路は通さない */}
                                                <img src={publicImageUrl(c.thumb)} alt="" loading="lazy" className="w-full h-full object-cover" draggable={false} />
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )
                    ) : (
                        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={en ? "Which photos" : "どの写真から"}>
                            {HERO_SCOPES.map((s) => (
                                <button key={s} role="radio" aria-checked={scope === s} onClick={() => setScope(s)} className={pill(scope === s)}>
                                    {SCOPE_LABELS[s][en ? "en" : "ja"]}
                                </button>
                            ))}
                        </div>
                    )}

                    <div className="mt-4 flex flex-wrap items-center gap-3">
                        <button
                            onClick={() => void save()}
                            disabled={!canSave}
                            className="px-5 py-2.5 rounded-full text-sm font-semibold bg-accent-fill text-ink transition hover:brightness-110 active:scale-[0.98] disabled:opacity-40 disabled:active:scale-100"
                            style={{ minHeight: 44 }}
                        >
                            {saving ? (en ? "Saving…" : "保存中…") : (en ? "Save" : "保存する")}
                        </button>
                        <p className="text-xs text-white/50">
                            {mode === "random"
                                ? (en ? "Each visit shows one of up to 8 photos." : "開くたびに、いちばん多くて8枚の中から1枚が出ます")
                                : (en ? "It shows after the site is rebuilt." : "サイトを作り直したあとにトップに出ます")}
                        </p>
                    </div>
                </>
            )}
        </section>
    );
}
