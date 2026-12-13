const COLORS = {
  "Cash Home Buyers": "#1f4d3a",
  "Global Investors": "#0e6b6b",
  "Short-Cycle Buyers": "#c46b2d",
  "Financed Home Buyers": "#1e4d8c",
  "Value Buyers": "#8a6232",
  "Corporate Buyers": "#3d3a6b",
  "Portfolio Buyers": "#8c3d4b",
};

const state = {
  tab: "overview",
  country: new Set(),
  region: new Set(),
  purpose: new Set(),
  clientType: new Set(),
  segment: new Set(),
  query: "",
  regionQuery: "",
  filtersOpen: false,
  page: 0,
  editingId: null,
  draft: null,
  currency: "USD",
  usdInr: 92.47,
  appName: "Parcl",
  appLine: "Buyers",
  settingsSaved: false,
};

const PAGES = {
  overview: ["Overview", "Segment counts for the current filters."],
  behavior: ["Behavior", "Investment, price, loan, and unit count by segment."],
  geography: ["Geography", "Counts by country and region. Bar color is the segment."],
  insights: ["Insights", "Averages for each segment, then the buyer list."],
  add: ["Add buyer", "Enter the buyer fields. Segment comes from the saved model."],
  settings: ["Settings", "Name shown in the header and the browser tab."],
};

const FX_KEY = "parcl-currency-v1";
const SETTINGS_KEY = "parcl-settings-v1";
const DEFAULT_APP = { name: "Parcl", line: "Buyers" };

function cleanLabel(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
}

function readSettings() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    return {
      name: cleanLabel(parsed.name) || DEFAULT_APP.name,
      line: cleanLabel(parsed.line) || DEFAULT_APP.line,
    };
  } catch {
    return { ...DEFAULT_APP };
  }
}

function writeSettings(name, line) {
  const next = {
    name: cleanLabel(name) || DEFAULT_APP.name,
    line: cleanLabel(line) || DEFAULT_APP.line,
  };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  state.appName = next.name;
  state.appLine = next.line;
  document.title = `${next.name} ${next.line}`.trim();
}

const savedSettings = readSettings();
state.appName = savedSettings.name;
state.appLine = savedSettings.line;
document.title = `${state.appName} ${state.appLine}`.trim();
state.currency = localStorage.getItem(FX_KEY) === "INR" ? "INR" : "USD";
state.usdInr = Number(localStorage.getItem("parcl-usd-inr")) || 92.47;

function inRupees() {
  return state.currency === "INR";
}

function shownAmount(usd) {
  const amount = Number(usd) || 0;
  return inRupees() ? amount * state.usdInr : amount;
}

function money(usd) {
  return new Intl.NumberFormat(inRupees() ? "en-IN" : "en-US", {
    style: "currency",
    currency: inRupees() ? "INR" : "USD",
    maximumFractionDigits: 0,
  }).format(shownAmount(usd));
}

