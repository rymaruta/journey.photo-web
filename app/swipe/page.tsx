import { PAGE_BOX } from "../components/spotListShape";
import SwipeClient from "./SwipeClient";

/**
 * 観光スポットをスワイプで選ぶ（`/swipe`・2026-11-11）。見出しと一行は静的な HTML に入れ（検索に出す頁）、
 * 札の山と操作は画面（`SwipeClient`）。
 * 2026-12-02 判断（owner「言葉を揃えるをしよう」）: 「払う」はふだん使わない言い方なので「スワイプ」にした（iOS の `SpotSwipe` はまだ「払う」）
 */
export default function SwipePage() {
    return (
        <main className={`${PAGE_BOX} pt-5 lg:pt-8 pb-28 min-h-screen text-white bg-bg`}>
            <SwipeClient head={<>
                <p className="m-0 eyebrow text-accent">行き先を探す</p>
                <h1 className="m-0 mt-1 lg:mt-3 font-serif font-bold text-[22px] leading-[28px] lg:text-[40px] lg:leading-[48px]">
                    <span className="inline-block lg:block">スワイプで</span><span className="inline-block lg:block">行きたい場所を探す</span>
                </h1>
                <p className="m-0 mt-1 lg:mt-3 text-text-2 text-[13px] leading-[18px] lg:text-[15px] lg:leading-[22px]">
                    <span className="inline-block lg:block">右へスワイプすると行きたい、</span><span className="inline-block lg:block">左へスワイプすると見送る。</span>
                </p>
            </>} />
        </main>
    );
}
