import React from "react";

/**
 * **案内の帯**（板の `.notice`: 真鍮の薄い地、角 14、字 13）。ログインの理由、投稿の直し方のように、
 * 読んで次にする事が分かる文を、数秒で消えるトーストではなく頁の中に置く。
 */
export default function NoticeBand({ icon: Icon, title, children, role, testId, className = "" }: {
    icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
    title?: React.ReactNode;
    children?: React.ReactNode;
    role?: "status" | "alert";
    testId?: string;
    className?: string;
}) {
    return (
        <div role={role} data-testid={testId} className={`flex items-start gap-3 rounded-xl bg-accent-soft px-4 py-3.5 text-sm leading-5 text-[#e6dcc8] ${className}`}>
            <span aria-hidden="true" className="mt-px flex-shrink-0 text-accent"><Icon style={{ width: 20, height: 20 }} /></span>
            <div className="min-w-0 flex-1 break-words [word-break:auto-phrase] [text-wrap:pretty]">
                {title && <p className="m-0 font-semibold text-accent">{title}</p>}
                {children}
            </div>
        </div>
    );
}
