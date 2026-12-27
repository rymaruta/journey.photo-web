import React from "react";

/** メダルの印（線の絵・板 Badges_medals_sp_empty）。heroicons に無いので持つ */
export default function MedalIcon({ strokeWidth = 1.6, ...props }: React.SVGProps<SVGSVGElement>) {
    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" {...props}>
            <circle cx="12" cy="14.5" r="5.5" />
            <path d="M8.5 10 6 3.5h4l2 4 2-4h4L15.5 10" />
            <path d="m12 12 .9 1.8 2 .3-1.45 1.4.35 2-1.8-.9-1.8.9.35-2-1.45-1.4 2-.3L12 12Z" />
        </svg>
    );
}
