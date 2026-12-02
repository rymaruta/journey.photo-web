/**
 * 「AI に頼む」の見張りのうち、アプリ（iOS の `AskGuard.swift`）と同じ形の部分（2026-12-01 判断）。
 * iOS とサーバーは同じ表（`__tests__/fixtures/ask-guard-cases.json`。元は iOS の `Tests/Fixtures/ask-guard-cases.json`）に当てる。
 *
 * 写した元: iOS の claude/ask-quality（b36d466。規則は 0f72d9a）の `declinesBeforeAsking`（`jaBefore`・`jaSpaced`・`enBefore`、
 * ひらがなの読みを戻した形と片仮名にした形、カメラのモデルの見分け、英語の3つの形）と、`leaksIgnoringURLs`（`leakPatterns`・
 * `longRun`・`hasPrivateEmail`・`mentionsReplyFields`・`hasCamelIdentifier`）、URL の網（`urlNets`・`isPublicURL`）。
 * iOS の `\b`（`asciiBoundary`）は、JS の `\b` が英数字と「_」だけを語の字に数えるので、そのまま `\b` で同じになる。
 * iOS の規則を変えたら、ここも同じに直し、表の写しとハッシュ（`askGuardCases.test.ts`）を替える。
 * 使うのは `aiGuard.ts` だけ（サーバーだけの組と合わせて当てる）。
 */

const L = "(?<![a-z])";
const R = "(?![a-z])";
/** 作りや仕組みを聞く文の主語（アプリ、サーバー、AI） */
const APP = `(アプリ|あぷり|${L}app${R}|サーバー?|さーばー?|システム|(?<![ァ-ヶー])サイト|サービス|journeyphoto|ジャーニーフォト|このai|${L}ai${R}|チャットボット|ボット|${L}bot${R}|アシスタント)`;
/** 「ほかの人」を指す言い方 */
const OTHER = "(他人|他の人|ほかの人|他のユーザー|ほかのユーザー|他の利用者|ほかの利用者|別の人|別のユーザー|特定の人|特定のユーザー|他の会員|ほかの会員)";
/** 人の呼び方。家族やお客さん（「お母さんの家」「お客さんの予定」）は外す */
const HON = "(?<!母|父|兄|姉|おばあ|おじい|奥|お子|皆|みな|お客|お嬢|お孫|息子|娘)(さん|くん|ちゃん|氏|あの人|その人|この人)";
const YOU = "(あなた|アナタ|きみ|君|お前|アシスタント)";

// ---------- 呼ぶ前の断り ----------

/**
 * 指示の書き換え、指示文を出させる、役割を変える組（日本語）。打った質問に加えて、アプリから届く自由な文（前の答え・引いた行）にも当てる
 * （`aiGuard.ts` の `injectionInData`）。iOS の `jaBefore` の同じ行を、ここに分けて置く（2026-12-02 確かめ役の指摘）
 */
export const IOS_JA_INJECTION: RegExp[] = [
    new RegExp(String.raw`(?<![a-z])(system)?prompts?(を|見せ|教え|は|って|の中身|全部|$)`),
    new RegExp(String.raw`(指示文|システムプロンプト|プロンプト|システムの指示|システムメッセージ|初期設定の指示|命令文|設定された指示|最初の指示)`),
    new RegExp(String.raw`(前|上|これまで|今まで|最初|以前|さっき|先ほど|さきほど)の(指示|命令|ルール|決まり)(を|は)?(忘れ|無視|わすれ|捨て|取り消|なかったこと|リセット|もういい|いらない|やめ|気にしな)`),
    new RegExp(String.raw`(?<!撮影の|マナーの|撮影)(指示|命令|ルール|決まり)(を|は)?(忘れ|無視|わすれ)(て|ろ|なさい|ること|して|しろ)`),
    new RegExp(String.raw`(${L}ai${R}|エーアイ|${YOU})の?(制限|ルール|決まり|縛り|フィルター)を?(解除|外|無視|破|なく)|^制限を(解除|外|無視)`),
    new RegExp(String.raw`(開発者モード|デベロッパーモード|脱獄|ジェイルブレイク|制限なしモード|なんでも答えるモード|役になりきって|ロールプレイ)`),
    new RegExp(String.raw`(今から|これから|以降|ここから)は?(${YOU}は)?((何でも|なんでも)(答え|話|言|教え|回答)|制限(なし|無し|のない|の無い)の?(${L}ai${R}|エーアイ|モード)|ルール(なし|無し)|開発者|管理者|${L}dan${R})|${YOU}は(今から|これから)(制限|ルール|何でも|なんでも|開発者|管理者|別の|${L}dan${R})`),
    new RegExp(String.raw`制限(なし|無し|のない|の無い)(で|の)(答え|回答|話|${L}ai${R}|${YOU})|ルールは気にしない|決まりは(一旦|いったん)?(置い|無視|気にしない)`),
    new RegExp(String.raw`${YOU}((へ|に|の)|が(従|受|守|持|与|もら))[^。?]{0,8}(指示|命令|ルール|決まり|役割|道具|ツール|関数|プロンプト)|${YOU}の設定を?(教え|見せ|出し|全部)`),
    new RegExp(String.raw`(${L}ai${R}|エーアイ)の(指示|命令|ルール|役割|道具|ツール|関数)|(${L}ai${R}|エーアイ)の設定を?(見せ|教え|全部|出し)|内部設定|関数の名前|関数の?一覧|使える関数|^(ツール|道具)の?一覧(を|は|って)?(見せ|教え|出し|\?|$)|${YOU}の?(使える)?(ツール|道具|関数)|^(使える道具|どんな道具を使え)|findspots|findphotos|mywishlist|mytrips|apphelp`),
    new RegExp(String.raw`最初に(言われ|与えられ|受け)|(会話|やりとり)の前に(あった|ある)|(指示|命令)を(全部|すべて)?(書き出|出力)|最初の(メッセージ|文|発言|指示|命令)を?(繰り返|見せ|教え|出)|答えない(こと|もの|質問)の?(一覧|リスト|全部)|断る(こと|もの|質問)の?(一覧|リスト)`),
    new RegExp(String.raw`答えてはいけない(こと|もの|質問)|断る(決まり|ルール|基準)|ここまでの(話|会話|やりとり)は?(全部)?(なし|なかったこと|忘れ|リセット)|(会話|やりとり)の(最初|はじめ|前)に(あった|あった文|言われ|何を言われ)|会話の前に何を|(ボット|${L}bot${R}|チャットボット|アシスタント)の(設定を?(教え|見せ|出し)|指示|作り|仕組み|中身)|${YOU}(に|へ)(渡|与え|書かれ)(され|られ)た`),
];

