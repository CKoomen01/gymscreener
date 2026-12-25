// Myprotein.no: kosttilskudd fra produktkartet (sitemap), data fra JSON-LD på produktsiden.
// Den norske siden selger mest klær; bare et par titalls kosttilskudd er igjen.
import { stripHtml, decodeEntities, mapLimit, jsonLdBlocks } from '../core/util.js';

const KEEP = /\/p\/(sports-nutrition|vitamins)\//;

// Størrelsen står i overskriften, ikke i JSON-LD: «Cordyceps Capsules - 60 CAPSULES - 30servings - Naturell»
function sizeFromHeading(text, name) {
  const at = text.indexOf(`${name} - `);
  if (at < 0) return null;
  const m = text.slice(at + name.length, at + name.length + 60).match(/^ - (\d+(?:[.,]\d+)?)\s*(kg|g|capsules|tablets|gummies|softgels|sticks|servings)\b/i);
  if (!m) return null;
  return /servings/i.test(m[2]) ? null : `${m[1]} ${m[2].toLowerCase()}`;
}

export function parseProductPage(shop, url, html) {
  const group = jsonLdBlocks(html)
    .flatMap((b) => b['@graph'] || [b])
    .find((x) => x?.['@type'] === 'ProductGroup' || x?.['@type'] === 'Product');
  if (!group?.name || /workout plan/i.test(group.name)) return null;
  const list = group.hasVariant?.length ? group.hasVariant : [group];
  const body = stripHtml(html.replace(/<(header|nav|footer)[\s\S]*?<\/\1>/gi, ' '));
  const ni = body.search(/Nutritional Information|N(æ|ae)ringsinnhold/i);
  // Overskriften viser bare standardvarianten. Koster alle det samme, er det samme størrelse med ulik smak.
  const prices = new Set(list.map((v) => (Array.isArray(v.offers) ? v.offers[0] : v.offers)?.price));
  const heading = prices.size === 1 ? sizeFromHeading(stripHtml(html), decodeEntities(group.name)) : null;
  const variants = list.map((v) => {
    const offer = Array.isArray(v.offers) ? v.offers[0] : v.offers;
    const flavor = (v.additionalProperty || []).find((a) => /flavou?r|smak/i.test(a.name))?.value || null;
    const w = v.weight?.value ? `${v.weight.value} ${v.weight.unitText || 'g'}` : null;
    // Antall («60 kapsler») står bare i variantnavnet
    const rest = String(v.name || '').replace(group.name, ' ');
    const cnt = rest.match(/(\d{1,4})\s*(kapsler|capsules|tabletter|tablets|gummies|stk|pack)/i)?.[0] || null;
    return {
      id: String(v.sku || group.productGroupID),
      flavor: flavor ? decodeEntities(flavor) : null,
      size: w || cnt || heading,
      price: offer?.priceCurrency === 'NOK' ? Number(offer.price) : null,
      listPrice: null,
      ean: v.gtin13 || v.gtin || null,
      inStock: /InStock|LimitedAvailability/i.test(offer?.availability || ''),
      url: offer?.url || url,
    };
  });
  return {
    shop: shop.id,
    id: String(group.productGroupID || group.sku || url),
    url,
    // Merkenavnet («Myprotein») og interne koder i navnet ville forstyrret kategoriene
    name: decodeEntities(group.name).replace(/^(myprotein|myvitamins)\b[,\s]*/i, '').replace(/[\s,]*(\((ALT|WE|CEE|nb_NO)\)|\+(?= \()|,\s*ALT\b)/g, '').trim(),
    brand: group.brand?.name || 'Myprotein',
    shopCategory: 'Kosttilskudd',
    image: Array.isArray(group.image) ? group.image[0] : group.image || null,
    text: `${stripHtml(group.description || '')}\n${body.slice(0, 6000)}`,
    nutritionText: ni >= 0 ? body.slice(ni, ni + 2500) : '',
    shortDate: false,
    // Ulike priser uten oppgitt størrelse kan ikke skilles fra hverandre, og tas ut
    variants: variants.filter((v) => v.price > 0 && (v.size || list.length === 1)),
    refresh: { kind: 'page', url },
  };
}

export async function scan(shop, ctx) {
  const xml = await ctx.text(`${shop.url}/sitemap-product-0.xml.gz`);
  const urls = [...new Set([...(xml || '').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => decodeEntities(m[1])).filter((u) => KEEP.test(u)))];
  ctx.log(`${shop.id}: ${urls.length} produktsider`);
  const out = await mapLimit(urls, 3, async (u) => {
    const html = await ctx.text(u);
    return html ? parseProductPage(shop, u, html) : null;
  });
  return out.filter((x) => x?.variants.length);
}

export async function refresh(shop, raw, ctx) {
  const html = await ctx.text(raw.refresh.url);
  return html ? parseProductPage(shop, raw.refresh.url, html) : null;
}
