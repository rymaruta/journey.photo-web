import React from "react";

/**
 * **チップの段**（2026-12-26 の板 Search_results）。左に段の名前（カテゴリ、タグ）、右にチップ。
 * 「すべて」が2つ並んでも、何の「すべて」かが分かる。
 *
 *   < 1024px … チップは1行のまま横に送る（右は画面の端まで）。`end`（「タグを外す」）は段の右端に止める
 *   `circles` … カテゴリの丸の段（間 14。段の名前は読み上げだけ）
 *   ≥ 1024px … 折り返して全部見せる。`end` は最後のチップの後ろ。「対象」もここから名前を出す
 *
 * 横に送る箱の上下 4px は、チップの当たり（`CHIP_HIT`）を中に収めるため。幅だけで決める（`matchMedia` で選ぶと水和のあとに組み替わる）
 */
export default function ChipRow({ id, label, labelOnlyWide = false, circles = false, end, testId, children }: {
    id: string; label: string; labelOnlyWide?: boolean; circles?: boolean; end?: React.ReactNode; testId: string; children: React.ReactNode;
}) {
    return (
        <div className="flex items-center gap-2 lg:items-start lg:gap-4">
            <p id={id} aria-hidden="true" className={`m-0 flex-none w-[52px] lg:w-[64px] lg:pt-[10px] text-text-3 ${labelOnlyWide || circles ? "max-lg:hidden" : ""}`} style={{ fontSize: "12px", lineHeight: "16px" }}>{label}</p>
            <div className="flex-1 min-w-0 flex items-center gap-2 lg:flex-wrap lg:gap-x-1.5 lg:gap-y-2.5">
                <div role="group" aria-labelledby={id} data-testid={testId}
                     className={`flex flex-1 min-w-0 py-1 overflow-x-auto no-scrollbar lg:contents ${circles ? "gap-3.5" : "gap-1.5"} ${end ? "" : "-mr-4 pr-4 sm:-mr-6 sm:pr-6"}`}>
                    {children}
                </div>
                {end}
            </div>
        </div>
    );
}
