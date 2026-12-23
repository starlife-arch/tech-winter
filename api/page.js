const fs = require('fs');
const path = require('path');
const { db } = require('./_lib');

// Serves the store page for /products/... and /categories/... with that page's own title, description,
// share preview (og tags), structured data and a plain-text copy, so Google and WhatsApp/Facebook see real content.
const SITE = () => (process.env.SITE_URL || 'https://www.winterfell.co.ke').replace(/\/$/, '');
let template = null;
const getTemplate = () => template || (template = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8'));

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const text = (s) => String(s == null ? '' : s).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const slugify = (v) => String(v || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
const urlFor = (kind, item) => SITE() + '/' + kind + '/' + slugify(item.name) + '--' + encodeURIComponent(String(item.id));
const jsonLd = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

function idFromSlug(raw) {
  let s = String(raw || ''); try { s = decodeURIComponent(s); } catch (e) {}
  const i = s.lastIndexOf('--');
  return i < 1 || i === s.length - 2 ? null : s.slice(i + 2);
}

async function find(collection, id) {
  const store = db();
  const byDoc = await store.collection(collection).doc(id).get();
  if (byDoc.exists) return { id: byDoc.data().id || byDoc.id, ...byDoc.data() };
  const q = await store.collection(collection).where('id', '==', id).limit(1).get();
  return q.empty ? null : { id: q.docs[0].data().id || q.docs[0].id, ...q.docs[0].data() };
}

function inject(html, { title, description, url, image, type, ld, body, status }) {
  html = html
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/\s*<meta name="description"[^>]*>/i, '')
    .replace(/\s*<meta name="robots"[^>]*>/i, '')
    .replace(/\s*<link rel="canonical"[^>]*>/i, '')
    .replace(/\s*<meta (?:property="og:[^"]+"|name="twitter:[^"]+")[^>]*>/gi, '');
  const head = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}">`,
    `<meta name="robots" content="${status === 404 ? 'noindex' : 'index,follow,max-image-preview:large'}">`,
    `<link rel="canonical" href="${esc(url)}">`,
    `<meta property="og:site_name" content="Winterfell Technologies">`,
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    image ? `<meta property="og:image" content="${esc(image)}">` : '',
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(description)}">`,
    image ? `<meta name="twitter:image" content="${esc(image)}">` : '',
    ld ? `<script type="application/ld+json" id="dynamicSeoJsonLd">${jsonLd(ld)}</script>` : '',
  ].filter(Boolean).join('\n  ');
  html = html.replace(/<\/head>/i, '  ' + head + '\n</head>');
  if (body) html = html.replace(/<body[^>]*>/i, (m) => m + '\n<noscript>' + body + '</noscript>');
  return html;
}

function productPage(p, cat) {
  const name = text(p.name) || 'Product', brand = text(p.brand);
  const description = clip(text(p.description) || `${name}${brand ? ' by ' + brand : ''} at Winterfell Technologies in Juja, Kenya. Contact us to confirm current price and availability.`, 160);
  const url = urlFor('products', p);
  const images = (Array.isArray(p.images) && p.images.length ? p.images : p.image ? [p.image] : []).filter((x) => /^https?:/.test(x));
  const prices = (Array.isArray(p.variants) ? p.variants.map((v) => Number(v.price)) : []).filter((v) => v > 0);
  if (Number(p.price) > 0) prices.push(Number(p.price));
  const low = prices.length ? Math.min(...prices) : null;
  const schema = { '@context': 'https://schema.org', '@type': 'Product', name, description, url };
  if (images.length) schema.image = images;
  if (brand) schema.brand = { '@type': 'Brand', name: brand };
  if (low !== null) schema.offers = { '@type': 'Offer', url, priceCurrency: 'KES', price: low, availability: 'https://schema.org/InStock', seller: { '@type': 'Organization', name: 'Winterfell Technologies' } };
  const crumbs = [{ n: 'Home', u: SITE() + '/' }];
  if (cat) crumbs.push({ n: text(cat.name), u: urlFor('categories', cat) });
  crumbs.push({ n: name, u: url });
  const ld = [schema, { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.n, item: c.u })) }];
  const body = `<h1>${esc(name)}</h1>${brand ? `<p>Brand: ${esc(brand)}</p>` : ''}${low !== null ? `<p>From KES ${low.toLocaleString('en-KE')}</p>` : ''}<p>${esc(text(p.description) || description)}</p>${cat ? `<p><a href="${esc(urlFor('categories', cat))}">More in ${esc(text(cat.name))}</a></p>` : ''}<p><a href="/">Winterfell Technologies, Juja, Kenya</a></p>`;
  return { title: `${name}${brand ? ' | ' + brand : ''} in Juja, Kenya | Winterfell Technologies`, description, url, image: images[0], type: 'product', ld, body };
}

function categoryPage(c, products) {
  const name = text(c.name) || 'Products';
  const url = urlFor('categories', c);
  const description = clip(`Browse ${name} at Winterfell Technologies in Juja, Kenya. View products and contact us to confirm current prices and availability.`, 160);
  const ld = [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: `${name} | Winterfell Technologies`, description, url,
    ...(products.length ? { mainEntity: { '@type': 'ItemList', itemListElement: products.slice(0, 100).map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: text(p.name), url: urlFor('products', p) })) } } : {}) }];
  const body = `<h1>${esc(name)}</h1><ul>${products.slice(0, 100).map((p) => `<li><a href="${esc(urlFor('products', p))}">${esc(text(p.name))}</a></li>`).join('')}</ul><p><a href="/">Winterfell Technologies, Juja, Kenya</a></p>`;
  return { title: `${name} in Juja, Kenya | Winterfell Technologies`, description, url, type: 'website', ld, body };
}

module.exports = async (req, res) => {
  let html;
  try { html = getTemplate(); }
  catch (e) { // could not read the page: let the browser-side fallback open the right page
    res.statusCode = 302; res.setHeader('Location', '/?__p=' + encodeURIComponent(String(req.url || '/').split('?')[0].replace(/^\/api\/page.*/, '/'))); return res.end();
  }
  const send = (code, out) => { res.statusCode = code; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', code === 200 ? 'public, s-maxage=600, stale-while-revalidate=86400' : 'public, s-maxage=60'); return res.end(req.method === 'HEAD' ? undefined : out); };
  try {
    const kind = req.query.kind === 'categories' ? 'categories' : 'products';
    const id = idFromSlug(req.query.slug);
    let page = null;
    if (id) {
      if (kind === 'products') {
        const p = await find('products', id);
        if (p) { const c = p.category ? await find('collections', String(p.category)) : null; page = productPage(p, c); }
      } else {
        const c = await find('collections', id);
        if (c) { const snap = await db().collection('products').where('category', '==', String(c.id)).get(); page = categoryPage(c, snap.docs.map((d) => ({ id: d.data().id || d.id, ...d.data() }))); }
      }
    }
    if (!page) return send(404, inject(html, { title: 'Page not found | Winterfell Technologies', description: 'This page could not be found.', url: SITE() + '/', type: 'website', status: 404 }));
    return send(200, inject(html, page));
  } catch (e) {
    console.error(e);
    return send(200, html); // never break the store if the lookup fails
  }
};
