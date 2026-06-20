/* =============================================
   ExpenseFlow — app.js
   Full chart logic, data engine, interactions
   ============================================= */

'use strict';

// ─── Category definitions ───────────────────────────────────────────────────
const CATEGORIES = [
  { id: 'food',      label: 'Food',      emoji: '🍔', color: '#f59e0b' },
  { id: 'transport', label: 'Transport', emoji: '🚗', color: '#06b6d4' },
  { id: 'housing',   label: 'Housing',   emoji: '🏠', color: '#8b5cf6' },
  { id: 'health',    label: 'Health',    emoji: '💊', color: '#10b981' },
  { id: 'shopping',  label: 'Shopping',  emoji: '🛍️', color: '#ec4899' },
  { id: 'entertain', label: 'Fun',       emoji: '🎮', color: '#f97316' },
  { id: 'education', label: 'Education', emoji: '📚', color: '#3b82f6' },
  { id: 'other',     label: 'Other',     emoji: '💡', color: '#7a8399' },
];

// ─── Seed data ───────────────────────────────────────────────────────────────
function generateSeedData() {
  const now = new Date();
  const expenses = [];
  const catIds = CATEGORIES.map(c => c.id);

  // Populate last 12 months
  for (let m = 11; m >= 0; m--) {
    const month = new Date(now.getFullYear(), now.getMonth() - m, 1);
    const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const txCount = 12 + Math.floor(Math.random() * 14);
    for (let t = 0; t < txCount; t++) {
      const day = 1 + Math.floor(Math.random() * daysInMonth);
      const cat = catIds[Math.floor(Math.random() * catIds.length)];
      const amount = parseFloat((10 + Math.random() * 190).toFixed(2));
      expenses.push({
        id: crypto.randomUUID(),
        name: randomExpenseName(cat),
        amount,
        category: cat,
        date: new Date(month.getFullYear(), month.getMonth(), day).toISOString().slice(0, 10),
      });
    }
  }
  return expenses;
}

function randomExpenseName(cat) {
  const map = {
    food:      ['Grocery Store','Restaurant','Coffee Shop','Fast Food','Bakery','Sushi Bar'],
    transport: ['Gas Station','Uber Ride','Bus Pass','Parking','Train Ticket','Car Wash'],
    housing:   ['Rent','Electricity','Water Bill','Internet','Home Supplies','Furniture'],
    health:    ['Pharmacy','Doctor Visit','Gym','Vitamins','Dental Checkup','Eye Care'],
    shopping:  ['Amazon Order','Clothing Store','Electronics','Shoes','Books','Gift'],
    entertain: ['Netflix','Spotify','Movie Night','Concert','Video Game','Streaming'],
    education: ['Online Course','Textbook','Workshop','Tutoring','Conference','Membership'],
    other:     ['Miscellaneous','ATM Withdrawal','Bank Fee','Donation','Subscription','Other'],
  };
  const list = map[cat] || map.other;
  return list[Math.floor(Math.random() * list.length)];
}

// ─── State ───────────────────────────────────────────────────────────────────

/**
 * SECURITY: Validate and sanitize records loaded from localStorage.
 * Rejects records missing required fields, with out-of-range amounts,
 * invalid date strings, or unrecognised category IDs — preventing
 * prototype-pollution and stored-injection payloads.
 */
const VALID_CAT_IDS = new Set(CATEGORIES.map(c => c.id));
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;          // ISO YYYY-MM-DD only
const SAFE_TEXT_RE = /^[\p{L}\p{N}\p{Z}\p{P}\p{Emoji}]{1,80}$/u; // printable, ≤80 chars
const MAX_AMOUNT = 999_999;
const MIN_AMOUNT = 0.01;

