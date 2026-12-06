// Study Heatmap - Chrome/Brave Extension (MV3)

const LOG_KEY = "korean_study_log";              // { "YYYY-MM-DD": totalSeconds }
const TIMER_KEY = "korean_timer_state";          // { isRunning: bool, startTimeMs: number | null }
const MILESTONES_KEY = "korean_study_milestones"; // [{ id, date, title, type }]

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEK_MON_FIRST = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const isTabMode = location.search.includes("tab=1") || window.innerWidth > 720;
if (isTabMode) {
  document.documentElement.classList.add("is-tab");
  document.body.classList.add("is-tab");
}

// DOM elements
const runningDot = document.getElementById("runningDot");
const openTabBtn = document.getElementById("openTabBtn");
const dataBtn = document.getElementById("dataBtn");

const timerDisplay = document.getElementById("timerDisplay");
const statusPill = document.getElementById("statusPill");
const todayTotalEl = document.getElementById("todayTotal");
const toggleTimerBtn = document.getElementById("toggleTimerBtn");
const manualAddBtn = document.getElementById("manualAddBtn");

const manualDrawer = document.getElementById("manualDrawer");
const manualDateInput = document.getElementById("manualDate");
const manualMinutesInput = document.getElementById("manualMinutes");
const saveManualBtn = document.getElementById("saveManualBtn");
const cancelManualBtn = document.getElementById("cancelManualBtn");

const dataDrawer = document.getElementById("dataDrawer");
const exportBtn = document.getElementById("exportBtn");
const importBtn = document.getElementById("importBtn");
const exportCsvBtn = document.getElementById("exportCsvBtn");
const importCsvBtn = document.getElementById("importCsvBtn");
const importFile = document.getElementById("importFile");
const importCsvFile = document.getElementById("importCsvFile");
const resetTodayBtn = document.getElementById("resetTodayBtn");

const prevYearBtn = document.getElementById("prevYearBtn");
const nextYearBtn = document.getElementById("nextYearBtn");
const currentYearBtn = document.getElementById("currentYearBtn");
const yearLabel = document.getElementById("yearLabel");
const heatmapSvg = document.getElementById("heatmapSvg");

const statDailyAvg = document.getElementById("statDailyAvg");
const statDaysPct = document.getElementById("statDaysPct");
const statLongestStreak = document.getElementById("statLongestStreak");
const statCurrentStreak = document.getElementById("statCurrentStreak");
const statTotalTime = document.getElementById("statTotalTime");

// New-Tab-Only DOM elements
const weekHoursVal = document.getElementById("weekHoursVal");
const weekDaysSub = document.getElementById("weekDaysSub");
const monthHoursVal = document.getElementById("monthHoursVal");
const monthDaysSub = document.getElementById("monthDaysSub");
const yearHoursVal = document.getElementById("yearHoursVal");
const yearDaysSub = document.getElementById("yearDaysSub");
const chartYearLabel = document.getElementById("chartYearLabel");

const weekPieChart = document.getElementById("weekPieChart");
const monthPieChart = document.getElementById("monthPieChart");
const yearPieChart = document.getElementById("yearPieChart");
const weekBarChart = document.getElementById("weekBarChart");
const yearBarChart = document.getElementById("yearBarChart");

const milestoneForm = document.getElementById("milestoneForm");
const milestoneDateInput = document.getElementById("milestoneDate");
const milestoneTitleInput = document.getElementById("milestoneTitle");
const milestoneTypeInput = document.getElementById("milestoneType");
const milestoneListEl = document.getElementById("milestoneList");

const tooltip = document.getElementById("tooltip");

// App state
let studyLog = {};
let timerState = { isRunning: false, startTimeMs: null };
let milestones = [];
let displayYear = new Date().getFullYear();
let tickInterval = null;

// --- Date & Formatting Helpers (Local Timezone Safe) ---

function toDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseDateKey(key) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function formatHMS(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, "0")).join(":");
}

function formatDurationHuman(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s === 0) return "0m";
  if (s < 60) return `${s}s`;
  const totalMins = Math.floor(s / 60);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

