import React from "react";
import ProfileColorRing from "../../components/ProfileColorRing";
import ProfileHandleLine from "../../components/ProfileHandleLine";

/**
 * **ほかの人からの見え方**（iOS の `ProfileEditPreview`）。打っている名前や自己紹介を、保存する前にここで見せる。
 * 受け取った値を描くだけで、通信はしない。写真の上には字もボタンも置かない（変えるボタンは呼ぶ側が札の下に置く）
 */
export default function ProfilePreview({ cover, face, themeColor, name, username, homeLocation, bio, song, locale }: {
    /** カバーの写真。無ければ帯ごと出さない（ほかの人にも何も出ない） */
    cover: React.ReactNode;
    /** 88 の丸の中身 */
    face: React.ReactNode;
    themeColor: string;
    name: string;
    username: string;
    homeLocation: string;
    bio: string;
    /** 1曲目 */
    song: React.ReactNode;
    locale: "ja" | "en";
}) {
    const en = locale === "en";
    return (
        <div data-testid="profile-preview">
            <h2 id="profile-section-preview" className="m-0 mb-2 eyebrow eyebrow-line normal-case! text-accent">{en ? "How others see you" : "ほかの人からの見え方"}</h2>
            <div className="overflow-hidden rounded-2xl border border-line bg-bg">
                {cover && <div data-testid="profile-preview-cover" className="h-[200px] bg-surface-4 lg:h-auto lg:aspect-[3/1]">{cover}</div>}
                <div className="px-4 pb-4">
                    <div className={`relative w-fit rounded-full ${cover ? "-mt-11 ring-4 ring-bg" : "mt-4"}`}>
                        {face}
                        <ProfileColorRing themeColor={themeColor} />
                    </div>
                    <p data-testid="profile-preview-name" className="m-0 mt-2 font-serif text-3xl font-bold leading-snug wrap-anywhere">
                        {name.trim() || (en ? "Anonymous" : "ユーザー")}
                    </p>
                    <ProfileHandleLine username={username} homeLocation={homeLocation} locale={locale} className="mt-1" />
                    {bio.trim() && <p data-testid="profile-preview-bio" className="m-0 mt-2 whitespace-pre-line text-base text-text-2 wrap-anywhere">{bio.trim()}</p>}
                    {song && <div data-testid="profile-preview-song" className="mt-3 flex items-center gap-3">{song}</div>}
                </div>
            </div>
            <p className="m-0 mt-2 text-xs text-text-3">{en ? "Your edits show up here right away." : "入力すると、すぐここに出ます。"}</p>
        </div>
    );
}
