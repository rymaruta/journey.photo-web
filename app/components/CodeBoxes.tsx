"use client";

import React from "react";

/** 確認コードの桁の数（Cognito は6桁） */
export const CODE_LENGTH = 6;
/** 6桁そろったか */
export const isFullCode = (v: string) => /^\d{6}$/.test(v);

/**
 * 欄に入った字を6桁に整える（iOS `VerificationCodeEntry.normalize`）。数字だけを拾い、全角は半角に。
 * 途中まで打ってから6桁を続けて貼った回は、後から入った6桁を取る。`redo` は断られたあとで、そろった6桁に足した字から打ち直す
 */
export function normalizeCode(raw: string, previous = "", redo = false): string {
    const digits = raw.normalize("NFKC").replace(/\D/g, "");
    if (previous && digits.startsWith(previous)) {
        const added = digits.slice(previous.length);
        if (added.length >= CODE_LENGTH || (redo && added && previous.length === CODE_LENGTH)) return added.slice(0, CODE_LENGTH);
    }
    return digits.slice(0, CODE_LENGTH);
}

/**
 * **確認コードの6つの箱**（iOS `VerificationCodeField`）。3つずつ2組（間 16）、1つ 高さ 58・角 12。登録の確認とパスワードの再設定で同じ物を使う。
 * 箱は見せ方だけで、中身は**1つの欄**——メールのコードの候補、貼り付け、読み上げはふつうの欄と同じに働く。
 * 真鍮の縁は黒い地の上だけ（写真の上に置かない）
 */
export default function CodeBoxes({ value, onValue, ...input }: {
    value: string;
    onValue: (v: string) => void;
    "data-field"?: string;
} & Omit<React.ComponentProps<"input">, "value" | "onChange" | "className" | "type">) {
    const wrong = !!input["aria-invalid"];
    /** 変換を始めた時の値と断り。変換の間に親の値が動くので、確定したときはこちらと比べる */
    const before = React.useRef({ value: "", wrong: false });
    const digits = normalizeCode(value);
    // そろったあとも、欄を選んでいることが分かるよう最後の箱に印を残す
    const at = Math.min(digits.length, CODE_LENGTH - 1);
    const box = (i: number) => (
        <span key={i} data-code-box data-current={i === at || undefined}
            className={`flex h-[58px] min-w-0 flex-1 items-center justify-center rounded-field border bg-surface-2 text-[28px] leading-none font-semibold tabular-nums ${wrong ? "border-danger text-danger" : "border-outline text-white group-focus-within:data-[current]:border-accent"} group-focus-within:data-[current]:ring-[3px] group-focus-within:data-[current]:ring-accent/20`}>
            {digits[i] ?? (i === at && <span className="hidden h-7 w-0.5 bg-accent group-focus-within:block motion-safe:animate-pulse" />)}
        </span>
    );
    return (
        <div className="group relative" data-testid="code-boxes">
            <input {...input} type="text" inputMode="numeric" autoComplete="one-time-code" value={value}
                // 変換の途中で値を書き換えると、日本語の入力で数字が二重に入る。決まってから整える
                onChange={(e) => onValue((e.nativeEvent as InputEvent).isComposing ? e.target.value : normalizeCode(e.target.value, value, wrong))}
                onCompositionStart={() => { before.current = { value, wrong }; }}
                onCompositionEnd={(e) => onValue(normalizeCode(e.currentTarget.value, before.current.value, before.current.wrong))}
                // 字は見えないので、打つ所はいつも終わり（箱の印と同じ所）
                onSelect={(e) => {
                    const el = e.currentTarget;
                    if (el.selectionStart === el.selectionEnd && el.selectionEnd !== el.value.length) el.setSelectionRange(el.value.length, el.value.length);
                }}
                className="absolute inset-0 z-10 h-full w-full cursor-text rounded-field border-0 bg-transparent p-0 text-[16px] text-transparent caret-transparent selection:bg-transparent selection:text-transparent focus:outline-none" />
            <div aria-hidden="true" className={`flex gap-4 transition-opacity ${input.disabled || input.readOnly ? "opacity-60" : ""}`}>
                {[[0, 1, 2], [3, 4, 5]].map((g) => <div key={g[0]} className="flex min-w-0 flex-1 gap-2">{g.map(box)}</div>)}
            </div>
        </div>
    );
}