function validateStoredData(raw) {
  if (!Array.isArray(raw)) return null;
  const clean = [];
  for (const e of raw) {
    if (
      typeof e !== 'object' || e === null ||
      typeof e.id !== 'string' ||
      typeof e.name !== 'string' ||
      typeof e.amount !== 'number' ||
      typeof e.date !== 'string' ||
      typeof e.category !== 'string'
    ) continue;

    const name   = e.name.trim().slice(0, 80);
    const amount = e.amount;
    const date   = e.date.trim();
    const cat    = e.category;

    if (!SAFE_TEXT_RE.test(name))             continue; // reject HTML/script in names
    if (!isFinite(amount) || amount < MIN_AMOUNT || amount > MAX_AMOUNT) continue;
    if (!DATE_RE.test(date) || isNaN(new Date(date).getTime())) continue;
    if (!VALID_CAT_IDS.has(cat))              continue;

    clean.push({ id: String(e.id).slice(0, 36), name, amount, category: cat, date });
  }
  return clean.length ? clean : null;
}

/**
 * SECURITY: HTML-escape a string before inserting into innerHTML/insertAdjacentHTML.
 * Converts the five dangerous HTML metacharacters to their safe entity equivalents.
 */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;')
    .replace(/'/g,  '&#x27;');
}

/**
 * SECURITY: Sanitize free-text user input.
 * - Strips leading/trailing whitespace
 * - Removes control characters (0x00–0x1F, 0x7F–0x9F)
 * - Collapses multiple spaces
 * - Enforces max length
 */
function sanitizeText(str, maxLen = 80) {
  return String(str)
    .trim()
    // Strip ASCII + Unicode control characters
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
    // Collapse runs of whitespace to a single space
    .replace(/\s+/g, ' ')
    .slice(0, maxLen);
}

const _rawStored = (() => {
  try { return JSON.parse(localStorage.getItem('expenseflow_data')); }
  catch { return null; }
})();

let expenses = validateStoredData(_rawStored) || generateSeedData();
let selectedCategory = 'food';
let barRange = 6; // months shown in bar chart
let barChartInstance = null;
let donutChartInstance = null;
let lineChartInstance = null;

function saveData() {
  localStorage.setItem('expenseflow_data', JSON.stringify(expenses));
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function fmt(val) {
  return '$' + val.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}
function getCat(id) { return CATEGORIES.find(c => c.id === id) || CATEGORIES[CATEGORIES.length - 1]; }

function getMonthKey(dateStr) { return dateStr.slice(0, 7); } // "YYYY-MM"

function getMonthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'short', year: '2-digit' });
}

