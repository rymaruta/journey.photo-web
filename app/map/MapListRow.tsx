"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import { CameraIcon } from "@heroicons/react/24/solid";

/**
 * 地図の一覧の行（板 Map_main_sp_list）。写真 56 → 字 → ›、下に線。観光スポット（`round`）は、地図のピンと同じ
 * 丸 40 に真鍮の縁 2。写真の無い所と読めなかった所は、同じ形にカメラを置き、字の左端をそろえる。
 * **行そのものがリンク**——地図を操作できない人（読み上げ、キーボード）には、ここが頁への唯一の経路
 */
export default function MapListRow({ href, src, children, testId, round = false, action }: {
    href: string; src?: string; children: React.ReactNode; testId: string;
    /** 観光スポットの行（地図のピンと同じ丸） */
    round?: boolean;
    /** 右端の操作（行きたいの旗）。リンクの外に置く。あるときは › を出さない */
    action?: React.ReactNode;
}) {
    const [failedSrc, setFailedSrc] = useState<string | null>(null);
    const link = (
        <Link href={href} prefetch={false} data-testid={testId}
              className={`flex min-w-0 flex-1 items-center gap-3 ${round ? "min-h-[56px]" : "min-h-[72px]"} py-2 hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent`}>
            <span className={`flex-none flex items-center justify-center overflow-hidden bg-surface-3 ${
                round ? "w-[40px] h-[40px] rounded-full border-2 border-accent text-text-3" : "w-[56px] h-[56px] rounded-lg text-accent"}`}>
                {src && failedSrc !== src ? (
                    // `next/image` は静的書き出しで最適化が効かない。alt は空（行の字が名前を言う）
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={src} alt="" width={round ? 40 : 56} height={round ? 40 : 56} loading="lazy" decoding="async"
                         onError={() => setFailedSrc(src)} className="w-full h-full object-cover" />
                ) : <CameraIcon aria-hidden="true" className={round ? "w-[18px] h-[18px]" : "w-[24px] h-[24px]"} />}
            </span>
            <span className="min-w-0 flex-1">{children}</span>
            {!action && <ChevronRightIcon aria-hidden="true" className="flex-none w-[16px] h-[16px] text-text-3" />}
        </Link>
    );
    return <div className="flex items-center border-b border-line">{link}{action}</div>;
}

/** 行の名前（明朝 17）。長い名前は2行まで */
export const ROW_NAME = "block font-serif font-bold text-white line-clamp-2";
export const ROW_NAME_SIZE = { fontSize: "17px", lineHeight: "24px" } as const;
