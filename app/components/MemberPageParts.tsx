import React from "react";

/**
 * 画面ごと待っているときの輪（認証を確かめる前・Suspense の fallback）。
 * **事前描画で焼かれるのはこれ**——JS が走る前に見えるので、見出しを必ず持たせる
 */
export function PageSpinner({ heading }: { heading: string }) {
    return (
        <main className="min-h-screen bg-bg flex items-center justify-center">
            <h1 className="sr-only">{heading}</h1>
            <div className="w-8 h-8 border-2 border-white/30 border-t-white rounded-full animate-spin" />
        </main>
    );
}

/** 一覧だけを待っているときの輪 */
export function ListSpinner() {
    return (
        <div className="py-16 flex justify-center">
            <div className="w-8 h-8 border-2 border-white/20 border-t-white/60 rounded-full animate-spin" />
        </div>
    );
}

/** 一覧を読めなかった（0件とは言わない）。`detail` は「消えたわけではない」の1行 */
export function ListRetry({ title, detail, onRetry, isJa }: {
    title: string;
    detail?: string;
    onRetry: () => void;
    isJa: boolean;
}) {
    return (
        <div className="py-16 text-center text-white/50">
            <p className={`text-sm ${detail ? "mb-1" : "mb-4"}`}>{title}</p>
            {detail && <p className="text-xs mb-4">{detail}</p>}
            <button
                onClick={onRetry}
                className="inline-block px-4 py-2.5 text-sm bg-accent-fill text-ink font-semibold rounded-full hover:brightness-110 transition-colors"
                style={{ touchAction: "manipulation", minHeight: "44px" }}
            >
                {isJa ? "もう一度" : "Try again"}
            </button>
        </div>
    );
}
