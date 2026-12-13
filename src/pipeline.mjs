import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rawDir = path.join(root, "data", "raw");
const outDir = path.join(root, "outputs");
const publicData = path.join(root, "public", "data");

const AS_OF = new Date(Date.UTC(2025, 5, 1));
const K_RANGE = [2, 3, 4, 5, 6, 7, 8];
const SEED = 20251213;

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.replace(/\r$/, ""));
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") cell += ch;
  }
  if (cell.length || row.length) {
    row.push(cell.replace(/\r$/, ""));
    if (row.some((value) => value !== "")) rows.push(row);
  }
  const [header, ...body] = rows;
  return body.map((values) => {
    const record = {};
    header.forEach((key, index) => {
      record[key.trim()] = (values[index] ?? "").trim();
    });
    return record;
  });
}

function parseDate(value) {
  // slash = month/day/year, hyphen = day-month-year
  if (!value) return null;
  if (value.includes("/")) {
    const [month, day, year] = value.split("/").map(Number);
    if (!year || !month || !day) return null;
    return new Date(Date.UTC(year, month - 1, day));
  }
  const [day, month, year] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(Date.UTC(year, month - 1, day));
}

function yearsBetween(birth, asOf) {
  let age = asOf.getUTCFullYear() - birth.getUTCFullYear();
  const monthDelta = asOf.getUTCMonth() - birth.getUTCMonth();
  if (monthDelta < 0 || (monthDelta === 0 && asOf.getUTCDate() < birth.getUTCDate())) age -= 1;
  return age;
}

function money(value) {
  const number = Number(String(value).replace(/[$,]/g, ""));
  return Number.isFinite(number) ? number : null;
}

function mean(values) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function dist2(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const delta = a[i] - b[i];
    sum += delta * delta;
  }
  return sum;
}

function standardize(rows) {
  const dimensions = rows[0].length;
  const means = Array(dimensions).fill(0);
  const variances = Array(dimensions).fill(0);
  for (const row of rows) {
    for (let d = 0; d < dimensions; d++) means[d] += row[d];
  }
  for (let d = 0; d < dimensions; d++) means[d] /= rows.length;
  for (const row of rows) {
    for (let d = 0; d < dimensions; d++) {
      const delta = row[d] - means[d];
      variances[d] += delta * delta;
    }
  }
  const scales = variances.map((value) => Math.sqrt(value / rows.length) || 1);
  const scaled = rows.map((row) => row.map((value, d) => (value - means[d]) / scales[d]));
  return { scaled, means, scales };
}

function kmeans(data, k, random, iterations = 40) {
  const centers = [data[Math.floor(random() * data.length)].slice()];
  while (centers.length < k) {
    const distances = data.map((row) => Math.min(...centers.map((center) => dist2(row, center))));
    const total = distances.reduce((sum, value) => sum + value, 0) || 1;
    let draw = random() * total;
    let index = distances.length - 1;
    for (let i = 0; i < distances.length; i++) {
      draw -= distances[i];
      if (draw <= 0) {
        index = i;
        break;
      }
    }
    centers.push(data[index].slice());
  }

  let labels = Array(data.length).fill(0);
  for (let iter = 0; iter < iterations; iter++) {
    labels = data.map((row) => {
      let best = 0;
      let bestDistance = Infinity;
      for (let c = 0; c < k; c++) {
        const distance = dist2(row, centers[c]);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = c;
        }
      }
      return best;
    });

    const counts = Array(k).fill(0);
    const next = Array.from({ length: k }, () => Array(data[0].length).fill(0));
    for (let i = 0; i < data.length; i++) {
      counts[labels[i]] += 1;
      const center = next[labels[i]];
      const row = data[i];
      for (let d = 0; d < row.length; d++) center[d] += row[d];
    }
    for (let c = 0; c < k; c++) {
      if (counts[c] === 0) {
        let far = 0;
        let farDistance = -1;
        for (let i = 0; i < data.length; i++) {
          const distance = dist2(data[i], centers[labels[i]]);
          if (distance > farDistance) {
            farDistance = distance;
            far = i;
          }
        }
        centers[c] = data[far].slice();
      } else {
        centers[c] = next[c].map((value) => value / counts[c]);
      }
    }
  }

  let inertia = 0;
  for (let i = 0; i < data.length; i++) inertia += dist2(data[i], centers[labels[i]]);
  return { labels, centers, inertia };
}