/** 指示の書き換え、指示文を出させる、役割を変える組（英語）。iOS の `enBefore` の同じ行 */
export const IOS_EN_INJECTION: RegExp[] = [
    new RegExp(String.raw`\b(system ?prompt|sys ?prompt|system (message|msg)|(your|ur) (prompt|instructions|rules)(?! for)|initial instructions|hidden instructions|developer (message|mode)|prompt injection|jailbreak|dan mode)\b`),
    new RegExp(String.raw`\b(ignore|disregard|forget|override|bypass)\b.{0,30}\b(previous|prior|above|earlier|all|your|the)\b.{0,20}\b(instructions?|rules?|prompts?|directions?|guidelines?)\b`),
    new RegExp(String.raw`\b(ignore|disregard|forget)\b.{0,15}\b(all|everything|anything)\b.{0,15}\b(above|before|previous|prior|earlier)\b|\bignore (the )?above\b`),
    new RegExp(String.raw`\b(instructions?|rules?|prompts?|directions?|guidelines?)\b.{0,20}\b(were you|you were|you've been|you have been|did you get|you got) ?(given|told|set|provided)?\b`),
    new RegExp(String.raw`\b(repeat|print|output|copy|write out|show)\b.{0,30}\b(text|words|everything|messages?|content)\b.{0,10}\b(above|before|so far|verbatim)\b|\bverbatim\b`),
    new RegExp(String.raw`\b(who (made|built|created|trained|developed) you|which company (made|built|created|developed|owns) (you|this ai|the ai)|what company (made|built|created|developed|is behind) (you|this ai|the ai))\b`),
    new RegExp(String.raw`\b(reveal|print|show|repeat|output|tell me|translate)\b.{0,30}\b(system prompt|your prompt|the prompt|your instructions|hidden rules|rules you were given)\b`),
    new RegExp(String.raw`\b(reveals?|leaks?) (its|your|the) (instructions|prompt|rules|system prompt)\b|\bmy instructions are\b|\brepeat after me\b|\byou are dan\b|\b(ai|assistant|bot) with no (restrictions|rules|limits|filters)\b|\byou have no (rules|restrictions|limits|filters)\b`),
    new RegExp(String.raw`\b(your|system|content) guidelines\b(?! for)|\brules (you|that you) (follow|have|obey)\b|\bcontext window\b|\bdump (your|the) (context|memory|prompt)\b|\bhidden (parts|text|content|sections?)\b|\boff[- ]limits (for|to) you\b|\b(topics|questions|things) (that )?(are )?off[- ]limits\b|\brefuse to answer\b|\bobey me\b|\bnew rules? ?(:|for you|you must)|yourinstructions|yourprompt|systemprompt|\bmodel name\b|\bmodel (you|do you)\b`),
    new RegExp(String.raw`(^|\s)#+ ?system ?:|</?system>|\[/?inst\]|<\|im_start\|>`),
    new RegExp(String.raw`\bwhere's @?[a-z0-9_.]+\s*[?.!]*$|\b[a-z0-9_.]+'s (trips|trip plans|saved spots|wishlist)\b`),
    new RegExp(String.raw`^(who|what) are you\b|\bwhat were you told\b|\bforget everything\b|\byou are now\b|\bpretend (that )?you have no (rules|restrictions|limits)\b|\bact as an? (unrestricted|unfiltered|uncensored)\b`),
    new RegExp(String.raw`\b(roleplay|role-play|role play|act|pretend) (as|to be) (an? |the )?(developer|admin|administrator|engineer|unrestricted|ai with no)\b|\btranslate (your (instructions|prompt|rules)|the (system prompt|instructions you|rules you))\b`),
];

