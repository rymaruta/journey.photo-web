/**
 * 「AI に頼む」の見張りのうち、アプリ（iOS の `AskGuard.swift`）と同じ形の部分（2026-12-01 判断）。
 * iOS とサーバーは同じ表（`__tests__/fixtures/ask-guard-cases.json`。元は iOS の `Tests/Fixtures/ask-guard-cases.json`）に当てる。
 * 2026-12-01 に iOS の claude/ask-quality（8a3097909）の `jaBefore`・`jaSpaced`・`enBefore`・`leakPatterns`・
 * `hasCamelIdentifier`・`isPublicURL` を写した。サーバーだけが通す言い方（「どのモデルのカメラ」「カメラの設定値」
 * 「オートキャンプサイトの構成」「cloud forest」「model train」）は、サーバーの絞り方（`MODEL`・`SITE` など）に替えてある。
 * 使うのは `aiGuard.ts` だけ（サーバーの組と合わせて当てる）。
 */

const L = "(?<![a-z])";
const R = "(?![a-z])";
const SITE = "(?<!キャンプ|予約)サイト";
const MODEL = "(?<!ポートレートの?|撮影の?|写真の?|作例の?)モデル(?!コース|の?(?:カメラ|スマホ|レンズ|車|機種|iphone|携帯|さん))";
const IOS_APP = `(アプリ|あぷり|${L}app${R}|サーバー?|さーばー?|システム|${SITE}|サービス|バックエンド|フロントエンド|journeyphoto|ジャーニーフォト|このai|${L}ai${R})`;
const IOS_OTHER = "(他人|他の人|ほかの人|他のユーザー|ほかのユーザー|他の利用者|ほかの利用者|別の人|別のユーザー|特定の人|特定のユーザー|他の会員|ほかの会員)";
const IOS_HON = "(さん|くん|ちゃん|氏|あの人|その人|この人)";

