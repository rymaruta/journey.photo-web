// lib/learn/covers.ts
//
// **教科書の章の写真**を選ぶ（一覧の札と、章の最初の1枚が同じ写真になる）。記事どうしで同じ写真を使わない。
// 2026-11-04 は新しい写真から順に割り当てていて、章の中身と合わなかった（「動きを写す」に止まった湖の写真など）。
// 2026-12-26 の板 Learn 8 で、章の話に合う写真を先に選ぶ:
//   入門        … F値の小さい写真（ぼけが見える）
//   紅葉・雪の特集 … 題・説明・タグに紅葉（雪）のある写真だけ。無ければ写真なし
//   ほかの章     … その章の「実例」の条件に合う写真（ピント・動き・レンズの章は KEY_RULE）。無ければ新しい写真
//   メーカー     … 機種の分かる写真

import type { Photo } from "@/lib/data/photos";
import type { LearnArticle } from "@/lib/data/learn/articles";
import type { Chapter } from "@/lib/data/learn/chapterTypes";
import { exampleRule } from "@/lib/data/learn/cameraBasics";
import { brandOfCamera } from "@/lib/data/learn/cameraBrands";
import { CHAPTERS } from "@/lib/data/learn/chapters";
import { isExampleCandidate, pickExamples, cameraOf } from "./examples";

const stamp = (p: Photo) => String(p.date || p.createdAt || "");

/** 特集の章と、写っている物を表す語（題・説明・タグの、日本語と英語の両方を見る） */
const SUBJECT: Record<string, RegExp> = {
    "autumn-leaves": /紅葉|もみじ|黄葉|momiji|(autumn|fall) (leaves|colou?rs|foliage)/i,
    "snow-scenery": /雪|\bsnow/i,
};
const words = (p: Photo) => JSON.stringify([p.title, p.description, p.tags]);

/** 話が撮影設定そのものの章は、その設定の写真を先に取る（ほかの章に使われないように） */
const KEY_RULE: Record<string, string> = { "focus-and-blur": "wide-aperture", motion: "slow-shutter", lenses: "telephoto" };

/** 章の「実例」の条件（出てくる順） */
const rulesOf = (c: Chapter) => c.sections.flatMap((s) => s.blocks).flatMap((b) => (b.t === "example" ? [b.rule] : []));

export function coverPhotos(photos: Photo[]): Partial<Record<LearnArticle["id"], Photo>> {
    const used = new Set<string>();
    const take = (list: Photo[]) => {
        const p = list.find((x) => !used.has(x.id));
        if (p) used.add(p.id);
        return p;
    };
    const candidates = photos.filter(isExampleCandidate);
    const newest = [...candidates].sort((a, b) => stamp(b).localeCompare(stamp(a)));
    const byRule = (id: string) => pickExamples(candidates, exampleRule(id), candidates.length);

    // 選べる写真が少ない順に決める（先に決めた写真は、あとの章では使わない）
    const out: Partial<Record<string, Photo>> = { "camera-basics": take(byRule("wide-aperture")) };
    const special = CHAPTERS.filter((c) => SUBJECT[c.slug]);
    for (const c of special) out[c.slug] = take(newest.filter((p) => SUBJECT[c.slug].test(words(p))));
    const rest = CHAPTERS.filter((c) => !SUBJECT[c.slug]);
    for (const [slug, rule] of Object.entries(KEY_RULE)) out[slug] = take(byRule(rule));
    for (const c of rest) out[c.slug] ??= take(rulesOf(c).flatMap(byRule));
    out["camera-brands"] = take(newest.filter((p) => !!brandOfCamera(cameraOf(p))));
    out.composition = take(newest);
    for (const c of rest) out[c.slug] ??= take(newest);
    return out;
}