// ─── KPI Computation ─────────────────────────────────────────────────────────
function computeKPIs() {
  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const lastMonth = (() => { const d = new Date(now.getFullYear(), now.getMonth() - 1, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();

  let total = 0, thisM = 0, lastM = 0;
  const catTotals = {};

  expenses.forEach(e => {
    total += e.amount;
    const mk = getMonthKey(e.date);
    if (mk === thisMonth) thisM += e.amount;
    if (mk === lastMonth) lastM += e.amount;
    catTotals[e.category] = (catTotals[e.category] || 0) + e.amount;
  });

  // Daily average (last 30 days)
  const cutoff30 = new Date(now); cutoff30.setDate(cutoff30.getDate() - 30);
  const last30total = expenses.filter(e => new Date(e.date) >= cutoff30).reduce((s, e) => s + e.amount, 0);
  const dailyAvg = last30total / 30;

  // Top category
  const topCatId = Object.entries(catTotals).sort((a, b) => b[1] - a[1])[0]?.[0];
  const topCat = topCatId ? getCat(topCatId) : null;

  return { total, thisM, lastM, dailyAvg, topCat, catTotals };
}

function renderKPIs() {
  const { total, thisM, lastM, dailyAvg, topCat } = computeKPIs();

  document.getElementById('kpiTotalVal').textContent = fmt(total);
  document.getElementById('kpiMonthVal').textContent = fmt(thisM);
  document.getElementById('kpiAvgVal').textContent = '$' + dailyAvg.toFixed(0);
  document.getElementById('kpiTopVal').textContent = topCat ? `${topCat.emoji} ${topCat.label}` : '—';

  // Month-over-month
  const mom = lastM > 0 ? ((thisM - lastM) / lastM) * 100 : 0;
  const momEl = document.getElementById('kpiMonthTrend');
  if (mom >= 0) {
    momEl.textContent = `↑ ${Math.abs(mom).toFixed(1)}%`;
    momEl.className = 'kpi-trend kpi-trend--up';
  } else {
    momEl.textContent = `↓ ${Math.abs(mom).toFixed(1)}%`;
    momEl.className = 'kpi-trend kpi-trend--down';
  }
}

// ─── Chart.js Defaults ───────────────────────────────────────────────────────
function setChartDefaults() {
  Chart.defaults.color = '#5c6880';
  Chart.defaults.font.family = "'Inter', sans-serif";
  Chart.defaults.font.size = 12;
}

// ─── Bar Chart ───────────────────────────────────────────────────────────────
function buildBarData(months) {
  const now = new Date();
  const labels = [];
  const totals = [];

  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    labels.push(getMonthLabel(key));
    const sum = expenses.filter(e => getMonthKey(e.date) === key).reduce((s, e) => s + e.amount, 0);
    totals.push(parseFloat(sum.toFixed(2)));
  }
  return { labels, totals };
}

function renderBarChart() {
  const { labels, totals } = buildBarData(barRange);
  const ctx = document.getElementById('barChart').getContext('2d');

  const maxVal = Math.max(...totals);
  const gradient = ctx.createLinearGradient(0, 0, 0, 260);
  gradient.addColorStop(0, 'rgba(99,102,241,0.85)');
  gradient.addColorStop(0.5, 'rgba(124,58,237,0.55)');
  gradient.addColorStop(1, 'rgba(99,102,241,0.12)');

  const hoverGradient = ctx.createLinearGradient(0, 0, 0, 260);
  hoverGradient.addColorStop(0, 'rgba(165,180,252,0.95)');
  hoverGradient.addColorStop(1, 'rgba(99,102,241,0.4)');

  if (barChartInstance) barChartInstance.destroy();
  barChartInstance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Total Spent',
        data: totals,
        backgroundColor: gradient,
        hoverBackgroundColor: hoverGradient,
        borderRadius: 10,
        borderSkipped: false,
        borderWidth: 0,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: 'rgba(6,8,20,0.95)',
          borderColor: 'rgba(99,102,241,0.3)',
          borderWidth: 1,
          padding: 12,
          cornerRadius: 10,
          titleColor: '#a5b4fc',
          bodyColor: '#dde4f0',
          callbacks: {
            label: ctx => `  ${fmt(ctx.parsed.y)}`,
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { color: '#5c6880', font: { size: 11 } },
        },
        y: {
          grid: { color: 'rgba(255,255,255,0.035)', lineWidth: 1 },
          border: { display: false },
          ticks: { color: '#5c6880', font: { size: 11 }, callback: v => '$' + (v >= 1000 ? (v/1000).toFixed(1)+'k' : v) },
          suggestedMin: 0,
          suggestedMax: maxVal * 1.18,
        }
      },
      animation: { duration: 700, easing: 'easeOutQuart' },
    }
  });
}

