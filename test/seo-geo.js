'use strict';
// SEO 與 GEO 守門：確認官網、llms.txt、sitemap.xml、隱私權政策與 Chrome 商店 manifest
// 符合字元上限、結構化資料合法、雙向連結齊全且沒有誤植學校名稱。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const manifest = JSON.parse(read('extension/manifest.json'));
assert.ok(manifest.name.length <= 75, `manifest.name 超過 75 字元：${manifest.name.length}`);
assert.ok(manifest.short_name.length <= 12, `manifest.short_name 超過 12 字元：${manifest.short_name.length}`);
assert.ok(manifest.description.length <= 132, `manifest.description 超過 132 字元：${manifest.description.length}`);
assert.match(manifest.name, /公文自動填入小幫手/);
assert.match(manifest.description, /無障礙/);
assert.match(manifest.description, /自然人憑證 PIN 碼/);
// 防範 Chrome 商店 Yellow Argon（關鍵字堆疊退件）：名稱不可堆疊分隔符號與多項功能列舉
assert.ok(!/[｜|]/.test(manifest.name), 'manifest.name 不應使用分隔線堆疊功能關鍵字（易觸發 Yellow Argon）');
assert.ok((manifest.name.match(/[、／/]/g) || []).length === 0, 'manifest.name 不應包含頓號或斜線清單');

const storeListingPath = path.join(ROOT, 'docs', 'store', '商店上架資料.md');
if (fs.existsSync(storeListingPath)) {
  const listingDoc = fs.readFileSync(storeListingPath, 'utf8');
  const m = listingDoc.match(/```text\r?\n([\s\S]*?)\r?\n```/);
  assert.ok(m, '商店上架資料.md 缺少 ```text 說明區塊');
  const storeDesc = m[1];
  assert.ok(!/(?:[^、\s]{1,6}[／/]){3,}/.test(storeDesc), '商店說明不可含 4 項以上連續斜線關鍵字列舉（Yellow Argon）');
  assert.ok(!/(?:[^、\s]{1,6}、){4,}/.test(storeDesc), '商店說明不可含 5 項以上連續頓號關鍵字列舉（Yellow Argon）');
}

const indexHtml = read('docs/site/index.html');
assert.match(indexHtml, /<link rel="canonical" href="https:\/\/cagoooo\.github\.io\/tw-school-gongwen-autofill\/">/);
assert.match(indexHtml, /href="simulator\/"/);
assert.match(indexHtml, /https:\/\/chromewebstore\.google\.com\/detail\/mgngigfchifffeiajgekeeadcoglcfbe/);
assert.match(indexHtml, /https:\/\/cagoooo\.github\.io\/Akai\/tool\/156\//);
assert.match(indexHtml, /https:\/\/cagoooo\.github\.io\/Akai\/blog\/gongwen-autofill-156-tw-school-open-source\//);
assert.match(indexHtml, /https:\/\/cagoooo\.github\.io\/Akai\//);

const ldMatch = indexHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
assert.ok(ldMatch, 'docs/site/index.html 缺少 JSON-LD');
const ld = JSON.parse(ldMatch[1]);
const graph = ld['@graph'] || [];
const app = graph.find((n) => n['@type'] === 'SoftwareApplication');
const faq = graph.find((n) => n['@type'] === 'FAQPage');
assert.ok(app, 'JSON-LD 缺少 SoftwareApplication');
assert.match(app.softwareVersion, /^\d+\.\d+\.\d+$/, '官網 JSON-LD 版本號格式應為 X.Y.Z');
assert.ok(faq && Array.isArray(faq.mainEntity) && faq.mainEntity.length >= 7, 'JSON-LD 至少應有 7 題 FAQ');
for (const item of faq.mainEntity) {
  assert.ok(indexHtml.includes(item.name), '官網可見區塊缺少對應 FAQ：' + item.name);
}

const llms = read('docs/site/llms.txt');
assert.match(llms, /https:\/\/cagoooo\.github\.io\/tw-school-gongwen-autofill\//);
assert.match(llms, /https:\/\/cagoooo\.github\.io\/tw-school-gongwen-autofill\/simulator\//);
assert.match(llms, /https:\/\/cagoooo\.github\.io\/Akai\/tool\/156\//);
assert.match(llms, /桃園市龍潭區石門國民小學/);

const sitemap = read('docs/site/sitemap.xml');
assert.match(sitemap, /<loc>https:\/\/cagoooo\.github\.io\/tw-school-gongwen-autofill\/<\/loc>/);
assert.match(sitemap, /<loc>https:\/\/cagoooo\.github\.io\/tw-school-gongwen-autofill\/simulator\/<\/loc>/);
assert.match(sitemap, /<loc>https:\/\/cagoooo\.github\.io\/tw-school-gongwen-autofill\/privacy-policy\.html<\/loc>/);

const privacy = read('docs/store/privacy-policy.html');
assert.match(privacy, /https:\/\/cagoooo\.github\.io\/tw-school-gongwen-autofill\/privacy-policy\.html/);
assert.match(privacy, /桃園市龍潭區石門國民小學/);

for (const rel of ['docs/site/index.html', 'docs/site/llms.txt', 'docs/site/sitemap.xml', 'docs/store/privacy-policy.html', 'README.md']) {
  assert.ok(!read(rel).includes('\u65b0\u660e'), `${rel} 不得誤植學校名稱`);
}

console.log(`✓ SEO／GEO 檢查通過（manifest v${manifest.version}、官網 ${faq.mainEntity.length} 題 FAQ、llms.txt、sitemap.xml）`);