function compact(usd) {
  const amount = shownAmount(usd);
  if (!inRupees()) {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(amount);
  }
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";
  if (abs >= 1e7) {
    return `${sign}₹${(abs / 1e7).toLocaleString("en-IN", { maximumFractionDigits: abs >= 100e7 ? 0 : 1 })}Cr`;
  }
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toLocaleString("en-IN", { maximumFractionDigits: 1 })}L`;
  return money(usd);
}
const color = (name) => COLORS[name] || "#5e584f";

const STORAGE_KEY = "parcl-custom-buyers-v1";
let summary = null;
let model = null;
let buyers = [];
let baseBuyers = [];

function defaultDraft() {
  return {
    name: "",
    client_type: "Individual",
    country: "USA",
    region: "California",
    acquisition_purpose: "Home",
    loan_applied: "No",
    satisfaction_score: "4",
    age: "42",
    property_count: "1",
    total_investment: inRupees() ? String(Math.round(450000 * state.usdInr)) : "450000",
    avg_purchase_price: inRupees() ? String(Math.round(450000 * state.usdInr)) : "450000",
    purchase_span_days: "0",
    office_ratio: "0",
  };
}
state.draft = defaultDraft();

function readStoredBuyers() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStoredBuyers(records) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  buyers = baseBuyers.concat(records.map(materializeBuyer));
}

function numberValue(value) {
  const parsed = Number(String(value ?? "").replace(/[$,₹\s]/g, ""));
  return Number.isFinite(parsed) ? parsed : NaN;
}

function scoreBuyer(draft) {
  const errors = [];
  const name = String(draft.name || "").trim();
  const country = String(draft.country || "").trim();
  const region = String(draft.region || "").trim();
  const age = numberValue(draft.age);
  const satisfaction = numberValue(draft.satisfaction_score);
  const properties = numberValue(draft.property_count);
  const toUsd = (amount) => (inRupees() ? amount / state.usdInr : amount);
  const invested = toUsd(numberValue(draft.total_investment));
  let price = toUsd(numberValue(draft.avg_purchase_price));
  const span = numberValue(draft.purchase_span_days);
  const office = numberValue(draft.office_ratio);
  if (!name) errors.push("Add a name.");
  if (!country) errors.push("Add a country.");
  if (!region) errors.push("Add a region.");
  if (!(age >= 18 && age <= 100)) errors.push("Age needs to be between 18 and 100.");
  if (!(satisfaction >= 1 && satisfaction <= 5)) errors.push("Satisfaction needs to be from 1 to 5.");
  if (!(properties >= 0)) errors.push("Property count cannot be negative.");
  if (!(invested >= 0)) errors.push("Investment cannot be negative.");
  if (!Number.isFinite(price)) price = properties > 0 ? invested / properties : 0;
  if (!(price >= 0)) errors.push("Purchase price cannot be negative.");
  if (!(span >= 0)) errors.push("Purchase span cannot be negative.");
  if (!(office >= 0 && office <= 1)) errors.push("Office share needs to be between 0 and 1.");
  if (!model || errors.length) return { ok: errors.length === 0, errors, buyer: null, segment: "", runnerUp: "" };

  const raw = [
    age,
    satisfaction,
    draft.loan_applied === "Yes" ? 1 : 0,
    draft.acquisition_purpose === "Investment" ? 1 : 0,
    draft.client_type === "Company" ? 1 : 0,
    Math.log1p(invested),
    properties,
    Math.log1p(price),
    span,
    office,
  ];
  const scaled = raw.map((value, index) => (value - model.means[index]) / (model.scales[index] || 1));
  const ranked = model.centers
    .map((center, cluster) => {
      let distance = 0;
      for (let d = 0; d < scaled.length; d++) {
        const delta = scaled[d] - center[d];
        distance += delta * delta;
      }
      return { cluster, distance };
    })
    .sort((a, b) => a.distance - b.distance);
  const cluster = ranked[0].cluster;
  const segment = model.clusterNames[String(cluster)] || model.clusterNames[cluster];
  const runnerUpId = ranked[1]?.cluster;
  const runnerUp = runnerUpId == null ? "" : model.clusterNames[String(runnerUpId)] || "";
  let x = 0;
  let y = 0;
  for (let d = 0; d < scaled.length; d++) {
    x += scaled[d] * model.axes[0][d];
    y += scaled[d] * model.axes[1][d];
  }
  return {
    ok: true,
    errors: [],
    segment,
    runnerUp,
    buyer: {
      client_id: draft.id || "",
      name,
      client_type: draft.client_type,
      gender: "U",
      country,
      region,
      acquisition_purpose: draft.acquisition_purpose,
      loan_applied: draft.loan_applied,
      referral_channel: "Direct",
      satisfaction_score: satisfaction,
      age,
      property_count: properties,
      total_investment: invested,
      avg_purchase_price: price,
      avg_floor_area: 0,
      purchase_span_days: span,
      cluster,
      segment,
      x,
      y,
      custom: true,
    },
  };
}

function materializeBuyer(saved) {
  const scored = scoreBuyer(saved);
  if (!scored.buyer) return null;
  return { ...scored.buyer, client_id: saved.id };
}

function filtered() {
  return buyers.filter((buyer) => {
    if (state.country.size && !state.country.has(buyer.country)) return false;
    if (state.region.size && !state.region.has(buyer.region)) return false;
    if (state.purpose.size && !state.purpose.has(buyer.acquisition_purpose)) return false;
    if (state.clientType.size && !state.clientType.has(buyer.client_type)) return false;
    if (state.segment.size && !state.segment.has(buyer.segment)) return false;
    return true;
  });
}

function mean(rows, pick) {
  if (!rows.length) return 0;
  return rows.reduce((sum, row) => sum + pick(row), 0) / rows.length;
}

function grouped(rows) {
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.segment)) map.set(row.segment, []);
    map.get(row.segment).push(row);
  }
  return [...map.entries()]
    .map(([name, members]) => ({
      name,
      count: members.length,
      share: rows.length ? (members.length / rows.length) * 100 : 0,
      investment: mean(members, (row) => row.total_investment),
      price: mean(members, (row) => row.avg_purchase_price),
      loan: mean(members, (row) => (row.loan_applied === "Yes" ? 1 : 0)),
      properties: mean(members, (row) => row.property_count),
      satisfaction: mean(members, (row) => row.satisfaction_score),
      age: mean(members, (row) => row.age),
      span: mean(members, (row) => row.purchase_span_days),
      investmentShare: mean(members, (row) => (row.acquisition_purpose === "Investment" ? 1 : 0)),
    }))
    .sort((a, b) => b.count - a.count);
}

function playbook(name) {
  return summary.segments.find((segment) => segment.name === name)?.playbook || "";
}

function unique(rows, key) {
  return [...new Set(rows.map((row) => row[key]))].sort();
}

function toggleButton(key, value) {
  const on = state[key].has(value);
  return `<button type="button" class="pill${on ? " on" : ""}" data-filter="${key}" data-value="${escapeHtml(value)}" aria-pressed="${on}">${escapeHtml(value)}</button>`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function kpis(rows) {
  const share = buyers.length ? (rows.length / buyers.length) * 100 : 0;
  const items = [
    ["Buyers", rows.length.toLocaleString(), `${share.toFixed(0)}% of file`],
    ["Invested", compact(rows.reduce((sum, row) => sum + row.total_investment, 0)), "Sold units only"],
    ["Avg price", money(mean(rows, (row) => row.avg_purchase_price)), "Per purchase"],
    ["Satisfaction", mean(rows, (row) => row.satisfaction_score).toFixed(2), "Out of 5"],
    ["Loan applied", `${(mean(rows, (row) => (row.loan_applied === "Yes" ? 1 : 0)) * 100).toFixed(0)}%`, "Of buyers in view"],
  ];
  return `<section class="kpis">${items
    .map(([label, value, note]) => `<article class="kpi"><span>${label}</span><strong>${value}</strong><em>${note}</em></article>`)
    .join("")}</section>`;
}

function activeChips() {
  const items = [];
  for (const key of ["country", "region", "purpose", "clientType", "segment"]) {
    for (const value of state[key]) items.push({ key, value });
  }
  if (!items.length) return "";
  return `<div class="chips">${items
    .map(
      (item) =>
        `<button type="button" class="chip" data-clear="${item.key}" data-value="${escapeHtml(item.value)}">${escapeHtml(item.value)} <b aria-hidden="true">×</b></button>`,
    )
    .join("")}<button type="button" class="chip clear" id="reset">Clear all</button></div>`;
}

function donut(segments, total) {
  const r = 72;
  const cx = 90;
  const cy = 90;
  let angle = -Math.PI / 2;
  const slices = segments
    .map((segment) => {
      const sweep = total ? (segment.count / total) * Math.PI * 2 : 0;
      if (sweep <= 0) return "";
      const large = sweep > Math.PI ? 1 : 0;
      const x1 = cx + r * Math.cos(angle);
      const y1 = cy + r * Math.sin(angle);
      angle += sweep;
      const x2 = cx + r * Math.cos(angle);
      const y2 = cy + r * Math.sin(angle);
      if (segments.length === 1) {
        return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color(segment.name)}"></circle>`;
      }
      return `<path d="M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z" fill="${color(segment.name)}"></path>`;
    })
    .join("");
  return `
    <div class="donut">
      <svg viewBox="0 0 180 180" role="img" aria-label="Segment share">${slices}<circle cx="90" cy="90" r="46" fill="#f7f4ee"></circle></svg>
      <div class="donut-label"><strong>${total.toLocaleString()}</strong><span>buyers</span></div>
    </div>`;
}

