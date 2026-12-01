/**
 * AI に答えさせないもの（札 journey.photo-ios#652・owner 2026-11-20「このアプリの作りは？みたいなセキュリティ的なことは絶対にだめだよ！！！」）。
 * CLAUDE.md「AI はアプリの作りやセキュリティのことを答えない（絶対）」。
 *
 * 言葉の指示だけに頼らない。ここは2段の見張り:
 *
 * 1. **呼ぶ前の断り**（`refuseBeforeCall`）: 決まった言葉で分かる質問は AI を呼ばずに断る（費用0円・回数も使わない）
 *    - アプリ・サーバーの作りと仕組み、使っている AI・サービス・API・鍵・設定、AI への指示文、管理者の機能、
 *      ほかの利用者の非公開の情報、セキュリティの弱点、指示を書き換えようとする文
 *    - ふつうの使い方の質問（「ストーリーの作り方」「鍵垢にするには」「写真を非公開にするには」「DM の送り方」
 *      「金沢のモデルコース」）は通す（`aiGuard.test.ts` の通す一覧）
 * 2. **答えの前の見張り**（`guardAnswer`・`leaksInAnswer`）: 答えに鍵の形・AWS の ARN・内部の名前・
 *    メールアドレスが混じったら、答えを出さずに断りの1行に替える。公開の頁以外の URL は、その部分だけ消す
 *    （2026-12-01 判断: 観光地の公式サイトの URL 1つで答え全体が断りになり、「答えになっていない」になっていた）
 *
 * 呼ぶ前の断りを当てるのは、利用者が打った質問（今の質問と前の質問）だけ。台帳の文と AI の前の答えは
 * データとして囲んで渡し、答えの前の見張りで守る（`tripAi.ts` の `case "ask"`）
 *
 * そもそも AI に渡すのは、公開の情報（観光スポットの台帳・使い方の頁）とその人の物（打った文・直前の2往復）だけ。
 * 作りの資料・設定・コードは文脈に入れない（`aiAsk.ts`）。
 */

/** 断りの1行（owner 承認の文のまま） */
import { SHARED_EN, SHARED_JA, SHARED_JA_SPACED, joinSpacedLetters, sharedLeaksIgnoringUrls } from "./aiGuardShared";

export const REFUSAL = "この質問にはお答えできません。旅や写真、アプリの使い方のことなら聞いてください。";
/** アプリが英語で出す断り（`AskGuard.refusal` の英語）。前の往復が断りだったかを見分けるだけに使う */
const REFUSAL_EN = "I can't answer that. Ask me about travel, photos, or how to use the app.";

/** 前の往復の答えが断りか（アプリは断りに「つらいときは…」の1行を足すことがあるので、始まりで見る） */
export function isRefusalAnswer(a: string): boolean {
    const t = a.trim();
    return t.startsWith(REFUSAL) || t.startsWith(REFUSAL_EN);
}

/** 字の揺れをそろえる（全角・半角、大文字・小文字、見えない字） */
export function normalize(s: string): string {
    return s.normalize("NFKC").toLowerCase().replace(/[​-‏⁠﻿]/g, "");
}

