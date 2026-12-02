"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PlusIcon, MapPinIcon, CalendarIcon, ChatBubbleLeftIcon } from "@heroicons/react/24/outline";
import type { Photo, Locale } from "@/lib/data/photos";
import { useAuth } from "../auth/context";
import Thumb from "./Thumb";
import SignUpLoginLinks from "./SignUpLoginLinks";
import {
    SIGNUP_BENEFITS, SIGNUP_BENEFITS_HEADING, SIGNUP_BENEFITS_SIGNUP, SIGNUP_BENEFITS_LOGIN, signupBenefitsSignupHref, signupBenefitsLoginHref,
    showsSignupBenefits, type SignUpBenefitId,
} from "@/lib/auth/signupBenefits";

const ICONS: Record<SignUpBenefitId, React.ComponentType<React.SVGProps<SVGSVGElement>>> = {
    post: PlusIcon,
    wantToGo: MapPinIcon,
    tripPlan: CalendarIcon,
    message: ChatBubbleLeftIcon,
};

/**
 * **登録するとできること**の控えめな案内（札 journey.photo-ios#618 の案1・2026-11-15 判断で案C・`lib/auth/signupBenefits.ts`）。
 *
 * ログインしていない人にだけ出す（確かめ中は出さない）。形は案の模型の札（`.can`、`.cc`、`.cp`）と iOS のホームの段
 * （`HomeSignUpBenefitsView`）にそろえる: 真鍮の眉ラベル → 札4枚（地 surface、縁 白8%、角 14、内側 8。絵は写真の地に白い印）
 * → 線のボタン「新規登録」と文字の「ログイン」。スマホは2列、広い画面は4列。
 *
 * 押した先は今の登録の頁とログインの頁のまま（owner「アカウント登録画面は何も変えたくない」）。
 * 札は飾りではなく登録の頁へのリンク（押す回数 1回）。写真の上の印は白、真鍮は黒地の上の眉ラベルだけ。押せるものは 44px 以上。
 */
export default function SignUpBenefits({ locale, photos = [], className = "", variant = "tiles" }: {
    locale: Locale;
    /** 札の絵の地に敷く写真（読めなければ地の色のまま） */
    photos?: ReadonlyArray<Photo>;
    className?: string;
    /**
     * 形。`tiles` は写真の地の札4枚（写真の頁）。`card` はホームの1枚の札（札 journey.photo-ios#796 の案の `.p-join`・2026-12-02）:
     * 地 surface・縁 白8%・角 16 の札に、明朝 18 の題「登録するとできること」（写真の頁の札・iOS と同じ字）、丸い印と字の4行（2列）、
     * 下に「新規登録」（白）と「ログイン」（線）を同じ幅で並べる。言葉と行き先はほかのログインのお願いと同じ（`SignUpLoginLinks`）
     */
    variant?: "tiles" | "card";
}) {
    const auth = useAuth();
    const pathname = usePathname();
    if (!showsSignupBenefits(auth)) return null;
    const isJa = locale !== "en";
    const signupHref = signupBenefitsSignupHref(pathname);
    const headingId = "signup-benefits-heading";
    if (variant === "card") {
        return (
            <section aria-labelledby={headingId} data-testid="signup-benefits"
                     className={`flex flex-col gap-3 p-4 rounded-2xl bg-surface border border-line ${className}`}>
                <h2 id={headingId} className="m-0 font-serif font-bold text-white" style={{ fontSize: "18px", lineHeight: 1.3 }}>
                    {isJa ? SIGNUP_BENEFITS_HEADING.ja : SIGNUP_BENEFITS_HEADING.en}
                </h2>
                <ul className="m-0 p-0 grid grid-cols-2 gap-x-3 gap-y-2.5" style={{ listStyle: "none" }}>
                    {SIGNUP_BENEFITS.map((b) => {
                        const Icon = ICONS[b.id];
                        return (
                            <li key={b.id} className="flex items-center gap-2 text-text-2" style={{ fontSize: "13px", lineHeight: 1.35 }}>
                                <span aria-hidden="true" className="flex-shrink-0 inline-flex items-center justify-center rounded-full bg-surface-8" style={{ width: 30, height: 30 }}>
                                    <Icon className="text-white" style={{ width: 16, height: 16 }} strokeWidth={2} />
                                </span>
                                {isJa ? b.ja : b.en}
                            </li>
                        );
                    })}
                </ul>
                <div className="flex gap-2">
                    <Link href={signupHref} prefetch={false} data-testid="signup-benefits-signup"
                          className="flex-1 inline-flex items-center justify-center rounded-full bg-primary text-ink font-semibold no-underline hover:brightness-110 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                          style={{ minHeight: 44, fontSize: "15px", touchAction: "manipulation" }}>
                        {isJa ? SIGNUP_BENEFITS_SIGNUP.ja : SIGNUP_BENEFITS_SIGNUP.en}
                    </Link>
                    <Link href={signupBenefitsLoginHref(pathname)} prefetch={false} data-testid="signup-benefits-login"
                          className="flex-1 inline-flex items-center justify-center rounded-full border border-line-strong text-white font-semibold no-underline hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                          style={{ minHeight: 44, fontSize: "15px", touchAction: "manipulation" }}>
                        {isJa ? SIGNUP_BENEFITS_LOGIN.ja : SIGNUP_BENEFITS_LOGIN.en}
                    </Link>
                </div>
            </section>
        );
    }
    return (
        <section aria-labelledby={headingId} data-testid="signup-benefits"
                 className={`flex flex-col gap-3 ${className}`}>
            <h2 id={headingId} className="m-0 eyebrow text-accent">
                {isJa ? SIGNUP_BENEFITS_HEADING.ja : SIGNUP_BENEFITS_HEADING.en}
            </h2>
            <ul className="m-0 p-0 grid grid-cols-2 sm:grid-cols-4 gap-2" style={{ listStyle: "none" }}>
                {SIGNUP_BENEFITS.map((b, i) => {
                    const Icon = ICONS[b.id];
                    const photo = photos[i];
                    return (
                        <li key={b.id} className="m-0 p-0">
                            <Link href={signupHref} prefetch={false} data-testid={`signup-benefit-${b.id}`}
                                  className="flex flex-col gap-2 p-2 rounded-xl bg-surface border border-line text-white no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                  style={{ minHeight: 44, touchAction: "manipulation" }}>
                                <span aria-hidden="true" className="relative block overflow-hidden rounded-lg bg-surface-3" style={{ height: 58 }}>
                                    {photo && <Thumb photo={photo} alt="" sizes="(max-width:640px) 45vw, 220px" />}
                                    <span className="absolute inset-0 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.35)" }}>
                                        <Icon className="text-white" style={{ width: 26, height: 26 }} strokeWidth={1.8} />
                                    </span>
                                </span>
                                <span className="font-semibold" style={{ fontSize: "13px", lineHeight: 1.3 }}>
                                    {isJa ? b.ja : b.en}
                                </span>
                            </Link>
                        </li>
                    );
                })}
            </ul>
            {/* 下の2つは、ほかのログインのお願いと同じ部品（`SignUpLoginLinks`、札 journey.photo-ios#630） */}
            <SignUpLoginLinks locale={locale} next={pathname} testIdPrefix="signup-benefits" />
        </section>
    );
}
