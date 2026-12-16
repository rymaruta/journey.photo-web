// lib/data/siteHero.ts（サーバー専用・ビルド時に焼く）
//
// **トップの大きな写真の管理者の設定**（2026-12-16 ひゃんさん「選択かランダムにできるのがいい」）。
// ビルドのはじめに `scripts/sync-photos-from-ddb.js` が設定の行を読み、`app/data/site-hero.json` に書く。
// git に入れてあるのは `{}`（設定なし = 既定の1枚を固定）。形が崩れていても既定に戻す（`parseHeroSetting`）

import raw from "../../app/data/site-hero.json";
import { parseHeroSetting, type HeroSetting } from "../utils/homeHeroPhoto";

export function siteHeroSetting(): HeroSetting {
    return parseHeroSetting(raw);
}