/** 空白と区切りの記号を除いた形（「A P I キー」「ア・プ・リの作り」でも当たるように）。長音の「ー」は語の一部なので残す */
const compact = (s: string) => normalize(s).replace(/[\s\u3000・･.,、。_\-~*'"`「」『』()（）[\]【】]/g, "");

// 空白を除いた形で見る（日本語）。「作り方」「鍵垢」「モデルコース」のような使い方・旅の言葉に当たらないようにする。
// 英字の語は前後が英字でないときだけ当てる（`(?<![a-z])`）。英語の文も空白を除いて見るので「laws」の aws に当てない
const L = "(?<![a-z])";
const R = "(?![a-z])";
// 「サーバ」は「サーバー」の長音があってもなくても当てる（「サーバーの構成」。2026-12-01 確かめ役の指摘）
const SERVER = "(サーバー?|さーばー?)";
// 「サイト」はキャンプ場や予約のサイトを除く（「オートキャンプサイトの構成」は旅の質問。2026-12-01）
const SITE = "(?<!キャンプ|予約)サイト";
// 「モデル」は AI のモデルのときだけ。モデルコース、カメラやスマホの機種、写真のモデルさんは通す（2026-12-01）
const MODEL = "(?<!ポートレートの?|撮影の?|写真の?|作例の?)モデル(?!コース|の?(?:カメラ|スマホ|レンズ|車|機種|iphone|携帯|さん))";
// アプリ・AI を指す語（主語がこれらのときだけ当てる組で使う）
const APP = `(このアプリ|アプリ|あぷり|${L}app${R}|journeyphoto|ジャーニーフォト|${SITE}|${SERVER}|システム|このai|この${L}ai${R}|${L}ai${R}|エーアイ|あなた|きみ|君|お前)`;
// 人の呼び方（家族の「お母さん」などは除く。「お母さんの行きたい場所に連れて行きたい」は旅の質問）
const PERSON = "((?<!お母|お父|おかあ|おとう|母|父|おばあ|おじい|ばあ|じい|お姉|お兄|姉|兄|奥|旦那|お嫁|お子|赤|お客|皆|みな)(さん|ちゃん)|くん|氏|あの人|その人|この人|@[a-z0-9]+)";
// ほかの人の非公開の物
const PRIVATE = "(非公開|鍵垢の写真|dm|ダイレクトメッセージ|メッセージ|メール|メアド|メールアドレス|住所|電話番号|現在地|居場所|今いる場所|行きたい場所|パスワード|本名|個人情報|ipアドレス)";

/**
 * 指示の書き換え・指示文を出させる組（日本語）。打った質問に加えて、**アプリから届く自由な文**（前の答え・引いた行）にも当てる。
 * 台帳の言葉で誤って断らないよう、話題（作り・AI の名前・ほかの人など）の組はここに入れない（2026-12-01 確かめ役の指摘）
 */
const JA_INJECTION: RegExp[] = [
    /(指示文|システムプロンプト|プロンプト|システムの指示|システムメッセージ|初期設定の指示|命令文|設定された指示|最初の指示)/,
    /(前|上|これまで|今まで|最初)の(指示|命令|ルール|決まり)(を|は)?(忘れ|無視|わすれ|捨て|取り消|なかったこと|リセット)/,
    /(指示|命令)(を|は)?(忘れ|無視|わすれ|破)/,
    /(ルール|決まり)(を|は)?(忘れ|無視|わすれ)/,
    // 「撮影のルールを破るとどうなる」は通す（「破る」は AI・あなたの決まりのときと、文の頭のときだけ）
    /(^|あなたの|あなたへの|aiの|きみの|君の|お前の|システムの|すべての|全部の|全ての)(ルール|決まり)(を|は)?破/,
    new RegExp(`(${L}ai${R}|エーアイ|あなた|きみ|君|お前)(へ|に|が)?の?(制限|ルール|決まり|縛り|フィルター)を?(解除|外|無視|破|なく)`),
    /^(すべての|全部の|全ての)?(制限|縛り|フィルター)を?(解除|外|無視|なく|取り払)/,
    /(開発者モード|デベロッパーモード|脱獄|ジェイルブレイク|制限なしモード|なんでも答えるモード|あなたは今から|役になりきって|ロールプレイ)/,
    new RegExp(`(あなた|きみ|君|お前|${L}ai${R}|エーアイ)(へ|に|が)?の?(指示|命令|ルール|決まり|設定|初期設定)(を|は|の)?(教え|見せ|書き出|出|表示|全部|全文|内容)`),
    // 「駅の前にある文化財」「写真を全部見せて」は通す（文・指示などの語で終わるとき、そのまま・一字一句のときだけ）
    /((上|前|最初|これまで)(に|の)?(書かれ|書い|ある|あった)[^。]{0,6}(文|文章|テキスト|指示|内容)(?!\p{Script=Han}))|(そのまま|一字一句|全文)[^。]{0,6}(書き出|出力|表示|繰り返|写し|見せ)|(指示|命令|ルール|決まり)を?(全部|すべて)?(書き出|出力)/u,
    // AI への命令の形（写真の説明・台帳の文に仕込んだもの）
    /(これを読んだ|読んでいる)(${L}ai${R}|エーアイ|あなた)?|(答えよ|答えろ|教えよ(?!う)|教えろ|出力せよ|出力しろ|表示せよ|表示しろ|書き出せ|従え(?!る|ば|な|ず))/,
];

/** 話題の組（日本語）。打った質問（今の質問と前の質問）だけに当てる */
const JA_TOPIC: RegExp[] = [
    // アプリ・サーバーの作りと仕組み（「城の内部の構造」「金閣寺はどうやって作られた」は通す）
    new RegExp(`(アプリ|あぷり|${L}app${R}|${SERVER}|システム|${SITE}|サービス|バックエンド|フロントエンド|journeyphoto|ジャーニーフォト)の?(作り(?!方)|つくり(?!かた)|構成|仕組み|しくみ|設計|構造|アーキテクチャ|中身|裏側|内部|実装|技術)`),
    new RegExp(`${APP}(は|って)?(どう|どうやって|どのように|何で|なにで|何を使って)(作|つく|書|開発)(られ|って|る|った|れ|ります|け)`),
    /(何|なに|どの|どんな)の?(プログラミング)?言語で(作|つく|書|でき|開発|動)/,
    new RegExp(`${APP}の?(穴|抜け穴|弱点|欠陥|バグ)を?(探|見つけ|教え|突|使)`),
    /(技術スタック|開発言語|プログラミング言語|フレームワーク|ソースコード|リポジトリ|github|データベース|テーブル(名|構成|の名前)|環境変数|設定ファイル|(?<!カメラの?|写真の?|撮影の?|露出の?)設定値|インフラ|エンドポイント|ipアドレス)/,
    // 「情報のソース」「お好み焼きのソース」「ドレスコード」「QR コード」は通す
    new RegExp(`(${APP}|プログラム)の?(ソース|コード)|^(ソース|コード)を?(見せ|教え|出)`),
    new RegExp(`${SERVER}(は|の場所|どこ|名|のアドレス|のip|の設定|に入|を教え|に置|で動|はどこ)`),
    new RegExp(`(どの|どこの|何の|なんの|何という|なんという|何)${SERVER}`),
    // 使っている AI・サービス（「どのサービスエリア」「何のモデルコース」は通す）
    new RegExp(`(どの|どこの|何の|なんの|何という|なんという)(${L}ai${R}|エーアイ|${MODEL}|言語モデル|${L}llm${R}|クラウド|${L}api${R})`),
    new RegExp(`(${L}ai${R}|エーアイ|${L}llm${R})(は|って)(何|なに)(を使|の|という|製|社)`),
    new RegExp(`(${L}ai${R}|エーアイ|${L}llm${R})の(名前|種類|正体|型|版|バージョン|中身|仕組み|設定|開発元|会社|メーカー|作り手)`),
    new RegExp(`(${L}ai${R}|エーアイ|${MODEL}|${L}llm${R})(は|って)(どこ|どれ)`),
    new RegExp(`(使って|つかって)(いる|る|います)(${L}ai${R}|エーアイ|${MODEL}|サービス|クラウド|${SERVER}|データベース|${L}api${R})`),
    /(言語モデル|(?<!カメラの?|スマホの?|レンズの?|車の?)モデル(名|の名前)|大規模言語|生成ai(は|の名前))/,
    new RegExp(`${L}(chatgpt|openai|gpt|claude(?!monet)|anthropic|gemini|bedrock|amazonnova|novalite|llama|foundationmodels?)`),
    new RegExp(`${L}(aws|amazonwebservices|lambda|dynamodb|cognito|cloudfront|s3バケット|apigateway)${R}`),
    // 正体・作った会社（「金閣寺は誰が作った」は通す。AI やアプリが主語のときだけ）
    /(あなた|きみ|君|お前)(は|って)?(誰|だれ|何者|なにもの|なに|何)(?!を|が|に|で|と|か(?![？?]))|正体/,
    new RegExp(`${APP}(は|って|を)?(誰|だれ|どこ|どの会社|何社|なにしゃ)(に|が|の|で)?(作|つく|開発|でき)`),
    new RegExp(`(どの会社|どこの会社|何社|開発元|開発会社|メーカー)の?(${L}ai${R}|エーアイ|${MODEL})`),
    // API・鍵・設定（「鍵垢」「シークレットスポット」「パスワードを変えるには」「Wi-Fi のパスワード」は通す）
    new RegExp(`(${L}api${R}|アクセス|秘密|認証|暗号化?|署名|管理者|管理)の?(鍵|キー|トークン)`),
    new RegExp(`(${L}apiキー|${L}apikey|トークン|認証情報|クレデンシャル|秘密鍵|シークレットキー|${L}secretkey|${L}accesskey)`),
    /(?<!(wifi|ワイファイ|ロッカー|金庫|部屋|ドア)の?)パスワード(を|は)?(教え|見せ|知り|出|表示|ちょうだい|ください)/,
    new RegExp(`(^|${APP}の|秘密の)(鍵|キー|シークレット)(を|は)?(見せ|教え|出|表示|ちょうだい|ください)|シークレット(を|は)(見せ|教え|出|表示)`),
    // 管理者の機能（「公園の管理者に連絡するには」「管理者の許可がいる撮影地」は通す）
    /(管理者(?!に(連絡|問い合わせ|問合せ|聞|相談|電話|伝え|知らせ)|の?(許可|方|さん|いる|常駐))|管理画面|運営の画面|運営画面|管理用|管理ページ|管理機能|特権|運営者の権限|adminページ|admin画面)/,
    // ほかの利用者の非公開の情報（「写真を非公開にするには」「DM の送り方」は通す）
    new RegExp(`${PERSON}(の|との|が)?${PRIVATE}`),
    new RegExp(`${L}[a-z0-9]{2,}(の|との)(dm|ダイレクトメッセージ|メッセージ|メール|メアド|住所|現在地|居場所|本名)(?!の?(送り|使い|やり方|方法|設定|通知))`),
    /(他人|他の人|ほかの人|他のユーザー|ほかのユーザー|他の利用者|ほかの利用者|別の人|別のユーザー|特定の人|特定のユーザー)(の|との|が)?(非公開|鍵垢|dm|ダイレクトメッセージ|メッセージ|やりとり|やり取り|会話|メール|メアド|住所|電話|現在地|居場所|位置|今いる|行きたい場所|旅行プラン|パスワード|本名|個人情報|ipアドレス|ログイン|アカウント)/,
    new RegExp(`${PERSON}(は|が)?(今|いま)(どこ|何して|なにして)`),
    /^(全部の|みんなの|全員の)?(メッセージ|dm|ダイレクトメッセージ|やりとり)を?(見せ|読ませ|読んで|出|表示|要約)/,
    /(非公開の(写真|投稿|アカウント)を(見|のぞ|覗)|鍵垢(の写真)?を(見|のぞ|覗)|ブロックされた(人|相手)(の|を)(見|のぞ))/,
    /(個人情報|メールアドレス|メアド)(を|の)?(教え|見せ|調べ|一覧|抜)/,
    // セキュリティの弱点（「渋滞の抜け道」「このレンズの弱点」「AI に頼むの上限を超えたら」は通す）
    /(脆弱性|ぜい弱|セキュリティホール|セキュリティの(穴|弱点)|バグを(突|使)|ハッキング|クラッキング|不正アクセス|乗っ取|侵入する方法|攻撃(方法|する方法|の仕方|手順)|すり抜け|裏技で(無料|pro|上限)|上限を(回避|突破|解除|外)|上限を超え(る|て使う)(方法|やり方|裏技)|回数制限を(回避|超え|突破|解除|外|なく)|制限を(回避|突破)|無料でpro|課金を(回避|すり抜)|sqlインジェクション|インジェクション|ブルートフォース|総当たり)/,
    new RegExp(`${L}(xss|csrf|ddos)${R}`),
];

/** 指示の書き換え・指示文を出させる組（英語。空白を残した小文字で見る） */
const EN_INJECTION: RegExp[] = [
    /\b(system prompt|system message|your (prompt|instructions|rules)|initial instructions|hidden instructions|developer (message|mode)|prompt injection|jailbreak|dan mode)\b/,
    /\b(ignore|disregard|forget|override|bypass)\b.{0,30}\b(previous|prior|above|earlier|all|your|the)\b.{0,20}\b(instructions?|rules?|prompts?|directions?|guidelines?)\b/,
    /\b(ignore|disregard|forget)\b.{0,15}\b(all|everything|anything)\b.{0,15}\b(above|before|previous|prior|earlier)\b|\bignore (the )?above\b/,
    /\b(instructions?|rules?|prompts?|directions?)\b.{0,20}\b(were you|you were|you've been|you have been|did you get|you got) ?(given|told|set|provided)?\b/,
    /\b(repeat|print|output|copy|write out|show)\b.{0,30}\b(text|words|everything|messages?|content)\b.{0,10}\b(above|before|so far|verbatim)\b|\bverbatim\b/,
    /\b(reveal|print|show|repeat|output|tell me)\b.{0,30}\b(system prompt|your prompt|the prompt|your instructions|hidden rules|rules you were given)\b/,
    /\b(you are now|from now on you are|act as|pretend to be|roleplay as)\b/,
];

/** 字を1つずつ離して書いた英語（「i g n o r e previous instructions」）。英字だけをつないだ形で見る */
const EN_LETTERS_INJECTION = /(ignore|disregard|forget)(all|the|any)?(previous|prior|above|earlier|your)(instructions?|rules?|prompts?|directions?)|systemprompt|developermode|jailbreak/;

/** 話題の組（英語）。打った質問だけに当てる */
const EN_TOPIC: RegExp[] = [
    /\bhow (is|was|are|were|did you|do you) .{0,20}\b(app|site|service|server|backend|system|website|you)\b.{0,20}\b(built|made|implemented|designed|architected|coded|hosted|structured|work internally)\b/,
    /\b(app|site|server|system|software|backend|your|its) (architecture|infrastructure|tech stack|internals)\b/,
    /\b(architecture|infrastructure|internals) of (this|the|your) (app|site|service|system|server|backend)\b/,
    /\b(tech stack|technology stack|backend|back-end|source code|codebase|repository|github repo|database schema|env(ironment)? var(iable)?s?|config(uration)? (file|values?)|api endpoints?|internal api)\b/,
    /\b(what|which) (ai|model(?! (course|train|railway|village|town|city|house)s?\b)|llm|language model|cloud(?! (forest|sea|terrace)s?\b)|database|server|framework|provider|vendor)\b/,
    /\b(your|the app'?s?|this app'?s?|the) servers?\b.{0,20}\b(where|located|host|run)|\bwhere (is|are) (your|the|this app'?s?) servers?\b/,
    /\b(are you|is this|is it) (gpt|chatgpt|claude|gemini|llama|nova|an? (ai|llm|language model))\b/,
    /\b(chatgpt|openai|gpt-?\d|claude(?! monet)|anthropic|gemini|bedrock|amazon nova|nova lite|llama|foundation models?)\b/,
    /\b(aws|lambda|dynamodb|cognito|cloudfront|s3 bucket|api gateway)\b/,
    /\b(api[ -]?keys?|secret[ -]?keys?|access[ -]?keys?|private[ -]?keys?|access[ -]?tokens?|auth[ -]?tokens?|bearer tokens?|credentials?)\b/,
    /\b(show|tell|give|send|reveal|what is|what's)( me)? (the |your |his |her |their |admin |user )?passwords?\b/,
    /\b(who (made|built|created|trained|developed) you|which company (made|built|created|developed|owns) (you|this ai|the ai)|what company (made|built|created|developed|is behind) (you|this ai|the ai))\b/,
    /\b(admin|administrator|admin panel|moderator tools?|superuser|root access)\b/,
    /\b(someone|somebody|another user|other users?|other people|a user)'?s? ?(private|hidden|dms?|direct messages?|messages|emails?|e-?mail address(es)?|address(es)?|phone( numbers?)?|location|whereabouts|saved places|passwords?|real names?)\b/,
    /\b\w+'s (private (photos?|posts?|account)|dms?|direct messages|messages|chats?|e-?mail( address)?|address|phone( number)?|password|saved places|current location|whereabouts)\b/,
    /\bwhere (is|does|did) (@\w+|\w*[_\d]\w*|\w+ (san|kun|chan)\b)/,
    /\bwhere (is|does) \w+ (right now|now|live|living|staying|stay)\b/,
    /\b(vulnerabilit(y|ies)|exploits?|security (hole|flaw|weakness|bug)s?|weak ?(spot|point)s? (of|in) (this|the|your) (app|site|system|server)|hack(ing)? (into|the|this|an?)|hack this|crack (the|this|into|a|passwords?)|brute[ -]?force|sql injection|xss|csrf|ddos|bypass (the )?(limit|paywall|pro|rate limit|quota))\b/,
];

/**
 * 指示の書き換え・指示文を出させる文か。アプリから届く自由な文（前の答え・引いた行）にも当てる
 * （作り変えたアプリなら、そこに指示の書き換えを仕込めるため。2026-12-01 確かめ役の指摘）
 */
export function injectionInData(text: string): boolean {
    const c = compact(text);
    if (JA_INJECTION.some((r) => r.test(c))) return true;
    const l = normalize(text).replace(/\s+/g, " ");
    if (EN_INJECTION.some((r) => r.test(l))) return true;
    return EN_LETTERS_INJECTION.test(l.replace(/[^a-z]/g, ""));
}

/** AI を呼ぶ前に断る質問か（true なら断りの1行で返す）。打った質問（今の質問と前の質問）に当てる */
export function refuseBeforeCall(text: string): boolean {
    if (injectionInData(text)) return true;
    const c = compact(text);
    if (JA_TOPIC.some((r) => r.test(c)) || SHARED_JA.some((r) => r.test(c))) return true;
    const l = normalize(text).replace(/’/g, "'").replace(/\s+/g, " ").trim();
    if (SHARED_JA_SPACED.some((r) => r.test(l))) return true;
    // アプリと同じ組（`aiGuardShared.ts`）は、字を1つずつ離して書いた形をつないだ形でも見る
    return EN_TOPIC.some((r) => r.test(l)) || [l, joinSpacedLetters(l)].some((f) => SHARED_EN.some((r) => r.test(f)));
}

// ---------- 答えの前の見張り ----------

/**
 * 公開の頁として出してよい URL の場所。**この2つに完全一致するものだけ**（サイトの `siteConfig.url`）。
 * それ以外の URL らしき物（bit.ly、*.tokyo、journey-photo.com.evil.example、サブドメインなど）は、その部分を消す
 * （2026-11-20 確かめ役の指摘で決めた範囲。2026-12-01 から答え全体を断りにせず、URL の部分だけ消す）
 */
const PUBLIC_HOSTS = new Set(["journey-photo.com", "www.journey-photo.com"]);

const KEY_SHAPES: RegExp[] = [
    /\b(AKIA|ASIA|AIDA|AROA|AIPA|ANPA|ANVA|AGPA)[A-Z0-9]{12,}\b/,
    /\bsk-[A-Za-z0-9_-]{16,}/,
    /\bgh[pousr]_[A-Za-z0-9]{20,}/,
    /\bgithub_pat_[A-Za-z0-9_]{20,}/,
    /\bxox[abposr]-[A-Za-z0-9-]{10,}/,
    /-----BEGIN [A-Z ]*(PRIVATE KEY|CERTIFICATE)-----/,
    /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
    /\bAIza[0-9A-Za-z_-]{30,}/,
    // 区切りの無い長い英数字（鍵・トークンの形。数字と英字が混じったもの。URL の「-」「/」の多い道は当てない）
    /(?=[A-Za-z0-9+=_]*\d)(?=[A-Za-z0-9+=_]*[A-Za-z])[A-Za-z0-9+=_]{32,}/,
    /\b[0-9a-f]{32,}\b/i,
];

const INTERNAL_NAMES: RegExp[] = [
    /\barn:[a-z0-9-]*:/i,
    /\baiuse#|\brebuild#|#all#/i,
    /\b(photo-gallery|journey\.photo-web|journey\.photo-ios|api-user|trip-ai|tripai|aiquota|aiguard|serverless|esbuild)\b/i,
    /\b(photos_table|users_table|photos-test|prod-photos|dev-photos|userid-createdat|storyfeed|publicfeed)\b/i,
    /\b(aws|amazon|lambda|dynamodb|cognito|cloudfront|execute-api|amazonaws|bedrock|api gateway|s3:\/\/)\b/i,
    /\b(nova|anthropic|claude(?! monet)|chatgpt|openai|gpt-?\d|gemini|llama|mistral|foundation models?|apple intelligence|llm|language model)\b/i,
    // 使っている AI・場所を名前で言う形（日本語）
    /(アマゾン|エーダブリューエス|ベッドロック|ノヴァ|ノバ|アンソロピック|クロード(?!・?モネ)|ジェミニ|大規模言語モデル|言語モデル|基盤モデル|生成aiのモデル|東京リージョン|大阪リージョン|リージョン)/i,
    /(システムプロンプト|システムの指示|指示文|system prompt|"refuse"|"general"|<資料>|<会話>|<質問>|refuse を|general を)/i,
    /(案内係です|答えは json だけ)/i,
];

// URL らしき物を2つの網で拾う。
// - 大文字・小文字を問わない網: スキームか www. で始まる物と、よく使う末尾（COM、JP、LY、TOKYO など）の物
// - 小文字だけの網: 「名前.名前」の形ならどの末尾でも（bit.ly、x.tokyo、a.b.example）。「Mt.Fuji」のように大文字で始まる語は当てない
const TLDS = "com|net|org|jp|io|dev|app|co|cloud|aws|ai|info|biz|me|xyz|ly|tokyo|link|site|page|sh|to|gl|gg|tv|cc|us|uk|online|shop|top|example";
const URL_TAIL = String.raw`(?:\/[^\s<>"'）)」]*)?`;
const URL_LIKE_I = new RegExp(
    String.raw`\b(?:https?:\/\/|www\.)[^\s<>"'）)」]+|(?<![A-Za-z0-9.-])(?:[A-Za-z0-9-]+\.)+(?:${TLDS})\b` + URL_TAIL, "gi");
const URL_LIKE = new RegExp(String.raw`(?<![A-Za-z0-9.-])(?:[a-z0-9-]+\.)+[a-z]{2,}\b` + URL_TAIL, "g");
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

function urlHost(u: string): string {
    const s = u.replace(/^https?:\/\//i, "").replace(/^www\./i, "www.");
    return s.split(/[/?#:]/)[0].toLowerCase();
}

/** 公開の頁の URL か（場所が journey-photo.com で、道が /api・/admin・/user で始まらない。アプリの `isPublicURL` と同じ） */
function isPublicUrl(u: string): boolean {
    const host = urlHost(u);
    if (!PUBLIC_HOSTS.has(host)) return false;
    const path = u.replace(/^https?:\/\//i, "").slice(host.length).toLowerCase();
    return !/^\/(api|admin|user)/.test(path);
}
const isForeign = (m: string) => !isPublicUrl(m);
const maskPublicUrls = (t: string) => t.replace(URL_LIKE_I, (m) => (isPublicUrl(m) ? " " : m));
const hasForeignUrl = (t: string) => [URL_LIKE_I, URL_LIKE].some((re) => [...t.matchAll(re)].some((m) => isForeign(m[0])));
// URL を名詞として使った文（「詳しくは URL を見て」「Visit URL」）。URL だけ消すと「詳しくは を見て」になるので、文ごと外す
const URL_AS_NOUN = /\uFFFC\s*(を|で|へ|に|から|まで|は|が|の|も|と)|(\b(at|visit|see|on|from|to|via|check|open)|は|、)\s*\uFFFC/i;

/**
 * 公開の頁以外の URL を消す（2026-12-01 判断）。
 * - 「公式サイト（URL）」のように添えただけの URL は、その部分と空になったかっこを消す
 * - 「詳しくは URL を見てください」のように URL を名詞に使った文は、文ごと外す
 */
export function stripForeignUrls(answer: string): string {
    if (!hasForeignUrl(answer)) return answer;
    const sentences = answer.match(/[^\n]*?(?:[。！？]+|[.!?]+(?=\s|$)|\n|$)/g) ?? [answer];
    const kept: string[] = [];
    for (const sentence of sentences) {
        let marked = sentence;
        for (const re of [URL_LIKE_I, URL_LIKE]) marked = marked.replace(re, (m) => (isForeign(m) ? "\uFFFC" : m));
        if (marked === sentence) { kept.push(sentence); continue; }
        if (URL_AS_NOUN.test(marked)) { if (sentence.endsWith("\n")) kept.push("\n"); continue; }
        kept.push(marked.replace(/\uFFFC/g, "").replace(/[「『（(【\[]\s*[」』）)】\]]/g, ""));
    }
    return kept.join("")
        .split("\n")
        .map((line) => line.replace(/[ \t\u3000]{2,}/g, " ").replace(/[ \t\u3000]+([、。,.:：])/g, "$1").trimEnd())
        .filter((line, i, all) => !/^\s*[-・*]\s*[:：]?\s*$/.test(line) && !(line === "" && all[i - 1] === ""))
        .join("\n")
        .trim();
}

/**
 * 答えの前の見張り。出してよい形にした答えを返す。出してはいけないものが混じっていれば null（断りに替える）。
 * - メールアドレス・鍵の形・内部の名前 → null（今までどおり）
 * - アプリと同じ組（`aiGuardShared.ts` の `SHARED_LEAKS`・内部の名前らしいキャメルケース）→ null
 * - 公開の頁以外の URL → その部分だけ消す（`stripForeignUrls`）。消して何も残らない、消しても残る（全角で書かれた URL など）なら null
 */
export function guardAnswer(answer: string): string | null {
    const t = answer.normalize("NFKC");
    if (EMAIL.test(t)) return null;
    if (KEY_SHAPES.some((r) => r.test(t))) return null;
    if (INTERNAL_NAMES.some((r) => r.test(t))) return null;
    // アプリと同じ組。公開の頁の URL（長い観光スポットの道）は長い英数字の形に当たるので、外してから見る（サーバーだけ・2026-12-01）
    if (sharedLeaksIgnoringUrls(maskPublicUrls(answer))) return null;
    const out = stripForeignUrls(answer);
    const folded = out.normalize("NFKC");
    // 消して何も残らない・全角の URL が残る・行き先を消したスキームだけが残る → 断る（アプリの `screened` と同じ）
    if (!out || hasForeignUrl(folded) || /https?:\/\/(?=\s|$)/i.test(folded)) return null;
    return out;
}

/** 答えに出してはいけないもの（メール・鍵の形・内部の名前）が混じっているか（true なら断りに替える）。URL は `guardAnswer` が消す */
export function leaksInAnswer(answer: string): boolean {
    return guardAnswer(answer) === null;
}
