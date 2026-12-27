import React from "react";

/** 本人だけの一覧（下書き、アーカイブ、予報）の頭。題と件数、1〜2行の説明、PC では右に主の操作（スマホは幅いっぱい） */
export default function OwnPageHead({ title, count, lead, action }: {
    title: string;
    /** 「7枚」。読めるまでは渡さない */
    count?: string;
    lead: React.ReactNode;
    action?: React.ReactNode;
}) {
    return (
        <div className="pt-2 lg:flex lg:items-end lg:justify-between lg:gap-12 lg:pt-0">
            <div className={action ? "lg:max-w-[640px]" : ""}>
                <h1 className="m-0 font-serif text-3xl font-bold lg:text-[32px] lg:leading-[38px]">
                    {title}
                    {count && <span className="ml-3 font-sans text-sm font-normal tracking-normal text-text-3 tabular-nums">{count}</span>}
                </h1>
                <p className="m-0 mt-2 text-sm text-text-2 lg:text-base">{lead}</p>
            </div>
            {action}
        </div>
    );
}

/** 頭の主の操作の形。写真のある画面なので白の塗り */
export const OWN_HEAD_ACTION = "mt-4 flex w-full items-center justify-center gap-2 bg-primary text-ink no-underline hover:brightness-110 active:scale-[0.98] transition focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg lg:mt-0 lg:w-auto lg:flex-shrink-0";