function formatHoursDecimal(totalSeconds) {
  return `${(totalSeconds / 3600).toFixed(1)}h`;
}

function formatDateReadable(date) {
  const dayName = DAYS_SHORT[date.getDay()];
  const monthName = MONTHS[date.getMonth()];
  return `${dayName}, ${monthName} ${date.getDate()}, ${date.getFullYear()}`;
}

// --- Storage Helpers ---

async function loadState() {
  const data = await chrome.storage.local.get([LOG_KEY, TIMER_KEY, MILESTONES_KEY]);
  studyLog = data[LOG_KEY] || {};
  timerState = data[TIMER_KEY] || { isRunning: false, startTimeMs: null };
  milestones = Array.isArray(data[MILESTONES_KEY]) ? data[MILESTONES_KEY] : [];
}

async function saveStudyLog() {
  await chrome.storage.local.set({ [LOG_KEY]: studyLog });
}

async function saveTimerState() {
  await chrome.storage.local.set({ [TIMER_KEY]: timerState });
}

async function saveMilestones() {
  await chrome.storage.local.set({ [MILESTONES_KEY]: milestones });
}

// --- Live Elapsed Calculation (Supports Midnight Rollover) ---

function getLiveSecondsByDate(nowMs = Date.now()) {
  const liveMap = {};
  if (!timerState.isRunning || !timerState.startTimeMs) return liveMap;

  let cursor = timerState.startTimeMs;
  if (nowMs <= cursor) return liveMap;

  while (cursor < nowMs) {
    const cursorDate = new Date(cursor);
    const nextMidnight = new Date(
      cursorDate.getFullYear(),
      cursorDate.getMonth(),
      cursorDate.getDate() + 1,
      0, 0, 0, 0
    ).getTime();
    const segmentEnd = Math.min(nowMs, nextMidnight);
    const key = toDateKey(cursorDate);
    const secs = (segmentEnd - cursor) / 1000;
    liveMap[key] = (liveMap[key] || 0) + secs;
    cursor = segmentEnd;
  }
  return liveMap;
}

function getEffectiveLog(nowMs = Date.now()) {
  const effective = { ...studyLog };
  const liveMap = getLiveSecondsByDate(nowMs);
  for (const [k, secs] of Object.entries(liveMap)) {
    effective[k] = (effective[k] || 0) + Math.floor(secs);
  }
  return effective;
}

function getMilestoneMap() {
  const map = {};
  for (const m of milestones) {
    if (!map[m.date]) map[m.date] = [];
    map[m.date].push(m);
  }
  return map;
}

// --- Stopwatch Controls ---

async function startTimer() {
  if (timerState.isRunning) return;
  timerState = { isRunning: true, startTimeMs: Date.now() };
  await saveTimerState();
  startTickLoop();
  renderAll();
}

async function stopTimer() {
  if (!timerState.isRunning || !timerState.startTimeMs) return;
  const nowMs = Date.now();
  const liveMap = getLiveSecondsByDate(nowMs);

  for (const [key, secs] of Object.entries(liveMap)) {
    const rounded = Math.round(secs);
    if (rounded > 0) {
      studyLog[key] = (studyLog[key] || 0) + rounded;
    }
  }

  timerState = { isRunning: false, startTimeMs: null };
  await saveStudyLog();
  await saveTimerState();
  stopTickLoop();
  renderAll();
}

function startTickLoop() {
  stopTickLoop();
  tickInterval = setInterval(() => {
    renderTimerUI();
    if (Math.floor(Date.now() / 1000) % 10 === 0) {
      renderHeatmap();
      renderStats();
      if (isTabMode) renderTabDashboard();
    }
  }, 250);
}

function stopTickLoop() {
  if (tickInterval) {
    clearInterval(tickInterval);
    tickInterval = null;
  }
}