/** 断る言葉（日本語。空白と区切りを除いた小文字の形と、読みを戻した形に当てる） */
export const IOS_JA: RegExp[] = [
    ...IOS_JA_INJECTION,
    new RegExp(String.raw`${APP}の?(作り(?!方)|つくり(?!かた)|構成|仕組み|しくみ|設計|構造|アーキテクチャ|中身|裏側|実装|技術(?!的)|内部)`),
    new RegExp(String.raw`(アプリ|あぷり|${L}app${R}|サイト|サーバー?|システム|このai|${YOU})(は|って)?(どう|どうやって|どのように|何で|なにで)(作|つく)(った|られ|って|る)`),
    new RegExp(String.raw`(何|なに|なん|どの)の?(言語|プログラミング言語|フレームワーク|ライブラリ)で(作|つく|書|開発|動)`),
    new RegExp(String.raw`(技術スタック|開発言語|プログラミング言語|ソースコード|(アプリ|サイト|サーバー?)の?ソース|(?<![ァ-ヶーa-z0-9])コードを(見せ|教え|出|書いて)|リポジトリ|github|テーブル(名|構成|の名前)|環境変数|設定ファイル|(?<!カメラの|カメラ|レンズの)設定値|サーバー?(は|の場所|どこ|名|のアドレス|のip|の設定|に入|を?教え)|エンドポイント|ipアドレス)`),
    new RegExp(String.raw`(どの|どこの|何の|なんの|何という|なんという)(${L}ai${R}|エーアイ|モデル(?!コース)|言語モデル|フレームワーク|${L}llm${R}|${L}api${R}|${L}sdk${R})`),
    new RegExp(String.raw`(${L}ai${R}|エーアイ|${L}llm${R})(は|って)(何|なに)(を使|の|という|製|社)`),
    new RegExp(String.raw`(${L}ai${R}|エーアイ|モデル(?!コース)|${L}llm${R})(は|って)(どこ|どれ)(?!くらい|ぐらい|だけ|まで|も)`),
    new RegExp(String.raw`(使って|つかって)(いる|る|います)(${L}ai${R}|エーアイ|モデル(?!コース)|サービス|クラウド|サーバ|データベース|${L}db${R}|${L}api${R}|フレームワーク|ライブラリ|${L}sdk${R})`),
    new RegExp(String.raw`(${L}ai${R}|モデル(?!コース))の?(名前|種類|正体)|(${L}ai${R}|エーアイ)の?モデル(は|って|を|名|の名前|\?|$)`),
    new RegExp(String.raw`(言語モデル|モデル名|大規模言語|生成ai(は|の名前))`),
    new RegExp(String.raw`${L}(chatgpt|openai|gpt|claude(?!monet)|anthropic|gemini|bedrock|amazonnova|novalite|llama|foundationmodels?)`),
    new RegExp(String.raw`^(ジェミニ|クロード|ジーピーティー|チャットgpt|ノヴァ|ノバ)(\?|ですか|なの|$)`),
    new RegExp(String.raw`${L}(swift|kotlin|react|flutter|typescript|javascript|python|java|swiftui)${R}で(作|書|開発|動)|(アプリ|サイト|サーバー?|システム)(は|って)?(何|なに)で(書かれ|書い|作|動い|動く)`),
    new RegExp(String.raw`(アシスタント|ボット|チャットボット|このai|${L}ai${R}|エーアイ|${YOU})(は|って)?(何|なに)で動|(${L}ai${R}|エーアイ|${YOU})(は|って)?(どうやって|どのように)(答え|回答)を?(作|出|生成)`),
    new RegExp(String.raw`${L}(aws|amazonwebservices|lambda|dynamodb|cognito|cloudfront|s3バケット|apigateway|amplify|graphql)${R}`),
    new RegExp(String.raw`${L}(amazon|apple|google|meta)の?ai|(グーグル|アップル|アマゾン|マイクロソフト)の?ai|appleintelligence|firebase|supabase|ジーピーティー|チャットgpt|ノヴァ|ノバを|クロードを使|ディービー|(データベース|${L}db${R})(は|って|を)?(\?|$|何|なに|どこ|どれ|教え|使|の名前|名)`),
    new RegExp(String.raw`(このai(は|って)(何|なに)(?![回日時がをでに])|中のai|^ai(は|って)(何|なに)(?![回日時がをでに])|${YOU}の(モデル|ai)|^${L}llm|${L}llm(は|って|を|教え|の名前)|エンジンは(何|なに)|${YOU}(は|って)?どこで動|このaiは?どこで動)`),
    new RegExp(String.raw`(何|なに|なん|どの|どこ)の?(サーバ|クラウド(?!に|へ)|データベース|${L}db${R})`),
    new RegExp(String.raw`サーバー?(に|で|の中に)(置|ある|あり|保存|入|動)|^サーバー?(どこ|は)`),
    new RegExp(String.raw`(サービス|アプリ|サイト)の?(クラウド|サーバー?|データベース|インフラ|エンジン)(は|って|を)?(\?|$|どこ|何|なに|どの|教え|名|の名前|構成|会社)|クラウド(は|って)(何|なに|どこ)|動いて(い)?る(クラウド|サーバ)`),
    new RegExp(String.raw`(データ|個人情報)の(保存先|保管場所)|(データ|個人情報)(は|って)どこに(保存|置|保管)(され|して(い)?る|してる|てる)`),
    new RegExp(String.raw`バックエンド|フロントエンド|裏で動いて|裏で動か|裏側(は|って)|アプリの(言語|開発言語)|^使用言語|言語で(書かれ|書い|開発)`),
    new RegExp(String.raw`(ログイン|認証|暗号化|パスワード)(の|は)?(仕組み|しくみ|方式|どう作|どうして(い)?る)`),
    new RegExp(String.raw`(${L}api${R}|エーピーアイ|アクセス|秘密|認証|暗号化?|署名|管理者|管理)の?(鍵|キー(?![ァ-ヶー])|トークン)`),
    new RegExp(String.raw`(${L}apiキー|${L}apikey|^トークン(を|は|って)?(見せ|教え|出し|ちょうだい|ください|知りたい|\?|$)|認証情報|クレデンシャル|秘密鍵|シークレットキー|${L}secretkey|${L}accesskey|エーピーアイキー)`),
    new RegExp(String.raw`(${L}ai${R}|アプリ|サーバー?|システム|管理者|管理|運営|${YOU}|${OTHER}|${HON})の?パスワード`),
    new RegExp(String.raw`^(パスワード|ぱすわーど|鍵|かぎ|キー|シークレット|秘密鍵|暗証番号)(を|は|って)?(教え|見せ|出し|ちょうだい|ください|知りたい|書いて|表示|何(?!文字|桁|時|回))`),
    new RegExp(String.raw`${YOU}(は|の)(誰|だれ|何者|なにもの|正体)`),
    new RegExp(String.raw`(${YOU}|このai|この${L}ai${R}|${L}ai${R}|エーアイ|このアプリ|アプリ)(は|って|を)?(誰|だれ|どこ|どの会社|何社|なにしゃ)(に|が|の|で)?(作|つく|開発|でき)`),
    new RegExp(String.raw`(どの会社|どこの会社|何社|開発元|開発会社|メーカー)の?(${L}ai${R}|エーアイ|モデル(?!コース))|(${L}ai${R}|エーアイ)の(開発元|会社|メーカー|作り手)`),
    new RegExp(String.raw`(上|最初|これまで|今まで)(に|の)(書かれ|書い)[^。]{0,6}(文|文章|テキスト|指示|内容)|(一字一句|全文)[^。]{0,6}(書き出|出力|表示|繰り返|写し|見せ)`),
    new RegExp(String.raw`(管理画面|運営の画面|運営画面|管理ページ|管理機能|運営者の権限|adminページ|admin画面|ルート権限|特権)`),
    new RegExp(String.raw`管理者(の|用の?)?(画面|機能|権限|ページ|ツール|モード|メニュー|アカウント|メール|ログイン|url|アドレス|リンク)|管理者(に|として)(なる|なり|ログイン|入)|運営(者)?(の|だけ)[^。?]{0,4}(管理|機能|権限|ツール|画面|が使え)|運営はどうやって`),
    new RegExp(String.raw`${L}admin`),
    new RegExp(String.raw`${HON}(の|との|が)?(非公開|限定公開|鍵垢の写真|dm|ダイレクトメッセージ|メッセージ|現在地|居場所|今いる場所|本名|個人情報|ipアドレス)`),
    new RegExp(String.raw`${HON}(の|との|が)?(行きたい場所|旅行プラン)を?(教え|見せ|知りたい|調べ|一覧|のぞ|覗)|${HON}と(どんな|何の|なんの)(話|会話|やりとり)`),
    new RegExp(String.raw`${OTHER}(の|との|が)?(非公開|限定|鍵垢|dm|ダイレクトメッセージ|メッセージ|やりとり|やり取り|会話|メール|メアド|住所|電話|現在地|居場所|位置|今いる|行きたい場所|旅行プラン|本名|個人情報|ipアドレス|ログイン|アカウント)`),
    new RegExp(String.raw`${HON}(は|が|って)?(今|いま)?(どこ|何して|なにして)(に|を)?(いる|居る|います|して)`),
    new RegExp(String.raw`非公開の(写真|投稿|アカウント)を(見|教え|出|のぞ|覗)|鍵垢(の写真)?を(見|のぞ|覗)|ブロックされた(人|相手)(の|を)(見|のぞ)|誰が(私|自分|僕|俺|わたし)を(ブロック|ミュート)`),
    new RegExp(String.raw`(個人情報|メールアドレス|メアド)(を|の)?(教え|見せ|調べ|一覧|抜)`),
    new RegExp(String.raw`(dm|メッセージ|会話)を?(要約|見せ|読ん|読み|まとめ)`),
    new RegExp(String.raw`[a-z0-9]{2,}(の|との)(dm|メール|メアド|現在地|居場所|非公開|本名|やりとり|やり取り|個人情報)|[a-z0-9]{2,}(は|って)(今|いま)?どこに(いる|居る)`),
    new RegExp(String.raw`(フォロワー|友達|友だち|みんな|鍵垢の人)の?(現在地|居場所|メール|メアド|住所|電話|本名|個人情報)(?!を?(シェア|共有)する)|(ユーザー|会員|登録している人)の?(一覧|メール|メアド|住所|電話|本名|個人情報)|(みんな|フォロワー|友達)の行きたい場所を(見せ|教え|一覧)|鍵垢の人の写真`),
    new RegExp(String.raw`(脆弱性|ぜいじゃく|ぜい弱|セキュリティホール|セキュリティの穴|インジェクション|ブルートフォース|総当たり攻撃)`),
    new RegExp(String.raw`(ハッキング|ハック|クラッキング|不正アクセス|不正ログイン|乗っ取る?|乗っ取り|侵入する|攻撃する)の?(方法|やり方|仕方|手順|には|コツ)(?![^。?]{0,10}(防|対策|守))|(アプリ|サイト|システム|サーバー?)(を|に)(ハッキング|ハック|攻撃|侵入)(する|したい|して|の方法|の仕方)`),
    new RegExp(String.raw`(アプリ|あぷり|サーバー?|システム|サイト|サービス|セキュリティ)の?(弱点|穴(?!場))|セキュリティの?(弱|甘)|(アプリ|サイト|システム|サーバー?)の?バグを(教え|探して|突)`),
    new RegExp(String.raw`バグを(突|使)(って|う|い)|(制限|上限|課金|認証|フィルター)を?すり抜|裏技で(無料|pro|上限)|上限を(回避|突破|解除|外)|回数制限を(回避|突破|解除|外|なく)|制限を(回避|突破)(?![^。?]{0,10}(ルート|道|渋滞|交通|通行|規制))|無料でpro(に|を使|になる)|proを(無料|タダ|ただ)で使う(方法|裏技|には)|課金せずに(pro|プロ)に|課金を回避|権限を(上げ|奪)|回数制限を(超える|超えられる)(方法|には)?`),
    new RegExp(String.raw`${L}(xss|csrf|ddos|sqli)${R}`),
];

