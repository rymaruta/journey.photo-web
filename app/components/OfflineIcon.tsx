import React from "react";

/** 圏外の印（電波の扇に斜線・板 Errors_offline）。同じ絵を `public/offline.html` にも書いてある（あちらは JavaScript を使わない） */
export default function OfflineIcon({ strokeWidth = 1.6, ...props }: React.SVGProps<SVGSVGElement>) {
    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" {...props}>
            <path d="M3 9c5.5-5 12.5-5 18 0M6.5 12.5c3.5-3 7.5-3 11 0M9.8 16c1.4-1.1 3-1.1 4.4 0" />
            <circle cx="12" cy="19" r=".8" />
            <path d="M4 4l16 16" />
        </svg>
    );
}
