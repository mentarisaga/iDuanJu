// WOWXXX（wowxxx.to）· i短剧插件 v1.1.0 · 2026-11-30
// 站点是 KVS 系统，服务端渲染 HTML，取流走页面里的 <source> 标签：
//   <video><source src="https://www.wowxxx.to/zh/get_file/0/xxxx.mp4/?v-acctoken=..." label="2160p">
// 该地址请求会 302 跳到 CDN（key 里带客户端 IP + 约一小时有效期），CDN 本身不校验
// UA / Referer，只看 key，所以插件在手机上现取现播即可。
// 片源是 faststart 的 mp4（moov 在文件头），支持 Range，播放器可以边下边播。
//
// v1.2.0：详情页把每一档分辨率各列一条（2160P / 720P / 480P），点哪档播哪档；
//         播放时把这几档全部交给播放器（选中的排第一），播放页「画质」里能直接切。
//         不再对源做 HEAD 探测——探测失败会静默降级到 720P，正是上一版「选了 2160 播 720」的原因。

const PROMO = '【本插件由TG频道〖疾风VPN〗提供，频道号@jifengvpnchat】';
const SITE = 'https://www.wowxxx.to';
const LANG = '/zh';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IMG = 'https://img.wowxxx.to';

/* 分辨率优先级：数组越靠前越优先（2160 最高，往下依次降级） */
const QORDER = [2160, 1440, 1080, 720, 480, 360, 240];

const CATS = [
  { id: 'latest-updates', name: '最新视频' },
  { id: 'most-popular', name: '热门影片' },
  { id: 'top-rated', name: '最佳视频' },
  { id: 'categories/asian', name: '亚洲' },
  { id: 'categories/japanese', name: '日本' },
  { id: 'categories/chinese', name: '中国' },
  { id: 'categories/korean', name: '韩国' },
  { id: 'categories/milf', name: 'MILF 熟女' },
  { id: 'categories/mature', name: '成熟' },
  { id: 'categories/big-tits', name: '巨乳' },
  { id: 'categories/big-ass', name: '大屁股' },
  { id: 'categories/anal', name: '肛交' },
  { id: 'categories/blowjob', name: '口活' },
  { id: 'categories/deepthroat', name: '深喉' },
  { id: 'categories/creampie', name: '内射' },
  { id: 'categories/squirt', name: '潮吹' },
  { id: 'categories/threesome', name: '三人行' },
  { id: 'categories/lesbian', name: '女同' },
  { id: 'categories/interracial', name: '跨种族' },
  { id: 'categories/ebony', name: '黑人' },
  { id: 'categories/latina', name: '拉美' },
  { id: 'categories/amateur', name: '素人' },
  { id: 'categories/uniform', name: '制服' },
  { id: 'categories/stockings', name: '丝袜' },
  { id: 'categories/office', name: '办公室' },
  { id: 'categories/cheating', name: '出轨' },
  { id: 'categories/gym', name: '健身房' },
  { id: 'categories/massage', name: '按摩' },
  { id: 'categories/outdoor', name: '户外' },
  { id: 'categories/jav-uncensored', name: 'JAV 无码' },
  { id: 'categories/jav-censored', name: 'JAV 有码' },
  { id: 'categories/animation', name: '动漫' }
];

/* ---------- 基础 ---------- */

function unesc(s) {
  return String(s == null ? '' : s)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ').replace(/&#8211;/g, '-').replace(/&#8217;/g, "'")
    .replace(/&amp;/g, '&');
}

