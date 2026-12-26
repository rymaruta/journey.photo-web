// 今日の日の出と日の入りの頁（ハブと県の頁）で共通の形と行き先。サーバーの部品も読むので "use client" を付けない

import { BTN_LINE } from "@/app/components/buttonStyles";

/** 「県を選ぶ」の行き先（ハブの県の一覧の見出し） */
export const PREF_LIST_ID = "today-pref-heading";
/** 「月ごとの表を見る」の行き先（県の頁） */
export const MONTHS_ID = "today-months-heading";
/** 「ほかの県を選ぶ」の行き先（県の頁の下の一覧） */
export const OTHERS_ID = "today-others-heading";

/** 頁の中のリンクで送ったとき、節の見出し（と、その上の眉）が上の帯に隠れない余白。頁の `main` に付ける */
export const JUMP_TARGETS = "[&_h2]:scroll-mt-[calc(var(--header-h)+40px)]";

/** 字のボタン（真鍮・13 semibold・当たり 44） */
export const TEXT_BTN = "inline-flex items-center gap-1 min-h-[44px] min-w-[44px] text-sm font-semibold text-accent hover:text-accent-strong transition-colors rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
/** 真鍮の主ボタン（1画面に1つ）。電話は幅いっぱい */
export const MAIN_BTN = "flex w-full sm:inline-flex sm:w-auto items-center justify-center gap-2 bg-accent-fill text-ink hover:brightness-110 transition aria-disabled:opacity-50 aria-disabled:cursor-default focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg";
/** 線の副ボタン（44）。幅 320 では2行になる字があるので、上下に余白を持つ */
export const LINE_BTN = `inline-flex items-center justify-center py-2 text-center ${BTN_LINE} hover:bg-white/10 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`;
/** 札（「今日の光」、近くの一覧） */
export const CARD = "rounded-2xl bg-surface ring-1 ring-inset ring-line";

/** 時間帯の印。ゴールデンアワーは真鍮、ブルーアワーは灰の丸（札と、県の頁の説明の箇条書きで同じ） */
export const hourDot = (golden: boolean) => `shrink-0 w-[6px] h-[6px] rounded-full ${golden ? "bg-accent" : "bg-text-3"}`;