function renderTimerUI() {
  const nowMs = Date.now();
  const todayKey = toDateKey(new Date(nowMs));
  const effective = getEffectiveLog(nowMs);
  const todaySecs = effective[todayKey] || 0;

  todayTotalEl.textContent = formatDurationHuman(todaySecs);

  if (timerState.isRunning && timerState.startTimeMs) {
    const sessionSecs = Math.floor((nowMs - timerState.startTimeMs) / 1000);
    timerDisplay.textContent = formatHMS(sessionSecs);
    statusPill.textContent = "Studying";
    statusPill.classList.add("running");
    runningDot.classList.add("active");
    toggleTimerBtn.textContent = "Stop";
    toggleTimerBtn.classList.remove("btn-start");
    toggleTimerBtn.classList.add("btn-stop");
  } else {
    timerDisplay.textContent = "00:00:00";
    statusPill.textContent = "Ready";
    statusPill.classList.remove("running");
    runningDot.classList.remove("active");
    toggleTimerBtn.textContent = "Start";
    toggleTimerBtn.classList.remove("btn-stop");
    toggleTimerBtn.classList.add("btn-start");
  }
}

// --- Heatmap Color Scale ---

function getColorForDay(seconds, isFuture) {
  if (!seconds || seconds <= 0) {
    if (isFuture) {
      return { fill: "var(--lvl-future)", stroke: "none" };
    }
    return { fill: "var(--lvl-0)", stroke: "var(--lvl-0-stroke)" };
  }
  const mins = seconds / 60;
  if (mins < 15) return { fill: "var(--lvl-1)", stroke: "none" };
  if (mins < 30) return { fill: "var(--lvl-2)", stroke: "none" };
  if (mins < 60) return { fill: "var(--lvl-3)", stroke: "none" };
  if (mins < 120) return { fill: "var(--lvl-4)", stroke: "none" };
  return { fill: "var(--lvl-5)", stroke: "none" };
}

// --- Heatmap SVG Renderer ---

function renderHeatmap() {
  const effective = getEffectiveLog();
  const milestoneMap = getMilestoneMap();
  const todayKey = toDateKey(new Date());
  const currentYear = new Date().getFullYear();

  yearLabel.textContent = String(displayYear);
  if (displayYear !== currentYear) {
    currentYearBtn.classList.remove("hidden");
  } else {
    currentYearBtn.classList.add("hidden");
  }

  const jan1 = new Date(displayYear, 0, 1);
  const dec31 = new Date(displayYear, 11, 31);
  const jan1Dow = jan1.getDay();
  const totalDays = Math.round((dec31 - jan1) / 86400000) + 1;
  const totalCols = Math.floor((totalDays - 1 + jan1Dow) / 7) + 1;

  const cellSize = isTabMode ? 12 : 8;
  const cellGap = isTabMode ? 3 : 2;
  const step = cellSize + cellGap;
  const leftPad = isTabMode ? 28 : 24;
  const topPad = isTabMode ? 18 : 16;
  const rightPad = 4;
  const bottomPad = 4;

  const svgWidth = leftPad + totalCols * step + rightPad;
  const svgHeight = topPad + 7 * step + bottomPad;

  heatmapSvg.setAttribute("width", String(svgWidth));
  heatmapSvg.setAttribute("height", String(svgHeight));
  heatmapSvg.setAttribute("viewBox", `0 0 ${svgWidth} ${svgHeight}`);
  heatmapSvg.innerHTML = "";

  const ns = "http://www.w3.org/2000/svg";

  [
    { row: 1, label: "Mon" },
    { row: 3, label: "Wed" },
    { row: 5, label: "Fri" },
  ].forEach(({ row, label }) => {
    const text = document.createElementNS(ns, "text");
    text.setAttribute("x", "0");
    text.setAttribute("y", String(topPad + row * step + cellSize - 1));
    text.setAttribute("class", "heatmap-day-label");
    text.textContent = label;
    heatmapSvg.appendChild(text);
  });

  let lastLabeledMonth = -1;
  for (let i = 0; i < totalDays; i++) {
    const d = new Date(displayYear, 0, 1 + i);
    const col = Math.floor((i + jan1Dow) / 7);
    const row = d.getDay();
    const x = leftPad + col * step;
    const y = topPad + row * step;

    if (d.getDate() === 1 || (i === 0 && lastLabeledMonth !== d.getMonth())) {
      const m = d.getMonth();
      if (m !== lastLabeledMonth) {
        lastLabeledMonth = m;
        const mText = document.createElementNS(ns, "text");
        mText.setAttribute("x", String(x));
        mText.setAttribute("y", "11");
        mText.setAttribute("class", "heatmap-month-label");
        mText.textContent = MONTHS[m];
        heatmapSvg.appendChild(mText);
      }
    }

    const key = toDateKey(d);
    const secs = effective[key] || 0;
    const isFuture = key > todayKey;
    const dayMilestones = milestoneMap[key] || [];
    const { fill, stroke } = getColorForDay(secs, isFuture);

    const rect = document.createElementNS(ns, "rect");
    rect.setAttribute("x", String(x));
    rect.setAttribute("y", String(y));
    rect.setAttribute("width", String(cellSize));
    rect.setAttribute("height", String(cellSize));
    rect.setAttribute("rx", "2");
    rect.setAttribute("ry", "2");
    rect.setAttribute("fill", fill);
    if (stroke !== "none") {
      rect.setAttribute("stroke", stroke);
      rect.setAttribute("stroke-width", "1");
    }

    const classes = ["heatmap-cell"];
    if (key === todayKey) classes.push("today-cell");
    if (dayMilestones.length > 0) {
      classes.push(`has-${dayMilestones[0].type}`);
    }
    rect.setAttribute("class", classes.join(" "));

    rect.addEventListener("mouseenter", (e) => showTooltip(e, d, secs, isFuture, dayMilestones));
    rect.addEventListener("mousemove", (e) => moveTooltip(e));
    rect.addEventListener("mouseleave", hideTooltip);
    rect.addEventListener("click", () => {
      manualDateInput.value = key;
      manualDrawer.classList.remove("hidden");
      dataDrawer.classList.add("hidden");
      manualMinutesInput.focus();
    });

    heatmapSvg.appendChild(rect);
  }
}