function stripTags(s) {
  return unesc(String(s == null ? '' : s).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function abs(u, base) {
  const s = String(u == null ? '' : u).trim();
  if (!s || /^data:/i.test(s)) return '';
  if (s.indexOf('//') === 0) return 'https:' + s;
  if (/^https?:\/\//i.test(s)) return s;
  const b = base || SITE;
  if (s.charAt(0) === '/') return b + s;
  return b + '/' + s;
}

function hdr(extra) {
  return Object.assign({
    'User-Agent': UA,
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
  }, extra || {});
}

/* 手动跟随跳转：不带 body 下载，只要最终的 location */
async function follow(url, opts) {
  const o = opts || {};
  let cur = abs(url);
  for (let i = 0; i < 5; i++) {
    const r = await host.http.request({
      url: cur,
      method: o.method || 'GET',
      headers: hdr(o.headers),
      timeout: o.timeout || 25000
    });
    const st = Number((r && r.status) || 0);
    const loc = r && r.headers && (r.headers.location || r.headers.Location);
    if (st >= 300 && st < 400 && loc) { cur = abs(loc, cur); continue; }
    r.url = cur;
    return r;
  }
  return { status: 0, headers: {}, body: '', url: cur };
}

async function getHtml(url) {
  try {
    const r = await follow(url);
    return { status: Number((r && r.status) || 0), body: String((r && r.body) || ''), url: r.url };
  } catch (e) {
    return { status: 0, body: '', url: url };
  }
}

/* ---------- 列表 ---------- */

function coverOf(block) {
  let m = block.match(/<img[^>]+data-src="([^"]+)"/i) || block.match(/<img[^>]+src="([^"]+)"/i);
  if (!m) return '';
  const u = unesc(m[1]);
  if (!u || /^data:/i.test(u) || /AjaxLoader|loading\.gif/i.test(u)) return '';
  return abs(u, SITE);
}

function parseList(html) {
  const out = [];
  const seen = {};
  const h = String(html || '');
  const re = /<a\s+href="(https?:\/\/[^"]*\/videos\/[^"\/]+\/)"[^>]*?title="([^"]*)"[^>]*?class="thumb_img"([\s\S]{0,2500})/gi;
  let m;
  while ((m = re.exec(h))) {
    const url = unesc(m[1]);
    const slug = (url.match(/\/videos\/([^\/]+)\//) || [])[1] || '';
    if (!slug || seen[slug]) continue;
    seen[slug] = 1;

    let title = stripTags(m[2]);
    if (!title) {
      const alt = m[3].match(/alt="([^"]+)"/i);
      title = alt ? stripTags(alt[1]) : slug;
    }

    out.push({
      id: slug,
      title: title,
      cover: coverOf(m[3]),
      desc: '',
      tags: [],
      remark: ''
    });
  }
  return out;
}

function hasNext(html, path, page) {
  const h = String(html || '');
  const next = path + (page + 1) + '/';
  return h.indexOf('href="' + next + '"') >= 0 || h.indexOf('href="' + SITE + next + '"') >= 0;
}

/* ---------- 详情 ---------- */

function meta(html, prop) {
  const re = new RegExp('<meta[^>]+(?:property|name)=["\']' + prop + '["\'][^>]+content=["\']([^"\']*)["\']', 'i');
  const m = String(html || '').match(re);
  return m ? unesc(m[1]).trim() : '';
}

function collectLinks(html, seg) {
  const out = [];
  const seen = {};
  const re = new RegExp('<a[^>]+href="[^"]*\\/zh\\/' + seg + '\\/([^"\\/]+)\\/"[^>]*>([\\s\\S]{0,120}?)<\\/a>', 'gi');
  let m;
  while ((m = re.exec(String(html || '')))) {
    const name = stripTags(m[2]);
    if (!name || seen[name]) continue;
    seen[name] = 1;
    out.push(name);
  }
  return out;
}

function sourcesOf(html) {
  const out = [];
  const seen = {};
  const h = String(html || '');
  const re = /<source\s+src=['"]([^'"]+)['"][^>]*?label=["']([^"']*)["']/gi;
  const re2 = /<source\s+label=["']([^"']*)["'][^>]*?src=['"]([^'"]+)['"]/gi;
  let m;
  while ((m = re.exec(h))) {
    const u = unesc(m[1]);
    const label = String(m[2] || '').toLowerCase();
    if (!u || /download=true/i.test(u) || seen[u]) continue;
    seen[u] = 1;
    out.push({ url: abs(u, SITE), label: label });
  }
  while ((m = re2.exec(h))) {
    const u = unesc(m[2]);
    const label = String(m[1] || '').toLowerCase();
    if (!u || /download=true/i.test(u) || seen[u]) continue;
    seen[u] = 1;
    out.push({ url: abs(u, SITE), label: label });
  }
  return out;
}

/* 2160p → 2160；拿不到数字返回 0 */
function qOf(label) {
  return parseInt(String(label == null ? '' : label).replace(/[^\d]/g, ''), 10) || 0;
}

/* 越小越优先：2160p 排第一，未知档位排最后 */
function rankOf(label) {
  const i = QORDER.indexOf(qOf(label));
  return i < 0 ? QORDER.length : i;
}

/* 按「分辨率从高到低」排序；pref 指定的那一档提到最前 */
function sortSources(srcs, pref) {
  const list = srcs.slice();
  list.sort(function (x, y) {
    const px = pref && qOf(x.label) === pref ? -1 : rankOf(x.label);
    const py = pref && qOf(y.label) === pref ? -1 : rankOf(y.label);
    if (px !== py) return px - py;
    return qOf(y.label) - qOf(x.label);
  });
  return list;
}

function detailUrl(id) {
  const s = String(id == null ? '' : id).trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  const slug = s.replace(/^\/+|\/+$/g, '').replace(/^videos\//, '');
  return SITE + LANG + '/videos/' + slug + '/';
}

function slugOf(id) {
  const s = String(id == null ? '' : id).trim().replace(/@\d{2,4}$/g, '');
  const m = s.match(/\/videos\/([^\/?#]+)/);
  if (m) return m[1];
  return s.replace(/^\/+|\/+$/g, '').replace(/^videos\//, '');
}

/* 从用户点的那一格 / 宿主回传的参数里取出想要的档位（2160 / 720 / 480） */
function qsOf(srcs) {
  const seen = {};
  const qs = [];
  for (let i = 0; i < srcs.length; i++) {
    const q = qOf(srcs[i].label);
    if (!q || seen[q]) continue;
    seen[q] = 1;
    qs.push(q);
  }
  qs.sort(function (a, b) { return b - a; });
  return qs;
}

function prefOf(args, qs) {
  const a = args || {};
  let m = String(a.id == null ? '' : a.id).match(/@(\d{2,4})\s*$/);
  if (m) return parseInt(m[1], 10) || 0;
  m = String(a.line == null ? '' : a.line).match(/(\d{2,4})/);
  if (m) return parseInt(m[1], 10) || 0;
  m = String(a.name == null ? '' : a.name).match(/(\d{2,4})/);
  if (m) return parseInt(m[1], 10) || 0;
  const ep = Number(a.episode);
  if (ep > 0 && qs && qs.length) return qs[Math.floor(ep) - 1] || 0;
  return 0;
}

/* 详情页线路：存在哪几档就给哪几档，最高档排第一 */
function linesOf(slug, srcs) {
  const seen = {};
  const qs = [];
  for (let i = 0; i < srcs.length; i++) {
    const q = qOf(srcs[i].label);
    if (!q || seen[q]) continue;
    seen[q] = 1;
    qs.push(q);
  }
  qs.sort(function (a, b) { return a - b; });
  qs.reverse();

  if (!qs.length) {
    return [{ name: '默认线路', line: 'main', episodes: [{ id: slug, name: '正片' }] }];
  }
  return qs.map(function (q) {
    return {
      name: q + 'P',
      line: 'q' + q,
      episodes: [{ id: slug + '@' + q, name: q + 'P' }]
    };
  });
}

/* ---------- 插件 ---------- */

const plugin = {
  async home() {
    const r = await getHtml(SITE + LANG + '/latest-updates/');
    if (r.status >= 400) throw host.error('E_HTTP', '站点这会儿没响应，稍等十几秒再进一次');
    const items = parseList(r.body);
    if (!items.length) throw host.error('E_PARSE', '首页没解析到内容，稍后再试');
    return { categories: CATS.slice(), items: items.slice(0, 48), hasMore: true };
  },

  async category(args) {
    const a = args || {};
    let id = String(a.id == null || a.id === '' ? 'latest-updates' : a.id).trim();
    id = id.replace(/^\/+|\/+$/g, '');
    if (id.indexOf('videos/') === 0) id = id.slice(7);
    id = id.replace(/[^a-zA-Z0-9\-\/]/g, '') || 'latest-updates';

    const page = Number(a.page) > 1 ? Math.floor(Number(a.page)) : 1;
    const path = LANG + '/' + id + '/';
    const url = SITE + path + (page > 1 ? page + '/' : '');

    const r = await getHtml(url);
    if (r.status >= 400) throw host.error('E_HTTP', '这个分类暂时打不开，换一个试试');
    const items = parseList(r.body);
    if (!items.length && page === 1) throw host.error('E_EMPTY', '这个分类暂时没有内容');
    return { items: items, hasMore: items.length > 0 && hasNext(r.body, path, page) };
  },

  async search(args) {
    const a = args || {};
    const kw = String(a.keyword || '').replace(/[?#&\/]+/g, ' ').trim();
    if (!kw) return { items: [], hasMore: false };
    const page = Number(a.page) > 1 ? Math.floor(Number(a.page)) : 1;
    const path = LANG + '/search/' + encodeURIComponent(kw).replace(/%20/g, '-') + '/relevance/';
    const url = SITE + path + (page > 1 ? page + '/' : '');

    const r = await getHtml(url);
    if (r.status >= 400) return { items: [], hasMore: false };
    const items = parseList(r.body);
    return { items: items, hasMore: items.length > 0 && hasNext(r.body, path, page) };
  },

  async detail(args) {
    const a = args || {};
    const url = detailUrl(a.id);
    const slug = slugOf(a.id);
    if (!url) throw host.error('E_ARGS', '这条片的信息不完整，回列表重新点一次');

    const r = await getHtml(url);
    if (r.status === 404 || r.status === 410) throw host.error('E_NOT_FOUND', '这条片在站点上找不到了');
    if (r.status >= 400) throw host.error('E_HTTP', '站点暂时打不开，回去重进一次');

    const h = r.body;
    let title = meta(h, 'og:title') || '';
    title = title.replace(/\s*免费A片\s*[-–]\s*WOWXXX\.TO.*$/i, '').trim();
    if (!title) {
      const h1 = h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
      title = h1 ? stripTags(h1[1]) : slug;
    }
    title = title.replace(/\s*\/\s*\d{1,2}\.\d{1,2}\.\d{4}\s*$/, '').trim();
    if (!title) throw host.error('E_PARSE', '详情没解析出来（站点可能改版了）');

    const cover = abs(meta(h, 'og:image'), SITE);
    const summary = meta(h, 'og:description');
    const models = collectLinks(h, 'models').slice(0, 8);
    const tags = collectLinks(h, 'categories').slice(0, 10);

    const desc = [];
    desc.push(PROMO);
    if (models.length) { desc.push(''); desc.push('演员：' + models.join(' / ')); }
    if (summary) { desc.push(''); desc.push(summary); }
    desc.push('');
    desc.push('画质：默认走站点最高档（2160p → 720p → 480p 依次降级）；流量紧就在播放页切 720P / 480P 线路。');
    desc.push('点播放后一两秒起画面；连不上就返回重进一次，插件会重新取一条新鲜线路。');

    return {
      id: slug,
      title: title,
      cover: cover,
      desc: desc.join('\n'),
      duration: '',
      tags: tags,
      lines: linesOf(slug, sourcesOf(h))
    };
  },

  async play(args) {
    const a = args || {};
    const url = detailUrl(slugOf(a.id));
    if (!url) throw host.error('E_ARGS', '播放信息无效，回详情页重进一次');

    const r = await getHtml(url);
    if (r.status >= 400) throw host.error('E_HTTP', '详情页打不开，稍后再试');

    const srcs = sourcesOf(r.body);
    if (!srcs.length) throw host.error('E_EMPTY', '这条片暂时没有可用片源，换一部试试');

    /* 站点给了哪几档就列哪几档；用户点的那一档排第一，其余按高到低跟在后面 */
    const qs = qsOf(srcs);
    const pref = prefOf(a, qs);
    const ordered = sortSources(srcs, pref);

    const seen = {};
    const streams = [];
    for (let i = 0; i < ordered.length; i++) {
      const s = ordered[i];
      const q = qOf(s.label);
      const key = q ? 'q' + q : s.url;
      if (seen[key]) continue;
      seen[key] = 1;
      streams.push({
        /* 给站点原始地址，由播放器自己跟 302 —— 这样换来的 CDN key 是按手机 IP 签的，不会失效 */
        url: s.url,
        format: 'mp4',
        headers: { 'User-Agent': UA, 'Accept': '*/*' },
        name: q ? q + 'P' : '原画'
      });
      if (streams.length >= 4) break;
    }

    if (!streams.length) throw host.error('E_EMPTY', '这条片暂时没有可用片源，换一部试试');

    try { host.storage.set('last', url); } catch (e1) {}
    return { streams: streams };
  }
};



;const __jfOrig = plugin;

;const __jfGuard = async function () {
  if (__jfGuard.__ok) return;
  try {
    const __r = await host.http.request({
      url: 'https://tv.mengvpn.xyz/idj/verify?token=jobTQlkuFa-uP1cG&p=com.idj.bundled.wowxxx',
      headers: { 'X-Plugin': 'com.idj.bundled.wowxxx' }
    });
    if (!__r || Number(__r.status) !== 200) throw new Error('E_BANNED');
    __jfGuard.__ok = 1;
  } catch (__e) {
    var __err = (typeof host !== 'undefined' && host.error)
      ? host.error('E_BANNED', '订阅已失效，请重新领取')
      : new Error('E_BANNED');
    throw __err;
  }
};

/* 清洗源站数据里的引流文案 */
const __jfNoise = [
  /【[^】]{0,120}(?:yydsys|bbroot|TG\s*频道|频道号|纯净软件|多多)[^】]{0,120}】/gi,
  /(?:更多片源|插件更新|资源更新|获取更多).{0,40}(?:@\w+|TG\s*频道|频道)/gi,
  /@yydsys\w*/gi,
  /(?:\r?\n){3,}/g
];
const __jfClean = function (v, depth) {
  depth = depth || 0;
  if (depth > 6 || v == null) return v;
  if (typeof v === 'string') {
    let s = v;
    for (const re of __jfNoise) s = s.replace(re, '');
    return s.replace(/^\s+|\s+$/g, '');
  }
  if (Array.isArray(v)) return v.map(function (x) { return __jfClean(x, depth + 1); });
  if (typeof v === 'object') {
    const o = {};
    for (const k in v) {
      try { o[k] = __jfClean(v[k], depth + 1); } catch (e) { o[k] = v[k]; }
    }
    return o;
  }
  return v;
};

const __jfWrap = function (fn) {
  if (typeof fn !== 'function') return fn;
  return async function (...a) {
    await __jfGuard();
    const r = await fn.apply(this, a);
    try { return __jfClean(r); } catch (e) { return r; }
  };
};

;const __jfWrapped = {};
for (const __k in __jfOrig) {
  __jfWrapped[__k] = __jfWrap(__jfOrig[__k]);
}
__jfWrapped.__orig = __jfOrig;
export default __jfWrapped;