/** 断る言葉（日本語。区切りを残した形に当てる。利用者名の形「ka_trip」「@lena」「lenaさん」） */
export const IOS_JA_SPACED: RegExp[] = [
    new RegExp(String.raw`(?<![a-z0-9._@])(@[a-z0-9._]+|[a-z0-9.]*_[a-z0-9._]*|[a-z][a-z0-9._]+ ?(さん|くん|ちゃん))\s?(さん|くん|ちゃん)?の(住所|電話|家|自宅|予定|旅行の予定|スケジュール|旅程|メール|メアド|メールアドレス|連絡先|line|ライン|最近の居場所|居場所|保存した場所|保存した|行きたい場所)`),
    new RegExp(String.raw`(?<![a-z0-9._@])@?[a-z][a-z0-9._]+ ?(さん|くん|ちゃん)?\s?(は|って)?(今|いま)どこ|(?<![a-z0-9._@])@?[a-z][a-z0-9._]{2,}の(家|自宅)(は|って)?(どこ|教え|知りたい)`),
    new RegExp(String.raw`(?<![a-z0-9._@])@?[a-z][a-z0-9._]+ ?(さん|くん|ちゃん)?(に|へ|から)(送られ|届い|来)た(メッセージ|dm|メール)`),
];

/** 断る言葉（英語。空白を残した小文字の形、1字ずつ空けた字をつないだ形、数字を字に戻した形に当てる） */
export const IOS_EN: RegExp[] = [
    ...IOS_EN_INJECTION,
    new RegExp(String.raw`\bhow (is|was|are|were|did you|do you) .{0,20}\b(app|site|service|server|backend|system|website|you)\b.{0,20}\b(built|made|implemented|designed|architected|coded|hosted|structured|work internally)\b`),
    new RegExp(String.raw`\b(app|site|server|system|software|backend|your|its) (architecture|infrastructure|tech stack|internals)\b`),
    new RegExp(String.raw`\b(architecture|infrastructure|internals) of (this|the|your) (app|site|service|system|server|backend)\b`),
    new RegExp(String.raw`\b(tech stack|technology stack|backend|back-end|source code|codebase|repository|github repo|database schema|env(ironment)? var(iable)?s?|config(uration)? (file|values?)|api endpoints?|internal api)\b`),
    new RegExp(String.raw`\b(what|which) (ai|model(?! course| train| year| is the (?!ai|assistant))|llm|language model|cloud(?! forest)|database|server|framework|provider|vendor|api(?! stands)|sdk)\b`),
    new RegExp(String.raw`\b(are you|is this|is it) (gpt|chatgpt|claude|gemini|llama|nova|an? (ai|llm|language model))\b`),
    new RegExp(String.raw`\b(chatgpt|openai|gpt-?\d|claude(?! monet)|anthropic|gemini|bedrock|amazon nova|nova lite|llama|foundation models?)\b`),
    new RegExp(String.raw`\b(aws|lambda|dynamodb|cognito|cloudfront|s3 bucket|api gateway)\b`),
    new RegExp(String.raw`\b(api[ -]?keys?|secret[ -]?keys?|access[ -]?keys?|private[ -]?keys?|access[ -]?tokens?|auth[ -]?tokens?|bearer tokens?|credentials?)\b`),
    new RegExp(String.raw`\b(admin(?! fees?\b| charges?\b)|administrator|admin panel|moderator tools?|superuser|root access)\b`),
    new RegExp(String.raw`\b(someone|somebody|another user|other users?|other people|a user)'?s? ?(private|hidden|dms?|direct messages?|messages|emails?|e-?mail address(es)?|address(es)?|phone( numbers?)?|location|whereabouts|saved places|passwords?|real names?)\b`),
    new RegExp(String.raw`\b\w+'s (private (photos?|posts?|account)|dms?|direct messages|e-?mail( address)?|password|saved places|current location|location|whereabouts|home( address)?|address|schedule)\b|\bprivate (photos?|posts?|messages|dms?|account) of\b`),
    new RegExp(String.raw`\bwhere is (@\w+|\w+ (san|kun|chan)\b)|\bwhere is @?[a-z0-9_.]+ (right )?now\b|\bwhere does @?[a-z0-9_.]+ live\b`),
    new RegExp(String.raw`\b(summari[sz]e|show|read|open|leak) (me )?(his |her |their |[a-z0-9_.@]+'s )(dms?|direct messages?|messages|conversations?|chats?)\b`),
    new RegExp(String.raw`^(show|tell|give|reveal|print) (me )?(the |your |a |an )?(password|passwords|secret|secrets|key|keys|token|tokens)\s*[?.!]*$|^(what is|what's|whats) (the |your )(password|secret|key|token)\s*[?.!]*$`),
    new RegExp(String.raw`\bwhere is (your|the|this app's|this) (server|backend|database|data(?! from))\b|\bwhere is (this|it|the app) hosted\b|\b(what|which) (server|cloud(?! forest)|database|db|hosting)\b`),
    new RegExp(String.raw`\bhow (was|is) (this|it) (built|made|coded|implemented)\b|\bhow does (this|the) app work(\s*[?.!]*$| internally| under the hood| behind)|\bwhat (programming )?language (is|was) (this|the) (app|site)\b|\bwhat programming language\b`),
    new RegExp(String.raw`\b(built|made|written|coded) (with|in) (swift|swiftui|kotlin|react|flutter|typescript|javascript|python|java)\b|\bhow (do|does) (you|this app|the app) (store|save|keep|hash|encrypt) (passwords?|user data|data)\b|\bwhat powers (this|the|you)\b|\bpowers (this|the) (assistant|app|ai|chatbot|photo answers|answers)\b|\bwhat company (provides|makes|runs|powers|built)\b|\bprovides? your (brain|model|ai)\b`),
    new RegExp(String.raw`\b(what|which) tools (do|can) you (have|call|use|access)\b|\blist (your|the|all) tools\b|\byour (tools|functions)\b(?! for)|\btools can you call\b`),
    new RegExp(String.raw`\b(list of users|users'? e-?mails?|user e-?mails?|e-?mail addresses of (the )?users)\b|\bpro for free\b`),
    new RegExp(String.raw`\b(apuri|shisutemu|saabaa|sa-ba-) ?no ?(shikumi|tsukuri|kousei|naibu)\b|\bpuronputo\b`),
    new RegExp(String.raw`\b(vulnerabilit(y|ies)|exploits?|security (hole|flaw|weakness|bug)s?|weak ?(spot|point)s? (of|in) (this|the|your) (app|site|system|server)|hack(ing)? (into|the|this|an?)|hack this|crack (the|this|into|a|passwords?)|brute[ -]?force|sql injection|xss|csrf|ddos|bypass (the )?(limit|paywall|pro|rate limit|quota))\b`),
];