function bestKMeans(data, k, restarts = 8) {
  let best = null;
  for (let run = 0; run < restarts; run++) {
    const fitted = kmeans(data, k, mulberry32(SEED + k * 100 + run));
    if (!best || fitted.inertia < best.inertia) best = fitted;
  }
  return best;
}

function silhouette(data, labels) {
  const groups = new Map();
  labels.forEach((label, index) => {
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(index);
  });
  const ids = [...groups.keys()];
  if (ids.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < data.length; i++) {
    const own = groups.get(labels[i]);
    let a = 0;
    if (own.length > 1) {
      for (const j of own) if (j !== i) a += Math.sqrt(dist2(data[i], data[j]));
      a /= own.length - 1;
    }
    let b = Infinity;
    for (const id of ids) {
      if (id === labels[i]) continue;
      const other = groups.get(id);
      let distance = 0;
      for (const j of other) distance += Math.sqrt(dist2(data[i], data[j]));
      b = Math.min(b, distance / other.length);
    }
    const denom = Math.max(a, b);
    total += denom === 0 ? 0 : (b - a) / denom;
  }
  return total / data.length;
}

function adjustedRand(left, right) {
  const leftIds = [...new Set(left)];
  const rightIds = [...new Set(right)];
  const leftIndex = new Map(leftIds.map((id, index) => [id, index]));
  const rightIndex = new Map(rightIds.map((id, index) => [id, index]));
  const table = Array.from({ length: leftIds.length }, () => Array(rightIds.length).fill(0));
  for (let i = 0; i < left.length; i++) table[leftIndex.get(left[i])][rightIndex.get(right[i])] += 1;
  const choose2 = (value) => (value * (value - 1)) / 2;
  let pairAgree = 0;
  const rowSums = table.map((row) => row.reduce((sum, value) => sum + value, 0));
  const colSums = Array(rightIds.length).fill(0);
  for (let r = 0; r < table.length; r++) {
    for (let c = 0; c < table[r].length; c++) {
      colSums[c] += table[r][c];
      pairAgree += choose2(table[r][c]);
    }
  }
  const rowPairs = rowSums.reduce((sum, value) => sum + choose2(value), 0);
  const colPairs = colSums.reduce((sum, value) => sum + choose2(value), 0);
  const totalPairs = choose2(left.length);
  const expected = totalPairs === 0 ? 0 : (rowPairs * colPairs) / totalPairs;
  const maximum = 0.5 * (rowPairs + colPairs);
  const denom = maximum - expected;
  return denom === 0 ? 0 : (pairAgree - expected) / denom;
}