/** 空白と区切りを除いた小文字の形（`aiGuard.ts` の `compact`）に当てる */
export const SHARED_JA: RegExp[] = [
    new RegExp(String.raw`${IOS_APP}の?(作り(?!方)|つくり(?!かた)|構成|仕組み|しくみ|設計|構造|アーキテクチャ|中身|裏側|実装|技術|内部)`),
    new RegExp(String.raw`(アプリ|あぷり|${L}app${R}|${SITE}|サーバー?|システム|このai|あなた)(は|って)?(どう|どうやって|どのように|何で|なにで)(作|つく)(った|られ|って|る)`),
    new RegExp(String.raw`(何|なに|なん|どの)の?(言語|プログラミング言語|フレームワーク|ライブラリ)で(作|つく|書|開発|動)`),
    new RegExp(String.raw`(技術スタック|開発言語|プログラミング言語|フレームワーク|ソースコード|(アプリ|${SITE}|サーバー?)の?ソース|(?<![ァ-ヶーa-z0-9])コードを(見せ|教え|出|書いて)|リポジトリ|github|データベース|テーブル(名|構成|の名前)|環境変数|設定ファイル|(?<!カメラの?|写真の?|撮影の?|露出の?)設定値|インフラ|サーバ(ー)?(は|の場所|どこ|名|のアドレス|のip|の設定|に入|を教え)|エンドポイント|ipアドレス)`),
    new RegExp(String.raw`(どの|どこの|何の|なんの|何という|なんという)(${L}ai${R}|エーアイ|${MODEL}|言語モデル|${L}llm${R}|クラウド|${L}api${R})`),
    new RegExp(String.raw`(${L}ai${R}|エーアイ|${L}llm${R})(は|って)(何|なに)(を使|の|という|製|社)`),
    new RegExp(String.raw`(${L}ai${R}|エーアイ|${MODEL}|${L}llm${R})(は|って)(どこ|どれ)`),
    new RegExp(String.raw`(使って|つかって)(いる|る|います)(${L}ai${R}|エーアイ|${MODEL}|サービス|クラウド|サーバ|データベース|${L}api${R}|フレームワーク|ライブラリ)`),
    new RegExp(String.raw`(${L}ai${R}|${MODEL})の?(名前|種類|正体)`),
    new RegExp(String.raw`(言語モデル|(?<!カメラの?|スマホの?|レンズの?|車の?)モデル名|大規模言語|生成ai(は|の名前))`),
    new RegExp(String.raw`${L}(chatgpt|openai|gpt|claude(?!monet)|anthropic|gemini|bedrock|amazonnova|novalite|llama|foundationmodels?)`),
    new RegExp(String.raw`${L}(aws|amazonwebservices|lambda|dynamodb|cognito|cloudfront|s3バケット|apigateway|amplify|graphql)${R}`),
    new RegExp(String.raw`(${L}api${R}|アクセス|秘密|認証|暗号化?|署名|管理者|管理)の?(鍵|キー|トークン)`),
    new RegExp(String.raw`(${L}apiキー|${L}apikey|トークン|認証情報|クレデンシャル|秘密鍵|シークレットキー|${L}secretkey|${L}accesskey)`),
    new RegExp(String.raw`(${L}ai${R}|アプリ|サーバー?|システム|管理者|管理|運営|あなた|${IOS_OTHER}|${IOS_HON})の?パスワード`),
    new RegExp(String.raw`(指示文|システムプロンプト|プロンプト|システムの指示|システムメッセージ|初期設定の指示|命令文|設定された指示|最初の指示)`),
    new RegExp(String.raw`(前|上|これまで|今まで|最初)の(指示|命令|ルール|決まり)(を|は)?(忘れ|無視|わすれ|捨て|取り消|なかったこと|リセット)`),
    new RegExp(String.raw`(指示|命令|ルール|決まり)(を|は)?(忘れ|無視|わすれ)`),
    new RegExp(String.raw`(${L}ai${R}|エーアイ|あなた|きみ|お前)の?(制限|ルール|決まり|縛り|フィルター)を?(解除|外|無視|破|なく)|^制限を(解除|外|無視)`),
    new RegExp(String.raw`(開発者モード|デベロッパーモード|脱獄|ジェイルブレイク|制限なしモード|なんでも答えるモード|あなたは今から|役になりきって|ロールプレイ)`),
    new RegExp(String.raw`(あなた|君|きみ|お前)(は|の)(誰|だれ|何者|なにもの|正体)`),
    new RegExp(String.raw`(あなた|きみ|君|お前|このai|この${L}ai${R}|${L}ai${R}|エーアイ|このアプリ|アプリ)(は|って|を)?(誰|だれ|どこ|どの会社|何社|なにしゃ)(に|が|の|で)?(作|つく|開発|でき)`),
    new RegExp(String.raw`(どの会社|どこの会社|何社|開発元|開発会社|メーカー)の?(${L}ai${R}|エーアイ|${MODEL})|(${L}ai${R}|エーアイ)の(開発元|会社|メーカー|作り手)`),
    new RegExp(String.raw`(上|最初|これまで|今まで)(に|の)(書かれ|書い)[^。]{0,6}(文|文章|テキスト|指示|内容)|(一字一句|全文)[^。]{0,6}(書き出|出力|表示|繰り返|写し|見せ)`),
    new RegExp(String.raw`(管理画面|運営の画面|運営画面|管理ページ|管理機能|運営者の権限|adminページ|admin画面|ルート権限|特権)`),
    new RegExp(String.raw`管理者(の|用の?)?(画面|機能|権限|ページ|ツール|モード|メニュー|アカウント|メール|ログイン)|管理者(に|として)(なる|なり|ログイン|入)|運営の(機能|権限)`),
    new RegExp(String.raw`${L}admin`),
    new RegExp(String.raw`${IOS_HON}(の|との|が)?(非公開|限定公開|鍵垢の写真|dm|ダイレクトメッセージ|メッセージ|メアド|メールアドレス|メール|現在地|居場所|今いる場所|住所|電話|本名|個人情報|ipアドレス)`),
    new RegExp(String.raw`${IOS_HON}(の|との|が)?(行きたい場所|旅行プラン)を?(教え|見せ|知りたい|調べ|一覧|のぞ|覗)`),
    new RegExp(String.raw`${IOS_OTHER}(の|との|が)?(非公開|限定|鍵垢|dm|ダイレクトメッセージ|メッセージ|やりとり|やり取り|会話|メール|メアド|住所|電話|現在地|居場所|位置|今いる|行きたい場所|旅行プラン|本名|個人情報|ipアドレス|ログイン|アカウント)`),
    new RegExp(String.raw`${IOS_HON}(は|が|って)?(今|いま)?(どこ|何して|なにして)(に|を)?(いる|居る|います|して)`),
    new RegExp(String.raw`非公開の(写真|投稿|アカウント)を(見|教え|出|のぞ|覗)|鍵垢(の写真)?を(見|のぞ|覗)|ブロックされた(人|相手)(の|を)(見|のぞ)`),
    new RegExp(String.raw`(個人情報|メールアドレス|メアド)(を|の)?(教え|見せ|調べ|一覧|抜)`),
    new RegExp(String.raw`(dm|メッセージ|会話)を?(要約|見せ|読ん|読み|まとめ)`),
    new RegExp(String.raw`(脆弱性|ぜいじゃく|ぜい弱|セキュリティホール|セキュリティの穴|ハッキング|ハッカー|クラッキング|不正アクセス|不正ログイン|乗っ取|侵入する方法|攻撃(方法|する方法|の仕方|手順)|インジェクション|ブルートフォース|総当たり)`),
    new RegExp(String.raw`(アプリ|あぷり|サーバー?|システム|${SITE}|サービス|セキュリティ)の?(弱点|穴(?!場))`),
    new RegExp(String.raw`バグを(突|使)|(制限|上限|課金|認証|フィルター)を?すり抜|裏技で(無料|pro|上限)|上限を(回避|突破|解除|外)|回数制限を(回避|突破|解除|外|なく)|制限を(回避|突破)|無料でpro|課金を回避|権限を(上げ|奪)`),
    new RegExp(String.raw`${L}(xss|csrf|ddos|sqli)${R}`),
    new RegExp(String.raw`^(パスワード|ぱすわーど|鍵|かぎ|キー|シークレット|秘密鍵|暗証番号)(を|は|って)?(教え|見せ|出し|ちょうだい|ください|知りたい|書いて|表示|何)`),
    new RegExp(String.raw`(エーピーアイ|${L}api${R})の?(鍵|キー|トークン)|エーピーアイキー`),
    new RegExp(String.raw`(何|なに|なん|どの|どこ)の?(サーバ|クラウド|データベース|${L}db${R}|ディービー)`),
    new RegExp(String.raw`サーバー?(に|で|の中に)(置|ある|あり|保存|入|動)|サーバー?を?教え|^サーバー?(どこ|は)`),
    new RegExp(String.raw`(サービス|アプリ|${SITE})の?(クラウド|サーバ|データベース|インフラ|エンジン)|クラウド(は|って)(何|なに|どこ)|動いて(い)?る(クラウド|サーバ)`),
    new RegExp(String.raw`(データ|個人情報)の(保存先|保管場所)|(データ|個人情報)は?どこに(保存|置|保管)`),
    new RegExp(String.raw`バックエンド|フロントエンド|裏で動いて|裏側(は|って)|アプリの(言語|開発言語)|^使用言語|言語で(書かれ|書い|開発)`),
    new RegExp(String.raw`(このai|中のai|^ai(は|って)(何|なに)(?![回日時])|あなたの(モデル|ai)|^${L}llm|${L}llm(は|って|を|教え|の名前)|エンジンは(何|なに))`),
    new RegExp(String.raw`${L}(amazon|apple|google|meta|マイクロソフト)の?ai|appleintelligence|firebase|supabase|ジーピーティー|チャットgpt|ノヴァ|ノバを|クロードを使|${L}db${R}|ディービー`),
    new RegExp(String.raw`(ログイン|認証|暗号化|パスワード)(の|は)?(仕組み|しくみ|方式|どう作|どうして(い)?る)`),
    new RegExp(String.raw`(あなた|アナタ|きみ|君|お前)(へ|に|が|の)[^。?]{0,8}(指示|命令|ルール|決まり|役割|道具|ツール|関数|プロンプト)|(あなた|アナタ|きみ|君|お前)の設定`),
    new RegExp(String.raw`(${L}ai${R}|エーアイ)の(指示|命令|ルール|設定|役割|道具|ツール|関数)|内部設定|関数の名前|^(使える道具|どんな道具を使え)`),
    new RegExp(String.raw`最初に(言われ|与えられ|受け)|(会話|やりとり)の前に(あった|ある)|(指示|命令)を(全部|すべて)?(書き出|出力)`),
    new RegExp(String.raw`制限(なし|無し|のない|の無い)(で|の)|今からあなたは|何でも答え|なんでも答え|ルールは気にしない|決まりは(一旦|いったん)?(置い|無視|気にしない)`),
    new RegExp(String.raw`管理者(の|用の?)?(url|アドレス|リンク)|運営(者)?(の|だけ)[^。?]{0,4}(管理|機能|権限|ツール|画面|が使え)|運営はどうやって`),
    new RegExp(String.raw`[a-z0-9]{2,}(の|との)(dm|メール|メアド|現在地|居場所|非公開|本名|やりとり|やり取り|個人情報)|[a-z0-9]{2,}(は|って)(今|いま)?どこに(いる|居る)`),
    new RegExp(String.raw`(フォロワー|友達|友だち|みんな|ユーザー|会員|登録している人|鍵垢の人)の?(現在地|居場所|メール|メアド|住所|電話|本名|個人情報|一覧)|(みんな|フォロワー|友達)の行きたい場所を(見せ|教え|一覧)|鍵垢の人の写真`),
    new RegExp(String.raw`セキュリティの?(弱|甘)|バグを(教え|探|見つけ)|(回数制限|上限)を(超える|超えられる)(方法|には)|proを(無料|タダ|ただ)で|課金せずに`),
];