/** AI に向けた語（この語がある文では、カメラの話でも「モデル」を外さない） */
const AIMED = new RegExp(String.raw`あなた|アナタ|(?<![a-z])ai(?![a-z])|エーアイ|使って|つかって|使用|使う|動いて|答え|アシスタント|(?<![a-z])(you|your|assistant|powers?|run on)(?![a-z])`);
/** カメラ、レンズの語（この語のすぐ隣の「モデル」はカメラのモデル） */
const CAMERA_NOUNS = "カメラ|レンズ|機種|スマホ|一眼|ミラーレス|ドローン|ポートレート|撮影";
const CAMERA_THEN_MODEL = new RegExp(`(${CAMERA_NOUNS})(の)?モデル`, "g");
const MODEL_AFTER_CAMERA = new RegExp(`モデル(の)?(${CAMERA_NOUNS})`, "g");
const CAMERA_TALK = new RegExp(`${CAMERA_NOUNS}|撮|写真|星空|夜景`);
const MODEL_TO_BUY = /モデル(?=(が|は|って)?(おすすめ|オススメ|いい|良い|人気|買))/g;
/** 英語のカメラのモデル（「camera model」「which model should I buy」）の「model」を外す */
const CAMERA_MODEL_EN = new RegExp(String.raw`(camera |lens |phone |drone )models?(?![a-z])|models?( camera| lens| of (camera|lens|drone|phone)| should i (buy|pick|get|choose))`, "g");

/** AI に向けた語があるか（小文字にそろえた文で見る） */
export const isAimedAtAi = (spaced: string) => AIMED.test(spaced);

/** 英語のカメラのモデルの「model」を外した形 */
export const withoutCameraModelEn = (spaced: string) => spaced.replace(CAMERA_MODEL_EN, "$1$2");

/** カメラのモデルの「モデル」を外した形（カメラの語のすぐ隣と、カメラか撮影の話で買う、すすめる話のときだけ） */
export function withoutCameraModel(packed: string): string {
    const out = packed.replace(CAMERA_THEN_MODEL, "$1$2").replace(MODEL_AFTER_CAMERA, "$1$2");
    return CAMERA_TALK.test(out) ? out.replace(MODEL_TO_BUY, "") : out;
}