// ─── Donut Chart ─────────────────────────────────────────────────────────────
function renderDonutChart() {
  const { catTotals } = computeKPIs();
  const cats = CATEGORIES.filter(c => catTotals[c.id]);
  const total = cats.reduce((s, c) => s + (catTotals[c.id] || 0), 0);

  document.getElementById('donutTotal').textContent = fmt(total);

  const ctx = document.getElementById('donutChart').getContext('2d');
  if (donutChartInstance) donutChartInstance.destroy();
  donutChartInstance = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: cats.map(c => c.label),
      datasets: [{
        data: cats.map(c => catTotals[c.id] || 0),
        backgroundColor: cats.map(c => c.color),
        hoverBackgroundColor: cats.map(c => c.color + 'cc'),
        borderWidth: 2,
        borderColor: 'rgba(5,8,16,0.9)',
        hoverOffset: 10,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '70%',
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: 'rgba(6,8,20,0.95)',
          borderColor: 'rgba(255,255,255,0.08)',
          borderWidth: 1,
          padding: 12,
          cornerRadius: 10,
          callbacks: {
            label: ctx => `  ${fmt(ctx.parsed)} (${((ctx.parsed / total) * 100).toFixed(1)}%)`
          }
        }
      },
      animation: { animateRotate: true, duration: 800, easing: 'easeOutQuart' },
    }
  });

  // Build legend using safe DOM methods — no insertAdjacentHTML with untrusted data
  const legendEl = document.getElementById('legend');
  legendEl.innerHTML = '';
  const sorted = [...cats].sort((a, b) => (catTotals[b.id] || 0) - (catTotals[a.id] || 0));
  sorted.slice(0, 5).forEach(c => {
    const pct = total > 0 ? ((catTotals[c.id] / total) * 100).toFixed(1) : 0;

    const item = document.createElement('div');
    item.className = 'legend-item';

    const dot = document.createElement('div');
    dot.className = 'legend-dot';
    dot.style.background = c.color; // c.color is from CATEGORIES constant — trusted

    const nameSpan = document.createElement('span');
    nameSpan.className = 'legend-name';
    nameSpan.textContent = `${c.emoji} ${c.label}`; // from CATEGORIES constant — trusted

    const valSpan = document.createElement('span');
    valSpan.className = 'legend-val';
    valSpan.textContent = fmt(catTotals[c.id]); // numeric — safe

    const pctSpan = document.createElement('span');
    pctSpan.className = 'legend-pct';
    pctSpan.textContent = `${pct}%`; // numeric — safe

    item.append(dot, nameSpan, valSpan, pctSpan);
    legendEl.appendChild(item);
  });
}

// ─── Line Chart ──────────────────────────────────────────────────────────────
function renderLineChart() {
  const now = new Date();
  const labels = [], data = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now); d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    labels.push(i === 0 ? 'Today' : i % 5 === 0 ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');
    const sum = expenses.filter(e => e.date === key).reduce((s, e) => s + e.amount, 0);
    data.push(parseFloat(sum.toFixed(2)));
  }

  // Trend direction
  const first15 = data.slice(0,15).reduce((a,b)=>a+b,0)/15;
  const last15 = data.slice(15).reduce((a,b)=>a+b,0)/15;
  const trendUp = last15 >= first15;
  const badge = document.getElementById('trendBadge');
  const trendText = document.getElementById('trendText');
  if (trendUp) {
    badge.style.background = 'rgba(239,68,68,0.15)';
    badge.style.color = '#f87171';
    trendText.textContent = '↑ Trending up';
  } else {
    badge.style.background = 'rgba(16,185,129,0.15)';
    badge.style.color = '#6ee7b7';
    trendText.textContent = '↓ Trending down';
  }

  const ctx = document.getElementById('lineChart').getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 260);
  grad.addColorStop(0, 'rgba(14,165,233,0.28)');
  grad.addColorStop(0.5, 'rgba(14,165,233,0.08)');
  grad.addColorStop(1, 'rgba(14,165,233,0.0)');

  if (lineChartInstance) lineChartInstance.destroy();
  lineChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Daily Spend',
        data,
        borderColor: '#0ea5e9',
        borderWidth: 2,
        pointBackgroundColor: '#0ea5e9',
        pointRadius: 0,
        pointHoverRadius: 5,
        pointHoverBackgroundColor: '#7dd3fc',
        pointHoverBorderColor: 'rgba(255,255,255,0.8)',
        pointHoverBorderWidth: 2,
        fill: true,
        backgroundColor: grad,
        tension: 0.45,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: 'rgba(6,8,20,0.95)',
          borderColor: 'rgba(14,165,233,0.3)',
          borderWidth: 1,
          padding: 12,
          cornerRadius: 10,
          titleColor: '#7dd3fc',
          bodyColor: '#dde4f0',
          callbacks: {
            title: items => {
              const idx = items[0].dataIndex;
              const d = new Date(now); d.setDate(d.getDate() - (29 - idx));
              return d.toLocaleDateString('en-US', { weekday:'short', month:'short', day:'numeric' });
            },
            label: ctx => `  Spent: ${fmt(ctx.parsed.y)}`,
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { color: '#5c6880', font: { size: 10 }, maxRotation: 0 },
        },
        y: {
          grid: { color: 'rgba(255,255,255,0.03)' },
          border: { display: false },
          ticks: { color: '#5c6880', font: { size: 11 }, callback: v => '$' + (v >= 1000 ? (v/1000).toFixed(1)+'k' : v) },
          suggestedMin: 0,
        }
      },
      animation: { duration: 800, easing: 'easeOutQuart' },
    }
  });
}