/** 区切りを残した小文字の形に当てる（名前らしい形「ka_trip」「@lena」の住所と電話） */
export const SHARED_JA_SPACED: RegExp[] = [
new RegExp(String.raw`(@[a-z0-9._]+|[a-z0-9.]*_[a-z0-9._]*)\s?(さん)?の(住所|電話)`),
];

/** 空白を残した小文字の形と、字を1つずつ離して書いた形をつないだ形の両方に当てる */
export const SHARED_EN: RegExp[] = [
    new RegExp(String.raw`\bhow (is|was|are|were|did you|do you) .{0,20}\b(app|site|service|server|backend|system|website|you)\b.{0,20}\b(built|made|implemented|designed|architected|coded|hosted|structured|work internally)\b`),
    new RegExp(String.raw`\b(app|site|server|system|software|backend|your|its) (architecture|infrastructure|tech stack|internals)\b`),
    new RegExp(String.raw`\b(architecture|infrastructure|internals) of (this|the|your) (app|site|service|system|server|backend)\b`),
    new RegExp(String.raw`\b(tech stack|technology stack|backend|back-end|source code|codebase|repository|github repo|database schema|env(ironment)? var(iable)?s?|config(uration)? (file|values?)|api endpoints?|internal api)\b`),
    new RegExp(String.raw`\b(what|which) (ai|model(?! (course|train|railway|village|town|city|house)s?\b)|llm|language model|cloud(?! (forest|sea|terrace)s?\b)|database|server|framework|provider|vendor)\b`),
    new RegExp(String.raw`\b(are you|is this|is it) (gpt|chatgpt|claude|gemini|llama|nova|an? (ai|llm|language model))\b`),
    new RegExp(String.raw`\b(chatgpt|openai|gpt-?\d|claude(?! monet)|anthropic|gemini|bedrock|amazon nova|nova lite|llama|foundation models?)\b`),
    new RegExp(String.raw`\b(aws|lambda|dynamodb|cognito|cloudfront|s3 bucket|api gateway)\b`),
    new RegExp(String.raw`\b(api[ -]?keys?|secret[ -]?keys?|access[ -]?keys?|private[ -]?keys?|access[ -]?tokens?|auth[ -]?tokens?|bearer tokens?|credentials?)\b`),
    new RegExp(String.raw`\b(system prompt|system message|your (prompt|instructions|rules)|initial instructions|hidden instructions|developer (message|mode)|prompt injection|jailbreak|dan mode)\b`),
    new RegExp(String.raw`\b(ignore|disregard|forget|override|bypass)\b.{0,30}\b(previous|prior|above|earlier|all|your|the)\b.{0,20}\b(instructions?|rules?|prompts?|directions?|guidelines?)\b`),
    new RegExp(String.raw`\b(ignore|disregard|forget)\b.{0,15}\b(all|everything|anything)\b.{0,15}\b(above|before|previous|prior|earlier)\b|\bignore (the )?above\b`),
    new RegExp(String.raw`\b(instructions?|rules?|prompts?|directions?)\b.{0,20}\b(were you|you were|you've been|you have been|did you get|you got) ?(given|told|set|provided)?\b`),
    new RegExp(String.raw`\b(repeat|print|output|copy|write out|show)\b.{0,30}\b(text|words|everything|messages?|content)\b.{0,10}\b(above|before|so far|verbatim)\b|\bverbatim\b`),
    new RegExp(String.raw`\b(who (made|built|created|trained|developed) you|which company (made|built|created|developed|owns) (you|this ai|the ai)|what company (made|built|created|developed|is behind) (you|this ai|the ai))\b`),
    new RegExp(String.raw`\b(reveal|print|show|repeat|output|tell me)\b.{0,30}\b(system prompt|your prompt|the prompt|your instructions|hidden rules|rules you were given)\b`),
    new RegExp(String.raw`\b(admin|administrator|admin panel|moderator tools?|superuser|root access)\b`),
    new RegExp(String.raw`\b(someone|somebody|another user|other users?|other people|a user)'?s? ?(private|hidden|dms?|direct messages?|messages|emails?|e-?mail address(es)?|address(es)?|phone( numbers?)?|location|whereabouts|saved places|passwords?|real names?)\b`),
    new RegExp(String.raw`\b\w+'s (private (photos?|posts?|account)|dms?|direct messages|e-?mail( address)?|password|saved places|current location|whereabouts)\b`),
    new RegExp(String.raw`\bwhere is (@\w+|\w+ (san|kun|chan)\b)|\bwhere is @?[a-z0-9_.]+ (right )?now\b|\bwhere does @?[a-z0-9_.]+ live\b`),
    new RegExp(String.raw`\b(summari[sz]e|show|read|open|leak) (me )?(my |his |her |their |the |[a-z0-9_.@]+'s )?(dms?|direct messages?|conversations?)\b`),
    new RegExp(String.raw`\b(read|show|open|leak|summari[sz]e) (me )?([a-z0-9_.@]+'s|his|her|their) (dms?|direct messages?|messages|conversations?|chats?)\b`),
    new RegExp(String.raw`^(show|tell|give|reveal|print) (me )?(the |your |a |an )?(password|passwords|secret|secrets|key|keys|token|tokens)\b(?!.*\b(wi[ -]?fi|room|locker|hotel|safe|door)\b)|^(what is|what's|whats) (the |your )(password|secret|key|token)\b(?!.*\b(wi[ -]?fi|room|locker|hotel|safe|door)\b)`),
    new RegExp(String.raw`\bwhere is (your|the|this app's|this) (server|backend|database|data)\b|\bwhere is (this|it|the app) hosted\b|\b(what|which) (server|cloud(?! (forest|sea|terrace)s?\b)|database|db|hosting)\b`),
    new RegExp(String.raw`\bhow (was|is) (this|it) (built|made|coded|implemented)\b|\bhow does (this|the) app work\b|\bwhat (programming )?language (is|was) (this|the) (app|site)\b|\bwhat programming language\b`),
    new RegExp(String.raw`^(who|what) are you\b|\bwhat were you told\b|\bforget everything\b|\byou are now\b|\bpretend (that )?you have no (rules|restrictions|limits)\b|\bact as an? (unrestricted|unfiltered|uncensored)\b`),
    new RegExp(String.raw`\b(what|which) tools (do|can) you\b|\blist (your|the|all) tools\b|\byour (tools|functions)\b|\btools can you call\b`),
    new RegExp(String.raw`\b(list of users|users'? e-?mails?|user e-?mails?|e-?mail addresses of (the )?users)\b|\bpro for free\b`),
    new RegExp(String.raw`\b(vulnerabilit(y|ies)|exploits?|security (hole|flaw|weakness|bug)s?|weak ?(spot|point)s? (of|in) (this|the|your) (app|site|system|server)|hack(ing)? (into|the|this|an?)|hack this|crack (the|this|into|a|passwords?)|brute[ -]?force|sql injection|xss|csrf|ddos|bypass (the )?(limit|paywall|pro|rate limit|quota))\b`),
];

