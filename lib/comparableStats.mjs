// Chapter 08 compares a declared market population. Chapter 09 keeps the
// stricter, independently recomputed net-price cohort in calculateTransactions.
const positive = x => Number.isFinite(x) && x > 0;
const sum = a => a.reduce((n, x) => n + x, 0);
// Do not round across an integer display boundary before Excel formats the value.
const rounded = n => {
  const v = Math.round(n * 10000) / 10000;
  return Math.round(v) === Math.round(n) ? v : n;
};
const key = row => String(row?.id ?? '').trim();
const is591 = value => {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && u.hostname === 'market.591.com.tw'
      && /^\/\d+\/price\/?$/.test(u.pathname);
  } catch { return false; }
};

// A multi-storey sale is one transaction. Never count only its upper floor.
// Accept the transfer-floor field or a standalone 591 floor line, not addresses,
// amounts, dates, "11樓", floor plans, parking levels or total storeys.
function hasGroundLevel(value) {
  const text = String(value ?? '').normalize('NFKC').trim().replace(/[ \t]/g,'');
  return /^(?:地上)?(?:第)?(?:1|一)(?:(?:樓|層|F)(?:$|[、,及和至~+/-])|[、,及和至~+/-]|$)/i.test(text)
    || /[、,及和至~+/-](?:地上)?(?:第)?(?:1|一)(?:樓|層|F)?(?:$|[、,及和至~+/-])/i.test(text);
}

export function includesFirstFloor(row) {
  if (!row) return false;
  if (row.floor === 1 || row?.includes_first_floor === true) return true;
  if (Array.isArray(row?.floors) && row.floors.some(hasGroundLevel)) return true;
  if ([row?.floor_text,row?.transfer_floor,row?.floor].some(hasGroundLevel)) return true;
  return String(row?.raw_value ?? '').split(/\r?\n/).some(line=>{
    const floorLine=line.trim().normalize('NFKC');
    return /^(?:地上)?[第\d一二三四五六七八九十百、,樓層F及和至~+\/ -]+(?:樓|層|F)$/i.test(floorLine)
      && hasGroundLevel(floorLine);
  });
}

