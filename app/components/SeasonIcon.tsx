import React from "react";

export type SeasonSlug = "spring" | "summer" | "autumn" | "winter";

/** 春は花、夏は日、秋は葉、冬は雪 */
const PATHS: Record<SeasonSlug, React.ReactNode> = {
    spring: <><circle cx="12" cy="12" r="2.2" /><path d="M12 9.8C10.5 7 11 4.5 12 3.5c1 1 1.5 3.5 0 6.3ZM14.1 11.3c2.7-1.7 5.2-1.4 6.4-.6-.8 1.2-3 2.3-6.4.6ZM13.3 13.8c1.8 2.6 1.7 5.1.9 6.3-1.2-.7-2.4-2.9-.9-6.3ZM10.7 13.8c-1.8 2.6-1.7 5.1-.9 6.3 1.2-.7 2.4-2.9.9-6.3ZM9.9 11.3c-2.7-1.7-5.2-1.4-6.4-.6.8 1.2 3 2.3 6.4.6Z" /></>,
    summer: <><circle cx="12" cy="12" r="3.8" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" /></>,
    autumn: <path d="M5 19c0-8 5-13 14-14 0 9-5 14-14 14ZM5 19 14 10" />,
    winter: <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" />,
};

/** 季節の印（20・飾り。名前は隣の字が言う） */
export default function SeasonIcon({ season, className = "text-accent" }: { season: SeasonSlug; className?: string }) {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"
             className={`flex-none ${className}`} style={{ width: 20, height: 20 }}>
            {PATHS[season]}
        </svg>
    );
}
