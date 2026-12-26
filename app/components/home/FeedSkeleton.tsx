import React from "react";

/** 読み込み中の骨組み（投稿の形。高さを先に取り、中身が来ても位置が飛ばない） */
export default function FeedSkeleton({ locale }: { locale: "ja" | "en" }) {
    return (
        <div aria-busy="true" aria-label={locale === "en" ? "Loading" : "読み込み中"} data-testid="feed-loading">
            {[0, 1].map((k) => (
                <div key={k} aria-hidden="true" className="pb-3">
                    <div className="flex items-center gap-3 px-4 sm:px-0" style={{ minHeight: 60 }}>
                        <span className="rounded-full bg-surface-4" style={{ width: 40, height: 40 }} />
                        <span className="flex flex-col gap-1.5">
                            <span className="rounded bg-surface-4" style={{ width: 110, height: 12 }} />
                            <span className="rounded bg-surface-4" style={{ width: 160, height: 10 }} />
                        </span>
                    </div>
                    <div className="bg-surface-4 sm:rounded-xl" style={{ aspectRatio: "4 / 3" }} />
                    <div className="flex flex-col gap-2 px-4 sm:px-0 mt-1 pt-[60px]" style={{ minHeight: 100 }}>
                        <span className="rounded bg-surface-4" style={{ width: 90, height: 12 }} />
                        <span className="rounded bg-surface-4" style={{ width: 240, height: 12 }} />
                    </div>
                </div>
            ))}
        </div>
    );
}
