// app/spot-tour/page.tsx（サーバーコンポーネント）
//
// **「20スポットの旅」のページ**（2026-12-23）。20か所の写真を投稿した人の中から、抽選で賞品を贈る。
// 値と応募の決まりは `lib/data/spotTour.ts`。主催者の名前と問い合わせ先がそろうまでは 404（`spotTourReady`）。

import React from "react";
import { notFound } from "next/navigation";
import TrackedLink from "@/app/components/TrackedLink";
import Thumb from "@/app/components/Thumb";
import { loadAllPhotos } from "@/lib/server/photos";
import { learnMetadata } from "@/lib/learn/seo";
import { photoAltText } from "@/lib/utils/photoAlt";
import { ROUTES } from "@/lib/routes";
import { SPOT_TOUR, jaDay, spotTourReady, spotTourRules } from "@/lib/data/spotTour";

const T = SPOT_TOUR;
const PRIZE = `${T.prizeYen.toLocaleString("ja-JP")}円分の Amazonギフトカード`;
const DESCRIPTION = `観光スポット${T.goal}か所の写真を投稿すると、抽選で${T.winners}人に${PRIZE}。期間は${jaDay(T.start)}から${jaDay(T.end, false)}まで。昔の旅の写真でも参加できます。`;

export const metadata = spotTourReady(T)
    ? learnMetadata(ROUTES.SPOT_TOUR, T.title, DESCRIPTION, "website")
    : { title: T.title, robots: { index: false, follow: false } };

const PRIMARY = "inline-flex items-center justify-center min-h-[50px] px-7 rounded-full bg-white text-black font-semibold hover:bg-white/90 transition-colors";
const OUTLINE = "inline-flex items-center justify-center min-h-[50px] px-7 rounded-full ring-1 ring-line-strong text-white font-semibold hover:bg-white/5 transition-colors";

const STEPS = [
    { h: "写真を投稿する", p: "投稿の画面で、撮った観光スポットを選びます。" },
    { h: `${T.goal}か所そろえる`, p: `そろうと、自動で抽選に入ります。${T.bonusGoal}か所まで進むと、もう1口増えます。` },
    { h: "まだ写真がない場所を探す", p: "その場所の最初の1枚を投稿すると、抽選が1口増えます。" },
];

export default async function TenSpotsPage() {
    if (!spotTourReady(T)) notFound();
    const photos = (await loadAllPhotos()).filter((p) => p.published !== false).slice(0, T.goal);
    return (
        <main className="min-h-screen bg-bg text-white px-4 sm:px-6 md:px-8 pt-10 pb-24 mx-auto w-full max-w-5xl" data-testid="spot-tour">
            <header>
                <h1 className="m-0 font-serif font-bold wrap-anywhere" style={{ fontSize: "clamp(36px, 7vw, 60px)", lineHeight: 1.2 }}>{T.title}</h1>
                <p className="m-0 mt-4 text-white" style={{ fontSize: "18px", lineHeight: "30px" }}>
                    {`${T.goal}か所の写真を投稿すると、抽選で${T.winners}人に${PRIZE}`}
                </p>
                <p className="m-0 mt-2 text-text-2" style={{ fontSize: "15px", lineHeight: "26px" }}>
                    {`${jaDay(T.start)}から${jaDay(T.end, false)}まで`}
                </p>
                <div className="mt-6 flex flex-wrap gap-3">
                    <TrackedLink href={ROUTES.UPLOAD} prefetch={false} className={PRIMARY}>写真を投稿する</TrackedLink>
                    <TrackedLink href={ROUTES.SPOTS} prefetch={false} className={OUTLINE}>観光スポットを探す</TrackedLink>
                </div>
            </header>

            {photos.length === T.goal && (
                <ul className="m-0 mt-10 p-0 list-none grid grid-cols-5 gap-2 sm:gap-3" aria-label="投稿された写真の例">
                    {photos.map((p) => (
                        <li key={p.id} className="relative rounded-lg sm:rounded-xl overflow-hidden bg-surface-4" style={{ aspectRatio: "1 / 1" }}>
                            <Thumb photo={p} alt={photoAltText(p, "ja")} sizes="(min-width: 1024px) 190px, 18vw" cellAspect={1} />
                        </li>
                    ))}
                </ul>
            )}

            <section aria-labelledby="tour-how" className="mt-14">
                <h2 id="tour-how" className="m-0 font-serif font-bold" style={{ fontSize: "26px", lineHeight: "36px" }}>参加のしかた</h2>
                <ol className="m-0 mt-5 p-0 list-none grid gap-6 sm:grid-cols-3">
                    {STEPS.map((s, i) => (
                        <li key={s.h} className="border-t border-line-strong pt-4">
                            <span className="block text-accent font-semibold tabular-nums" style={{ fontSize: "20px", lineHeight: "28px" }} aria-hidden="true">{i + 1}</span>
                            <h3 className="m-0 mt-1 font-semibold" style={{ fontSize: "17px", lineHeight: "26px" }}>{s.h}</h3>
                            <p className="m-0 mt-1 text-text-2" style={{ fontSize: "15px", lineHeight: "26px" }}>{s.p}</p>
                        </li>
                    ))}
                </ol>
            </section>

            <section aria-labelledby="tour-rules" className="mt-14 max-w-3xl">
                <h2 id="tour-rules" className="m-0 font-serif font-bold" style={{ fontSize: "26px", lineHeight: "36px" }}>応募の決まり</h2>
                <dl className="m-0 mt-3">
                    {spotTourRules().map((r) => (
                        <div key={r.h} className="py-4 border-b border-line sm:grid sm:grid-cols-[9rem_1fr] sm:gap-4">
                            <dt className="font-semibold" style={{ fontSize: "15px", lineHeight: "26px" }}>{r.h}</dt>
                            <dd className="m-0 text-text-2" style={{ fontSize: "15px", lineHeight: "26px" }}>{r.p}</dd>
                        </div>
                    ))}
                </dl>
                {/* 注記2点は Amazon の商標ガイドラインの定型文。言い換えない */}
                <div className="mt-6 text-text-2 flex flex-col gap-2" style={{ fontSize: "13px", lineHeight: "22px" }} data-testid="spot-tour-notes">
                    <p className="m-0">{`本キャンペーンは${T.organizer}による提供です。本キャンペーンについてのお問い合わせは Amazon ではお受けしておりません。${T.organizer}キャンペーン事務局（${T.contact}）までお願いいたします。`}</p>
                    <p className="m-0">Amazon、Amazon.co.jp およびそれらのロゴは Amazon.com, Inc. またはその関連会社の商標です。</p>
                    <p className="m-0">Apple はこのキャンペーンに関わっていません。</p>
                </div>
            </section>
        </main>
    );
}