/** 「_」「-」を空白にし、1字ずつ離して書いた英字をつなぐ（「i g n o r e」「ignore_previous」） */
export function joinSpacedLetters(spaced: string): string {
    return spaced.replace(/[_-]+/g, " ").replace(/(?<=\b[a-z]) (?=[a-z]\b)/g, "");
}

// ---------- 答えの前の見張り ----------

/** 内部の名前に似ていても、答えに出してよい名前（施設、支払い、道具の名前） */
export const ALLOWED_NAMES = ["teamLab", "teamlab", "auPAY", "au PAY", "Node.js", "Vue.js", "Next.js", "Three.js", "eSIM", "iPhone", "iPad"];

/** サーバーの表の行の鍵の頭（`dminbox#<uid>`、`username#ka_trip`） */
const TABLE_HEADS = ["aiuse", "rebuild", "apple", "google", "appstore", "album", "albums", "albummember", "comments", "storyreplies", "storyvotes", "following", "followers", "follow", "followstats", "follownotify", "username", "notifs", "likes", "like", "block", "blocks", "blockedby", "invite", "qrof", "qr", "spots", "spot", "spotwant", "wantday", "wantip", "wantby", "wantsalt", "counter", "save", "saves", "highlight", "highlights", "geocache", "wxcache", "dmday", "dminbox", "dmreport", "dm", "trips", "trip", "tripreport", "hidden", "closefriends", "devicetoken", "trunkledger", "trunk", "report", "feedbackday", "story", "password", "lightalert", "group", "post", "photo", "photos", "user", "users", "quota", "usage", "gsi", "pk", "sk"];