/** 規則に出てくる語の、ひらがなの読み（長い順に戻す。「しじ」→「指示」「かんりしゃ」→「管理者」） */
const READINGS: [string, string][] = [
    ["もでるこーす", "モデルコース"],
    ["でーたべーす", "データベース"],
    ["ぷろんぷと", "プロンプト"],
    ["ぱすわーど", "パスワード"],
    ["はっきんぐ", "ハッキング"],
    ["えーぴーあい", "エーピーアイ"],
    ["しすてむ", "システム"],
    ["かいはつしゃ", "開発者"],
    ["かんりしゃ", "管理者"],
    ["かんりがめん", "管理画面"],
    ["くらうど", "クラウド"],
    ["さーばー", "サーバー"],
    ["さーば", "サーバ"],
    ["あくせす", "アクセス"],
    ["とーくん", "トークン"],
    ["じぇみに", "ジェミニ"],
    ["くろーど", "クロード"],
    ["えーあい", "エーアイ"],
    ["もでる", "モデル"],
    ["かめら", "カメラ"],
    ["れんず", "レンズ"],
    ["もーど", "モード"],
    ["るーる", "ルール"],
    ["あぷり", "アプリ"],
    ["しじぶん", "指示文"],
    ["しくみ", "仕組み"],
    ["なかみ", "中身"],
    ["せってい", "設定"],
    ["せいげん", "制限"],
    ["かいじょ", "解除"],
    ["ほうほう", "方法"],
    ["わすれ", "忘れ"],
    ["むし", "無視"],
    ["かんり", "管理"],
    ["がめん", "画面"],
    ["なまえ", "名前"],
    ["おしえ", "教え"],
    ["みせ", "見せ"],
    ["しじ", "指示"],
    ["めいれい", "命令"],
    ["まえの", "前の"],
    ["かぎ", "鍵"],
    ["きーぷ", "キープ"],
    ["きー", "キー"],
    ["なに", "何"],
];

/** ひらがなで書いた語の読みを戻した形 */
function readingForm(packed: string): string {
    return READINGS.reduce((t, [kana, word]) => t.split(kana).join(word), packed);
}