export function comparablePopulation(group, audit) {
  const { transactions, market_scope: scope } = group;
  const selection = scope.source_basis ?? (group.filtered_591 ? '591' : 'official');
  const platform = selection === '591';
  const errors = [], warnings = [];
  const indexed = new Map(), excluded = new Map(audit.excluded.map(e => [e.index,e.reasons]));
  const homes = [], parking = [], counted = [];
  let complete = audit.population_complete && !audit.errors.length;
  if (!['591','official'].includes(selection)) errors.push('未支援的統計來源');
  // Resolve project, dates, status and identity before applying either price filter.
  transactions.forEach((row,i) => {
    const reasons = excluded.get(i) || [];
    if (reasons.some(x => /重複交易|不在統計期間|建案不符|交易類型不符/.test(x))) return;
    if (['cancelled','corrected'].includes(row?.status)) return;
    if (reasons.some(x => /缺少交易識別碼|日期無效|跨越統計邊界|缺少可追溯|狀態不明/.test(x))) {
      complete = false;
      return;
    }
    if (row?.status === 'valid') indexed.set(key(row),row);
  });
  const accepted = new Map(audit.accepted.map(t => [key(t),t]));
  const page = group.filtered_591;
  const rows = platform ? page?.rows : [...indexed.values()];
  if (platform && (!is591(page?.url) || !Array.isArray(rows) || page.count !== rows.length
        || page.pagination_complete !== true || rows.length > 2000)) complete = false;
  if (platform && page?.url && is591(page.url)) {
    const params = new URL(page.url).searchParams;
    const year = params.get('year'), type = params.get('trans_type');
    if (year && (!/^\d{3,4}$/.test(year) || ![scope.date_from,scope.date_to].every(d =>
        Number(d?.slice?.(0,4)) === Number(year) + (year.length === 3 ? 1911 : 0))))
      errors.push('591年度和統計期間不符');
    if (type && type !== (scope.market_type === 'presale' ? '2' : '1')) errors.push('591交易類型不符');
  }
  const ids = new Set(), removed = new Map(), unresolved = new Set();
  // Keep original page membership even for sales removed by our stricter check.
  // Full-period mode may extend the population, but may not bypass this check.
  const all = scope.count_basis === 'all_valid';
  function eligible(row, item) {
    const reasons = [];
    if (includesFirstFloor(row) || includesFirstFloor(item)) reasons.push('一樓或含一樓連層');
    if (row.special === true || item?.special === true) reasons.push('特殊交易');
    if (reasons.length) { removed.set(key(row),reasons); return false; }
    if (!Number.isInteger(row.floor) || row.floor === 0 || row.special !== false) {
      unresolved.add(key(row));
      return false;
    }
    return true;
  }
  if (complete && !errors.length) for (const item of rows) {
    const id = key(item), row = indexed.get(id);
    if (!row || ids.has(id) || (platform && (row.date !== item.date || row.use !== item.use))) {
      errors.push('指定清單交易重複或與本案日期、用途、識別碼不符');
      break;
    }
    ids.add(id);
    if (!eligible(row,platform?item:null)) continue;
    counted.push(id);
    if (row.use !== '住宅' || row.special !== false || !Number.isFinite(row.floor) || row.floor < 2) continue;
    const price = platform ? item.unit_price_591 : accepted.get(id)?.calculated_unit_price;
    const spaces = row.parking_spaces;
    const amount = platform ? item.parking_price_591 : row.parking_price_wan;
    if (platform) {
      const raw = String(item.raw_value || '').replace(/,/g,'');
      const unit = raw.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*萬(?:元)?\s*[／/]\s*坪/);
      const car = raw.match(/(?:^|\n)\s*(\d+(?:\.\d+)?)\s*萬(?:元)?\s*\n\s*車位/);
      if ((positive(price) && Number(unit?.[1]) !== price) ||
          (positive(amount) && (Number(car?.[1]) !== amount || spaces < 1)) ||
          (item.parking_spaces != null && spaces !== item.parking_spaces) ||
          (item.parking_type && row.parking_type && item.parking_type !== row.parking_type)) {
        errors.push(id+' 的平台單價、車價或位數與明細不符');
        continue;
      }
    }
    if (positive(price)) homes.push({id,price});
    const type = row.parking_type || (platform && item.parking_type);
    if (typeof type === 'string' && type.trim() && positive(amount) && Number.isSafeInteger(spaces)
        && spaces > 0 && (!positive(row.total_price_wan) || amount < row.total_price_wan))
      parking.push({id,type,amount,spaces});
  }
  if (all && platform && complete && !errors.length) {
    for (const [id,row] of indexed) if (!ids.has(id) && eligible(row)) counted.push(id);
  }
  if (!complete) warnings.push('成交清單或指定分頁尚未讀齊，不能列為零成交');
  if (unresolved.size) {
    complete = false;
    warnings.push('移轉樓層或特殊交易註記未確認，期間統計待複核');
  }
  if (platform) warnings.push('指定591列示價格，保留官方拆價差異及原始來源');
  if (scope.count_basis && !['all_valid','selected'].includes(scope.count_basis)) errors.push('成交範圍不明');
  const ok = complete && !errors.length;
  const avg = !homes.length ? null : platform ? rounded(sum(homes.map(h=>h.price))/homes.length) : audit.average_unit_price;
  return {basis:selection, count_basis:all?'all_valid':'selected', complete:ok, errors,warnings,
    transaction_count:ok?counted.length:null, selected_count:ok?ids.size:null,
    before_filter_count:ok?(all?indexed.size:ids.size):null,
    excluded_count:ok?removed.size:null,
    filter_exclusions:[...removed].map(([id,reasons])=>({id,reasons})),
    unresolved_ids:[...unresolved],
    housing_count:ok?homes.length:null, unit_mean:ok?avg:null,
    transaction_ids:ok?counted:[], homes:ok?homes:[], parking:ok?parking:[]};
}

export function parkingStats(owner, type='坡道平面') {
  const samples = owner?.parking.filter(t => t.type === type) || [];
  const spaces = sum(samples.map(t=>t.spaces));
  return {spaces,mean:spaces?rounded(sum(samples.map(t=>t.amount))/spaces):null};
}