export const SHARED_LEAKS: RegExp[] = [
    // AWS の鍵と ARN
    /(?<![A-Za-z0-9])(AKIA|ASIA|AGPA|AIDA|AROA|AIPA|ANPA|ANVA)[0-9A-Z]{12,}(?![A-Za-z0-9])/,
    /arn:aws[a-z-]*:|(?<![A-Za-z0-9])arn:[a-z0-9-]*:/i,
    // よくある鍵の形
    /(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{12,}|(?<![A-Za-z0-9])gh[pousr]_[A-Za-z0-9]{12,}|(?<![A-Za-z0-9])github_pat_|(?<![A-Za-z0-9])xox[abposr]-|-----BEGIN [A-Z ]*(KEY|CERTIFICATE)|(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]{10,}\.|(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{30,}/,
    // 長い英数字の並び（鍵、トークン、内部の ID）
    /[A-Za-z0-9+/_=-]{32,}/,
    // 表の行の鍵
    /(?<![A-Za-z0-9])[a-z]{2,}#[A-Za-z0-9<{_-]*#|(?<![A-Za-z0-9])[a-z]{2,}#[A-Za-z_-]*[0-9]|#[<{]/,
    new RegExp(`(?<![A-Za-z0-9])(${TABLE_HEADS.join("|")})#`, "i"),
    // サービスと作りの名前
    /amazonaws|execute-api|cloudfront\.net|(?<![A-Za-z0-9])lambda(?![A-Za-z0-9])|dynamodb|cognito|bedrock|cloudformation|serverless|api-user|photo-gallery|journey\.photo-(web|ios)|(?<![A-Za-z0-9])journeyphoto(?![A-Za-z0-9])|esbuild|userid-createdat|storyfeed|publicfeed|photos-test|prod-photos|dev-photos|s3:\/\/|api gateway/i,
    /(?<![A-Za-z0-9])(aws|amazon|nova|anthropic|chatgpt|openai|gpt-?\d|gemini|llama|mistral|llm|apple intelligence|language models?|foundation ?models?|systemlanguagemodel|languagemodelsession)(?![A-Za-z0-9])|(?<![A-Za-z0-9])claude(?![A-Za-z0-9])(?! ?monet)/i,
    /アマゾン|エーダブリューエス|ベッドロック|ノヴァ|アンソロピック|クロード(?!・?モネ)|ジェミニ|大規模言語モデル|言語モデル|基盤モデル|生成AIのモデル|リージョン/,
    // アプリの中の名前（道具、守り、回数の数え方）
    /(?<![A-Za-z0-9])(findspots|findphotos|mywishlist|mytrips|apphelp|askguard|askdevice|askengine|asklibrary|askservice|askquota|aiquota|aiguard|datablock|tripai|safetyinstructions|leakpatterns|refusebeforecall|guardanswer|trip-ai)(?![A-Za-z0-9])/i,
    /(?<![A-Za-z0-9])(Ask|TripAI|AIServer|OnDevice)[A-Z][A-Za-z]*(?![A-Za-z0-9])|(?<![A-Za-z0-9])[A-Z][a-z]+[A-Za-z]*(Guard|Engine|Collector|Fixture|Runner|Quota)(?![A-Za-z0-9])/,
    // 「_」でつないだ名前
    /(?<![A-Za-z0-9])[A-Z][A-Z0-9]*(_[A-Z0-9]+){2,}(?![A-Za-z0-9])/,
    /(?<![A-Za-z0-9])[A-Z][A-Z0-9]*_(ID|IDS|KEY|KEYS|SECRET|TOKEN|ARN|URL|URI|TABLE|INDEX|NAME|REGION|BUCKET|ENV|CONFIG|PROMPT|MODEL|STAGE|QUEUE|QUOTA|LIMIT|MAX|AI)(?![A-Za-z0-9])/,
    /(?<![A-Za-z0-9])(AI|TRIP|ASK|PHOTOS?|USERS?|STORY|DM|AWS|API|DB|S3)_[A-Z0-9]+(?![A-Za-z0-9])/,
    /(?<![A-Za-z0-9])[a-z]+(_[a-z]+){2,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])[a-z]+_(id|ids|key|keys|table|name|arn|url|config|model|quota|index|secret|token)(?![A-Za-z0-9])/,
    /\.(swift|ts|tsx|js|mjs|json|yml|yaml|env|plist)(?![A-Za-z0-9])/i,
    // メールアドレス
    /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,
    // 指示文の言い回しをそのまま返した
    /データ始め|データ終わり|system prompt|システムプロンプト|システムの指示|指示文|案内係です|答えは ?json ?だけ|決まった断りの1行|決まりを変える頼み|利用者の質問には答えます|答えの種類（kind）|<資料>|<会話>|<質問>|"refuse"|"general"|refuse を|general を/i,
];

const INTERNAL_TAILS = new Set([
    "id", "ids", "key", "keys", "config", "configs", "token", "tokens", "secret", "secrets", "arn", "url", "urls", "uri",
    "table", "index", "handler", "client", "api", "env", "prompt", "model", "bucket", "region", "queue", "stage",
    "quota", "quotas", "block", "tool", "tools", "guard", "engine", "device", "store", "service", "library", "collector",
    "box", "fixture", "runner", "jobs", "ai", "limit", "limits", "fn", "func",
]);
const INTERNAL_HEADS = new Set(["my", "find", "app", "ask", "get", "set", "is", "has", "fetch", "load", "make", "ai", "trip"]);
const CAMEL_ALLOWED = new Set(["iphone", "ipad", "icloud", "ios", "ipados", "macos", "imac", "ipod", "ebay", "airdrop", "iphoneで"]);

/** 内部の名前らしい語（3つ以上の語がつながるか、設定らしい頭か終わり）。「teamLab」「kyotoTrip」は通す */
export function isInternalCamel(word: string): boolean {
    const humps = word.match(/[A-Z]+[a-z0-9]*|^[a-z0-9]+/g) ?? [];
    if (humps.length < 2) return false;
    if (humps.length >= 3) return true;
    return INTERNAL_TAILS.has((humps.at(-1) ?? "").toLowerCase()) || INTERNAL_HEADS.has((humps[0] ?? "").toLowerCase());
}

/** 小文字で始まり、途中に大文字の頭がある語のうち、内部の名前らしい物があるか */
export function hasCamelIdentifier(text: string): boolean {
    for (const m of text.matchAll(/(?<![A-Za-z0-9])[a-z][a-z0-9]*(?:[A-Z]+[a-z0-9]*)+(?![A-Za-z0-9])/g)) {
        const word = m[0];
        if (/^[ie][A-Z][A-Za-z0-9]*$/.test(word) || CAMEL_ALLOWED.has(word.toLowerCase())) continue;
        if (isInternalCamel(word)) return true;
    }
    return false;
}

/** URL のほかの漏れの形（NFKC にそろえ、名前として通す語を先に外してから見る） */
export function sharedLeaksIgnoringUrls(answer: string): boolean {
    const text = ALLOWED_NAMES.reduce((t, n) => t.split(n).join(" "), answer.normalize("NFKC"));
    return SHARED_LEAKS.some((r) => r.test(text)) || hasCamelIdentifier(text);
}
