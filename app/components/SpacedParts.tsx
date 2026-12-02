import React from "react";

/**
 * 項目を余白で並べる（2026-12-02 判断・owner「言葉を揃えるをしよう」「・で区切らない」）。
 *
 * 区切りの字（「・」「·」や en space）は置かず、**項目ごとに span を分けて CSS の余白（ml-1.5・6px）で分ける**。
 * 字の空白で区切ると、「香川県 観音寺市」「第2章 ピント」のように中身に空白がある項目の境目が見分けられない。
 * 文字だけでしか作れない所（共有の文・title・meta・読み上げ）は、この部品を使わず「、」か、ふつうの空白にする。
 * 空の項目（null・undefined・false・""）は落とすので、余白だけが残らない。
 */
export default function SpacedParts({ parts }: { parts: ReadonlyArray<React.ReactNode> }) {
    const shown = parts.filter((p) => p !== null && p !== undefined && p !== false && p !== "");
    return <>{shown.map((p, i) => <span key={i} className={i > 0 ? "ml-1.5" : undefined}>{p}</span>)}</>;
}
