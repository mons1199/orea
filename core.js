/* ORAE core: turns rows of the 일반음식점 인허가 CSV into compact records.
   Shared by the page (in-browser CSV loading) and the Node build script. */
(function (root) {
  'use strict';

  // EPSG:5174 — 보정계수 없는 Bessel 중부원점 TM (data.go.kr 명시 좌표계)
  var EPSG5174 = '+proj=tmerc +lat_0=38 +lon_0=127.0028902777778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel +units=m +no_defs +towgs84=-115.80,474.99,674.11,1.16,-2.31,-1.63,6.43';

  function norm(h) { return String(h || '').replace(/^﻿/, '').replace(/\s+/g, '').trim(); }

  // 헤더 이름이 데이터셋마다 조금씩 달라서 유연하게 찾는다.
  function mapHeader(headers) {
    var H = headers.map(norm);
    function find(test) { for (var i = 0; i < H.length; i++) if (test(H[i])) return i; return -1; }
    return {
      id: find(function (h) { return h === '관리번호' || h === 'MGTNO'; }),
      date: find(function (h) { return (h.indexOf('인허가일자') > -1 && h.indexOf('취소') < 0) || h === 'APVPERMYMD'; }),
      status: find(function (h) { return h === '영업상태명' || h === 'TRDSTATENM'; }),
      dstatus: find(function (h) { return h === '상세영업상태명' || h === 'DTLSTATENM'; }),
      name: find(function (h) { return h === '사업장명' || h === 'BPLCNM'; }),
      road: find(function (h) { return h.indexOf('도로명') > -1 && h.indexOf('주소') > -1 && h.indexOf('우편') < 0 || h === 'RDNWHLADDR'; }),
      jibun: find(function (h) { return (h.indexOf('소재지') > -1 && h.indexOf('주소') > -1) || h === '지번주소' || h === 'SITEWHLADDR'; }),
      phone: find(function (h) { return h === '소재지전화' || h === 'SITETEL' || h === '전화번호'; }),
      cat: find(function (h) { return h === '업태구분명' || h === 'UPTAENM'; }),
      x: find(function (h) { return /좌표정보.*x/i.test(h) || h === 'X'; }),
      y: find(function (h) { return /좌표정보.*y/i.test(h) || h === 'Y'; }),
      lat: find(function (h) { return h === '위도' || h === 'LAT'; }),
      lng: find(function (h) { return h === '경도' || h === 'LNG' || h === 'LON'; })
    };
  }

  function missing(m) {
    var need = { date: '인허가일자', status: '영업상태명', name: '사업장명' };
    var out = [];
    for (var k in need) if (m[k] < 0) out.push(need[k]);
    if (m.road < 0 && m.jibun < 0) out.push('주소');
    if ((m.x < 0 || m.y < 0) && (m.lat < 0 || m.lng < 0)) out.push('좌표');
    return out;
  }

  function ymd(v) {
    var d = String(v || '').replace(/[^0-9]/g, '').slice(0, 8);
    if (d.length !== 8) return 0;
    var n = +d;
    return n > 18000101 ? n : 0;
  }

  function guOf(addr) {
    var m = /서울(?:특별시|시)?\s+(\S+?구)(?:\s|$)/.exec(addr || '');
    return m ? m[1] : '';
  }

  /* opts: {proj4, cutoff (yyyymmdd int)}  returns record or null */
  function toRecord(row, m, opts) {
    var get = function (i) { return i < 0 ? '' : String(row[i] == null ? '' : row[i]).trim(); };
    var road = get(m.road), jibun = get(m.jibun);
    var addr = road || jibun;
    if (addr.indexOf('서울') !== 0) return null;
    var st = get(m.status) + ' ' + get(m.dstatus);
    if (st.indexOf('영업') < 0 && st.indexOf('정상') < 0) return null;
    if (st.indexOf('폐업') > -1 || st.indexOf('휴업') > -1 || st.indexOf('취소') > -1) return null;
    var date = ymd(get(m.date));
    if (!date || date > opts.cutoff) return null;
    var lat = NaN, lng = NaN;
    if (m.lat > -1 && m.lng > -1 && get(m.lat)) { lat = +get(m.lat); lng = +get(m.lng); }
    else {
      var x = parseFloat(get(m.x)), y = parseFloat(get(m.y));
      if (isFinite(x) && isFinite(y) && x > 0 && y > 0) {
        var p = opts.proj4(EPSG5174, 'EPSG:4326', [x, y]);
        lng = p[0]; lat = p[1];
      }
    }
    var ok = lat > 37.4 && lat < 37.72 && lng > 126.75 && lng < 127.2;
    return {
      id: get(m.id),
      name: get(m.name),
      gu: guOf(road) || guOf(jibun),
      cat: get(m.cat) || '기타',
      date: date,
      lat: ok ? Math.round(lat * 1e5) : 0,
      lng: ok ? Math.round(lng * 1e5) : 0,
      road: road.replace(/^서울특별시\s*/, ''),
      jibun: jibun.replace(/^서울특별시\s*/, ''),
      tel: get(m.phone)
    };
  }

  // 체인·지점으로 보이는 이름: 인허가일자가 예전 가게의 것을 이어받았을 가능성이 크다
  var BRANDS = ['맘스터치','둘둘치킨','처갓집','본죽','홍콩반점','훌랄라','bbq','비비큐','bhc','교촌','네네치킨','굽네','페리카나','멕시카나','호식이','또래오래','김밥천국','롯데리아','맥도날드','버거킹','kfc','놀부','원할머니','새마을식당','한신포차','역전할머니','투다리','치킨매니아','60계','노랑통닭','지코바','피자헛','도미노','미스터피자','아웃백','빕스','스타벅스','이디야','김가네','고봉민','명륜진사','하남돼지','백채김치찌개','한솥','본도시락','신전떡볶이','엽기떡볶이','죠스떡볶이','청년다방','봉구스','서브웨이','파리바게뜨','뚜레쥬르','배스킨','던킨','설빙','쥬씨','메가커피','컴포즈','빽다방','더벤티','역전우동','홍루이젠','봉추찜닭','두끼','본가','채선당','샤브향','유가네','미스터보쌈','원할머니보쌈','장충동왕족발','가장맛있는족발','bhc치킨','깐부치킨','호치킨','순살만공격','땅땅치킨','치킨플러스','꾸브라꼬','오븐마루','피자스쿨','피자마루','반올림피자','크린토피아'];
  function isChain(name) {
    var n = String(name || '').toLowerCase().replace(/\s+/g, ' ').trim();
    var flat = n.replace(/\s/g, '');
    for (var i = 0; i < BRANDS.length; i++) if (flat.indexOf(BRANDS[i]) > -1) return true;
    var last = n.split(' ').pop();
    if (/(반점|본점|주점|상점|매점|시점|관점)$/.test(last)) return false;
    if (/\(.*점\)$/.test(n)) return true;
    if (n.indexOf(' ') > -1 && /..점$/.test(last)) return true;
    return /(\d+동|역|동|로|가|사거리|입구)점$/.test(flat);
  }

  /* records -> compact dataset shared by page and data.json */
  function pack(recs, meta) {
    var gus = [], cats = [], gi = {}, ci = {};
    recs.sort(function (a, b) { return a.date - b.date; });
    var rows = recs.map(function (r) {
      if (!(r.gu in gi)) { gi[r.gu] = gus.length; gus.push(r.gu); }
      if (!(r.cat in ci)) { ci[r.cat] = cats.length; cats.push(r.cat); }
      return [r.id, r.name, gi[r.gu], ci[r.cat], r.date, r.lat, r.lng, r.road, r.road && r.jibun ? r.jibun : (r.road ? '' : r.jibun), r.tel, isChain(r.name) ? 1 : 0];
    });
    return { v: 1, meta: meta, gu: gus, cat: cats, rows: rows };
  }

  var api = { isChain: isChain, EPSG5174: EPSG5174, mapHeader: mapHeader, missing: missing, toRecord: toRecord, pack: pack, ymd: ymd };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.OraeCore = api;
})(this);