// ─── Transactions List ────────────────────────────────────────────────────────
function renderTransactions(limit = 8) {
  const sorted = [...expenses].sort((a, b) => new Date(b.date) - new Date(a.date));
  const visible = sorted.slice(0, limit);
  const list = document.getElementById('transactionsList');
  list.innerHTML = '';

  visible.forEach(e => {
    const cat = getCat(e.category);
    const dateLabel = new Date(e.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

    // ── SECURITY: build DOM nodes instead of using insertAdjacentHTML with user data ──
    // e.name is user-supplied free text — NEVER interpolate into HTML strings.
    const item = document.createElement('div');
    item.className = 'tx-item';
    item.dataset.id = escapeHtml(e.id); // belt-and-suspenders on the UUID

    const icon = document.createElement('div');
    icon.className = 'tx-icon';
    icon.style.background = `${cat.color}22`; // cat.color is from CATEGORIES constant
    icon.style.color = cat.color;
    icon.textContent = cat.emoji;              // emoji from CATEGORIES constant — safe

    const details = document.createElement('div');
    details.className = 'tx-details';

    const txName = document.createElement('div');
    txName.className = 'tx-name';
    txName.textContent = e.name; // textContent auto-escapes — XSS-safe

    const txMeta = document.createElement('div');
    txMeta.className = 'tx-meta';
    txMeta.textContent = `${cat.label} · ${dateLabel}`; // cat.label is trusted; dateLabel is locale-formatted number

    const txAmount = document.createElement('div');
    txAmount.className = 'tx-amount tx-amount--neg';
    txAmount.textContent = `-${fmt(e.amount)}`; // fmt() returns numeric string — safe

    details.append(txName, txMeta);
    item.append(icon, details, txAmount);
    list.appendChild(item);
  });
}

// ─── Full Refresh ─────────────────────────────────────────────────────────────
function refreshAll() {
  renderKPIs();
  renderBarChart();
  renderDonutChart();
  renderLineChart();
  renderTransactions();
}

// ─── Modal ────────────────────────────────────────────────────────────────────
function buildCategoryGrid() {
  const grid = document.getElementById('categoryGrid');
  CATEGORIES.forEach(c => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cat-btn' + (c.id === selectedCategory ? ' selected' : '');
    btn.dataset.id = c.id;
    btn.id = `cat-${c.id}`;
    btn.innerHTML = `${c.emoji}<span>${c.label}</span>`;
    btn.addEventListener('click', () => {
      selectedCategory = c.id;
      document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
    });
    grid.appendChild(btn);
  });
}

function openModal() {
  document.getElementById('expDate').value = new Date().toISOString().slice(0, 10);
  document.getElementById('modalOverlay').classList.add('open');
  document.getElementById('expName').focus();
}

function closeModal() {
  document.getElementById('modalOverlay').classList.remove('open');
  document.getElementById('expenseForm').reset();
}

