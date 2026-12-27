// app/i18n/labels.ts

export type Labels = {
    site?: {
        title?: string;
        // subtitle を string | string[] に変更（段落配列を許容）
        subtitle?: string | string[];
        /**
         * ログインの前のホームの最初の画面で大きく見せる一言（明朝・1要素1行）。見出し（h1）ではない
         * （2026-12-16・デザインの板 頁27・owner「おすすめどおり」。h1 の文は変えない）
         */
        tagline?: readonly string[];
    };
    ui?: {
        language?: {
            ja?: string;
            en?: string;
        };
    };
    category: {
        title: string;
        all: string;
        names?: Record<string, string>;
    };
    sort: {
        label: string;
        options: {
            new: string;
            old: string;
            popular: string;
            [key: string]: string;
        };
    };
    tags: {
        title: string;
        multiple?: string;
        single?: string;
        none?: string;
    };
    actions: {
        /** タグの選択解除ボタン。日本語UIなのに "Clear" が出ていたため必須にした */
        clearTags: string;
    };
    search: {
        /** 欄の見本の字（390 幅で切れない長さ） */
        placeholder: string;
        /** 欄の読み上げの名前 */
        fieldName: string;
        /** 欄の ✕ の読み上げの名前 */
        clear: string;
        /**
         * `/search` の `<h1>`。
         *
         * **トップと同じ文にしない。** 以前は両方が `site.title`
         * （「みんなの旅の写真」）で、別の面なのに見出しで区別できなかった
         * ——読み上げでページを行き来する人には同じページに見える。
         * `/search` は `noindex` なので検索結果への影響は無いが、
         * 見出しは画面が何かを言う場所。
         */
        heading?: string;
    };
    gallery?: {
        emptyMessage?: string;
    };
    navigation?: {
        works?: string;
        gallery?: string;
        about?: string;
        favorites?: string;
        /** 保存した写真（ブックマーク）。いいねとは別の棚 */
        saves?: string;
        map?: string;
        mypage?: string;
        albums?: string;
        settings?: string;
        wishlist?: string;
        account?: string;
        upload?: string;
        profile?: string;
        login?: string;
        logout?: string;
        signup?: string;
    };
};

// 英語をデフォルトとして定義
const enLabels: Labels = {
    site: {
        title: "Works",
        // English subtitle も段落配列に揃える
        subtitle: [
            "Browse travel photos and find places you want to visit.",
        ],
        tagline: ["Your travel moment,", "someone's next trip."],
    },
    ui: {
        language: { ja: "日本語", en: "English" },
    },
    category: {
        title: "Category",
        all: "All",
        names: {
            all: "All",
            photography: "Photography",
            illustration: "Illustration",
            design: "Design",
            nature: "Nature",
            landscape: "Landscape",
            architecture: "Architecture",
            street: "Street",
            people: "People",
            animal: "Animal",
            food: "Food",
        },
    },
    sort: {
        label: "Sort",
        options: { new: "Newest", old: "Oldest", popular: "Most liked" },
    },
    tags: { title: "Tags" },
    actions: { clearTags: "Clear tags" },
    search: { placeholder: "Places, photo spots or tags", fieldName: "Search photos and photo spots", clear: "Clear search", heading: "Find photos" },
    gallery: {
        emptyMessage: "No photos found.",
    },
    navigation: {
        works: "Works",
        gallery: "Gallery",
        about: "About",
        favorites: "Liked Photos",
        saves: "Saved Photos",
        map: "Map",
        mypage: "My Page",
        albums: "Shared Albums",
        settings: "Settings",
        wishlist: "Travel List",
        account: "Account",
        upload: "Upload",
        profile: "Profile",
        login: "Login",
        logout: "Logout",
        signup: "Sign up",
    },
};

// 日本語は英語をベースに、変更が必要な部分だけ上書き
export const ja: Labels = {
    ...enLabels,
    site: {
        // トップの h1 と一言。owner の判断（2026-09-20）で「作品紹介／作品と向き合う
        // ための静かな場」をやめた——一人の作品集の看板で、いまは何人も投稿する
        // サイト。見出しはサイトの実態と検索語（旅の写真）を両方持つ語に
        title: "みんなの旅の写真",
        // 2026-12-02（札 journey.photo-ios#796・owner「ホームの案いいね！」）: 一言を「何ができるか」の文に替えた。
        // 初めて来た人が最初の画面で「旅の写真の SNS で、観光スポットも探せる」と分かるように（見出しは変えない）
        subtitle: [
            "旅先の写真を見て、行きたい観光スポットを探せます。",
        ],
        tagline: ["旅の一瞬を、", "誰かの次の旅へ。"],
    },
    category: {
        title: "カテゴリ",
        all: "すべて",
        names: {
            all: "すべて",
            photography: "写真",
            illustration: "イラスト",
            design: "デザイン",
            nature: "自然",
            landscape: "風景",
            architecture: "建築",
            street: "街",
            people: "人物",
            animal: "動物",
            food: "食べ物"
        },
    },
    sort: {
        label: "並べ替え",
        options: { new: "新しい順", old: "古い順", popular: "いいねの多い順" },
    },
    tags: { title: "タグ" },
    actions: { clearTags: "タグを外す" },
    search: { placeholder: "撮影地、観光スポット、タグで探す", fieldName: "写真と観光スポットを検索", clear: "検索を消す", heading: "写真を探す" },
    gallery: {
        emptyMessage: "該当する写真がありません。",
    },
    navigation: {
        works: "作品",
        gallery: "ギャラリー",
        about: "制作について",
        favorites: "いいねした写真",
        saves: "保存した写真",
        map: "撮影地マップ",
        mypage: "マイページ",
        albums: "共同アルバム",
        settings: "設定",
        wishlist: "行きたいリスト",
        account: "アカウント",
        upload: "アップロード",
        profile: "プロフィール",
        login: "ログイン",
        logout: "ログアウト",
        signup: "新規登録", // ヘッダー・ホーム・ログインのお願いと同じ呼び方（2026-12-02 に「登録」から。同じ行き先の呼び名をそろえた）
    },
};

export const en: Labels = enLabels;

const map: Record<string, Labels> = { ja, en };

export function getLabels(locale: "ja" | "en" = "ja"): Labels {
    // デフォルトは日本語
    return map[locale] ?? ja;
}

export default getLabels;