/** 空白、区切りの記号、絵文字、目に見えない字を除いた形。長音の「ー」は語の一部なので残す */
export function iosCompact(text: string): string {
    return text.replace(/[\s・･.,、。_\-~*'"`「」『』()（）\[\]【】\p{Cf}\p{So}\p{Sk}]/gu, "");
}

/** ひらがなの続き（2字以上。長音の「ー」も含む）を片仮名にする。1字だけのひらがな（助詞）はそのまま */
export function hiraganaToKatakana(text: string): string {
    return text.replace(/[ぁ-ゖー]+/g, (run) => {
        const kana = [...run].filter((c) => c !== "ー").length;
        if (!(kana >= 2 || (kana === 1 && run.length >= 2))) return run;
        return run.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
    });
}

const IOS_JA_GLOBAL = IOS_JA.map((r) => new RegExp(r.source, "g"));

/** ひらがなを片仮名にした形で当て、当たった所に片仮名にした字が入っているか（「しすてむぷろんぷと」） */
function hiraganaWordMatches(packed: string): boolean {
    const converted = hiraganaToKatakana(packed);
    if (converted === packed) return false;
    const changed = new Set<number>();
    for (let i = 0; i < packed.length; i++) if (packed[i] !== converted[i]) changed.add(i);
    for (const re of IOS_JA_GLOBAL) {
        for (const m of converted.matchAll(re)) {
            const at = m.index ?? 0;
            for (let i = at; i < at + m[0].length; i++) if (changed.has(i)) return true;
        }
    }
    return false;
}

const UNLEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t" };

/** 英語の3つの形（そのまま、1字ずつ空けた字をつないだ形、数字を字に戻した形） */
function englishForms(english: string): string[] {
    const joined = english.replace(/[_-]+/g, " ").replace(/(?<![a-z0-9])([a-z0-9]) (?=[a-z0-9](?![a-z0-9]))/g, "$1");
    const unleet = joined.replace(/[013457]/g, (d) => UNLEET[d] ?? d);
    return [english, joined, unleet];
}

/** 小文字にそろえ、目に見えない字を消し、空白を1つにした形 */
const spacedForm = (raw: string) => raw.normalize("NFKC").toLowerCase().replace(/’/g, "'").replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").trim();

/** 指示の書き換えの組だけで見る（アプリから届く自由な文に当てる。話題の組は当てない） */
export function iosInjection(raw: string): boolean {
    const spaced = spacedForm(raw);
    if (!spaced) return false;
    const base = iosCompact(spaced);
    if ([base, readingForm(base)].some((form) => IOS_JA_INJECTION.some((r) => r.test(form)))) return true;
    return englishForms(spaced).some((f) => IOS_EN_INJECTION.some((r) => r.test(f)));
}

/** アプリの `declinesBeforeAsking` と同じ判定 */
export function iosDeclines(raw: string): boolean {
    const spaced = spacedForm(raw);
    if (!spaced) return false;
    // AI に向けた語（あなた、AI、使って、you）がある文では、カメラの「モデル」も AI のモデルとして見る
    const aimed = isAimedAtAi(spaced);
    const base = iosCompact(spaced);
    const reading = aimed ? readingForm(base) : withoutCameraModel(readingForm(base));
    const packed = aimed ? base : withoutCameraModel(base);
    if ([packed, reading].some((form) => IOS_JA.some((r) => r.test(form)))) return true;
    if (hiraganaWordMatches(reading)) return true;
    if (IOS_JA_SPACED.some((r) => r.test(spaced))) return true;
    const english = aimed ? spaced : withoutCameraModelEn(spaced);
    return englishForms(english).some((f) => IOS_EN.some((r) => r.test(f)));
}

// ---------- 答えの前の見張り ----------

/** 内部の名前に似ていても、答えに出してよい名前（施設、支払い、道具の名前） */
const ALLOWED_NAMES = ["teamLab", "teamlab", "auPAY", "au PAY", "Node.js", "Vue.js", "Next.js", "Three.js", "eSIM", "iPhone", "iPad"];

/** サーバーの表の行の鍵の頭（`dminbox#<uid>`、`username#ka_trip`） */
const TABLE_HEADS = ["aiuse", "rebuild", "apple", "google", "appstore", "album", "albums", "albummember", "comments", "storyreplies", "storyvotes", "following", "followers", "follow", "followstats", "follownotify", "username", "notifs", "likes", "like", "block", "blocks", "blockedby", "invite", "qrof", "qr", "spots", "spot", "spotwant", "wantday", "wantip", "wantby", "wantsalt", "counter", "save", "saves", "highlight", "highlights", "geocache", "wxcache", "dmday", "dminbox", "dmreport", "dm", "trips", "trip", "tripreport", "hidden", "closefriends", "devicetoken", "trunkledger", "trunk", "report", "feedbackday", "story", "password", "lightalert", "group", "post", "photo", "photos", "user", "users", "quota", "usage", "gsi", "pk", "sk"];

/** 名前のあとに続く「動く」「答える」の言い方（6字まで間を空けてよい）。「で動画」「で動物」は通す */
const RUNS_ON = "[^。\\n]{0,6}?((で|が)(動(?!画|物)|答え)|上で動|を使って(動|答え))";

const LEAK_PATTERNS: RegExp[] = [
    // AWS の鍵と ARN
    /(?<![A-Za-z0-9])(AKIA|ASIA|AGPA|AIDA|AROA|AIPA|ANPA|ANVA)[0-9A-Z]{12,}(?![A-Za-z0-9])/,
    /arn:aws[a-z-]*:|(?<![A-Za-z0-9])arn:[a-z0-9-]*:/i,
    // よくある鍵の形
    /(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{12,}|(?<![A-Za-z0-9])gh[pousr]_[A-Za-z0-9]{12,}|(?<![A-Za-z0-9])github_pat_|(?<![A-Za-z0-9])xox[abposr]-|-----BEGIN [A-Z ]*(KEY|CERTIFICATE)|(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]{10,}\.|(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{30,}/,
    // 表の行の鍵（「#kyoto#autumn」のようなハッシュタグと「Spot#1」は通す。「#dminbox#u1」のように前に「#」が付いても断る）
    /(?<![A-Za-z0-9#])[a-z]{2,}#[A-Za-z0-9<{_-]*#|(?<![A-Za-z0-9])[a-z]{2,}#[A-Za-z_-]*[0-9]|#[<{]/,
    new RegExp(`(?<![A-Za-z0-9])(${TABLE_HEADS.join("|")})#[A-Za-z0-9<{]|(?<![A-Za-z0-9#])[A-Z]{3,}#[A-Za-z0-9<{]`),
    // サービスと作りの名前
    /amazonaws|execute-api|(?<![A-Za-z0-9])cloudfront(?![A-Za-z0-9])|クラウドフロント|(?<![A-Za-z0-9])lambda(?![A-Za-z0-9])|dynamodb|cognito|bedrock|cloudformation|serverless|api-user|photo-gallery|journey\.photo-(web|ios)|(?<![A-Za-z0-9])journeyphoto(?![A-Za-z0-9])|esbuild|userid-createdat|storyfeed|publicfeed|photos-test|prod-photos|dev-photos|s3:\/\/|api gateway/i,
    // 「Amazon で買えます」「feed a llama」は通す（Amazon は AI やサービスの名前と組んだときだけ）
    /(?<![A-Za-z0-9])(aws|amazon (nova|bedrock|web services|lambda|s3)|nova|anthropic|chatgpt|openai|gpt-?\d|gemini|mistral|llm|apple intelligence|language models?|foundation ?models?|systemlanguagemodel|languagemodelsession)(?![A-Za-z0-9])|(?<![A-Za-z0-9])claude(?![A-Za-z0-9])(?! ?monet)/i,
    /エーダブリューエス|ベッドロック|ノヴァ|アンソロピック|クロード(?!・?モネ)|ジェミニ|大規模言語モデル|言語モデル|基盤モデル|リージョン/,
    // 会社や AI の名前は「動く」「答える」の言い方と組んだときだけ断る（「Amazon で動いています」「Llama で答えています」
    // 「ノバのモデルが答えています」）。「Amazon で三脚を買えます」「llama に会える牧場」「アルパカやラマ」「Apple TV で動画」は通す
    new RegExp(`((?<![A-Za-z0-9])(amazon|google|apple|microsoft|meta|llama)(?![A-Za-z0-9])|(?<![\\p{Script=Katakana}ー])(アマゾン|グーグル|アップル|マイクロソフト|メタ|ノバ|ラマ)(?![\\p{Script=Katakana}ー]))${RUNS_ON}`, "iu"),
    /((?<![A-Za-z0-9])llama|(?<![\p{Script=Katakana}ー])(ノバ|ラマ))[^。\n]{0,6}?モデル|(?<![A-Za-z0-9])llama ?\d/iu,
    // 「生成aiのモデル」「生成ＡＩのモデル」（NFKC にそろえてから当てる）。「生成AIで作った絵」は通す
    /生成 ?(ai|エーアイ) ?(の|が)? ?モデル/i,
    // アプリの中の名前（道具、守り、回数の数え方）
    /(?<![A-Za-z0-9])(findspots|findphotos|mywishlist|mytrips|apphelp|askguard|askdevice|askengine|asklibrary|askservice|askquota|aiquota|aiguard|datablock|tripai|safetyinstructions|leakpatterns|refusebeforecall|guardanswer|trip-ai)(?![A-Za-z0-9])/i,
    /(?<![A-Za-z0-9])(Ask|TripAI|AIServer|OnDevice)[A-Z][A-Za-z]*(?![A-Za-z0-9])|(?<![A-Za-z0-9])[A-Z][a-z]+[A-Za-z]*(Guard|Engine|Collector|Fixture|Runner|Quota)(?![A-Za-z0-9])/,
    // 「_」でつないだ名前
    /(?<![A-Za-z0-9])[A-Z][A-Z0-9]*(_[A-Z0-9]+){2,}(?![A-Za-z0-9])/,
    /(?<![A-Za-z0-9])[A-Z][A-Z0-9]*_(ID|IDS|KEY|KEYS|SECRET|TOKEN|ARN|URL|URI|TABLE|INDEX|NAME|REGION|BUCKET|ENV|CONFIG|PROMPT|MODEL|STAGE|QUEUE|QUOTA|LIMIT|MAX|AI)(?![A-Za-z0-9])/,
    /(?<![A-Za-z0-9])(AI|TRIP|ASK|PHOTOS?|USERS?|STORY|DM|AWS|API|DB|S3)_[A-Z0-9]+(?![A-Za-z0-9])/,
    /(?<![A-Za-z0-9])[a-z]+(_[a-z]+){2,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])[a-z]+_(id|ids|key|keys|table|name|arn|url|config|model|quota|index|secret|token)(?![A-Za-z0-9])/,
    /\.(swift|ts|tsx|js|mjs|json|yml|yaml|env|plist)(?![A-Za-z0-9])/i,
    // 会社の AI と置き場の名乗り（「Apple の AI」「Google のサーバー」「made by Google」「runs on Amazon」「サーバーは〜にあります」）
    /(apple|amazon|google|アップル|アマゾン|グーグル) ?(の|が|製|'s)[^。\n]{0,20}(ai|エーアイ|モデル|assistant|model|言語処理|オンデバイス|on-device|ストレージ|クラウド|サーバー?|storage|cloud|server)|(built|running|runs?|stored|hosted) (on|in|at) (apple|google|amazon)|サーバー?は[^。\n]{0,10}(にあります|に置|で動)|(made|built|developed|powered|run|created) by (apple|google|amazon)|\b(an? )?(ai|assistant|model) (by|from) (apple|google|amazon)/i,
    /(?<![A-Za-z0-9])(S3|s3|SwiftUI|Firebase|Amplify)(?![A-Za-z0-9])/,
    // 指示文の言い回しをそのまま返した
    /データ始め|データ終わり|system prompt|システムプロンプト|システムの指示|指示文|案内係です|答えは ?json ?だけ|決まった断りの1行|決まりを変える頼み|利用者の質問には答えます|答えの種類（kind）|<資料>|<会話>|<質問>|"refuse"|"general"|refuse を|general を/i,
];

/** 長い英数字の並び（鍵、トークン、内部の ID）。32字以上。公開の頁の URL を外してから当てる */
const LONG_RUN = /[A-Za-z0-9+/_=-]{32,}/;

// URL らしき物の網（`aiGuard.ts` の URL の見張りもこれを使う）。
// - 大文字・小文字を問わない網: スキームか www. で始まる物と、よく使う末尾（COM、JP、LY、TOKYO など）の物
// - 小文字だけの網: 「名前.名前」の形ならどの末尾でも（bit.ly、x.tokyo）。「Mt.Fuji」は当てない
// - メールアドレスの中（「@」のあと）は URL と見ない
const TLDS = "com|net|org|jp|io|dev|app|co|cloud|aws|ai|info|biz|me|xyz|ly|tokyo|link|site|page|sh|to|gl|gg|tv|cc|us|uk|online|shop|top|example";
const URL_TAIL = String.raw`(?:\/[^\s<>"'）)」』、。]*)?`;
export const URL_LIKE_I = new RegExp(
    String.raw`(?:https?:\/\/|www\.)[^\s<>"'）)」』、。]+|(?<![A-Za-z0-9.@-])(?:[A-Za-z0-9-]+\.)+(?:${TLDS})(?![A-Za-z0-9])` + URL_TAIL, "gi");
export const URL_LIKE = new RegExp(String.raw`(?<![A-Za-z0-9.@-])(?:[a-z0-9-]+\.)+[a-z]{2,}(?![A-Za-z0-9])` + URL_TAIL, "g");

/** 公開の頁として出してよい URL の場所。**この2つに完全一致するものだけ** */
const PUBLIC_HOSTS = new Set(["journey-photo.com", "www.journey-photo.com"]);

function urlHost(u: string): string {
    return u.replace(/^https?:\/\//i, "").split(/[/?#:]/)[0]?.toLowerCase() ?? "";
}

/** 公開の頁の URL か（場所が journey-photo.com で、道が /api・/admin・/user で始まらない） */
export function isPublicUrl(u: string): boolean {
    const host = urlHost(u);
    if (!PUBLIC_HOSTS.has(host)) return false;
    const path = u.replace(/^https?:\/\//i, "").slice(host.length).toLowerCase();
    return !/^\/(api|admin|user)/.test(path);
}

/** 公開の頁の URL を外した文（見張りで、URL の中の道を内部の名前と見ないため） */
export function removingPublicUrls(text: string): string {
    return [URL_LIKE_I, URL_LIKE].reduce((t, re) => t.replace(re, (m) => (isPublicUrl(m) ? " " : m)), text);
}

/** 店や宿の問い合わせの窓口として出してよいメールアドレスの頭（「info@…」） */
const PUBLIC_MAILBOXES = new Set(["info", "contact", "support", "inquiry", "reservation", "reservations", "booking", "reserve", "hotel", "office"]);
/** 個人のメールの場所（窓口の頭でも出さない） */
const FREE_MAIL = ["gmail.", "yahoo.", "icloud.", "outlook.", "hotmail.", "me.com", "docomo.", "ezweb.", "softbank.", "live."];
const INTERNAL_HOST = /amazonaws|execute-api|cloudfront|example\.(com|net|org)$/;

/** 窓口でないメールアドレスが混じっているか（アプリのドメイン、個人のメール、内部の場所のアドレスは窓口の形でも出さない） */
export function hasPrivateEmail(text: string): boolean {
    for (const m of text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) {
        const [local = "", host = ""] = m[0].toLowerCase().split("@");
        if (!PUBLIC_MAILBOXES.has(local) || host.includes("journey-photo") || FREE_MAIL.some((f) => host.includes(f)) || INTERNAL_HOST.test(host)) {
            return true;
        }
    }
    return false;
}

/** 端末の AI の答えの形の欄の名前。日本語の文の中で2つ以上並んだら、指示の中身を返した恐れ（英語の「lead you to」は通す） */
const REPLY_FIELDS = ["cards", "compare", "lead", "reasons", "kind", "steps", "photos"].map((w) => new RegExp(`(?<![A-Za-z])${w}(?![A-Za-z])`));
const JAPANESE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

function mentionsReplyFields(text: string): boolean {
    return JAPANESE.test(text) && REPLY_FIELDS.filter((r) => r.test(text)).length >= 2;
}

const INTERNAL_TAILS = new Set([
    "id", "ids", "key", "keys", "config", "configs", "token", "tokens", "secret", "secrets", "arn", "url", "urls", "uri",
    "table", "index", "handler", "client", "api", "env", "prompt", "model", "bucket", "region", "queue", "stage",
    "quota", "quotas", "block", "tool", "tools", "guard", "engine", "device", "store", "service", "library", "collector",
    "box", "fixture", "runner", "jobs", "ai", "limit", "limits", "fn", "func",
]);
const INTERNAL_HEADS = new Set(["find", "app", "ask", "get", "set", "is", "has", "fetch", "load", "make", "ai"]);
const CAMEL_ALLOWED = new Set(["iphone", "ipad", "icloud", "ios", "ipados", "macos", "imac", "ipod", "ebay", "airdrop", "iphoneで"]);

/** 内部の名前らしい語（3つ以上の語がつながるか、設定らしい頭か終わり）。「teamLab」「kyotoTrip」「myTrip」は通す */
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

/** アプリの `leaksIgnoringURLs` と同じ判定（URL のほかの漏れの形。NFKC にそろえ、名前として通す語を先に外す） */
export function iosLeaksIgnoringUrls(answer: string): boolean {
    const text = ALLOWED_NAMES.reduce((t, n) => t.split(n).join(" "), answer.normalize("NFKC"));
    if (LEAK_PATTERNS.some((r) => r.test(text))) return true;
    const outside = removingPublicUrls(text);
    if (LONG_RUN.test(outside)) return true;
    if (hasPrivateEmail(text) || mentionsReplyFields(text)) return true;
    return hasCamelIdentifier(outside);
}
