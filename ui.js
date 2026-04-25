/**
 * EcoCore UI — DOM rendering & live updates (v3 class names)
 */
'use strict';

const UI = (() => {
  const $ = id => document.getElementById(id);

  // ── Init core rows ────────────────────────────────────────
  function initCoreRows(numCores) {
    const grid = $('cores-grid');
    grid.innerHTML = '';
    for (let i = 0; i < numCores; i++) {
      const row = document.createElement('div');
      row.className = 'core-row';
      row.id = `core-row-${i}`;
      row.innerHTML = `
        <span class="core-id">C${i}</span>
        <div class="core-info">
          <div class="core-task-name core-idle" id="core-task-${i}">idle</div>
          <div class="core-bar-track">
            <div class="core-bar-fill" id="core-util-${i}" style="width:0%"></div>
          </div>
        </div>
        <span class="core-freq" id="core-freq-${i}">0.4 GHz</span>
        <span class="core-temp" id="core-temp-${i}">32°C</span>
      `;
      grid.appendChild(row);
    }
  }

  // ── Init DVFS rows ────────────────────────────────────────
  function initDVFSRows(numCores) {
    const el = $('dvfs-display');
    el.innerHTML = '';
    for (let i = 0; i < numCores; i++) {
      const row = document.createElement('div');
      row.className = 'dvfs-row';
      row.innerHTML = `
        <div class="dvfs-meta">
          <span>C${i} — <span id="dvfs-freq-${i}">0.40</span> GHz</span>
          <span><span id="dvfs-volt-${i}">0.80</span> V</span>
        </div>
        <div class="dvfs-track">
          <div class="dvfs-fill" id="dvfs-bar-${i}" style="width:5%"></div>
        </div>
      `;
      el.appendChild(row);
    }
  }

  // ── Init hero mini-cores ──────────────────────────────────
  function initHeroCores(numCores) {
    const el = $('cpu-cores-display');
    el.innerHTML = '';
    for (let i = 0; i < numCores; i++) {
      const c = document.createElement('div');
      c.className = 'cpu-core-mini';
      c.id = `hero-core-${i}`;
      c.textContent = `C${i}`;
      el.appendChild(c);
    }
  }

  // ── Update a core row ─────────────────────────────────────
  function updateCoreRow(core) {
    const row   = $(`core-row-${core.id}`);
    const tName = $(`core-task-${core.id}`);
    const uFill = $(`core-util-${core.id}`);
    const freq  = $(`core-freq-${core.id}`);
    const temp  = $(`core-temp-${core.id}`);
    const hero  = $(`hero-core-${core.id}`);
    if (!row) return;

    const freqVal = FREQ_LEVELS[core.freqIdx];
    const utilPct = Math.round(core.utilization * 100);
    const tempVal = Math.round(core.temperature);

    if (core.task) {
      tName.textContent = core.task.name;
      tName.className   = 'core-task-name';
      tName.style.color = PRIO_COLORS[core.task.priority];
      row.className = core.temperature >= TEMP_THROTTLE ? 'core-row hot-core' : 'core-row active-core';
      if (hero) hero.className = 'cpu-core-mini ' + (core.temperature >= TEMP_THROTTLE ? 'hot' : core.temperature > 65 ? 'warm' : 'active');
    } else {
      tName.textContent = `idle · C${core.cState}`;
      tName.className   = 'core-task-name core-idle';
      tName.style.color = '';
      row.className     = 'core-row';
      if (hero) hero.className = 'cpu-core-mini';
    }

    uFill.style.width      = utilPct + '%';
    uFill.style.background = core.task
      ? (utilPct > 80 ? '#8b4513' : utilPct > 50 ? '#8b5a00' : '#2d6a4f')
      : 'rgba(200,184,152,0.3)';

    freq.textContent = freqVal.toFixed(1) + ' GHz';
    temp.textContent = tempVal + '°C';
    temp.className   = 'core-temp' + (tempVal >= TEMP_THROTTLE ? ' temp-hot' : tempVal > 65 ? ' temp-warm' : '');
  }

  // ── Update DVFS bar ───────────────────────────────────────
  function updateDVFS(core) {
    const freqEl = $(`dvfs-freq-${core.id}`);
    const voltEl = $(`dvfs-volt-${core.id}`);
    const barEl  = $(`dvfs-bar-${core.id}`);
    if (!freqEl) return;
    const pct = Math.round((core.freqIdx / (FREQ_LEVELS.length - 1)) * 100);
    freqEl.textContent    = FREQ_LEVELS[core.freqIdx].toFixed(2);
    voltEl.textContent    = VOLT_LEVELS[core.freqIdx].toFixed(2);
    barEl.style.width     = Math.max(3, pct) + '%';
    const colors = ['#2d6a4f','#52796f','#d4a017','#c47a1e','#9b2226'];
    barEl.style.background = colors[Math.min(Math.round(pct / 25), 4)];
  }

  // ── Power bar ─────────────────────────────────────────────
  function updatePowerBar(totalW) {
    const bar  = $('power-bar');
    const used = $('power-used');
    const pct  = Math.min(100, (totalW / POWER_BUDGET) * 100);
    bar.style.width  = pct + '%';
    bar.className    = 'power-fill' + (pct > 85 ? ' danger' : pct > 65 ? ' warn' : '');
    used.textContent = totalW.toFixed(1);
  }

  // ══════════════════════════════════════════════════════════
  // Task queue — stable DOM diffing with 3-second done ring
  // ══════════════════════════════════════════════════════════
  const DONE_KEEP = 12;
  const doneRing  = [];   // { task, expireAt }

  function pruneRing(nowMs) {
    for (let i = doneRing.length - 1; i >= 0; i--) {
      if (nowMs > doneRing[i].expireAt) doneRing.splice(i, 1);
    }
  }

  function feedDone(scheduler) {
    const now = scheduler.tickMs;
    scheduler.completedTasks.forEach(t => {
      if (!doneRing.some(d => d.task.id === t.id)) {
        doneRing.unshift({ task: t, expireAt: now + 3500 });
      }
    });
    if (doneRing.length > DONE_KEEP) doneRing.length = DONE_KEEP;
    pruneRing(now);
  }

  function renderTaskQueue(scheduler) {
    feedDone(scheduler);

    // Build ordered display list
    const running = scheduler.cores
      .filter(c => c.task)
      .sort((a, b) => a.id - b.id)
      .map(c => ({ task: c.task, state: 'running' }));

    const waiting = scheduler.queues.flat()
      .map(t => ({ task: t, state: 'waiting' }));

    const done = doneRing.map(d => ({ task: d.task, state: 'done' }));

    const items = [...running, ...waiting, ...done];
    const el    = $('task-queue');

    // Remove placeholder
    if (items.length) {
      const ph = el.querySelector('.queue-placeholder');
      if (ph) ph.remove();
    }

    // Track which task ids are in the new list
    const liveIds = new Set(items.map(e => String(e.task.id)));

    // Fade-out rows that are no longer in the list
    el.querySelectorAll('.task-item[data-tid]').forEach(row => {
      if (!liveIds.has(row.dataset.tid)) {
        if (!row.dataset.removing) {
          row.dataset.removing = '1';
          row.style.transition = 'opacity 0.2s, transform 0.2s';
          row.style.opacity    = '0';
          row.style.transform  = 'translateX(6px)';
          setTimeout(() => { if (row.parentNode) row.remove(); }, 240);
        }
      }
    });

    // Insert or update rows
    items.forEach((entry, idx) => {
      const { task, state } = entry;
      const tid  = String(task.id);
      const pct  = task.burstMs > 0
        ? Math.round((1 - Math.max(0, task.remainingMs) / task.burstMs) * 100)
        : 100;
      const stateLabel = state === 'running' ? `C${task.assignedCore}` : state === 'done' ? '✓' : 'Q';
      const cls = 'task-item'
        + (state === 'running' ? ' running' : '')
        + (state === 'done'    ? ' done'    : '');

      let row = el.querySelector(`.task-item[data-tid="${tid}"]`);

      if (!row) {
        row = document.createElement('div');
        row.className    = cls;
        row.dataset.tid  = tid;
        row.style.opacity    = '0';
        row.style.transform  = 'translateY(-4px)';
        row.innerHTML = `
          <span class="task-dot"></span>
          <span class="task-name"></span>
          <span class="task-state"></span>
          <span class="task-pct"></span>
        `;
        el.appendChild(row);
        // Animate in on next frame
        requestAnimationFrame(() => {
          row.style.transition = 'opacity 0.22s, transform 0.22s';
          row.style.opacity    = '1';
          row.style.transform  = 'none';
        });
      }

      // In-place content updates (no innerHTML thrash)
      if (row.className !== cls) row.className = cls;
      const dot   = row.querySelector('.task-dot');
      const name  = row.querySelector('.task-name');
      const stEl  = row.querySelector('.task-state');
      const pctEl = row.querySelector('.task-pct');

      const dotBg = PRIO_COLORS[task.priority];
      if (dot.style.background  !== dotBg)      dot.style.background  = dotBg;
      if (name.textContent      !== task.name)   name.textContent      = task.name;
      if (stEl.textContent      !== stateLabel)  stEl.textContent      = stateLabel;
      const pctTxt = pct + '%';
      if (pctEl.textContent     !== pctTxt)      pctEl.textContent     = pctTxt;

      // Visual order
      const orderStr = String(idx);
      if (row.style.order !== orderStr) row.style.order = orderStr;
    });

    // Show placeholder only when truly empty
    if (!items.length && !el.querySelector('.queue-placeholder')) {
      const ph = document.createElement('div');
      ph.className     = 'queue-placeholder';
      ph.style.cssText = 'color:var(--text3);font-family:var(--mono);font-size:10px;padding:20px;text-align:center;opacity:0.7;';
      ph.textContent   = '// queue empty';
      el.appendChild(ph);
    }
  }

  // ── Status text ───────────────────────────────────────────
  function updateStatus(scheduler) {
    const el      = $('system-status');
    const running = scheduler.cores.filter(c => c.task).length;
    const queued  = scheduler.allQueued.length;
    el.textContent = running === 0 && queued === 0
      ? 'System Idle'
      : `${running} core(s) active · ${queued} queued`;
  }

  // ── Hero + metric numbers ─────────────────────────────────
  function updateNumbers(scheduler) {
    const set = (id, val) => { const el = $(id); if (el) el.textContent = val; };
    set('h-energy',     scheduler.energySavingPct);
    set('h-temp',       Math.round(parseFloat(scheduler.avgTemperature)));
    set('h-tasks',      scheduler.completedTasks.length);
    set('m-efficiency', scheduler.energySavingPct);
    set('m-temp',       Math.round(parseFloat(scheduler.avgTemperature)));
    set('m-throughput', scheduler.throughput);
    set('m-freq',       scheduler.avgFrequency);
    set('gantt-time',   `t = ${scheduler.tickMs} ms`);
  }

  // ── Full refresh ──────────────────────────────────────────
  function refresh(scheduler) {
    scheduler.cores.forEach(core => { updateCoreRow(core); updateDVFS(core); });
    updatePowerBar(scheduler.totalPower());
    renderTaskQueue(scheduler);
    updateStatus(scheduler);
    updateNumbers(scheduler);
  }

  // ── Gantt Y axis ──────────────────────────────────────────
  function initGanttY() {
    const el = $('gantt-y');
    if (!el) return;
    el.innerHTML = '';
    for (let i = 0; i < NUM_CORES; i++) {
      const d = document.createElement('div');
      d.textContent = `Core ${i}`;
      d.style.cssText = 'height:30px;display:flex;align-items:center;justify-content:flex-end;';
      el.appendChild(d);
    }
  }

  return { initCoreRows, initDVFSRows, initHeroCores, initGanttY, refresh };
})();

window.UI = UI;
