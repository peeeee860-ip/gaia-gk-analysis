// Two-sided 95% intervals. The Student-t CDF uses the regularized beta function.
const Z95 = 1.959963984540054;
const LANCZOS = [676.5203681218851,-1259.1392167224028,771.3234287776531,-176.6150291621406,12.5073432786869,-0.13857109526572012,9.984369578019572e-6,1.5056327351493116e-7];

export function wilson95(successes, known) {
  if (known <= 0 || successes < 0 || successes > known) return null;
  const p = successes / known, z2 = Z95 ** 2, scale = 1 + z2 / known;
  const center = (p + z2 / (2 * known)) / scale;
  const half = Z95 * Math.sqrt(p * (1 - p) / known + z2 / (4 * known ** 2)) / scale;
  return [successes === 0 ? 0 : center - half, successes === known ? 1 : center + half];
}

function logGamma(x) {
  const z = x - 1;
  const sum = LANCZOS.reduce((value, term, i) => value + term / (z + i + 1), 0.9999999999998099);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(sum);
}

function betaFraction(a, b, x) {
  const safe = value => Math.abs(value) < 1e-300 ? 1e-300 : value;
  let c = 1, d = 1 / safe(1 - (a + b) * x / (a + 1)), result = d;
  for (let m = 1; m <= 256; m++) {
    const even = 2 * m;
    const first = m * (b - m) * x / ((a + even - 1) * (a + even));
    const second = -(a + m) * (a + b + m) * x / ((a + even) * (a + even + 1));
    d = 1 / safe(1 + first * d);
    c = safe(1 + first / c);
    result *= d * c;
    d = 1 / safe(1 + second * d);
    c = safe(1 + second / c);
    const change = d * c;
    result *= change;
    if (Math.abs(change - 1) < 3e-14) return result;
  }
  return result;
}

function regularizedBeta(a, b, x) {
  if (x <= 0 || x >= 1) return x;
  const scale = Math.exp(logGamma(a+b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x));
  return x < (a + 1) / (a + b + 2)
    ? scale * betaFraction(a,b,x) / a
    : 1 - scale * betaFraction(b,a,1-x) / b;
}

const criticalValues = new Map();
export function tCritical95(df) {
  if (!Number.isInteger(df) || df < 1) return null;
  if (criticalValues.has(df)) return criticalValues.get(df);
  let lo = 0, hi = 16;
  for (let i = 0; i < 54; i++) {
    const mid = (lo + hi) / 2;
    if (regularizedBeta(df / 2, 0.5, df / (df + mid ** 2)) > 0.05) lo = mid;
    else hi = mid;
  }
  const critical = (lo + hi) / 2;
  criticalValues.set(df, critical);
  return critical;
}

export function student95({n, mean, sd}) {
  if (n < 2 || !Number.isFinite(mean) || !Number.isFinite(sd)) return null;
  const half = tCritical95(n - 1) * sd / Math.sqrt(n);
  return [mean - half, mean + half];
}

function averageRanks(values) {
  const ordered = values.map((value, index) => ({value,index})).sort((a,b) => a.value-b.value);
  const ranks = Array(ordered.length);
  for (let first = 0; first < ordered.length;) {
    let end = first + 1;
    while (end < ordered.length && ordered[end].value === ordered[first].value) end++;
    for (let i = first; i < end; i++) ranks[ordered[i].index] = (first + end + 1) / 2;
    first = end;
  }
  return ranks;
}

export function correlation(pairs, {method = 'pearson', sameMetric = false} = {}) {
  const valid = pairs.filter(([x,y]) => Number.isFinite(x) && Number.isFinite(y));
  const n = valid.length, base = {method,n,total:pairs.length,missing:pairs.length-n,exploratory:n < 10};
  if (n < 3 || sameMetric) return {...base,value:null};
  let x = valid.map(pair => pair[0]), y = valid.map(pair => pair[1]);
  if (method === 'spearman') { x = averageRanks(x); y = averageRanks(y); }
  if (x.every(value => value === x[0]) || y.every(value => value === y[0])) return {...base,value:null};
  const mx = x.reduce((a,b) => a+b) / n, my = y.reduce((a,b) => a+b) / n;
  let xx = 0, yy = 0, xy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx, dy = y[i] - my;
    xx += dx*dx; yy += dy*dy; xy += dx*dy;
  }
  return {...base,value:xx && yy ? Math.max(-1,Math.min(1,xy/Math.sqrt(xx*yy))) : null};
}

export function tukey(values, describe) {
  const observed = values.filter(Number.isFinite).sort((a,b) => a-b), stats = describe(observed);
  if (!stats.n) return {...stats, low:null, high:null, outliers:[]};
  const lower = stats.q1 - 1.5 * stats.iqr, upper = stats.q3 + 1.5 * stats.iqr;
  return {...stats,low:observed.find(v => v >= lower),high:observed.findLast(v => v <= upper),outliers:observed.filter(v => v < lower || v > upper)};
}

export function sharedBins(values, count = 10) {
  const observed = values.filter(Number.isFinite);
  if (!observed.length) return [];
  const min = Math.min(...observed), max = Math.max(...observed);
  if (min === max) return [{lo:min,hi:max,last:true}];
  const width = (max-min)/count;
  return Array.from({length:count}, (_,i) => ({lo:min+width*i,hi:i===count-1?max:min+width*(i+1),last:i===count-1}));
}
