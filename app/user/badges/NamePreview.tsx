import React from "react";
import { badgeImage, nameBadgeBox } from "../../../lib/data/badges";
import { earlyMarkShown, type NameSide, type NameSideProfile } from "../../../lib/data/badgeShelf";
import EarlyMemberMark from "../../components/EarlyMemberMark";
import { ProMark } from "../../components/ProfileNameMarks";
import VerifiedBadge from "../../components/VerifiedBadge";

/** プロフィールでの見え方。並びはプロフィールと同じ（名前 → 公式 → Pro の印 → 初期メンバーの印 → メダル） */
export default function NamePreview({ profile, side, locale, className }: {
    profile: NameSideProfile;
    /** いま選んでいる設定（保存する前の値も入る） */
    side: NameSide;
    locale: "ja" | "en";
    /** 名前の字の大きさ */
    className: string;
}) {
    const chosen = side.displayBadge ? profile.badges?.[side.displayBadge] : undefined;
    const src = side.displayBadge && chosen ? badgeImage(side.displayBadge, chosen.tier, true) : null;
    const box = side.displayBadge ? nameBadgeBox(side.displayBadge) : null;
    return (
        <span className="flex items-center gap-2 min-w-0">
            <span className={`${className} font-bold text-white truncate`}>{profile.displayName ?? (locale === "en" ? "Your name" : "あなたの名前")}</span>
            <VerifiedBadge verified={profile.verified && !side.verifiedMarkOff} size={20} locale={locale} />
            {side.proMarkStyle !== "none" && <ProMark pro={profile.pro} style={side.proMarkStyle} size={20} locale={locale} />}
            <EarlyMemberMark shown={earlyMarkShown(profile, side)} size={20} locale={locale} />
            {src && box && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={src} alt="" width={box.size} height={box.size} className="shrink-0" style={{ width: box.size, height: box.size, margin: box.margin }} data-testid="name-side-preview-badge" />
            )}
        </span>
    );
}
