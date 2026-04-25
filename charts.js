/**
 * EcoCore Charts — Canvas-based Gantt + Sparklines
 */
'use strict';

const Charts = (() => {

  // ── Sparkline helper ──────────────────────────────────────
  const sparkHistory = { efficiency: [], temp: [], throughput: [], freq: [] };
  const MAX_HIST = 60;

  function pushHistory(key, val) {
    sparkHistory[key].push(val);
    if (sparkHistory[key].length > MAX_HIST) sparkHistory[key].shift();
  }

  function drawSparkline(canvasId, data, colorStr, fillColor) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    // Read layout width from the card, not the canvas itself (canvas.offsetWidth
    // reports its own pixel width which may already be stale after CSS changes)
    const W = canvas.parentElement ? canvas.parentElement.clientWidth - 36 : 260;
    const H = 60;
    canvas.width  = Math.max(W, 60);
    canvas.height = H;

    ctx.clearRect(0, 0, W, H);
    if (data.length < 2) return;

    const min = Math.min(...data);
    const max = Math.max(...data) || 1;
    const range = max - min || 1;

    const pts = data.map((v, i) => ({
      x: (i / (data.length - 1)) * W,
      y: H - ((v - min) / range) * (H - 8) - 4,
    }));

    // Fill
    ctx.beginPath();
    ctx.moveTo(pts[0].x, H);
    pts.forEach(p => ctx.lineTo(p.x, p.y));
    ctx.lineTo(pts[pts.length - 1].x, H);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();

    // Line
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    pts.forEach(p => ctx.lineTo(p.x, p.y));
    ctx.strokeStyle = colorStr;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Last dot
    const last = pts[pts.length - 1];
    ctx.beginPath();
    ctx.arc(last.x, last.y, 3, 0, Math.PI * 2);
    ctx.fillStyle = colorStr;
    ctx.fill();
  }

  // ── Power comparison chart ────────────────────────────────
  const powerHistory = { baseline: [], actual: [] };
  const MAX_POWER = 40;

  function pushPower(baseline, actual) {
    powerHistory.baseline.push(baseline);
    powerHistory.actual.push(actual);
    if (powerHistory.baseline.length > MAX_POWER) {
      powerHistory.baseline.shift();
      powerHistory.actual.shift();
    }
  }

  function drawPowerChart() {
    const canvas = document.getElementById('chart-power-compare');
    if (!canvas) return;
    const W = canvas.parentElement ? canvas.parentElement.clientWidth - 36 : 700;
    const H = 130;
    canvas.width  = Math.max(W, 200);
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);

    const base = powerHistory.baseline;
    const act  = powerHistory.actual;
    if (base.length < 2) return;

    const allVals = [...base, ...act];
    const max = Math.max(...allVals, 1);

    function drawLine(data, color, fillColor) {
      if (data.length < 2) return;
      const pts = data.map((v, i) => ({
        x: (i / (MAX_POWER - 1)) * W,
        y: H - (v / max) * (H - 10) - 5,
      }));
      ctx.beginPath();
      ctx.moveTo(pts[0].x, H);
      pts.forEach(p => ctx.lineTo(p.x, p.y));
      ctx.lineTo(pts[pts.length - 1].x, H);
      ctx.closePath();
      ctx.fillStyle = fillColor;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      pts.forEach(p => ctx.lineTo(p.x, p.y));
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }

    drawLine(base, '#c8b898', 'rgba(200,184,152,0.18)');
    drawLine(act,  '#8b4513', 'rgba(139,69,19,0.15)');

    // Legend
    ctx.font = '10px "Inconsolata", monospace';
    ctx.fillStyle = '#a08060';
    ctx.fillText('— Baseline (max frequency)', 8, 14);
    ctx.fillStyle = '#8b4513';
    ctx.fillText('— EcoCore actual', 8, 28);
  }

  // ── Gantt Chart ───────────────────────────────────────────
  const GANTT_WIDTH   = 2000;
  const GANTT_ROW_H   = 26;
  const GANTT_PADDING = 4;
  const GANTT_COLORS  = ['#c0392b', '#8b5a00', '#2d6a4f', '#7a6a52'];
  const GANTT_FILL    = ['rgba(192,57,43,0.55)','rgba(139,90,0,0.55)','rgba(45,106,79,0.55)','rgba(122,106,82,0.45)'];

  let ganttScrollOffset = 0;

  function drawGantt(scheduler) {
    const canvas = document.getElementById('gantt-canvas');
    if (!canvas) return;
    const NUM = NUM_CORES;
    const H = NUM * (GANTT_ROW_H + GANTT_PADDING) + 20;
    canvas.width  = GANTT_WIDTH;
    canvas.height = H;

    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, GANTT_WIDTH, H);

    // Background rows
    for (let i = 0; i < NUM; i++) {
      const y = i * (GANTT_ROW_H + GANTT_PADDING) + 10;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(200,184,152,0.08)' : 'transparent';
      ctx.fillRect(0, y, GANTT_WIDTH, GANTT_ROW_H);
    }

    // Grid lines
    ctx.strokeStyle = 'rgba(200,184,152,0.35)';
    ctx.lineWidth = 0.5;
    const tickInterval = 100;
    const tMax = Math.max(scheduler.tickMs, 500);
    for (let t = 0; t <= tMax + tickInterval; t += tickInterval) {
      const x = (t / tMax) * (GANTT_WIDTH - 20) + 10;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();

      ctx.fillStyle = 'rgba(122,106,82,0.7)';
      ctx.font = '8px "Inconsolata", monospace';
      ctx.fillText(t + 'ms', x + 2, H - 2);
    }

    // Plot completed tasks
    scheduler.ganttLog.forEach(entry => {
      const y = entry.coreId * (GANTT_ROW_H + GANTT_PADDING) + 10;
      const xStart = (entry.start / tMax) * (GANTT_WIDTH - 20) + 10;
      const xEnd   = (entry.end   / tMax) * (GANTT_WIDTH - 20) + 10;
      const w = Math.max(4, xEnd - xStart);

      ctx.fillStyle = GANTT_FILL[entry.priority];
      ctx.beginPath();
      ctx.roundRect(xStart, y + 2, w, GANTT_ROW_H - 4, 2);
      ctx.fill();

      ctx.strokeStyle = GANTT_COLORS[entry.priority];
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // Label
      if (w > 30) {
        ctx.fillStyle = '#1c1208';
        ctx.font = '8px "Inconsolata", monospace';
        ctx.fillText(entry.taskName, xStart + 4, y + GANTT_ROW_H / 2 + 3);
      }
    });

    // Plot currently running tasks (partial)
    scheduler.cores.forEach(core => {
      if (!core.task) return;
      const task = core.task;
      const y = core.id * (GANTT_ROW_H + GANTT_PADDING) + 10;
      const xStart = ((task.startTime || 0) / tMax) * (GANTT_WIDTH - 20) + 10;
      const xEnd   = (scheduler.tickMs / tMax) * (GANTT_WIDTH - 20) + 10;
      const w = Math.max(4, xEnd - xStart);

      ctx.fillStyle = GANTT_FILL[task.priority];
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.roundRect(xStart, y + 2, w, GANTT_ROW_H - 4, 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      ctx.strokeStyle = GANTT_COLORS[task.priority];
      ctx.lineWidth = 0.8;
      ctx.setLineDash([3, 2]);
      ctx.stroke();
      ctx.setLineDash([]);

      if (w > 30) {
        ctx.fillStyle = 'rgba(28,18,8,0.75)';
        ctx.font = '8px "Inconsolata", monospace';
        ctx.fillText(task.name, xStart + 4, y + GANTT_ROW_H / 2 + 3);
      }
    });

    // Auto-scroll to end
    const scrollEl = canvas.parentElement;
    scrollEl.scrollLeft = Math.max(0, GANTT_WIDTH - scrollEl.clientWidth - 20);
  }

  // ── Gantt Y-axis labels ───────────────────────────────────
  function initGanttY() {
    const el = document.getElementById('gantt-y');
    if (!el) return;
    el.innerHTML = '';
    for (let i = 0; i < NUM_CORES; i++) {
      const d = document.createElement('div');
      d.textContent = `Core ${i}`;
      d.style.cssText = 'font-family:var(--font-mono);font-size:9px;color:var(--text3);height:30px;display:flex;align-items:center;justify-content:flex-end;';
      el.appendChild(d);
    }
  }

  // ── Main update ───────────────────────────────────────────
  function update(scheduler) {
    const savings = scheduler.energySavingPct;
    const temp    = parseFloat(scheduler.avgTemperature);
    const thru    = parseFloat(scheduler.throughput);
    const freq    = parseFloat(scheduler.avgFrequency);
    const power   = scheduler.totalPower();
    const basePower = NUM_CORES * 2.2 * 1.0 * FREQ_LEVELS[6] * VOLT_LEVELS[6] * VOLT_LEVELS[6];

    pushHistory('efficiency',  savings);
    pushHistory('temp',        temp);
    pushHistory('throughput',  thru);
    pushHistory('freq',        freq);
    pushPower(basePower, power);

    drawSparkline('chart-efficiency', sparkHistory.efficiency, '#2d6a4f', 'rgba(45,106,79,0.12)');
    drawSparkline('chart-temp',       sparkHistory.temp,       '#c0392b', 'rgba(192,57,43,0.1)');
    drawSparkline('chart-throughput', sparkHistory.throughput, '#8b4513', 'rgba(139,69,19,0.1)');
    drawSparkline('chart-freq',       sparkHistory.freq,       '#8b5a00', 'rgba(139,90,0,0.1)');
    drawPowerChart();
    drawGantt(scheduler);
  }

  return { update, initGanttY };

})();

window.Charts = Charts;