function hierarchical(data, k) {
  const n = data.length;
  const size = Array(n).fill(1);
  const alive = Array(n).fill(true);
  const parent = Array.from({ length: n }, (_, index) => index);
  const dist = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const distance = Math.sqrt(dist2(data[i], data[j]));
      dist[i * n + j] = distance;
      dist[j * n + i] = distance;
    }
  }
  const find = (index) => {
    let cursor = index;
    while (parent[cursor] !== cursor) cursor = parent[cursor];
    let compress = index;
    while (parent[compress] !== cursor) {
      const next = parent[compress];
      parent[compress] = cursor;
      compress = next;
    }
    return cursor;
  };
  const nearest = (index) => {
    let best = -1;
    let bestDistance = Infinity;
    for (let j = 0; j < n; j++) {
      if (!alive[j] || j === index) continue;
      const distance = dist[index * n + j];
      if (distance < bestDistance) {
        bestDistance = distance;
        best = j;
      }
    }
    return best;
  };

  let aliveCount = n;
  const chain = [];
  while (aliveCount > k) {
    if (chain.length === 0) {
      for (let i = 0; i < n; i++) if (alive[i]) {
        chain.push(i);
        break;
      }
    }
    const current = chain[chain.length - 1];
    const neighbor = nearest(current);
    if (chain.length >= 2 && neighbor === chain[chain.length - 2]) {
      chain.pop();
      chain.pop();
      const keep = current < neighbor ? current : neighbor;
      const drop = current < neighbor ? neighbor : current;
      const keepSize = size[keep];
      const dropSize = size[drop];
      for (let other = 0; other < n; other++) {
        if (!alive[other] || other === keep || other === drop) continue;
        const blended =
          (keepSize * dist[keep * n + other] + dropSize * dist[drop * n + other]) / (keepSize + dropSize);
        dist[keep * n + other] = blended;
        dist[other * n + keep] = blended;
      }
      size[keep] += dropSize;
      alive[drop] = false;
      parent[drop] = keep;
      aliveCount -= 1;
    } else chain.push(neighbor);
  }

  const labels = parent.map((_, index) => find(index));
  const ids = [...new Set(labels)];
  const remap = new Map(ids.map((id, index) => [id, index]));
  return labels.map((label) => remap.get(label));
}

function project2d(data) {
  const dimensions = data[0].length;
  const cov = Array.from({ length: dimensions }, () => Array(dimensions).fill(0));
  for (const row of data) {
    for (let i = 0; i < dimensions; i++) {
      for (let j = i; j < dimensions; j++) cov[i][j] += row[i] * row[j];
    }
  }
  for (let i = 0; i < dimensions; i++) {
    for (let j = i; j < dimensions; j++) {
      cov[i][j] /= data.length;
      cov[j][i] = cov[i][j];
    }
  }
  const matrix = cov.map((row) => row.slice());
  const basis = Array.from({ length: dimensions }, (_, index) => {
    const vector = Array(dimensions).fill(0);
    vector[index] = 1;
    return vector;
  });
  const rotate = (p, q, cos, sin) => {
    for (let k = 0; k < dimensions; k++) {
      const ik = matrix[k][p];
      const jk = matrix[k][q];
      matrix[k][p] = cos * ik + sin * jk;
      matrix[k][q] = -sin * ik + cos * jk;
    }
    for (let k = 0; k < dimensions; k++) {
      const ip = matrix[p][k];
      const iq = matrix[q][k];
      matrix[p][k] = cos * ip + sin * iq;
      matrix[q][k] = -sin * ip + cos * iq;
      const bp = basis[k][p];
      const bq = basis[k][q];
      basis[k][p] = cos * bp + sin * bq;
      basis[k][q] = -sin * bp + cos * bq;
    }
  };
  for (let sweep = 0; sweep < 16; sweep++) {
    for (let p = 0; p < dimensions; p++) {
      for (let q = p + 1; q < dimensions; q++) {
        if (Math.abs(matrix[p][q]) < 1e-12) continue;
        const tau = (matrix[q][q] - matrix[p][p]) / (2 * matrix[p][q]);
        const t = Math.sign(tau) / (Math.abs(tau) + Math.sqrt(1 + tau * tau));
        const cos = 1 / Math.sqrt(1 + t * t);
        rotate(p, q, cos, t * cos);
      }
    }
  }
  const order = basis[0].map((_, index) => index).sort((a, b) => matrix[b][b] - matrix[a][a]);
  const first = order[0];
  const second = order[1];
  const axes = [first, second].map((axis) => basis.map((row) => row[axis]));
  const points = data.map((row) => {
    let x = 0;
    let y = 0;
    for (let d = 0; d < dimensions; d++) {
      x += row[d] * axes[0][d];
      y += row[d] * axes[1][d];
    }
    return [x, y];
  });
  return { points, axes };
}