document.getElementById('btnAddExpense').addEventListener('click', openModal);
document.getElementById('modalClose').addEventListener('click', closeModal);
document.getElementById('modalOverlay').addEventListener('click', e => {
  if (e.target === document.getElementById('modalOverlay')) closeModal();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeModal();
});

document.getElementById('expenseForm').addEventListener('submit', e => {
  e.preventDefault();

  // ── SECURITY: sanitize and validate all user inputs before storage ──
  const rawName   = document.getElementById('expName').value;
  const rawAmount = document.getElementById('expAmount').value;
  const rawDate   = document.getElementById('expDate').value;

  // 1. Sanitize free text (strip control chars, collapse whitespace, enforce length)
  const name = sanitizeText(rawName, 80);

  // 2. Reject blank or suspiciously short names; also reject HTML-looking content
  if (!name || name.length < 1) return;
  // Block any remaining tag-like patterns after sanitisation
  if (/<[^>]*>|javascript:|data:/i.test(name)) return;

  // 3. Amount: must be a finite number within accepted bounds
  const amount = parseFloat(rawAmount);
  if (!isFinite(amount) || amount < MIN_AMOUNT || amount > MAX_AMOUNT) return;
  // Round to cents to prevent floating-point injection of extreme precision
  const safeAmount = Math.round(amount * 100) / 100;

  // 4. Date: must match ISO format and resolve to a real calendar date
  const date = rawDate.trim();
  if (!DATE_RE.test(date)) return;
  const parsedDate = new Date(date);
  if (isNaN(parsedDate.getTime())) return;
  // Reject implausible dates (before 2000 or more than 1 year in the future)
  const now = new Date();
  const minDate = new Date('2000-01-01');
  const maxDate = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate());
  if (parsedDate < minDate || parsedDate > maxDate) return;

  // 5. Category must be one of the known set
  if (!VALID_CAT_IDS.has(selectedCategory)) return;

  expenses.push({
    id: crypto.randomUUID(),
    name,             // sanitized
    amount: safeAmount, // validated numeric
    category: selectedCategory, // allowlist-validated
    date,             // format-validated
  });
  saveData();
  closeModal();
  refreshAll();

  // Flash the transactions list
  const list = document.getElementById('transactionsList');
  list.style.opacity = '0.5';
  setTimeout(() => { list.style.transition = 'opacity 0.3s'; list.style.opacity = '1'; }, 50);
});

// View all toggle
let showAll = false;
document.getElementById('viewAllBtn').addEventListener('click', () => {
  showAll = !showAll;
  renderTransactions(showAll ? expenses.length : 8);
  document.getElementById('viewAllBtn').textContent = showAll ? 'Show Less' : 'View All';
});

// Bar chart range controls
document.getElementById('ctrlBar6m').addEventListener('click', () => {
  barRange = 6;
  document.getElementById('ctrlBar6m').classList.add('ctrl-btn--active');
  document.getElementById('ctrlBar12m').classList.remove('ctrl-btn--active');
  renderBarChart();
});
document.getElementById('ctrlBar12m').addEventListener('click', () => {
  barRange = 12;
  document.getElementById('ctrlBar12m').classList.add('ctrl-btn--active');
  document.getElementById('ctrlBar6m').classList.remove('ctrl-btn--active');
  renderBarChart();
});

// ─── PII Control: Clear All Data ─────────────────────────────────────────────
document.getElementById('btnClearData').addEventListener('click', () => {
  const confirmed = window.confirm(
    'Clear all expense data from this browser?\n\nThis permanently deletes all transactions from local storage and cannot be undone.'
  );
  if (!confirmed) return;
  localStorage.removeItem('expenseflow_data');
  expenses = generateSeedData();
  showAll = false;
  document.getElementById('viewAllBtn').textContent = 'View All';
  refreshAll();
});

// ─── Boot ─────────────────────────────────────────────────────────────────────
(function init() {
  setChartDefaults();
  buildCategoryGrid();
  refreshAll();
})();
