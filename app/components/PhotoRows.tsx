import React from "react";
import { Square2StackIcon } from "@heroicons/react/24/outline";
import type { Photo } from "@/lib/data/photos";
import { photoFrameAspect } from "@/lib/utils/editorialLayout";
import { rowsOf, type RowsLayout } from "@/lib/utils/photoRows";
import Thumb from "./Thumb";
import { PhotoZoomSource } from "./PhotoZoom";

/** 段の中の1枚: 幅（CSS の変数）と `sizes`、枠の比。`exact` でない写真（比が分からない、とても細長い）は枠の中へ全体を収める */
export type RowCell = { style: React.CSSProperties; sizes: string; frame: number; exact: boolean };

/** 写真を順番のまま、切らずに高さをそろえた段へ置く（`lib/utils/photoRows.ts`）。写真の比だけで決まるので、読み込みの前後で動かない */
export function useRowCells(photos: readonly Photo[], layout: RowsLayout): RowCell[] {
    return React.useMemo(() => {
        const frames = photos.map((p) => photoFrameAspect(p, 0.5, 3));
        const placed = rowsOf(frames.map((x) => x.frame), layout);
        return frames.map((x, i) => ({ ...x, ...placed[i] }));
    }, [photos, layout]);
}

/** 段のすき間。スマホは画面の端から端まで（本文の左右 16 を打ち消す） */
export const ROW_BLEED = "-mx-4 sm:mx-0 gap-1";
/** 写真のリンク。焦点の輪は隣の写真の上に出す（写真の下に隠れない） */
export const ROW_LINK = "relative block focus:outline-hidden focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-accent";

/** 写真の枠。高さを先に取り、押すとここから写真が広がって開く（`PhotoZoomSource`） */
export function RowPhoto({ photo, alt, cell, className = "", children, ...thumb }: {
    photo: Photo; alt: string; cell: RowCell; className?: string; children?: React.ReactNode;
} & Pick<React.ComponentProps<typeof Thumb>, "priority" | "highPriority" | "preloadImage">) {
    return (
        <span className="relative block overflow-hidden"
              style={{ aspectRatio: String(Number(cell.frame.toFixed(4))), backgroundColor: photo.dominantColor ?? "var(--color-surface)" }}>
            <PhotoZoomSource photoId={photo.id}>
                <Thumb photo={photo} alt={alt} sizes={cell.sizes} cellAspect={cell.exact ? cell.frame : undefined}
                       className={`${className} ${cell.exact ? "" : "object-contain!"}`} {...thumb} />
            </PhotoZoomSource>
            {children}
        </span>
    );
}

/** 1つの投稿に写真が何枚もある印（iOS と同じ、右上の重なった四角）。読み上げは札の名前が持つ */
export function MultiMark({ className = "top-2" }: { className?: string }) {
    return <Square2StackIcon aria-hidden="true" data-testid="multi-mark" className={`absolute right-2 h-[18px] w-[18px] text-white pointer-events-none ${className}`}
                             style={{ filter: "drop-shadow(0 0 3px rgba(0,0,0,0.5))" }} />;
}
