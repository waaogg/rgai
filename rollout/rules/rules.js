/* Shared by the installation consultation and reservation pages.
 * Pure decisions except for local device hints and the current clock.
 * No network requests, storage, automatic form updates or payment actions.
 */
(function (root) {
  'use strict';
  const products = {
    quick: {care:'请核对自备账号、模型接入方式和软件安装权限。'},
    office: {care:'请核对办公软件和模型接入方式，准备一份不含敏感信息的练习资料。'},
    pair: {care:'请核对安装权限、OpenCode 账号和首月 Go 订阅的接入条件。'},
    code: {care:'请核对基础开发环境与示例项目所在文件夹的访问权限。'},
    clock: {care:'请先核对常开电脑或服务器的环境、任务和通知渠道。'},
    lesson: {care:'请先确认共享屏幕权限并准备一份练习资料。'},
    gpt: {codex:true,site:'ChatGPT',minMac:14},
    claude: {site:'Claude',minMac:13,care:'须先确认平台明确授权供号、所在地区和订阅权益。请先咨询。'},
    'codex-cc':       {codex: true,  site: '',        minMac: null},
    'claude-cc':      {codex: false, site: '',        minMac: 13},
    'codex-original': {codex: true,  site: 'ChatGPT', minMac: 14},
    'claude-original':{codex: false, site: 'Claude',  minMac: 13}
  };
  const intelEndDate = '2027-01-15';
  const beijingNow = () => new Date(Date.now() + 8 * 3600000).toISOString();
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const clean = value => String(value == null ? '' : value).trim();

  // A single read for the page, shared by consultation, intake and device checks.
  // Consumers may edit their copy without changing the hint for another form.
  let deviceRead;
  async function detect() {
    deviceRead ||= readHint();
    return {...await deviceRead};
  }
  async function readHint() {
    const hint = {sys: '', win: '', arch: '', chip:'', mac:'', mobile: false,
      message: '浏览器没有提供可靠的系统信息，请手选待安装电脑的系统，或拍摄系统信息。'};
    try {
      const n = root.navigator || {};
      const data = n.userAgentData;
      const ua = clean(n.userAgent);
      const platform = clean(data && data.platform);
      const legacy = clean(n.platform);
      const iPadDesktop = n.maxTouchPoints > 1 &&
        (/Macintosh/i.test(ua) || /^Mac/i.test(legacy) || /^macOS$/i.test(platform));
      if (iPadDesktop || (data && data.mobile) || /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test([platform, ua, legacy].join(' '))) {
        hint.mobile = true;
        hint.message = '你可能在用手机或平板。请按要安装的电脑选择系统，也可以拍下电脑的系统信息。';
        return hint;
      }
      const fromHints = /^Windows$/i.test(platform) ? 'win' : /^macOS$/i.test(platform) ? 'mac' : '';
      const fromUA = /Windows NT|^Win(32|64)/i.test(legacy + ' ' + ua) ? 'win'
        : /Macintosh|^Mac(Intel|PPC|68K)/i.test(legacy + ' ' + ua) ? 'mac' : '';
      if ((platform && !fromHints) || (fromHints && fromUA && fromHints !== fromUA)) return hint;
      hint.sys = fromHints || fromUA;
      if (!hint.sys) return hint;
      // A reduced Mac UA may include the word Intel on an Apple silicon Mac.
      let values = {};
      if (data && typeof data.getHighEntropyValues === 'function') {
        let timer;
        try {
          values = await Promise.race([
            data.getHighEntropyValues(['platformVersion', 'architecture', 'bitness']),
            new Promise(resolve => { timer = setTimeout(() => resolve({}), 1500); })
          ]) || {};
        } catch (_) {
          // Restricted, unavailable or declined hints should leave manual input usable.
        } finally {
          if (timer !== undefined) clearTimeout(timer);
        }
      }
      const version = clean(values.platformVersion);
      const major = /^\d+(?:\.\d+){0,3}$/.test(version) ? Number(version.split('.')[0]) : 0;
      if (hint.sys === 'mac') {
        // x86 can also be an emulated browser. Never infer Intel from MacIntel.
        if (/^arm$/i.test(clean(values.architecture)) && clean(values.bitness)==='64') hint.chip='apple';
        if ([12,13,14,15,26,27].includes(major)) hint.mac=String(major);
        hint.message = '浏览器提示可能是 Mac。请在苹果菜单的“关于本机”中核对芯片或处理器和系统版本。';
        return hint;
      }
      // These are UA-CH platform versions, not Windows internal build numbers.
      // Keep disputed boundary values 11–13 undecided.
      if (major >= 14) hint.win = '11';
      else if (major >= 1 && major <= 10) hint.win = '10';
      else if (!major && /Windows NT 6\.1\b/i.test(ua)) hint.win = '7';
      else if (!major && /Windows NT 6\.[23]\b/i.test(ua)) hint.win = '8';
      if (clean(values.bitness) === '64') {
        if (/^x86$/i.test(values.architecture)) hint.arch = 'x64';
        if (/^arm$/i.test(values.architecture)) hint.arch = 'arm';
      }
      // A 32-bit browser need not imply a 32-bit OS. Do not infer that here.
      const release = {'7':' 7', '8':' 8 或 8.1', '10':' 10', '11':' 11 或更新版本'};
      hint.message = '这台设备可能运行 Windows' + (release[hint.win] || '') +
        (hint.arch ? '（' + (hint.arch === 'arm' ? 'ARM64' : 'x64') + '）' : '') +
        '。请核对待安装电脑，按 Win + R，输入 winver 查看实际版本。';
      return hint;
    } catch (_) {
      return hint;
    }
  }

  const no = why => ({key:'no', title:'当前方案无法安装', why});
  const review = why => ({key:'review', title:'先确认安装条件', why});
  function assess(d) {
    d = d || {};
    const product = has(products, d.product) ? products[d.product] : null;
    if (d.sys === 'win') {
      if (['7', '8', '8.1'].includes(d.win))
        return no('这套方案不支持 Windows 7、8 或 8.1。可以换台电脑，或先咨询网页版等其他用法。');
      if (d.win === '10')
        return review('Windows 10 需要现场核对具体版本、系统内部版本号和安装权限。请先咨询，暂时不用付款。');
      if (d.win !== '11') return review('请按 Win + R，输入 winver 并回车，确认 Windows 版本后再安排安装。');
      if (d.arch !== 'x64') {
        if (d.arch === 'arm') return review('这台电脑使用 ARM64，请先确认所选软件有适配的 Windows 安装包。');
        if (d.arch === 'x86') return review('请核对“系统类型”一栏。32 位系统需要另行确认可用方案。');
        return review('请在“设置 → 系统 → 关于”查看系统类型，确认安装包架构。');
      }
    } else if (d.sys === 'mac') {
      if (product && product.codex && d.chip === 'intel' &&
          beijingNow().slice(0, 10) >= intelEndDate)
        return no('OpenAI 已结束对 Intel Mac 上相关 ChatGPT 和 Codex 组件的官方支持。本店暂停该方案的新装，可咨询其他用法。');
      if (!['12', '13', '14', '15', '26', '27'].includes(d.mac))
        return review('请在苹果菜单的“关于本机”查看 macOS 版本，其他或未列出的版本需要单独核对。');
      if (product && product.minMac && Number(d.mac) < product.minMac)
        return no('当前' + (product.codex ? ' ChatGPT 桌面' : ' Claude ') + '方案需要 macOS ' +
          product.minMac + ' 或更高版本。请先咨询升级条件或网页版用法。');
      if (d.chip === 'intel') return review(product && product.codex
        ? 'OpenAI 将于 2027 年 1 月 15 日结束对相关 Intel Mac 版本的官方支持，请先确认替代方案。'
        : '这台 Mac 使用 Intel 处理器，需另行核对对应安装包和所需功能。');
      if (d.chip !== 'apple') return review('请在“关于本机”查看芯片或处理器。其他 Apple 芯片和未知型号需要单独核对。');
    } else if (d.sys === 'mobile') {
      return review('这些安装方案面向电脑。如果只想在手机或平板上用，请先咨询移动端或网页版。');
    } else {
      return review('还未确认目标电脑的系统。可以拍摄系统信息或手动选择，也可以先咨询。');
    }
    if (d.checked !== true) return review('请先核对系统信息，确认这就是你要安装的电脑。');
    if (!product) return review('请选择本次要核对的产品，也可以先咨询，不需要现在决定。');
    if (product.care) return review(product.care);
    if (!product.site) return review('还需核对客户端、CC Switch 版本及模型接入条件，请先咨询。');
    if (d.site !== 'yes') return review('请先确认待安装电脑能否正常打开 ' + product.site + ' 官网，暂时不用付款。');
    return {key:'ok', title:'可以继续选择时间', why:'已通过设备和官网访问初筛。实际安装前还要核对账号、额度、安装权限及双方时间。'};
  }

  function recommend(d) {
    d = d || {};
    const jobs = new Set(Array.isArray(d.jobs) ? d.jobs : []);
    const wishes = new Set(Array.isArray(d.wishes) ? d.wishes : []);
    const web = jobs.has('web'), write = jobs.has('write'), art = jobs.has('art');
    const trial = wishes.has('trial'), gpt = wishes.has('gpt'), claude = wishes.has('claude');
    const keys = [], reasons = [];
    let title = '先说说你想完成的任务';
    if (trial && (gpt || claude)) {
      title = '对比按量接入和官方账号';
      if (gpt) keys.push('codex-cc');
      if (claude) keys.push('claude-cc');
      reasons.push('通过 CC Switch 可接入按用量计费的模型，工具名称不等于所用模型。若指定官方模型，请核对账号和额度。');
    } else if (gpt && claude) {
      title = '比较 ChatGPT 和 Claude';
      reasons.push('两种官方方案都可了解。请先选一种核对官网和账号条件，多款需求另行确认。');
    } else if (gpt || claude) {
      title = gpt ? '了解 ChatGPT 与 Codex' : '了解 Claude 官方版';
      reasons.push('先核对官方账号、可用额度以及所需功能。请按套餐确认包含的订阅和额外用量费用。');
    } else if (web && trial) {
      title = '先看看按量计费的入门方案';
      keys.push('codex-cc', 'claude-cc');
      reasons.push('两种入门工具都可用于项目任务，模型用量另计。');
    } else if (web) {
      title = '先比较两种接入方式';
      keys.push('codex-cc', 'codex-original', 'claude-cc', 'claude-original');
      reasons.push('偶尔改网页可先了解按量接入，常用官方模型可先核对账号额度。');
    } else if (write) {
      title = '先试试网页版读写';
    } else if (art) {
      title = '先说明希望做出的效果';
    } else if (trial) {
      title = '先了解按量使用';
      keys.push('codex-cc', 'claude-cc');
      reasons.push('可以先了解工具的接入方式和用量费用，再决定是否安装。');
    }
    if (gpt) keys.push('codex-original');
    if (claude) keys.push('claude-original');
    if (web) reasons.push('直接修改项目文件需要你授权对应文件夹。');
    if (write) reasons.push('写作和读资料可以先试网页版，需要直接处理电脑里的文件时再考虑安装。');
    if (art) reasons.push('做图、剪视频要先确认生成或剪辑需求，安装服务不含成片制作。');
    if (!reasons.length) reasons.push('先看产品介绍和费用对比，选好要做的事再决定是否安装。');
    return {keys, title, why:reasons.join('')};
  }

  // Invalid or incomplete entries also block scheduling. All comparisons use Beijing time.
  function expired(input) {
    const {when, part, from, to} = input || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(when)) return true;
    const parsed = new Date(when + 'T00:00:00Z');
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== when) return true;
    const now = beijingNow(), today = now.slice(0, 10), current = now.slice(11, 16);
    if (when < today) return true;
    if (part === 'custom') {
      const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
      return !time.test(from) || !time.test(to) || from >= to || (when === today && from <= current);
    }
    const deadlines = {am:'12:00', pm:'18:00', eve:'23:59'};
    return !has(deadlines, part) || (when === today && current >= deadlines[part]);
  }
  const api = Object.freeze({detect, assess, recommend, expired});
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MiaoRules = api;
})(typeof window === 'undefined' ? globalThis : window);
