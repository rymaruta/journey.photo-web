import React from "react";
import { LINE_MAP_H, LINE_MAP_SHAPES, LINE_MAP_W } from "../../lib/data/japanLineMap";

/**
 * 旅の一行に置く小さい日本地図（iOS の `JapanLineMap`・幅 33）。行った県は真鍮、まだの県は灰。
 * 見るだけで、押せない。数は隣の字が言うので読み上げにも出さない
 */
export default function JapanLineMap({ visited }: { /** 行った県のスラッグ */ visited: ReadonlySet<string> }) {
    return (
        <svg aria-hidden="true" data-testid="japan-line-map" viewBox={`0 0 ${LINE_MAP_W} ${LINE_MAP_H}`} width={33} className="block h-auto">
            {LINE_MAP_SHAPES.map(([slug, d]) => (
                <path key={slug} d={d} data-visited={visited.has(slug) ? slug : undefined}
                      className={visited.has(slug) ? "fill-accent" : "fill-white/28"} />
            ))}
        </svg>
    );
}