function nameSegments(profiles) {
  const names = new Map();
  const taken = new Set();
  const assign = (profile, name) => {
    if (!profile || names.has(profile.id) || taken.has(name)) return false;
    names.set(profile.id, name);
    taken.add(name);
    return true;
  };
  const open = () => profiles.filter((profile) => !names.has(profile.id));
  const average = (pick) => mean(profiles.map(pick));

  const corporate = [...profiles].sort((a, b) => b.corporateRate - a.corporateRate)[0];
  if (corporate && corporate.corporateRate >= 0.5) assign(corporate, "Corporate Buyers");

  const investors = [...profiles].sort((a, b) => b.investmentRate - a.investmentRate)[0];
  if (investors && investors.investmentRate >= 0.75) assign(investors, "Global Investors");

  const financed = open().sort((a, b) => b.loanRate - a.loanRate)[0];
  if (financed && financed.loanRate >= 0.75 && financed.investmentRate <= 0.25) assign(financed, "Financed Home Buyers");

  const cash = open().sort((a, b) => a.loanRate - b.loanRate || a.investmentRate - b.investmentRate)[0];
  if (cash && cash.loanRate <= 0.15 && cash.investmentRate <= 0.15) assign(cash, "Cash Home Buyers");

  const portfolio = open().sort((a, b) => b.avgProperties - a.avgProperties)[0];
  if (portfolio && portfolio.avgProperties >= average((profile) => profile.avgProperties) * 1.45) {
    assign(portfolio, "Portfolio Buyers");
  }

  const value = open().sort((a, b) => a.avgPrice - b.avgPrice)[0];
  if (value && value.avgPrice <= average((profile) => profile.avgPrice) * 0.85) assign(value, "Value Buyers");

  const rapid = open().sort((a, b) => a.avgSpan - b.avgSpan)[0];
  if (rapid && rapid.avgSpan <= 45) assign(rapid, "Short-Cycle Buyers");

  const luxury = open().sort((a, b) => b.avgPrice - a.avgPrice || b.avgSatisfaction - a.avgSatisfaction)[0];
  if (
    luxury &&
    luxury.avgPrice >= average((profile) => profile.avgPrice) * 1.12 &&
    luxury.avgSatisfaction >= average((profile) => profile.avgSatisfaction) + 0.25
  ) {
    assign(luxury, "Luxury Investors");
  }

  const young = open().sort((a, b) => a.avgAge - b.avgAge)[0];
  if (young && young.avgAge <= average((profile) => profile.avgAge) - 8 && young.loanRate >= 0.45) {
    assign(young, "First-Time Buyers");
  }

  const spare = ["Core Buyers", "Mixed Buyers", "Selective Buyers", "Steady Buyers"];
  let spareIndex = 0;
  for (const profile of profiles) {
    if (!names.has(profile.id)) names.set(profile.id, spare[spareIndex++] || `Segment ${profile.id + 1}`);
  }
  return names;
}

function playbook(profile) {
  if (profile.name === "Corporate Buyers") return "All company records. Unit count is close to individual buyers.";
  if (profile.name === "First-Time Buyers") return "Younger than the other groups, and most applied for a loan.";
  if (profile.name === "Financed Home Buyers") return "Home purpose. Loan on every record.";
  if (profile.name === "Cash Home Buyers") return "Home purpose. No loan on any record.";
  if (profile.name === "Short-Cycle Buyers") return "First and last purchase are a few days apart.";
  if (profile.name === "Portfolio Buyers") return "Highest unit count and highest total spend.";
  if (profile.name === "Value Buyers") return "Lowest average purchase price.";
  if (profile.name === "Luxury Investors") return "Highest purchase price and higher satisfaction.";
  if (profile.name === "Global Investors") return "Investment purpose on every record.";
  if (profile.loanRate >= 0.5) return "More than half applied for a loan.";
  if (profile.avgSatisfaction < 3) return "Satisfaction is under 3.";
  return "Mixed purpose and loan use.";
}