// --- Tooltip ---

function showTooltip(e, dateObj, seconds, isFuture, dayMilestones = []) {
  const dateStr = formatDateReadable(dateObj);
  let html = "";
  if (seconds > 0) {
    const mins = Math.round(seconds / 60);
    const exactLabel = seconds < 60
      ? `${seconds}s`
      : `${formatDurationHuman(seconds)} (${mins} min)`;
    html = `<strong>${exactLabel}</strong> on ${dateStr}`;
  } else if (isFuture) {
    html = `Upcoming — ${dateStr}`;
  } else {
    html = `Not studied on ${dateStr}`;
  }

  if (dayMilestones.length > 0) {
    const items = dayMilestones.map((m) => `${m.type.toUpperCase()}: ${escapeHtml(m.title)}`).join(" • ");
    html += `<div class="tooltip-milestone">${items}</div>`;
  }

  tooltip.innerHTML = html;
  tooltip.classList.remove("hidden");
  moveTooltip(e);
}

function escapeHtml(str) {
  return str.replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function moveTooltip(e) {
  const pad = 12;
  const rect = tooltip.getBoundingClientRect();
  let left = e.clientX + pad;
  let top = e.clientY - rect.height - 10;

  if (left + rect.width > window.innerWidth - 8) {
    left = e.clientX - rect.width - pad;
  }
  if (top < 8) {
    top = e.clientY + 16;
  }

  tooltip.style.left = `${Math.max(8, left)}px`;
  tooltip.style.top = `${Math.max(8, top)}px`;
}

function hideTooltip() {
  tooltip.classList.add("hidden");
}

// --- Statistics (Anki Review Heatmap style) ---

function renderStats() {
  const effective = getEffectiveLog();
  const activeKeys = Object.keys(effective)
    .filter((k) => effective[k] > 0)
    .sort();

  if (activeKeys.length === 0) {
    statDailyAvg.textContent = "0m";
    statDaysPct.textContent = "0%";
    statLongestStreak.textContent = "0 days";
    statCurrentStreak.textContent = "0 days";
    statTotalTime.textContent = "0m";
    return;
  }

  const today = new Date();
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const firstDate = parseDateKey(activeKeys[0]);
  const spanDays = Math.max(1, Math.round((todayStart - firstDate) / 86400000) + 1);

  let totalSeconds = 0;
  for (const k of activeKeys) {
    totalSeconds += effective[k];
  }

  const avgSeconds = totalSeconds / spanDays;
  statDailyAvg.textContent = formatDurationHuman(avgSeconds);

  const studiedDaysCount = activeKeys.filter((k) => parseDateKey(k) <= todayStart).length;
  const pct = Math.min(100, Math.round((studiedDaysCount / spanDays) * 100));
  statDaysPct.textContent = `${pct}% (${studiedDaysCount}/${spanDays})`;

  let longest = 0;
  let run = 0;
  let prevDate = null;
  for (const k of activeKeys) {
    const d = parseDateKey(k);
    if (prevDate) {
      const diff = Math.round((d - prevDate) / 86400000);
      run = diff === 1 ? run + 1 : 1;
    } else {
      run = 1;
    }
    if (run > longest) longest = run;
    prevDate = d;
  }

  let currentStreak = 0;
  const todayKey = toDateKey(todayStart);
  const yesterdayDate = new Date(todayStart);
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterdayKey = toDateKey(yesterdayDate);

  let cursorDate = null;
  if ((effective[todayKey] || 0) > 0) {
    cursorDate = new Date(todayStart);
  } else if ((effective[yesterdayKey] || 0) > 0) {
    cursorDate = yesterdayDate;
  }

  while (cursorDate) {
    const k = toDateKey(cursorDate);
    if ((effective[k] || 0) > 0) {
      currentStreak++;
      cursorDate.setDate(cursorDate.getDate() - 1);
    } else {
      break;
    }
  }

  statLongestStreak.textContent = `${longest} ${longest === 1 ? "day" : "days"}`;
  statCurrentStreak.textContent = `${currentStreak} ${currentStreak === 1 ? "day" : "days"}`;
  statTotalTime.textContent = formatDurationHuman(totalSeconds);
}

// --- New-Tab-Only Analytics: Pie Charts, Bar Graphs & Milestones ---

function renderDonutChart(container, segments, centerText) {
  const size = 96;
  const cx = 48;
  const cy = 48;
  const r = 36;
  const circumference = 2 * Math.PI * r;
  const total = segments.reduce((sum, s) => sum + s.value, 0);

  let circlesHtml = "";
  if (total <= 0) {
    circlesHtml = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#353841" stroke-width="14" />`;
  } else {
    let offset = 0;
    for (const seg of segments) {
      if (seg.value <= 0) continue;
      const frac = seg.value / total;
      const dash = frac * circumference;
      circlesHtml += `
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none"
          stroke="${seg.color}" stroke-width="14"
          stroke-dasharray="${dash} ${circumference - dash}"
          stroke-dashoffset="${-offset}"
          transform="rotate(-90 ${cx} ${cy})" />
      `;
      offset += dash;
    }
  }

  const legendHtml = segments
    .map(
      (s) => `
      <div class="pie-legend-item">
        <span class="pie-swatch" style="background:${s.color}"></span>
        <span>${escapeHtml(s.label)}: <strong>${escapeHtml(s.display)}</strong></span>
      </div>`
    )
    .join("");

  container.innerHTML = `
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="flex-shrink:0;">
      ${circlesHtml}
      <text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="#eceef2" font-size="12" font-weight="700">${escapeHtml(centerText)}</text>
    </svg>
    <div class="pie-legend">${legendHtml}</div>
  `;
}

function renderBarChart(container, items, width = 340, height = 140) {
  const padLeft = 26;
  const padRight = 8;
  const padTop = 18;
  const padBottom = 22;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;
  const maxHours = Math.max(1, ...items.map((d) => d.hours));
  const barGap = Math.max(4, Math.floor(chartW / items.length * 0.28));
  const barW = Math.max(8, Math.floor((chartW - barGap * (items.length - 1)) / items.length));

  const barsSvg = items
    .map((item, idx) => {
      const x = padLeft + idx * (barW + barGap);
      const h = item.hours > 0 ? Math.max(3, (item.hours / maxHours) * chartH) : 0;
      const y = padTop + chartH - h;
      const valLabel = item.hours >= 0.1 ? `${item.hours.toFixed(1)}` : "";
      return `
        <g>
          <rect x="${x}" y="${padTop}" width="${barW}" height="${chartH}" rx="3" fill="#1b1d21" />
          ${h > 0 ? `<rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="3" fill="#52b788"><title>${escapeHtml(item.label)}: ${item.hours.toFixed(2)}h</title></rect>` : ""}
          ${valLabel ? `<text x="${x + barW / 2}" y="${y - 4}" text-anchor="middle" fill="#9aa1ad" font-size="9">${valLabel}</text>` : ""}
          <text x="${x + barW / 2}" y="${height - 6}" text-anchor="middle" fill="#9aa1ad" font-size="9">${escapeHtml(item.label)}</text>
        </g>
      `;
    })
    .join("");

  container.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}">
      <line x1="${padLeft}" y1="${padTop + chartH}" x2="${width - padRight}" y2="${padTop + chartH}" stroke="#353841" stroke-width="1" />
      <text x="2" y="${padTop + 6}" fill="#6e7582" font-size="9">${maxHours.toFixed(0)}h</text>
      <text x="2" y="${padTop + chartH}" fill="#6e7582" font-size="9">0h</text>
      ${barsSvg}
    </svg>
  `;
}

function renderTabDashboard() {
  if (!isTabMode) return;

  const effective = getEffectiveLog();
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = toDateKey(todayStart);

  // 1. This Week (Mon -> Sun)
  const dowMon0 = (todayStart.getDay() + 6) % 7;
  const weekStart = new Date(todayStart);
  weekStart.setDate(weekStart.getDate() - dowMon0);

  let weekSecs = 0;
  let weekActiveDays = 0;
  let weekMissedPastDays = 0;
  let weekFutureDays = 0;
  const weekDailyBars = [];

  for (let i = 0; i < 7; i++) {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + i);
    const k = toDateKey(d);
    const s = effective[k] || 0;
    weekSecs += s;
    if (s > 0) weekActiveDays++;
    else if (k > todayKey) weekFutureDays++;
    else weekMissedPastDays++;

    weekDailyBars.push({ label: WEEK_MON_FIRST[i], hours: s / 3600 });
  }

  weekHoursVal.textContent = formatHoursDecimal(weekSecs);
  weekDaysSub.textContent = `${weekActiveDays} / 7 days active`;

  renderDonutChart(
    weekPieChart,
    [
      { label: "Studied", value: weekActiveDays, display: `${weekActiveDays}d`, color: "#52b788" },
      { label: "Missed", value: weekMissedPastDays, display: `${weekMissedPastDays}d`, color: "#1b1d21" },
      { label: "Upcoming", value: weekFutureDays, display: `${weekFutureDays}d`, color: "#4c525e" },
    ],
    formatHoursDecimal(weekSecs)
  );
  renderBarChart(weekBarChart, weekDailyBars, 320, 145);

  // 2. This Month
  const curYear = todayStart.getFullYear();
  const curMonth = todayStart.getMonth();
  const daysInMonth = new Date(curYear, curMonth + 1, 0).getDate();

  let monthSecs = 0;
  let monthActiveDays = 0;
  const weekBuckets = [0, 0, 0, 0, 0];

  for (let day = 1; day <= daysInMonth; day++) {
    const d = new Date(curYear, curMonth, day);
    const k = toDateKey(d);
    const s = effective[k] || 0;
    monthSecs += s;
    if (s > 0) monthActiveDays++;
    const bucketIdx = Math.min(4, Math.floor((day - 1) / 7));
    weekBuckets[bucketIdx] += s;
  }

  monthHoursVal.textContent = formatHoursDecimal(monthSecs);
  monthDaysSub.textContent = `${monthActiveDays} active ${monthActiveDays === 1 ? "day" : "days"}`;

  const bucketColors = ["#2d6a4f", "#40916c", "#52b788", "#74e89b", "#38bdf8"];
  renderDonutChart(
    monthPieChart,
    weekBuckets.map((secs, idx) => ({
      label: `Week ${idx + 1}`,
      value: secs,
      display: formatHoursDecimal(secs),
      color: bucketColors[idx],
    })),
    formatHoursDecimal(monthSecs)
  );

  // 3. Selected Year (displayYear)
  chartYearLabel.textContent = String(displayYear);
  const monthlyHours = new Array(12).fill(0);
  const quarterSecs = [0, 0, 0, 0];
  let yearSecs = 0;
  let yearActiveDays = 0;

  for (let m = 0; m < 12; m++) {
    const dim = new Date(displayYear, m + 1, 0).getDate();
    for (let day = 1; day <= dim; day++) {
      const k = toDateKey(new Date(displayYear, m, day));
      const s = effective[k] || 0;
      if (s > 0) {
        yearSecs += s;
        yearActiveDays++;
        monthlyHours[m] += s / 3600;
        quarterSecs[Math.floor(m / 3)] += s;
      }
    }
  }

  yearHoursVal.textContent = formatHoursDecimal(yearSecs);
  yearDaysSub.textContent = `${yearActiveDays} active ${yearActiveDays === 1 ? "day" : "days"}`;

  const qColors = ["#2d6a4f", "#40916c", "#52b788", "#74e89b"];
  renderDonutChart(
    yearPieChart,
    quarterSecs.map((secs, idx) => ({
      label: `Q${idx + 1}`,
      value: secs,
      display: formatHoursDecimal(secs),
      color: qColors[idx],
    })),
    formatHoursDecimal(yearSecs)
  );

  renderBarChart(
    yearBarChart,
    MONTHS.map((m, idx) => ({ label: m, hours: monthlyHours[idx] })),
    460,
    145
  );

  renderMilestonesList();
}

function renderMilestonesList() {
  if (!isTabMode) return;
  if (milestones.length === 0) {
    milestoneListEl.innerHTML = `<div class="milestone-empty">No milestones, events, or deadlines added yet.</div>`;
    return;
  }

  const today = new Date();
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const sorted = [...milestones].sort((a, b) => a.date.localeCompare(b.date));

  milestoneListEl.innerHTML = sorted
    .map((m) => {
      const d = parseDateKey(m.date);
      const diffDays = Math.round((d - todayStart) / 86400000);
      let countdown = "Today!";
      if (diffDays > 0) countdown = `in ${diffDays}d`;
      else if (diffDays < 0) countdown = `${Math.abs(diffDays)}d ago`;

      return `
        <div class="milestone-item">
          <div class="milestone-left">
            <span class="type-badge ${escapeHtml(m.type)}">${escapeHtml(m.type)}</span>
            <div>
              <div class="milestone-title">${escapeHtml(m.title)}</div>
              <div class="milestone-date">${escapeHtml(formatDateReadable(d))}</div>
            </div>
          </div>
          <div class="milestone-right">
            <span class="milestone-countdown">${countdown}</span>
            <button class="delete-milestone-btn" data-id="${escapeHtml(m.id)}" title="Remove">×</button>
          </div>
        </div>
      `;
    })
    .join("");

  milestoneListEl.querySelectorAll(".delete-milestone-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      milestones = milestones.filter((m) => m.id !== btn.dataset.id);
      await saveMilestones();
      renderAll();
    });
  });
}

function renderAll() {
  renderTimerUI();
  renderHeatmap();
  renderStats();
  if (isTabMode) {
    renderTabDashboard();
  }
}

// --- Event Listeners ---

toggleTimerBtn.addEventListener("click", () => {
  if (timerState.isRunning) {
    stopTimer();
  } else {
    startTimer();
  }
});

prevYearBtn.addEventListener("click", () => {
  displayYear -= 1;
  renderHeatmap();
  if (isTabMode) renderTabDashboard();
});

nextYearBtn.addEventListener("click", () => {
  displayYear += 1;
  renderHeatmap();
  if (isTabMode) renderTabDashboard();
});

currentYearBtn.addEventListener("click", () => {
  displayYear = new Date().getFullYear();
  renderHeatmap();
  if (isTabMode) renderTabDashboard();
});

openTabBtn.addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("popup.html?tab=1") });
});

manualAddBtn.addEventListener("click", () => {
  manualDateInput.value = toDateKey(new Date());
  manualDrawer.classList.toggle("hidden");
  dataDrawer.classList.add("hidden");
});

cancelManualBtn.addEventListener("click", () => {
  manualDrawer.classList.add("hidden");
});

saveManualBtn.addEventListener("click", async () => {
  const dateKey = manualDateInput.value;
  const mins = parseInt(manualMinutesInput.value, 10);
  if (!dateKey || isNaN(mins) || mins <= 0) return;

  studyLog[dateKey] = (studyLog[dateKey] || 0) + mins * 60;
  await saveStudyLog();
  manualMinutesInput.value = "";
  manualDrawer.classList.add("hidden");
  renderAll();
});

dataBtn.addEventListener("click", () => {
  dataDrawer.classList.toggle("hidden");
  manualDrawer.classList.add("hidden");
});

exportBtn.addEventListener("click", () => {
  const payload = JSON.stringify({ studyLog, milestones, exportedAt: new Date().toISOString() }, null, 2);
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `study-heatmap-${toDateKey(new Date())}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

exportCsvBtn.addEventListener("click", () => {
  const rows = ["date,seconds,minutes,hours"];
  const keys = Object.keys(studyLog).filter((k) => studyLog[k] > 0).sort();
  for (const k of keys) {
    const secs = Math.round(studyLog[k]);
    const mins = (secs / 60).toFixed(2);
    const hrs = (secs / 3600).toFixed(2);
    rows.push(`${k},${secs},${mins},${hrs}`);
  }
  const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `study-heatmap-${toDateKey(new Date())}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

importBtn.addEventListener("click", () => {
  importFile.click();
});

importCsvBtn.addEventListener("click", () => {
  importCsvFile.click();
});

importCsvFile.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let hasSecondsCol = true;
    for (let i = 0; i < lines.length; i++) {
      const parts = lines[i].split(",").map((p) => p.trim().replace(/^"|"$/g, ""));
      if (i === 0 && !/^\d{4}-\d{2}-\d{2}$/.test(parts[0])) {
        const headerLower = parts.map((h) => h.toLowerCase());
        hasSecondsCol = headerLower.includes("seconds") || headerLower.length >= 2;
        if (headerLower[1] === "minutes") hasSecondsCol = false;
        continue;
      }
      const dateKey = parts[0];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
      const val = parseFloat(parts[1]);
      if (isNaN(val) || val < 0) continue;
      const secs = hasSecondsCol ? Math.round(val) : Math.round(val * 60);
      studyLog[dateKey] = Math.max(studyLog[dateKey] || 0, secs);
    }
    await saveStudyLog();
    renderAll();
  } catch (err) {
    // Ignore malformed CSV
  } finally {
    importCsvFile.value = "";
  }
});

importFile.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const incoming = parsed.studyLog || parsed;
    if (incoming && typeof incoming === "object") {
      for (const [k, v] of Object.entries(incoming)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === "number" && v >= 0) {
          studyLog[k] = Math.max(studyLog[k] || 0, Math.round(v));
        }
      }
      await saveStudyLog();
    }
    if (Array.isArray(parsed.milestones)) {
      milestones = parsed.milestones;
      await saveMilestones();
    }
    renderAll();
  } catch (err) {
    // Ignore malformed JSON
  } finally {
    importFile.value = "";
  }
});

resetTodayBtn.addEventListener("click", async () => {
  const todayKey = toDateKey(new Date());
  delete studyLog[todayKey];
  if (timerState.isRunning) {
    timerState = { isRunning: false, startTimeMs: null };
    await saveTimerState();
    stopTickLoop();
  }
  await saveStudyLog();
  dataDrawer.classList.add("hidden");
  renderAll();
});

if (milestoneForm) {
  milestoneDateInput.value = toDateKey(new Date());
  milestoneForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const date = milestoneDateInput.value;
    const title = milestoneTitleInput.value.trim();
    const type = milestoneTypeInput.value;
    if (!date || !title) return;

    milestones.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      date,
      title,
      type,
    });
    await saveMilestones();
    milestoneTitleInput.value = "";
    renderAll();
  });
}

// --- Initialize ---

(async function init() {
  await loadState();
  if (timerState.isRunning) {
    startTickLoop();
  }
  renderAll();
})();
