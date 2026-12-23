const { db } = require('./_lib');

const SITE = (process.env.SITE_URL || 'https://www.winterfell.co.ke').replace(/\/$/, '');
const escapeXml = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
}[c]));
const slugify = value => String(value || '')
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '') || 'item';
const urlFor = (kind, id, name) =>
  SITE + '/' + kind + '/' + slugify(name) + '--' + encodeURIComponent(String(id));

module.exports = async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).send('Method not allowed');
  }

  try {
    const store = db();
    const [productsSnap, categoriesSnap] = await Promise.all([
      store.collection('products').get(),
      store.collection('collections').get()
    ]);

    const urls = [];
    categoriesSnap.docs.forEach(doc => {
      const category = doc.data() || {};
      if (category.name) urls.push(urlFor('categories', category.id || doc.id, category.name));
    });
    productsSnap.docs.forEach(doc => {
      const product = doc.data() || {};
      if (product.name) urls.push(urlFor('products', product.id || doc.id, product.name));
    });

    const body = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      urls.map(url => '  <url><loc>' + escapeXml(url) + '</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>').join('\n') +
      '\n</urlset>';

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    if (req.method === 'HEAD') return res.status(200).end();
    return res.status(200).send(body);
  } catch (error) {
    console.error('Product sitemap generation failed:', error);
    return res.status(500).send('Could not generate catalogue sitemap');
  }
};
