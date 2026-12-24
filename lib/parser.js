(function (root) {
  function lib() {
    return root.RSSLib || {};
  }

  function decodeEntities(str) {
    if (str == null) return '';
    return String(str).replace(/&(#x?[0-9a-fA-F]+|lt|gt|amp|quot|apos|nbsp);/g, function (m, g) {
      switch (g) {
        case 'lt': return '<';
        case 'gt': return '>';
        case 'amp': return '&';
        case 'quot': return '"';
        case 'apos': return "'";
        case 'nbsp': return '\u00a0';
        default: {
          if (g[0] === '#') {
            const code = g[1] === 'x' || g[1] === 'X'
              ? parseInt(g.slice(2), 16)
              : parseInt(g.slice(1), 10);
            if (!isNaN(code)) {
              try { return String.fromCodePoint(code); } catch (e) { return m; }
            }
          }
          return m;
        }
      }
    });
  }

  function stripCdata(str) {
    if (str == null) return '';
    return String(str).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  }

  function cleanText(str) {
    return decodeEntities(stripCdata(str)).trim();
  }

  const PREFIX = '(?:[\\w.-]+:)?';

  const MAX_FEED_BYTES = 2 * 1024 * 1024;

  function clampFeedInput(xml) {
    const text = String(xml == null ? '' : xml);
    return text.length > MAX_FEED_BYTES ? text.slice(0, MAX_FEED_BYTES) : text;
  }

  function truncateToItemBoundary(text, isAtom) {
    if (text.length <= MAX_FEED_BYTES) return text;
    const cut = text.slice(0, MAX_FEED_BYTES);
    const closeRe = new RegExp('<\\/' + PREFIX + (isAtom ? 'entry' : 'item') + '>', 'gi');
    let last = -1;
    let m;
    while ((m = closeRe.exec(cut)) !== null) last = m.index + m[0].length;
    return last > 0 ? cut.slice(0, last) : cut;
  }

  function countMatches(str, re) {
    const m = str.match(re);
    return m ? m.length : 0;
  }

  function itemsBalanced(text, isAtom) {
    const local = isAtom ? 'entry' : 'item';
    const open = countMatches(text, new RegExp('<' + PREFIX + local + '[\\s>]', 'gi'));
    const close = countMatches(text, new RegExp('<\\/' + PREFIX + local + '>', 'gi'));
    return open === close;
  }

  const firstTagCache = new Map();
  function firstTagRe(localName) {
    let re = firstTagCache.get(localName);
    if (!re) {
      re = new RegExp('<' + PREFIX + localName + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + PREFIX + localName + '>', 'i');
      firstTagCache.set(localName, re);
    }
    return re;
  }

  function firstTag(block, localName) {
    const m = block.match(firstTagRe(localName));
    return m ? m[1] : '';
  }

  const attrCache = new Map();
  function attrOfRe(localName, attr) {
    const key = localName + '\u0000' + attr;
    let re = attrCache.get(key);
    if (!re) {
      re = new RegExp('<' + PREFIX + localName + '\\b[^>]*\\b' + attr + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')', 'gi');
      attrCache.set(key, re);
    }
    return re;
  }

  function attrOf(block, localName, attr) {
    const re = attrOfRe(localName, attr);
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(block)) !== null) {
      return m[2] != null ? m[2] : (m[3] != null ? m[3] : '');
    }
    return '';
  }

  function atomLink(block) {
    const re = new RegExp('<' + PREFIX + 'link\\b([^>]*)>', 'gi');
    const links = [];
    let m;
    while ((m = re.exec(block)) !== null) {
      const attrs = m[1];
      const hrefM = attrs.match(/\bhref\s*=\s*("([^"]*)"|'([^']*)')/i);
      const relM = attrs.match(/\brel\s*=\s*("([^"]*)"|'([^']*)')/i);
      const href = hrefM ? (hrefM[2] != null ? hrefM[2] : hrefM[3]) : '';
      const rel = relM ? (relM[2] != null ? relM[2] : relM[3]) : '';
      if (href) links.push({ href, rel });
    }
    if (!links.length) return '';
    const alt = links.find(l => l.rel === 'alternate' || l.rel === '');
    return decodeEntities((alt || links[0]).href).trim();
  }

  function toText(html) {
    const decoded = decodeEntities(stripCdata(html));
    const noTags = decoded.replace(/<[^>]*>/g, ' ');
    return noTags.replace(/\s+/g, ' ').trim();
  }

  function toTime(raw, fallback) {
    if (!raw) return fallback;
    const d = new Date(raw);
    return isNaN(d.getTime()) ? fallback : d.getTime();
  }

  function parseFeed(xml, fetchedAt) {
    let text = String(xml == null ? '' : xml);
    const head = clampFeedInput(text)
      .replace(/^\uFEFF/, '')
      .replace(/^(?:\s*<\?[\s\S]*?\?>|\s*<!--[\s\S]*?-->|\s)+/, '');
    const isRss = /<(\w+:)?rss[\s>]/i.test(text) && new RegExp('^<' + PREFIX + 'rss[\\s>]', 'i').test(head);
    const isFeed = /<(\w+:)?feed[\s>]/i.test(text) && new RegExp('^<' + PREFIX + 'feed[\\s>]', 'i').test(head);
    const isRdf = /<(\w+:)?rdf:RDF[\s>]/i.test(text);
    if (!isRss && !isFeed && !isRdf) {
      throw new Error('not_feed');
    }

    const isAtom = isFeed && !isRss;

    text = truncateToItemBoundary(text, isAtom);

    if (!itemsBalanced(text, isAtom)) {
      throw new Error('not_feed');
    }

    const withoutItems = text.replace(isAtom
      ? /<(\w+:)?entry[\s>][\s\S]*?<\/(\w+:)?entry>/gi
      : /<(\w+:)?item[\s>][\s\S]*?<\/(\w+:)?item>/gi, '');
    const feedTitle = cleanText(firstTag(withoutItems, 'title'));
    const feedDescription = isAtom
      ? toText(firstTag(withoutItems, 'subtitle'))
      : toText(firstTag(withoutItems, 'description'));

    const channelDateRaw = isAtom
      ? (firstTag(withoutItems, 'updated') || firstTag(withoutItems, 'published'))
      : (firstTag(withoutItems, 'pubDate') || firstTag(withoutItems, 'lastBuildDate') || firstTag(withoutItems, 'dc:date'));
    const channelDate = toTime(stripCdata(channelDateRaw).trim(), fetchedAt);

    let feedIcon = '';
    let feedSiteUrl = '';
    if (isAtom) {
      feedIcon = cleanText(firstTag(withoutItems, 'logo')) || cleanText(firstTag(withoutItems, 'icon'));
      feedSiteUrl = atomLink(withoutItems);
    } else {
      const imageBlock = (withoutItems.match(/<(\w+:)?image[\s>][\s\S]*?<\/(\w+:)?image>/i) || [])[0] || '';
      feedIcon = imageBlock ? cleanText(firstTag(imageBlock, 'url')) : '';
      const withoutImage = withoutItems.replace(/<(\w+:)?image[\s>][\s\S]*?<\/(\w+:)?image>/i, '');
      const withoutSelfClosing = withoutImage.replace(/<(\w+:)?[^>]*\/>/g, '');
      feedSiteUrl = cleanText(firstTag(withoutSelfClosing, 'link'));
    }

    const articles = [];
    const itemRe = isAtom ? /<(\w+:)?entry[\s>][\s\S]*?<\/(\w+:)?entry>/gi : /<(\w+:)?item[\s>][\s\S]*?<\/(\w+:)?item>/gi;
    const blocks = text.match(itemRe) || [];

    for (const block of blocks) {
      const title = cleanText(firstTag(block, 'title'));
      const guid = cleanText(firstTag(block, 'id')) || cleanText(firstTag(block, 'guid'));
      let link;
      let rawDate;

      if (isAtom) {
        link = atomLink(block);
        rawDate = firstTag(block, 'published') || firstTag(block, 'updated');
      } else {
        link = cleanText(firstTag(block, 'link'));
        if (!link) link = decodeEntities(attrOf(block, 'item', 'rdf:about')).trim();
        rawDate = firstTag(block, 'pubDate') || firstTag(block, 'dc:date') || firstTag(block, 'date');
      }

      const pubDate = toTime(stripCdata(rawDate).trim(), channelDate);
      const id = lib().makeArticleId({ guid, link, title, pubDate });

      const rawSummary = isAtom
        ? (firstTag(block, 'summary') || firstTag(block, 'content'))
        : firstTag(block, 'description');
      const summary = toText(rawSummary).slice(0, 400);

      articles.push({ id, title, link, pubDate, summary });
    }

    const counts = new Map();
    for (const a of articles) counts.set(a.id, (counts.get(a.id) || 0) + 1);
    for (const a of articles) {
      if (counts.get(a.id) > 1) {
        a.id = lib().djb2(String(a.title || '') + '|' + String(a.pubDate || 0));
      }
    }

    return { title: feedTitle, description: feedDescription, icon: feedIcon, siteUrl: feedSiteUrl, articles };
  }

  const exported = { decodeEntities, parseFeed, clampFeedInput, itemsBalanced, MAX_FEED_BYTES };
  root.RSSLib = Object.assign(root.RSSLib || {}, exported);
  if (typeof module !== 'undefined' && module.exports) module.exports.RSSLib = root.RSSLib;
})(typeof globalThis !== 'undefined' ? globalThis : this);
