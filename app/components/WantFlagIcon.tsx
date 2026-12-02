import React from "react";

/**
 * **「行きたい」の旗の印**（デザインの板 Components 01「行動の札」の旗・2026-12-02 判断）。
 *
 * Web の「行きたい」は、観光スポットの頁の札・写真の詳細の「次の旅へ」・スワイプの頁で、
 * ハートと heroicons の旗が混ざっていた（ハートは写真の「いいね」と同じ形で紛れる）。
 * 板と同じ形の旗を1つだけ持ち、どこでもこれを使う。
 *
 * - 色は `currentColor`。黒地の札では真鍮（`text-accent`）、白い塗りのボタンでは墨のまま（真鍮は黒地の上だけ）
 * - `filled` は入れたあと（旗の布を塗る）。竿は線のまま
 * - 飾りなので読み上げに出さない（ボタンの字が意味を言う）
 */
export default function WantFlagIcon({ filled = false, className, style }: {
    filled?: boolean;
    className?: string;
    style?: React.CSSProperties;
}) {
    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"
             aria-hidden="true" focusable="false" className={className} style={style}
             data-icon={filled ? "want-flag-filled" : "want-flag"}>
            <path d="M6 21V4" />
            <path d="M6 4.5h11l-2.2 3.8L17 12H6" fill={filled ? "currentColor" : "none"} />
        </svg>
    );
}
