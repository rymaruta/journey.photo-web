import React from "react";

/**
 * **中部の小見出し**（北陸、甲信越、東海）。地方の中を分ける1段下の見出し（2026-12-02 判断・札 journey.photo-ios#797）。
 *
 * 観光スポットの一覧（`/spots`）、ホームの「観光スポットを県から探す」、今日の頁の県のリンクで**同じ形**にする
 * （以前は画面ごとに 13・text-2、12・text-3 の細字、13・text-3 と割れていた）。
 * 形はアプリの `PrefectureGridView` の小見出しと同じ:
 *
 * - 字は板 02 の Caption 12（本文系の最小）、SF 600、色は text-3。明朝にしない（板 05「小さな段に明朝の題は置かない」）
 * - 上は最初の小見出しが 12（JPSpace.s）、2つ目からは 16（JPSpace.m）。下は 8（JPSpace.xs）。どれも板 02b の物差し
 *
 * 見出しの段（h3〜h5）は置き場で変わるので `as` で受ける。飾りではなく見出しなので読み上げに出す。
 * ホームの日本地図の県の一覧は、地方の名前も見出しではなく `role="group"` の名前で読ませる作りなので、そこだけ `p`（`hidden`）で置く
 */
export default function AreaSubhead({ as: Tag, first, testId, hidden = false, children }: {
    as: "h3" | "h4" | "h5" | "p";
    /** 読み上げから外す（囲む `role="group"` の名前が同じことを言うとき） */
    hidden?: boolean;
    /** 地方の中の最初の小見出しか（上の余白が 12。2つ目からは 16） */
    first: boolean;
    testId?: string;
    children: React.ReactNode;
}) {
    return (
        <Tag className={`m-0 ${first ? "mt-3" : "mt-4"} mb-2 font-semibold text-text-3`}
             style={{ fontSize: "12px", lineHeight: "16px" }}
             data-testid={testId} data-area-subhead="" aria-hidden={hidden || undefined}>
            {children}
        </Tag>
    );
}
