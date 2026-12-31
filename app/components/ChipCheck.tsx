import React from "react";
import { CheckIcon } from "@heroicons/react/24/outline";

/** 選んだチップの字の前に置く小さな印（iOS `PillChip`）。読み上げは `aria-pressed`・`aria-checked` が言う */
export default function ChipCheck() {
    return <CheckIcon aria-hidden="true" data-testid="chip-check" className="flex-none" style={{ width: 12, height: 12, strokeWidth: 2.6 }} />;
}
