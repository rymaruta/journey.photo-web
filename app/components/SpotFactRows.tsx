import React from "react";

/** 札（「春」「朝」など）と文の1行。季節・時間帯・見頃の一覧で同じ形にする */
export function ChipRow({ chip, text }: { chip: string; text: string }) {
    return (
        <li className="flex gap-2.5">
            <span className="flex-shrink-0 inline-flex items-center justify-center rounded-full bg-chip text-chip-text"
                  style={{ fontSize: "12px", padding: "2px 10px", height: "22px" }}>
                {chip}
            </span>
            <span className="text-white/85" style={{ fontSize: "15px", lineHeight: "24px" }}>{text}</span>
        </li>
    );
}

/** 名前（「公共交通機関」「料金」など）と文。`<dl>` の中に置く。文が無ければ出さない */
export function FactItem({ label, texts }: { label: string; texts: ReadonlyArray<string | undefined> }) {
    const shown = texts.filter(Boolean);
    if (!shown.length) return null;
    return (
        <>
            <dt className="text-white/55" style={{ fontSize: "12px" }}>{label}</dt>
            {shown.map((text) => (
                <dd key={text} className="m-0 mb-2 text-white/85" style={{ fontSize: "13px", lineHeight: "20px" }}>{text}</dd>
            ))}
        </>
    );
}

/** 駐車場の段（人が確かめたものと、公式の頁から読んだもので同じ形） */
export function ParkingText({ text, isJa }: { text: string; isJa: boolean }) {
    return (
        <>
            <p className="m-0 text-white/55" style={{ fontSize: "12px" }}>{isJa ? "駐車場" : "Parking"}</p>
            <p className="m-0 text-white/85" style={{ fontSize: "13px", lineHeight: "20px" }}>{text}</p>
        </>
    );
}
