// Prices, intake choices, rendered offers, film captions and consultation all use this edition.
const start=[
 {id:'quick',name:'单机快装',amount:99,alt:'黑猫在笔记本电脑前等第一条消息',
  goal:'已有账号，只差安装',summary:'MyAgents、OpenCode 二选一',result:'接通一个模型，发出第一条指令',support:'3 天原配置答疑',
  scope:['选一款软件，远程安装到一台电脑上。','用你已有的账号或接入方式配置一个模型。','带你发出第一条指令，确认能正常收到回复。'],
  choices:['MyAgents','OpenCode'],choiceTitle:'想装哪款软件？',cover:'自备账号及模型用量',note:'含 3 天原配置答疑。订阅、续费和模型用量另付。'},
 {id:'office',name:'办公实操',amount:129,tag:'新手推荐',alt:'湖畔书桌上的表格与汇总图，黑猫趴在书上',
  goal:'自己做出第一份办公文件',summary:'安装 MyAgents 和 OfficeCLI',result:'表格、文档、PPT 任选一项',support:'7 天原配置答疑',
  scope:['安装 MyAgents 和 OfficeCLI，接入词元跳动或 DeepSeek 官方服务。','合并 Excel 表格、修改 Word 文档、制作 PPT，任选一项一起做。','换一份资料，由你独立生成、保存并修改文件。'],
  choices:['合并 Excel 表格','修改 Word 文档','制作 PPT'],choiceTitle:'这次想学哪一项？',cover:'模型用量另付',note:'含 7 天原配置答疑。建议用示例资料练习，订阅、续费和模型用量另付。'},
 {id:'pair',name:'量大管饱',amount:159,tag:'含首月订阅',alt:'黑猫仰望屏幕上的两个应用窗口',
  goal:'两款软件，共用一份订阅',summary:'安装 OpenCode 和 MyAgents',result:'含 1 个月 OpenCode Go 订阅',support:'两款共享额度，有用量上限',
  scope:['协助注册 OpenCode 账号，安装 OpenCode 和 MyAgents。','包含 1 个月 OpenCode Go 订阅，两款软件分别接入并测试。','适合中度编程、重度办公，限部分指定模型。'],
  cover:'含首月 Go，两款共享限额',note:'同一订阅下，两款软件和不同模型共享额度，设有 5 小时、每周及每月上限。续费和额外用量另付。',
  terms:'整月只用 DeepSeek V4.1 Flash 1214（非 Fast 版）时，按 Go 标价估算，月用量额度为 100 美元，折合约 ¥600+。这是模型用量的估算价值，不能兑换现金，实际可用额度以服务商为准。',
  link:['核对 OpenCode Go 用量说明','https://opencode.ai/docs/console/go/']},
 {id:'code',name:'编程实操',amount:199,alt:'台灯下的黑猫看着代码和网页预览',
  goal:'动手改一个小项目',summary:'安装 OpenCode 和基础开发环境',result:'运行、修改、检查，再撤回改动',support:'7 天原配置答疑',
  scope:['安装 OpenCode，配置基础开发环境。','接入 DeepSeek 或 OpenCode Go，带你在本机跑起一个示例项目。','选一处功能做修改，检查运行结果，再练习撤回改动。'],
  choices:['DeepSeek','OpenCode Go'],choiceTitle:'想接入哪个服务？',cover:'订阅和模型用量另付',note:'含 7 天原配置答疑。示例项目用于教学，订阅、续费和模型用量另付。'}
];
const singles=[
 {id:'skills',name:'常用 Skill 资料包',amount:19,unit:'/份',icon:'book',goal:'照着说明，自己装技能',summary:'办公、资料整理和编程清单，附来源、安装说明和示例。',note:'仅交付资料，不含远程安装或教学。',art:'office'},
 {id:'api',name:'API 接入或 CC Switch 配置',amount:39,unit:'/项',icon:'plug',goal:'给现有应用接入模型',summary:'接入一个自备 API，或新增一个渠道并验证切换。',note:'应用需已安装。请自行输入密钥，勿在工单中发送。模型费用另付。',art:'pair',choices:['接入自备 API','CC Switch 新增渠道'],choiceTitle:'需要哪种配置？'},
 {id:'mcp',name:'MCP 工具接入',amount:69,unit:'/个',icon:'blocks',goal:'让 AI 多用一个工具',summary:'为一个 AI 客户端接入一个现成工具，实测一次。',note:'可以按你的授权查一条笔记或创建一项待办。定制开发另询。',art:'code'},
 {id:'fix',name:'单次故障排查',amount:69,unit:'/次',icon:'tool',goal:'远程排查一个已有问题',summary:'检查软件、配置或运行环境，说明排查结果和处理建议。',note:'按问题收费。原套餐答疑期内，属于原交付范围的问题不重复收费。附图前请遮住账号、密钥和验证码。',art:'help'},
 {id:'outlook-mail',name:'Outlook 邮箱',amount:5.99,unit:'/个',icon:'otp',art:'gpt',consultOnly:true,
  goal:'获取一个 Outlook 邮箱收件入口',summary:'当前库存请先咨询客服核实，一个链接对应一个邮箱。',
  scope:['提交咨询后，客服核对库存并说明购买方式。','付款确认后，在本工单中收到专属邮箱链接。','通过链接查看此邮箱的收信情况。'],
  note:'链接长期有效，直到管理员手动撤销。收件可用性受邮箱和令牌状态影响。请妥善保存链接，不要转发。'},
 {id:'codex-otp',name:'Codex 接验证码',amount:9.9,unit:'/次',icon:'otp',art:'gpt',consultOnly:true,
  goal:'接收一次 Codex 验证码',summary:'请先咨询客服购买，单次链接会发到本次工单。',
  scope:['提交咨询后，客服会核对库存并说明购买方式。','购买后，在这张工单里打开单次链接查看号码，无需卡密。','每条链接可收 1 条短信。每隔 1 分钟可换号，最多换 6 次。'],
  note:'请先确认账号有短信验证选项。仅限本人使用，不要分享链接、密码或验证码。未收到短信可在原工单申请售后。'},
 {id:'account',name:'ChatGPT 账号开通协助',amount:29,unit:'/次',icon:'user',goal:'用本人邮箱完成首次登录',summary:'用你的邮箱协助注册 ChatGPT，直到首次登录。',note:'先核对平台地区和账号要求。密码和验证码由本人输入。会员、网络服务和软件安装另计。',art:'gpt'},
 {id:'answer',name:'一对一答疑',amount:19,unit:'/题',icon:'chat',goal:'一个具体问题，约 10 分钟',summary:'文字或语音解答一题，帮你看懂报错、弄清下一步。',note:'约 10 分钟。原套餐答疑期内，原交付范围的问题不重复收费。',art:'help'},
 {id:'lesson',name:'一对一实操教学',amount:69,unit:'/30 分钟',icon:'screen',goal:'共享屏幕，带你完成一件事',summary:'可选表格汇总、PPT 排版、视频剪辑、字幕校对或代码修改。',note:'按时长收费。每次先约定好练习任务，使用不含敏感信息的材料。',art:'office',bookable:true,choices:['表格汇总','PPT 排版','视频剪辑','字幕校对','代码修改'],choiceTitle:'你想一起练习什么？'},
];
const premium=[
 {id:'clock',name:'定时自动化',amount:499,unit:' 起',alt:'桌上的闹钟和一封迎着晨光飞出的简报',
  goal:'让 AI 按时发简报、整理周报',summary:'部署 Hermes Agent，接入模型',result:'一个通知渠道，一条定时任务',support:'7 天配置答疑',
  scope:['在你已有的常开电脑或云服务器上部署 Hermes Agent，并接入模型。','配置一个通知渠道和一条简单定时任务，实测消息送达和重启恢复。','教你查看执行记录、暂停任务。'],
  cover:'主机及模型用量另付',note:'含 7 天配置答疑。主机、模型用量另付。复杂流程及长期运维另询，预约前按需求核价。',choices:['定时发简报','整理周报','其他定时任务'],choiceTitle:'想先自动完成什么？'},
 {id:'gpt',name:'ChatGPT 一条龙',amount:299,tag:'含首月 Plus',alt:'山湖背景前，电脑上展示对话和网页项目',
  goal:'从注册到用上 ChatGPT 和 Codex',summary:'协助注册登录，安装配置 Codex',result:'含首月 ChatGPT Plus',support:'7 天原配置答疑',
  scope:['协助排查网络、注册、登录和验证，安装并配置 Codex。','一起确认 ChatGPT Plus 订阅生效，试用账号可选的高级模型。','用 Codex 完成一个示例任务。'],
  cover:'含首月 Plus，续费另付',note:'含 7 天原配置答疑。首月指一个账单周期，本人向平台支付的首月 Plus 费用在 ¥299 内抵扣。续费和 API 用量另付。',
  terms:'请先核对 OpenAI 的使用地区和账号要求，密码和验证码由本人输入。',link:['查看 OpenAI 支持的地区','https://help.openai.com/en/articles/7947663-chatgpt-supported-countries']},
 {id:'claude',name:'Claude 一条龙',amount:499,tag:'先核对授权',alt:'枫叶下的电脑显示橘色终端图标，黑猫探出头',
  goal:'首次登录和 Claude Code 安装',summary:'仅在平台明确授权供号时接单',result:'含成品账号，一台电脑安装演示',support:'7 天原配置答疑',
  scope:['仅在平台明确授权供号时接单，先核对 Anthropic 的地区、账号及订阅权益。','协助首次登录，在一台电脑上安装配置 Claude Code，确认当次可用并演示基本操作。密码和验证码由本人输入。'],
  cover:'先确认授权及订阅权益',note:'含 7 天原配置答疑。成品号只保障首次成功登录，代充只保障到账及约定订阅生效。',
  terms:'Claude 账号一旦被平台封禁，含登录即封，均不提供封号售后。不补号、不代申诉、不承诺解封或补时。未完成首次登录或其他约定交付，以及因我方过错造成的损失，依法处理。',link:['查看 Anthropic 的地区要求','https://www.anthropic.com/supported-countries']}
];
export const items=Object.freeze(Object.fromEntries(
 [['start',start],['single',singles],['plus',premium]].flatMap(([section,group])=>group.map(p=>{
  const fee='¥'+p.amount+(p.unit||'');
  return [p.id,Object.freeze({section,art:p.id,bookable:section!=='single'&&p.id!=='claude',...p,fee,label:p.name+' · '+fee})]
 }))
));
export const priceList=Object.freeze({basic:items.quick.fee,advanced:items.gpt.fee,items});