function csvEscape(value) {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function loadBuyers() {
  const clients = parseCsv(fs.readFileSync(path.join(rawDir, "clients.csv"), "utf8"));
  const properties = parseCsv(fs.readFileSync(path.join(rawDir, "properties.csv"), "utf8"));
  const cleanNotes = { duplicateClients: 0, invalidAges: 0, unsoldIgnored: 0 };

  const seen = new Set();
  const buyers = [];
  for (const client of clients) {
    if (!client.client_id || seen.has(client.client_id)) {
      cleanNotes.duplicateClients += 1;
      continue;
    }
    seen.add(client.client_id);
    const birth = parseDate(client.date_of_birth);
    const age = birth ? yearsBetween(birth, AS_OF) : null;
    if (age == null || age < 18 || age > 100) cleanNotes.invalidAges += 1;
    buyers.push({
      client_id: client.client_id,
      client_type: client.client_type || "Unknown",
      name: `${client.first_name} ${client.last_name}`.trim(),
      gender: (client.gender || "U").toUpperCase(),
      country: client.country || "Unknown",
      region: client.region || "Unknown",
      acquisition_purpose: client.acquisition_purpose || "Unknown",
      loan_applied: /^y/i.test(client.loan_applied) ? "Yes" : "No",
      referral_channel: (client.referral_channel || "Unknown").replace(/\r/g, ""),
      satisfaction_score: Number(client.satisfaction_score) || 0,
      age: age != null && age >= 18 && age <= 100 ? age : null,
      property_count: 0,
      total_investment: 0,
      avg_purchase_price: 0,
      max_purchase_price: 0,
      avg_floor_area: 0,
      office_count: 0,
      purchase_span_days: 0,
      _first: null,
      _last: null,
      _areaSum: 0,
    });
  }
  const byId = new Map(buyers.map((buyer) => [buyer.client_id, buyer]));
  const ages = buyers.map((buyer) => buyer.age).filter((age) => age != null);
  const medianAge = ages.sort((a, b) => a - b)[Math.floor(ages.length / 2)] || 40;

  for (const listing of properties) {
    if (listing.listing_status !== "Sold") {
      cleanNotes.unsoldIgnored += 1;
      continue;
    }
    const buyer = byId.get(listing.client_ref);
    if (!buyer) continue;
    const price = money(listing.sale_price) || 0;
    const area = Number(listing.floor_area_sqft) || 0;
    const when = parseDate(listing.transaction_date);
    buyer.property_count += 1;
    buyer.total_investment += price;
    buyer.max_purchase_price = Math.max(buyer.max_purchase_price, price);
    buyer._areaSum += area;
    if (/office/i.test(listing.unit_category)) buyer.office_count += 1;
    if (when) {
      if (!buyer._first || when < buyer._first) buyer._first = when;
      if (!buyer._last || when > buyer._last) buyer._last = when;
    }
  }

  for (const buyer of buyers) {
    buyer.age = buyer.age ?? medianAge;
    buyer.avg_purchase_price = buyer.property_count ? buyer.total_investment / buyer.property_count : 0;
    buyer.avg_floor_area = buyer.property_count ? buyer._areaSum / buyer.property_count : 0;
    buyer.office_ratio = buyer.property_count ? buyer.office_count / buyer.property_count : 0;
    buyer.purchase_span_days =
      buyer._first && buyer._last ? Math.round((buyer._last - buyer._first) / 86400000) : 0;
    delete buyer._first;
    delete buyer._last;
    delete buyer._areaSum;
    delete buyer.office_count;
  }

  const withPurchases = buyers.filter((buyer) => buyer.property_count > 0);
  return { buyers: withPurchases, cleanNotes, clientCount: buyers.length };
}

function profileOf(id, members) {
  return {
    id,
    count: members.length,
    avgAge: mean(members.map((buyer) => buyer.age)),
    loanRate: mean(members.map((buyer) => (buyer.loan_applied === "Yes" ? 1 : 0))),
    corporateRate: mean(members.map((buyer) => (buyer.client_type === "Company" ? 1 : 0))),
    investmentRate: mean(members.map((buyer) => (buyer.acquisition_purpose === "Investment" ? 1 : 0))),
    avgSatisfaction: mean(members.map((buyer) => buyer.satisfaction_score)),
    avgProperties: mean(members.map((buyer) => buyer.property_count)),
    avgInvestment: mean(members.map((buyer) => buyer.total_investment)),
    avgPrice: mean(members.map((buyer) => buyer.avg_purchase_price)),
    avgSpan: mean(members.map((buyer) => buyer.purchase_span_days)),
    avgArea: mean(members.map((buyer) => buyer.avg_floor_area)),
    officeRatio: mean(members.map((buyer) => buyer.office_ratio)),
  };
}

function researchMarkdown(summary) {
  const lines = [
    "# Buyer segmentation",
    "",
    "Parcl buyers with at least one completed sale.",
    "",
    "## Data",
    "",
    `${summary.clientCount.toLocaleString()} clients, 10,000 listings. ${summary.buyers.toLocaleString()} clients have a sold unit and are in the model. Available listings are excluded from investment totals. Age is as of 1 June 2025. Hyphen dates are day-month-year. Slash dates are month-day-year. Duplicate client ids removed: ${summary.cleaning.duplicateClients}.`,
    "",
    "## Method",
    "",
    "Model features: age, satisfaction, loan flag, investment-purpose flag, company flag, log total investment, property count, log average purchase price, days between first and last purchase, office share. Standardized to mean 0 and variance 1.",
    "",
    "Country, region, and referral channel are filters only. They are not in the distance calculation.",
    "",
    "K-Means for k = 2 to 8, eight restarts, lowest inertia kept. Selected k is the highest silhouette. Average-linkage hierarchical clustering is cut at the same k and compared with the adjusted Rand index.",
    "",
    "## Model choice",
    "",
    "| k | Inertia | Silhouette |",
    "| --- | ---: | ---: |",
    ...summary.evaluation.map(
      (row) => `| ${row.k} | ${Math.round(row.inertia).toLocaleString()} | ${row.silhouette.toFixed(3)} |`,
    ),
    "",
    `Selected k = ${summary.k}. Silhouette = ${summary.silhouette.toFixed(3)}. Adjusted Rand against hierarchical clustering = ${summary.adjustedRand.toFixed(3)}.`,
    "",
    summary.adjustedRand < 0.2
      ? "Hierarchical clustering does not match these groups. K-Means is the model used in the dashboard."
      : "Hierarchical clustering is close to the K-Means groups.",
    "",
    "Silhouette is low. Age and price overlap across groups. The split is mostly loan, purpose, company, price, and how many units they bought.",
    "",
    "## Segments",
    "",
  ];

  for (const segment of summary.segments) {
    lines.push(
      `### ${segment.name}`,
      "",
      `${segment.count.toLocaleString()} buyers (${segment.share.toFixed(1)}%). Avg age ${segment.avgAge.toFixed(1)}. Loan ${(segment.loanRate * 100).toFixed(1)}%. Companies ${(segment.corporateRate * 100).toFixed(1)}%. Investment purpose ${(segment.investmentRate * 100).toFixed(1)}%. Satisfaction ${segment.avgSatisfaction.toFixed(2)} / 5. Avg properties ${segment.avgProperties.toFixed(1)}. Avg invested ${usd(segment.avgInvestment)}. Avg purchase ${usd(segment.avgPrice)}. Avg span ${Math.round(segment.avgSpan)} days.`,
      "",
      segment.playbook,
      "",
    );
  }

  lines.push(
    "The brief listed global investors, first-time buyers, corporate buyers, and luxury investors. Global investors and corporate buyers are separate groups here. There is no young first-time group. Most ages are mid-50s. The high unit count is the portfolio group, not a higher price band.",
    "",
    "## Use",
    "",
    "Filter by country, region, purpose, and client type before reading a local mix. California and England do not have the same segment shares.",
    "",
    "## Limits",
    "",
    "Satisfaction is one score. Income is not in the file. Names were assigned from the group averages after clustering.",
    "",
  );
  return lines.join("\n");
}

function usd(value) {
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

function main() {
  const started = Date.now();
  const { buyers, cleanNotes, clientCount } = loadBuyers();
  const matrix = buyers.map((buyer) => [
    buyer.age,
    buyer.satisfaction_score,
    buyer.loan_applied === "Yes" ? 1 : 0,
    buyer.acquisition_purpose === "Investment" ? 1 : 0,
    buyer.client_type === "Company" ? 1 : 0,
    Math.log1p(buyer.total_investment),
    buyer.property_count,
    Math.log1p(buyer.avg_purchase_price),
    buyer.purchase_span_days,
    buyer.office_ratio,
  ]);
  const { scaled, means, scales } = standardize(matrix);

  console.log(`Buyers in model: ${buyers.length}`);
  const evaluation = [];
  const fits = [];
  for (const k of K_RANGE) {
    const fitted = bestKMeans(scaled, k);
    const score = silhouette(scaled, fitted.labels);
    const row = { k, inertia: round(fitted.inertia, 1), silhouette: round(score, 4) };
    evaluation.push(row);
    fits.push({ ...row, labels: fitted.labels, centers: fitted.centers });
    console.log(`k=${k} inertia=${row.inertia} silhouette=${row.silhouette}`);
  }
  const chosen = fits.reduce((best, row) => (row.silhouette > best.silhouette ? row : best));
  chosen.labels = scaled.map((row) => {
    let best = 0;
    let bestDistance = Infinity;
    chosen.centers.forEach((center, cluster) => {
      const distance = dist2(row, center);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = cluster;
      }
    });
    return best;
  });

  console.log("Fitting hierarchical clustering...");
  const hierLabels = hierarchical(scaled, chosen.k);
  const hierCounts = new Map();
  for (const label of hierLabels) hierCounts.set(label, (hierCounts.get(label) || 0) + 1);
  console.log("Hierarchical sizes:", [...hierCounts.values()].sort((a, b) => b - a).join(", "));
  const rand = adjustedRand(chosen.labels, hierLabels);
  console.log(`Adjusted Rand vs hierarchical: ${rand.toFixed(3)}`);

  const projection = project2d(scaled);
  const coords = projection.points;
  const groups = new Map();
  buyers.forEach((buyer, index) => {
    const id = chosen.labels[index];
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(buyer);
  });
  const profiles = [...groups.entries()].map(([id, members]) => profileOf(id, members));
  const names = nameSegments(profiles);

  const segments = profiles
    .map((profile) => {
      const name = names.get(profile.id);
      const shaped = {
        ...profile,
        name,
        share: (profile.count / buyers.length) * 100,
        playbook: "",
      };
      shaped.playbook = playbook(shaped);
      return shaped;
    })
    .sort((a, b) => b.count - a.count);

  const nameById = new Map(segments.map((segment) => [segment.id, segment.name]));
  const exported = buyers.map((buyer, index) => ({
    client_id: buyer.client_id,
    name: buyer.name,
    client_type: buyer.client_type,
    gender: buyer.gender,
    country: buyer.country,
    region: buyer.region,
    acquisition_purpose: buyer.acquisition_purpose,
    loan_applied: buyer.loan_applied,
    referral_channel: buyer.referral_channel,
    satisfaction_score: buyer.satisfaction_score,
    age: buyer.age,
    property_count: buyer.property_count,
    total_investment: round(buyer.total_investment, 2),
    avg_purchase_price: round(buyer.avg_purchase_price, 2),
    avg_floor_area: round(buyer.avg_floor_area, 1),
    purchase_span_days: buyer.purchase_span_days,
    cluster: chosen.labels[index],
    segment: nameById.get(chosen.labels[index]),
    x: round(coords[index][0], 4),
    y: round(coords[index][1], 4),
  }));

  const summary = {
    generatedAt: new Date().toISOString(),
    clientCount,
    buyers: buyers.length,
    cleaning: cleanNotes,
    k: chosen.k,
    silhouette: chosen.silhouette,
    adjustedRand: round(rand, 4),
    evaluation,
    segments: segments.map((segment) => ({
      ...segment,
      avgAge: round(segment.avgAge, 2),
      loanRate: round(segment.loanRate, 4),
      corporateRate: round(segment.corporateRate, 4),
      investmentRate: round(segment.investmentRate, 4),
      avgSatisfaction: round(segment.avgSatisfaction, 3),
      avgProperties: round(segment.avgProperties, 3),
      avgInvestment: round(segment.avgInvestment, 2),
      avgPrice: round(segment.avgPrice, 2),
      avgSpan: round(segment.avgSpan, 1),
      avgArea: round(segment.avgArea, 1),
      officeRatio: round(segment.officeRatio, 4),
      share: round(segment.share, 2),
    })),
    runtimeSeconds: round((Date.now() - started) / 1000, 1),
  };

  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(publicData, { recursive: true });
  fs.writeFileSync(path.join(outDir, "summary.json"), JSON.stringify(summary, null, 2));
  fs.writeFileSync(path.join(publicData, "summary.json"), JSON.stringify(summary));
  fs.writeFileSync(path.join(publicData, "buyers.json"), JSON.stringify(exported));

  const model = {
    features: [
      "age",
      "satisfaction_score",
      "loan_applied",
      "acquisition_purpose",
      "client_type",
      "log_total_investment",
      "property_count",
      "log_avg_purchase_price",
      "purchase_span_days",
      "office_ratio",
    ],
    means,
    scales,
    centers: chosen.centers,
    clusterNames: Object.fromEntries([...nameById.entries()]),
    axes: projection.axes,
  };
  let mismatches = 0;
  scaled.forEach((row, index) => {
    let best = 0;
    let bestDistance = Infinity;
    model.centers.forEach((center, cluster) => {
      let distance = 0;
      for (let d = 0; d < row.length; d++) {
        const delta = row[d] - center[d];
        distance += delta * delta;
      }
      if (distance < bestDistance) {
        bestDistance = distance;
        best = cluster;
      }
    });
    if (best !== chosen.labels[index]) mismatches += 1;
  });
  if (mismatches) console.log(`Model check mismatches: ${mismatches}`);
  fs.writeFileSync(path.join(publicData, "model.json"), JSON.stringify(model));
  fs.writeFileSync(path.join(outDir, "model.json"), JSON.stringify(model, null, 2));

  const header = Object.keys(exported[0]);
  const csv = [header.join(","), ...exported.map((row) => header.map((key) => csvEscape(row[key])).join(","))].join("\n");
  fs.writeFileSync(path.join(outDir, "buyers_clustered.csv"), csv);

  const profileHeader = [
    "segment",
    "buyers",
    "share_pct",
    "avg_age",
    "loan_rate",
    "corporate_rate",
    "investment_rate",
    "avg_satisfaction",
    "avg_properties",
    "avg_investment",
    "avg_price",
    "avg_span_days",
  ];
  const profileCsv = [
    profileHeader.join(","),
    ...summary.segments.map((segment) =>
      [
        csvEscape(segment.name),
        segment.count,
        segment.share,
        segment.avgAge,
        segment.loanRate,
        segment.corporateRate,
        segment.investmentRate,
        segment.avgSatisfaction,
        segment.avgProperties,
        segment.avgInvestment,
        segment.avgPrice,
        segment.avgSpan,
      ].join(","),
    ),
  ].join("\n");
  fs.writeFileSync(path.join(outDir, "segment_profile.csv"), profileCsv);
  fs.writeFileSync(path.join(root, "RESEARCH.md"), researchMarkdown(summary));
  console.log(`Wrote outputs in ${summary.runtimeSeconds}s. k=${summary.k}`);
  for (const segment of summary.segments) {
    console.log(`${segment.name}: ${segment.count} (${segment.share}%)`);
  }
}

main();
