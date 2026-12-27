"use client";

import React from "react";
import Link from "next/link";
import { ChevronLeftIcon } from "@heroicons/react/24/outline";

/**
 * 頁のいちばん上の「戻る」の行（板 Photo_detail・People・Mypage）。左に行き先を言葉で、右に「…」や「保存する」を置く。
 * 写真の上に戻るの丸を重ねない頁は、みんなこの形。左右の余白は置いた箱が持つ（`-ml` は印の左のすき間のぶん）
 */
export default function BackRow({ href, label, onClick, children, className = "", testId }: {
    href: string;
    label: string;
    onClick?: (e: React.MouseEvent<HTMLAnchorElement>) => void;
    children?: React.ReactNode;
    className?: string;
    testId?: string;
}) {
    return (
        <div className={`flex h-12 items-center justify-between gap-3 lg:h-16 ${className}`} data-testid={testId}>
            <Link
                href={href}
                prefetch={false}
                onClick={onClick}
                className="-ml-1 lg:-ml-[5px] inline-flex min-h-[44px] items-center gap-1.5 rounded-md pr-2 text-base text-white no-underline hover:text-white/80 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
            >
                <ChevronLeftIcon aria-hidden="true" className="-ml-1 h-5 w-5 flex-shrink-0 lg:ml-0" />
                {label}
            </Link>
            {children}
        </div>
    );
}