function distribution(segments) {
  const total = segments.reduce((sum, segment) => sum + segment.count, 0);
  const max = Math.max(...segments.map((segment) => segment.count), 1);
  return `
    <article class="panel mix">
      <header class="panel-head"><h3>Segment mix</h3><p>Click a segment to filter.</p></header>
      <div class="mix-body">
        ${donut(segments, total)}
        <div class="mix-list">
          ${segments
            .map((segment) => {
              const on = state.segment.has(segment.name);
              return `
                <button type="button" class="bar-btn${on ? " on" : ""}" data-filter="segment" data-value="${escapeHtml(segment.name)}" aria-pressed="${on}">
                  <span class="seg-name"><i class="swatch" style="background:${color(segment.name)}"></i>${escapeHtml(segment.name)}</span>
                  <span class="track"><i style="width:${(segment.count / max) * 100}%;background:${color(segment.name)}"></i></span>
                  <span class="count">${segment.share.toFixed(0)}%</span>
                </button>`;
            })
            .join("")}
        </div>
      </div>
    </article>`;
}

function scatter(rows) {
  if (!rows.length) return `<article class="panel"><p class="empty">No buyers match these filters.</p></article>`;
  const xs = rows.map((row) => row.x);
  const ys = rows.map((row) => row.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const w = 640;
  const h = 320;
  const pad = 16;
  const sx = (value) => pad + ((value - minX) / (maxX - minX || 1)) * (w - pad * 2);
  const sy = (value) => h - pad - ((value - minY) / (maxY - minY || 1)) * (h - pad * 2);
  const dots = rows
    .map(
      (row) =>
        `<circle cx="${sx(row.x).toFixed(1)}" cy="${sy(row.y).toFixed(1)}" r="3.2" fill="${color(row.segment)}" fill-opacity="0.72"><title>${escapeHtml(row.segment)} · ${escapeHtml(row.client_id)}</title></circle>`,
    )
    .join("");
  const names = [...new Set(rows.map((row) => row.segment))];
  return `
    <article class="panel">
      <header class="panel-head"><h3>Buyer map</h3><p>Position uses the same features as the model.</p></header>
      <svg class="scatter" viewBox="0 0 ${w} ${h}" role="img" aria-label="Buyer scatter by segment">${dots}</svg>
      <div class="legend">${names.map((name) => `<span><i class="swatch" style="background:${color(name)}"></i>${escapeHtml(name)}</span>`).join("")}</div>
    </article>`;
}

function metricBars(title, hint, segments, pick, format) {
  const max = Math.max(...segments.map(pick), 0.0001);
  return `
    <article class="panel">
      <header class="panel-head"><h3>${title}</h3><p>${hint}</p></header>
      ${segments
        .map(
          (segment) => `
            <div class="bar-row">
              <span class="seg-name"><i class="swatch" style="background:${color(segment.name)}"></i>${escapeHtml(segment.name)}</span>
              <div class="track"><i style="width:${(pick(segment) / max) * 100}%;background:${color(segment.name)}"></i></div>
              <span class="count">${format(pick(segment))}</span>
            </div>`,
        )
        .join("")}
    </article>`;
}

function geo(rows) {
  const regions = rollup(rows, (row) => row.region).slice(0, 12);
  const countries = rollup(rows, (row) => row.country);
  return `
    <section class="grid">
      ${stacked("Country", "Count and segment mix.", countries)}
      ${stacked("Region", "Top 12 in this view.", regions)}
    </section>`;
}

function rollup(rows, pick) {
  const map = new Map();
  for (const row of rows) {
    const key = pick(row);
    if (!map.has(key)) map.set(key, new Map());
    const bucket = map.get(key);
    bucket.set(row.segment, (bucket.get(row.segment) || 0) + 1);
  }
  return [...map.entries()]
    .map(([name, counts]) => ({
      name,
      total: [...counts.values()].reduce((sum, value) => sum + value, 0),
      counts,
    }))
    .sort((a, b) => b.total - a.total);
}

function stacked(title, hint, rows) {
  const max = Math.max(...rows.map((row) => row.total), 1);
  return `
    <article class="panel">
      <header class="panel-head"><h3>${title}</h3><p>${hint}</p></header>
      ${rows
        .map((row) => {
          const parts = [...row.counts.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([name, count]) => `<i style="width:${(count / row.total) * 100}%;background:${color(name)}" title="${escapeHtml(name)}: ${count}"></i>`)
            .join("");
          return `
            <div class="hbar">
              <span>${escapeHtml(row.name)}</span>
              <div class="segments" style="width:${(row.total / max) * 100}%">${parts}</div>
              <span class="count">${row.total}</span>
            </div>`;
        })
        .join("")}
    </article>`;
}

function insights(segments) {
  if (!segments.length) return `<p class="empty">No buyers match these filters.</p>`;
  return `
    <section class="cards">
      ${segments
        .map(
          (segment) => `
            <article class="panel card" style="--seg:${color(segment.name)}">
              <h3><i class="swatch" style="background:${color(segment.name)}"></i>${escapeHtml(segment.name)}</h3>
              <div class="stats">
                <div><span>Buyers</span>${segment.count.toLocaleString()} · ${segment.share.toFixed(1)}%</div>
                <div><span>Avg age</span>${segment.age.toFixed(1)}</div>
                <div><span>Loan</span>${(segment.loan * 100).toFixed(0)}%</div>
                <div><span>Investment purpose</span>${(segment.investmentShare * 100).toFixed(0)}%</div>
                <div><span>Avg invested</span>${money(segment.investment)}</div>
                <div><span>Avg purchase</span>${money(segment.price)}</div>
                <div><span>Properties</span>${segment.properties.toFixed(1)}</div>
                <div><span>Satisfaction</span>${segment.satisfaction.toFixed(2)} / 5</div>
              </div>
              <p class="play">${escapeHtml(playbook(segment.name))}</p>
            </article>`,
        )
        .join("")}
    </section>`;
}

function table(rows) {
  const query = state.query.trim().toLowerCase();
  const matched = query
    ? rows.filter((row) => `${row.name} ${row.client_id} ${row.region} ${row.country} ${row.segment}`.toLowerCase().includes(query))
    : rows;
  const pageSize = 8;
  const pages = Math.max(1, Math.ceil(matched.length / pageSize));
  state.page = Math.min(state.page, pages - 1);
  const slice = matched.slice(state.page * pageSize, state.page * pageSize + pageSize);
  return `
    <article class="panel explorer">
      <header class="panel-head"><h3>Buyer explorer</h3><p>${matched.length.toLocaleString()} buyers in this view.</p></header>
      <input class="search" id="finder" placeholder="Search name, id, region" value="${escapeHtml(state.query)}" />
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>Buyer</th><th>Segment</th><th>Type</th><th>Place</th><th>Purpose</th><th>Loan</th><th>Invested</th></tr>
          </thead>
          <tbody>
            ${slice
              .map(
                (row) => `
                  <tr>
                    <td>${escapeHtml(row.name)}${row.custom ? `<span class="added">Added</span>` : ""}<br><span class="count">${escapeHtml(row.client_id)}</span>${row.custom ? `<span class="row-actions"><button type="button" data-edit="${escapeHtml(row.client_id)}">Edit</button><button type="button" data-remove="${escapeHtml(row.client_id)}">Remove</button></span>` : ""}</td>
                    <td><span class="tag"><i class="swatch" style="background:${color(row.segment)}"></i>${escapeHtml(row.segment)}</span></td>
                    <td>${escapeHtml(row.client_type)}</td>
                    <td>${escapeHtml(row.region)}, ${escapeHtml(row.country)}</td>
                    <td>${escapeHtml(row.acquisition_purpose)}</td>
                    <td>${escapeHtml(row.loan_applied)}</td>
                    <td>${money(row.total_investment)}</td>
                  </tr>`,
              )
              .join("")}
          </tbody>
        </table>
      </div>
      <div class="pager">
        <button type="button" id="prev" ${state.page === 0 ? "disabled" : ""}>Previous</button>
        <span>Page ${state.page + 1} of ${pages}</span>
        <button type="button" id="next" ${state.page >= pages - 1 ? "disabled" : ""}>Next</button>
      </div>
    </article>`;
}

function silhouetteChart() {
  const rows = summary.evaluation;
  const max = Math.max(...rows.map((row) => row.silhouette));
  const w = 640;
  const h = 140;
  const pad = 24;
  const step = (w - pad * 2) / (rows.length - 1);
  const points = rows
    .map((row, index) => {
      const x = pad + index * step;
      const y = h - pad - (row.silhouette / max) * (h - pad * 2);
      return `${x},${y}`;
    })
    .join(" ");
  const dots = rows
    .map((row, index) => {
      const x = pad + index * step;
      const y = h - pad - (row.silhouette / max) * (h - pad * 2);
      const chosen = row.k === summary.k;
      return `<circle cx="${x}" cy="${y}" r="${chosen ? 5 : 3}" fill="${chosen ? "#1f4d3a" : "#1c1915"}"></circle>
        <text x="${x}" y="${h - 6}" text-anchor="middle" font-size="11" fill="#5e584f">${row.k}</text>`;
    })
    .join("");
  return `
    <article class="panel model">
      <header class="panel-head"><h3>k check</h3><p>Silhouette for k = 2–8. Selected k = ${summary.k} (${summary.silhouette.toFixed(3)}). Hierarchical ARI ${summary.adjustedRand.toFixed(3)}.</p></header>
      <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Silhouette scores by cluster count">
        <polyline fill="none" stroke="#1f4d3a" stroke-width="2" points="${points}"></polyline>
        ${dots}
      </svg>
    </article>`;
}

function field(name, label, control) {
  return `<label class="field"><span>${label}</span>${control}</label>`;
}

function addBuyerPanel() {
  const draft = state.draft || defaultDraft();
  const scored = scoreBuyer(draft);
  const countries = unique(baseBuyers, "country");
  const regions = unique(baseBuyers, "region");
  const saved = readStoredBuyers();
  const preview = scored.errors.length
    ? `<p class="warn">${scored.errors.map(escapeHtml).join(" ")}</p>`
    : `<p class="placed"><i class="swatch" style="background:${color(scored.segment)}"></i><strong>${escapeHtml(scored.segment)}</strong></p>
       <p>${escapeHtml(playbook(scored.segment))}</p>
       ${scored.runnerUp ? `<p class="quiet">Next: ${escapeHtml(scored.runnerUp)}.</p>` : ""}`;
  return `
    <section class="add-layout">
      <form class="panel buyer-form" id="buyer-form">
        <header class="panel-head">
          <h3>${state.editingId ? "Edit buyer" : "Buyer"}</h3>
          <p>Country and region can be new. Other fields match the model.</p>
        </header>
        <div class="form-grid">
          ${field("name", "Name", `<input name="name" required value="${escapeHtml(draft.name)}" placeholder="Buyer name" />`)}
          ${field("client_type", "Client type", `<select name="client_type">${["Individual", "Company"].map((option) => `<option ${draft.client_type === option ? "selected" : ""}>${option}</option>`).join("")}</select>`)}
          ${field("country", "Country", `<input name="country" list="country-list" required value="${escapeHtml(draft.country)}" />`)}
          ${field("region", "Region", `<input name="region" list="region-list" required value="${escapeHtml(draft.region)}" />`)}
          ${field("acquisition_purpose", "Purpose", `<select name="acquisition_purpose">${["Home", "Investment"].map((option) => `<option ${draft.acquisition_purpose === option ? "selected" : ""}>${option}</option>`).join("")}</select>`)}
          ${field("loan_applied", "Loan applied", `<select name="loan_applied">${["No", "Yes"].map((option) => `<option ${draft.loan_applied === option ? "selected" : ""}>${option}</option>`).join("")}</select>`)}
          ${field("age", "Age", `<input name="age" inputmode="decimal" value="${escapeHtml(draft.age)}" />`)}
          ${field("satisfaction_score", "Satisfaction (1–5)", `<input name="satisfaction_score" inputmode="decimal" value="${escapeHtml(draft.satisfaction_score)}" />`)}
          ${field("property_count", "Properties bought", `<input name="property_count" inputmode="decimal" value="${escapeHtml(draft.property_count)}" />`)}
          ${field("total_investment", `Total investment (${inRupees() ? "₹" : "$"})`, `<input name="total_investment" inputmode="decimal" value="${escapeHtml(draft.total_investment)}" />`)}
          ${field("avg_purchase_price", `Average purchase price (${inRupees() ? "₹" : "$"})`, `<input name="avg_purchase_price" inputmode="decimal" value="${escapeHtml(draft.avg_purchase_price)}" />`)}
          ${field("purchase_span_days", "Days between first and last buy", `<input name="purchase_span_days" inputmode="decimal" value="${escapeHtml(draft.purchase_span_days)}" />`)}
          ${field("office_ratio", "Office share (0–1)", `<input name="office_ratio" inputmode="decimal" value="${escapeHtml(draft.office_ratio)}" />`)}
        </div>
        <datalist id="country-list">${countries.map((country) => `<option value="${escapeHtml(country)}"></option>`).join("")}</datalist>
        <datalist id="region-list">${regions.map((region) => `<option value="${escapeHtml(region)}"></option>`).join("")}</datalist>
        <div class="form-actions">
          <button class="primary" type="submit">${state.editingId ? "Save" : "Add buyer"}</button>
          ${state.editingId ? `<button type="button" id="cancel-edit">Cancel edit</button>` : ""}
        </div>
      </form>
      <aside class="panel score-card">
        <header class="panel-head"><h3>Segment</h3><p>Changes with the fields. Saved only when you add.</p></header>
        <div id="score-preview">${preview}</div>
        <div class="saved-list">
          <h3>Saved here</h3>
          ${
            saved.length
              ? saved
                  .map((record) => {
                    const placed = materializeBuyer(record);
                    return `<div class="saved-row"><div><strong>${escapeHtml(record.name)}</strong><span>${escapeHtml(placed?.segment || "Check values")}</span></div><span class="row-actions"><button type="button" data-edit="${escapeHtml(record.id)}">Edit</button><button type="button" data-remove="${escapeHtml(record.id)}">Remove</button></span></div>`;
                  })
                  .join("")
              : `<p class="quiet">None yet.</p>`
          }
        </div>
      </aside>
    </section>`;
}

function settingsPanel() {
  return `
    <form class="panel settings-form" id="settings-form">
      <header class="panel-head">
        <h3>Application</h3>
        <p>Stored in this browser. Buyers, currency, and the model are unchanged.</p>
      </header>
      <div class="form-grid">
        ${field("app-name", "Application name", `<input id="app-name" name="appName" required maxlength="40" value="${escapeHtml(state.appName)}" />`)}
        ${field("app-line", "Line under the name", `<input id="app-line" name="appLine" required maxlength="40" value="${escapeHtml(state.appLine)}" />`)}
      </div>
      <div class="form-actions">
        <button class="primary" type="submit">Save name</button>
        <button type="button" id="reset-name">Use Parcl</button>
      </div>
      ${state.settingsSaved ? `<p class="quiet saved-note">Name updated. Header and browser tab use it now.</p>` : ""}
    </form>`;
}

function view(rows, segments) {
  if (state.tab === "add") return addBuyerPanel();
  if (state.tab === "behavior") {
    return `
      <section class="grid">
        ${metricBars("Total invested", "Average per buyer.", segments, (segment) => segment.investment, compact)}
        ${metricBars("Purchase price", "Average per purchase.", segments, (segment) => segment.price, compact)}
        ${metricBars("Loan", "Share who applied.", segments, (segment) => segment.loan, (value) => `${Math.round(value * 100)}%`)}
        ${metricBars("Units", "Average properties bought.", segments, (segment) => segment.properties, (value) => value.toFixed(1))}
      </section>`;
  }
  if (state.tab === "geography") return geo(rows);
  if (state.tab === "insights") return `${insights(segments)}${table(rows)}`;
  return `
    <section class="grid">
      ${distribution(segments)}
      ${scatter(rows)}
    </section>
    ${silhouetteChart()}`;
}

function regionPicker(regions) {
  const query = state.regionQuery.trim().toLowerCase();
  const matched = regions.filter((region) => !query || region.toLowerCase().includes(query));
  const shown = [...new Set([...state.region, ...matched])].slice(0, 12);
  return `
    <section class="filter">
      <h2>Region</h2>
      <input class="search" id="region-search" placeholder="Find a region" value="${escapeHtml(state.regionQuery)}" />
      <div class="pills">
        ${shown.map((region) => toggleButton("region", region)).join("") || `<p class="quiet">No region matches.</p>`}
      </div>
    </section>`;
}

function render() {
  const rows = filtered();
  const segments = grouped(rows);
  const regions = unique(buyers, "region").filter(
    (region) => !state.country.size || buyers.some((buyer) => buyer.region === region && state.country.has(buyer.country)),
  );
  for (const region of [...state.region]) {
    if (!regions.includes(region)) state.region.delete(region);
  }
  const [title, subtitle] = PAGES[state.tab];
  const app = document.querySelector("#app");
  app.innerHTML = `
    <div class="shell">
      <header class="bar">
        <div class="brand">
          <div>
            <strong>${escapeHtml(state.appName)}</strong>
            <em>${escapeHtml(state.appLine)}</em>
          </div>
        </div>
        <nav class="tabs" aria-label="Dashboard modules">
          ${["overview", "behavior", "geography", "insights", "add", "settings"]
            .map((tab) => {
              const label = { overview: "Overview", behavior: "Behavior", geography: "Geography", insights: "Insights", add: "Add buyer", settings: "Settings" }[tab];
              return `<button type="button" data-tab="${tab}" aria-selected="${state.tab === tab}">${label}</button>`;
            })
            .join("")}
        </nav>
        <div class="currency" role="group" aria-label="Currency">
          <button type="button" data-currency="USD" aria-pressed="${state.currency === "USD"}">USD</button>
          <button type="button" data-currency="INR" aria-pressed="${state.currency === "INR"}">INR</button>
          ${
            inRupees()
              ? `<label class="fx">1 USD = ₹ <input id="fx-rate" inputmode="decimal" value="${escapeHtml(state.usdInr)}" /></label>`
              : ""
          }
        </div>
        <p class="live"><strong>${rows.length.toLocaleString()}</strong> of ${buyers.length.toLocaleString()}</p>
        <button type="button" class="menu" id="filters-toggle" aria-expanded="${state.filtersOpen}">Filters</button>
      </header>
      <div class="workspace">
        <aside class="sidebar${state.filtersOpen ? " open" : ""}">
          <div class="side-head">
            <h2>Filters</h2>
            <p>Applies to every tab. Blank means all buyers.</p>
          </div>
          <section class="filter">
            <h2>Country</h2>
            <div class="pills">${unique(buyers, "country").map((country) => toggleButton("country", country)).join("")}</div>
          </section>
          ${regionPicker(regions)}
          <section class="filter">
            <h2>Purpose</h2>
            <div class="pills">${unique(buyers, "acquisition_purpose").map((purpose) => toggleButton("purpose", purpose)).join("")}</div>
          </section>
          <section class="filter">
            <h2>Client type</h2>
            <div class="pills">${unique(buyers, "client_type").map((type) => toggleButton("clientType", type)).join("")}</div>
          </section>
        </aside>
        <main class="main">
          <header class="page-head">
            <div>
              <p class="eyebrow">K-Means · k = ${summary.k} · silhouette ${summary.silhouette.toFixed(3)}</p>
              <h1>${title}</h1>
              <p>${subtitle}</p>
            </div>
          </header>
          ${state.tab === "settings" ? "" : activeChips()}
          ${state.tab === "settings" ? settingsPanel() : rows.length ? kpis(rows) : `<p class="empty">No buyers match these filters.</p>`}
          ${state.tab === "settings" || !rows.length ? "" : view(rows, segments)}
        </main>
      </div>
    </div>`;

  const keepFocus = (selector, field) => {
    const input = document.querySelector(selector);
    input?.addEventListener("input", () => {
      state[field] = input.value;
      if (field === "query") state.page = 0;
      const start = input.selectionStart;
      render();
      const next = document.querySelector(selector);
      next?.focus();
      next?.setSelectionRange(start, start);
    });
  };

  app.querySelectorAll("[data-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      state.tab = button.dataset.tab;
      if (state.tab !== "settings") state.settingsSaved = false;
      render();
    });
  });
  document.querySelector("#settings-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form).entries());
    writeSettings(data.appName, data.appLine);
    state.settingsSaved = true;
    render();
  });
  document.querySelector("#reset-name")?.addEventListener("click", () => {
    writeSettings(DEFAULT_APP.name, DEFAULT_APP.line);
    state.settingsSaved = true;
    render();
  });
  app.querySelectorAll("[data-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      const bucket = state[button.dataset.filter];
      if (bucket.has(button.dataset.value)) bucket.delete(button.dataset.value);
      else bucket.add(button.dataset.value);
      state.page = 0;
      render();
    });
  });
  app.querySelectorAll("[data-clear]").forEach((button) => {
    button.addEventListener("click", () => {
      state[button.dataset.clear].delete(button.dataset.value);
      state.page = 0;
      render();
    });
  });
  document.querySelector("#reset")?.addEventListener("click", () => {
    state.country.clear();
    state.region.clear();
    state.purpose.clear();
    state.clientType.clear();
    state.segment.clear();
    state.page = 0;
    render();
  });
  app.querySelectorAll("[data-currency]").forEach((button) => {
    button.addEventListener("click", () => {
      const next = button.dataset.currency;
      if (next === state.currency) return;
      if (state.draft) {
        const investedUsd = inRupees()
          ? numberValue(state.draft.total_investment) / state.usdInr
          : numberValue(state.draft.total_investment);
        const priceUsd = inRupees()
          ? numberValue(state.draft.avg_purchase_price) / state.usdInr
          : numberValue(state.draft.avg_purchase_price);
        state.currency = next;
        if (Number.isFinite(investedUsd)) state.draft.total_investment = String(Math.round(shownAmount(investedUsd)));
        if (Number.isFinite(priceUsd)) state.draft.avg_purchase_price = String(Math.round(shownAmount(priceUsd)));
      } else state.currency = next;
      localStorage.setItem(FX_KEY, state.currency);
      render();
    });
  });
  document.querySelector("#fx-rate")?.addEventListener("change", (event) => {
    const rate = Number(event.target.value);
    if (!(rate > 0)) return;
    state.usdInr = rate;
    localStorage.setItem("parcl-usd-inr", String(rate));
    render();
  });
  document.querySelector("#filters-toggle")?.addEventListener("click", () => {
    state.filtersOpen = !state.filtersOpen;
    render();
  });
  keepFocus("#finder", "query");
  keepFocus("#region-search", "regionQuery");
  const form = document.querySelector("#buyer-form");
  const paintScore = () => {
    if (!form) return;
    state.draft = Object.fromEntries(new FormData(form).entries());
    const scored = scoreBuyer(state.draft);
    const box = document.querySelector("#score-preview");
    if (!box) return;
    box.innerHTML = scored.errors.length
      ? `<p class="warn">${scored.errors.map(escapeHtml).join(" ")}</p>`
      : `<p class="placed"><i class="swatch" style="background:${color(scored.segment)}"></i><strong>${escapeHtml(scored.segment)}</strong></p>
         <p>${escapeHtml(playbook(scored.segment))}</p>
         ${scored.runnerUp ? `<p class="quiet">Next: ${escapeHtml(scored.runnerUp)}.</p>` : ""}`;
  };
  form?.addEventListener("input", paintScore);
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    state.draft = Object.fromEntries(new FormData(form).entries());
    const scored = scoreBuyer(state.draft);
    if (!scored.ok) {
      paintScore();
      return;
    }
    const records = readStoredBuyers();
    const saved = {
      ...state.draft,
      total_investment: String(Math.round(scored.buyer.total_investment)),
      avg_purchase_price: String(Math.round(scored.buyer.avg_purchase_price)),
    };
    if (state.editingId) {
      const index = records.findIndex((record) => record.id === state.editingId);
      if (index >= 0) records[index] = { ...saved, id: state.editingId };
    } else {
      records.push({ ...saved, id: `N${Date.now().toString(36).toUpperCase()}` });
    }
    writeStoredBuyers(records);
    state.editingId = null;
    state.draft = defaultDraft();
    state.page = 0;
    state.tab = "insights";
    render();
  });
  document.querySelector("#cancel-edit")?.addEventListener("click", () => {
    state.editingId = null;
    state.draft = defaultDraft();
    render();
  });
  app.querySelectorAll("[data-edit]").forEach((button) => {
    button.addEventListener("click", () => {
      const record = readStoredBuyers().find((item) => item.id === button.dataset.edit);
      if (!record) return;
      state.editingId = record.id;
      state.draft = {
        ...defaultDraft(),
        ...record,
        total_investment: String(Math.round(shownAmount(record.total_investment))),
        avg_purchase_price: String(Math.round(shownAmount(record.avg_purchase_price))),
      };
      state.tab = "add";
      render();
    });
  });
  app.querySelectorAll("[data-remove]").forEach((button) => {
    button.addEventListener("click", () => {
      const records = readStoredBuyers().filter((record) => record.id !== button.dataset.remove);
      writeStoredBuyers(records);
      if (state.editingId === button.dataset.remove) {
        state.editingId = null;
        state.draft = defaultDraft();
      }
      render();
    });
  });
  document.querySelector("#prev")?.addEventListener("click", () => {
    state.page = Math.max(0, state.page - 1);
    render();
  });
  document.querySelector("#next")?.addEventListener("click", () => {
    state.page += 1;
    render();
  });
}

const [summaryResponse, buyerResponse, modelResponse] = await Promise.all([
  fetch("./data/summary.json"),
  fetch("./data/buyers.json"),
  fetch("./data/model.json"),
]);
summary = await summaryResponse.json();
model = await modelResponse.json();
baseBuyers = await buyerResponse.json();
buyers = baseBuyers.concat(readStoredBuyers().map(materializeBuyer).filter(Boolean));
render();
