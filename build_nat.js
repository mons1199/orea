// 전국 일반음식점 CSV(UTF-8) → 시·도별 data/<코드>.json + data/index.json
const fs = require('fs');
const Papa = require('/tmp/pk/papaparse-5.4.1/package/papaparse.js');
const proj4 = require('/tmp/pk/proj4-2.11.0/package/dist/proj4.js');
const C = require('/home/claude/orea/core.js');
const [, , inp, outDir] = process.argv;

const SIDO = [
  ['11', '서울', /^서울/], ['26', '부산', /^부산/], ['27', '대구', /^대구/], ['28', '인천', /^인천/],
['30', '대전', /^대전/], ['31', '울산', /^울산/], ['36', '세종', /^세종/],
  ['41', '경기', /^경기/], ['51', '강원', /^강원/], ['43', '충북', /^충청북도|^충북/], ['44', '충남', /^충청남도|^충남/],
  ['52', '전북', /^전라북도|^전북/], ['46', '전남광주', /^전라남도|^전남|^광주광역시/], ['47', '경북', /^경상북도|^경북/], ['48', '경남', /^경상남도|^경남/],
  ['50', '제주', /^제주/],
];
const now = new Date(Date.now() + 9 * 3600e3), today = +now.toISOString().slice(0, 10).replace(/-/g, ''), cut = today - 100000;

function sidoOf(addr) { for (const s of SIDO) if (s[2].test(addr)) return s; return null; }
function sggOf(addr, sd) {
  const t = addr.split(/\s+/);
  if (sd[0] === '36') return '세종';
  const a = t[1] || '', b = t[2] || '';
  if (/시$/.test(a) && /구$/.test(b)) return `${a} ${b}`;
  return /(시|군|구)$/.test(a) ? a : '';
}
const strip = s => s.replace(/^\S+(특별시|광역시|특별자치시|특별자치도|도)\s*/, '');

let m = null, n = 0, kept = 0, by = {}, bad = { addr: 0, coord: 0 };
Papa.parse(fs.createReadStream(inp, 'utf8'), {
  skipEmptyLines: true,
  step(res) {
    const row = res.data;
    if (!m) { m = C.mapHeader(row); console.log('missing', C.missing(m)); return; }
    n++;
    const get = i => (i < 0 ? '' : String(row[i] == null ? '' : row[i]).trim());
    const st = get(m.status) + ' ' + get(m.dstatus);
    if (st.indexOf('영업') < 0 && st.indexOf('정상') < 0) return;
    if (/폐업|휴업|취소/.test(st)) return;
    const date = C.ymd(get(m.date));
    if (!date || date > cut) return;
    const road = get(m.road), jibun = get(m.jibun), addr = road || jibun;
    const sd = sidoOf(addr) || sidoOf(jibun);
    if (!sd) { bad.addr++; return; }
    let lat = 0, lng = 0;
    const x = parseFloat(get(m.x)), y = parseFloat(get(m.y));
    if (isFinite(x) && isFinite(y) && x > 0 && y > 0) {
      const p = proj4(C.EPSG5174, 'EPSG:4326', [x, y]);
      if (p[1] > 33 && p[1] < 38.7 && p[0] > 124.5 && p[0] < 131.9) { lat = Math.round(p[1] * 1e5); lng = Math.round(p[0] * 1e5); }
    }
    if (!lat) bad.coord++;
    const sgg = sggOf(road, sd) || sggOf(jibun, sd);
    const name = get(m.name);
    (by[sd[0]] = by[sd[0]] || []).push({ id: get(m.id), name, gu: sd[0] === '11' ? sgg : sd[0] === '46' ? `${/구$/.test(sgg) ? '광주' : '전남'} ${sgg}` : `${sd[1]} ${sgg}`.trim(), cat: get(m.cat) || '기타', date, lat, lng,
      road: strip(road), jibun: strip(jibun), tel: get(m.phone) });
    kept++;
  },
  complete() {
    fs.mkdirSync(outDir, { recursive: true });
    const index = { asOf: now.toISOString().slice(0, 10), source: '공공데이터포털 · 행정안전부 식품_일반음식점(전국)', sido: [] };
    for (const [code, short] of SIDO) {
      const recs = (by[code] || []).filter(r => !C.isChain(r.name));
      const pk = C.pack(recs, { sido: short });
      pk.rows.forEach(r => r.pop()); // chain flag (이미 제외)
      let s = 90, w = 180, nn = -90, e = -180, sl = 0, sg = 0, k = 0;
      const lats = recs.filter(r => r.lat).map(r => r.lat).sort((a, b) => a - b), lngs = recs.filter(r => r.lat).map(r => r.lng).sort((a, b) => a - b);
      const q = (a, f) => a[Math.floor(a.length * f)];
      // 섬·오류 좌표에 끌려가지 않게 0.5~99.5% 범위로 상자를 잡는다
      s = q(lats, .005); nn = q(lats, .995); w = q(lngs, .005); e = q(lngs, .995);
      const ages = {}; for (let a = 10; a <= 80; a += 5) ages[a] = recs.filter(r => r.date <= today - a * 10000).length;
      fs.writeFileSync(`${outDir}/${code}.json`, JSON.stringify(pk));
      index.sido.push({ code, name: short, n: recs.length, chains: (by[code] || []).length - recs.length, bbox: [s / 1e5, w / 1e5, nn / 1e5, e / 1e5], c: [q(lats, .5) / 1e5, q(lngs, .5) / 1e5], ages, gu: pk.gu.filter(Boolean).sort((a, b) => a.localeCompare(b, 'ko')) });
    }
    fs.writeFileSync(`${outDir}/index.json`, JSON.stringify(index));
    console.log({ rows: n, kept, bad }, index.sido.map(x => `${x.name}:${x.n}`).join(' '));
  },
});
