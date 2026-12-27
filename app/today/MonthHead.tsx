"use client";

import { useTodayYmd } from "./useTodayYmd";

/** 月ごとの表の行の頭。今月だけ真鍮にして「今月」と添える（端末の日付で決める。HTML には焼かない） */
export default function MonthHead({ month }: { month: number }) {
    const ymd = useTodayYmd();
    const now = ymd !== null && Number(ymd.slice(5, 7)) === month;
    return (
        <span className={now ? "text-accent" : "text-white"} data-now={now || undefined}>
            {month}月{now && <span className="block text-xs font-normal lg:ml-2 lg:inline">今月</span>}
        </span>
    );
}
