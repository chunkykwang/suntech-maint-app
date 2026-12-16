/* 1.2 PM report — ตารางเครื่องจักรทั้งหมด + ความคืบหน้า PM รายเดือน · ดูรายละเอียด · Export Excel
 * ข้อมูล: pmr.init { month } / pmr.detail { keys } (PmReport.gs) · เก็บผลล่าสุดของแต่ละเดือนไว้ในเครื่อง ('pmr.init.YYYY-MM')
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  if (!Session.require()) return;

  var D = null, ROWS = [], SEL = {}, SORT = { k: 'machine', d: 1 }, DET = null, VIEW = 'list';
  var F = { month: '', cmms: '', type: '', sec: '', mach: '', plan: 'plan' };
  try { var sv = JSON.parse(localStorage.getItem('pmr_filter') || '{}'); Object.keys(F).forEach(function (k) { if (sv[k] != null && k !== 'month') F[k] = sv[k]; }); } catch (_) {}
  function saveF() { try { localStorage.setItem('pmr_filter', JSON.stringify(F)); } catch (_) {} }

  /* ---------- เน็ต / PIN / toast ---------- */
  function paint() { var on = navigator.onLine; $('net').textContent = on ? 'ออนไลน์' : 'ออฟไลน์'; $('net').classList.toggle('off', !on); }
  addEventListener('online', paint); addEventListener('offline', paint); paint();
  function askPin(msg) {
    return new Promise(function (resolve) {
      $('pinWrap').hidden = false; $('pinErr').textContent = msg || ''; $('pinIn').value = ''; $('pinIn').focus();
      $('pinForm').onsubmit = function (e) {
        e.preventDefault(); var p = $('pinIn').value.trim(); if (!p) return;
        Api.setPin(p); $('pinOk').disabled = true;
        Api.call('ping').then(function () { $('pinWrap').hidden = true; $('pinOk').disabled = false; resolve(); },
          function (er) { $('pinOk').disabled = false; if (er.code === 'PIN') { Api.clearPin(); $('pinErr').textContent = er.message; } else { $('pinWrap').hidden = true; resolve(); } });
      };
    });
  }
  function call(a, p, t) {
    return Api.call(a, p, t).catch(function (er) {
      if (er.code === 'PIN') { Api.clearPin(); return askPin(er.message).then(function () { return Api.call(a, p, t); }); }
      throw er;
    });
  }
  var tt;
  function toast(m) { var t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(function () { t.classList.remove('on'); }, 3500); }
  function showErr(m) { $('error').hidden = !m; $('error').textContent = m || ''; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function monthNow() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); }

  /* ---------- โหลด ---------- */
  function load(month) {
    F.month = month || F.month || monthNow();
    var k = 'pmr.init.' + F.month;
    Store.get(k).then(function (c) { if (c && (!D || D.month !== F.month)) { D = c; build(); } }, function () {});
    if (!navigator.onLine) { if (!D) showErr('ไม่มีเน็ต และยังไม่เคยโหลดเดือนนี้เก็บไว้ในเครื่อง'); return; }
    $('bReload').disabled = true;
    call('pmr.init', { month: F.month }, 90000).then(function (d) {
      D = d; Store.set(k, d).catch(function () {}); showErr(''); build();
    }, function (er) {
      showErr('โหลดข้อมูลไม่สำเร็จ: ' + er.message + (/Unknown action|ไม่รู้จัก/i.test(er.message) ? ' — ต้องวางไฟล์ PmReport.gs ใน Apps Script แล้ว Deploy New version' : ''));
    }).then(function () { $('bReload').disabled = false; });
  }
  $('bReload').onclick = function () { load(F.month); };

  /* ---------- สร้างแถว: เครื่อง × งานของเดือน ---------- */
  function build() {
    var byM = {};
    D.jobs.forEach(function (j) { (byM[j.machine] = byM[j.machine] || []).push(j); });
    var known = {};
    ROWS = [];
    D.machines.forEach(function (m) {
      known[m.machine] = 1;
      var js = byM[m.machine] || [null];
      js.forEach(function (j) { ROWS.push(rowOf(m, j)); });
    });
    Object.keys(byM).forEach(function (mc) { if (!known[mc]) byM[mc].forEach(function (j) { ROWS.push(rowOf({ machine: mc, section: '', type: '', model: '', cmms: '' }, j)); }); });
    SEL = {};
    $('asof').textContent = 'ข้อมูล ณ ' + (D.at || '');
    fillFilters(); render();
  }
  function rowOf(m, j) {
    var who = j ? (j.inspectors.length ? j.inspectors : j.doneBy) : [];
    var extra = j ? j.doneBy.filter(function (n) { return who.indexOf(n) < 0; }) : [];
    return { id: j ? j.key : 'M|' + m.machine, key: j ? j.key : '', m: m, j: j, section: m.section, type: m.type, machine: m.machine, model: m.model,
             period: j ? j.period + (j.job && j.job !== 'PM' ? ' ' + j.job : '') : '', who: who.concat(extra).join(', '),
             pct: j ? (j.total ? j.done / j.total : 0) : -1 };
  }
  function opts(sel, list, cur, all) {
    sel.innerHTML = '<option value="">' + all + '</option>' + list.map(function (x) { return '<option' + (x === cur ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('');
    if (cur && list.indexOf(cur) < 0) sel.value = '';
  }
  function uniq(a) { var s = {}; return a.filter(function (x) { if (!x || s[x]) return false; s[x] = 1; return true; }).sort(); }
  function fillFilters() {
    var ms = uniq((D.months || []).concat([F.month, monthNow()])).reverse();
    $('fMonth').innerHTML = ms.map(function (m) { return '<option' + (m === F.month ? ' selected' : '') + '>' + m + '</option>'; }).join('');
    opts($('fType'), uniq(D.machines.map(function (m) { return m.type; })), F.type, 'ทุก Type');
    opts($('fSec'), uniq(D.machines.map(function (m) { return m.section; })), F.sec, 'ทุก Section');
    $('fCmms').value = F.cmms; $('fMach').value = F.mach; $('fPlan').value = F.plan;
    $('fCmms').title = D.cmmsCol ? 'ตามคอลัมน์ CMMS ในชีต SPCO_model' : 'ถือว่าเครื่องที่อยู่ในชีต Schedule (ตาราง Period จาก CMMS) = ลงทะเบียน';
  }
  $('fMonth').onchange = function () { D = null; $('tb').innerHTML = '<tr><td colspan="8" class="empty">กำลังโหลด…</td></tr>'; load(this.value); };
  ['fCmms', 'fType', 'fSec', 'fPlan'].forEach(function (id) { $(id).onchange = function () { F[{ fCmms: 'cmms', fType: 'type', fSec: 'sec', fPlan: 'plan' }[id]] = this.value; saveF(); render(); }; });
  $('fMach').oninput = function () { F.mach = this.value.trim(); saveF(); render(); };

  function visible() {
    var q = F.mach.toLowerCase();
    return ROWS.filter(function (r) {
      if (F.plan === 'plan' && !r.j) return false;
      if (F.cmms && r.m.cmms !== F.cmms) return false;
      if (F.type && r.type !== F.type) return false;
      if (F.sec && r.section !== F.sec) return false;
      if (q && r.machine.toLowerCase().indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) {
      var x = a[SORT.k], y = b[SORT.k];
      if (SORT.k === 'pct') return (x - y) * SORT.d || a.machine.localeCompare(b.machine);
      return String(x || '').localeCompare(String(y || ''), 'th', { numeric: true }) * SORT.d || a.machine.localeCompare(b.machine, 'th', { numeric: true });
    });
  }
  function progHtml(r) {
    if (!r.j) return '<span class="mu">— ไม่มีแผนเดือนนี้</span>';
    var p = Math.round(r.pct * 100), cls = r.j.total && r.j.done >= r.j.total ? ' done' : r.j.done ? '' : ' zero';
    var txt = r.j.total ? r.j.done + '/' + r.j.total + ' ข้อ · ' + p + '%' : 'ไม่มีข้อตรวจ';
    return '<button type="button" class="prog' + cls + '" data-d="' + esc(r.key) + '"><span class="pb"><i style="width:' + Math.min(100, p) + '%"></i></span><span class="pt">' + txt + (r.j.total && r.j.done >= r.j.total ? ' ✔' : '') + '</span></button>' +
      (r.j.planned ? '' : '<span class="tag np" title="มีผลตรวจส่งมา แต่ไม่ตรงกับแผน (Plan / Schedule)">ไม่อยู่ในแผน</span>');
  }
  function render() {
    var list = visible();
    if (!list.length) $('tb').innerHTML = '<tr><td colspan="8" class="empty">' + (D ? 'ไม่มีเครื่องตามตัวกรอง' : 'กำลังโหลด…') + '</td></tr>';
    else $('tb').innerHTML = list.map(function (r) {
      var st = r.m.status && !/^active$/i.test(r.m.status) ? '<span class="tag st">' + esc(r.m.status) + '</span>' : '';
      return '<tr><td class="ck">' + (r.j ? '<input type="checkbox" data-k="' + esc(r.id) + '"' + (SEL[r.id] ? ' checked' : '') + ' aria-label="เลือก ' + esc(r.machine) + '">' : '') + '</td>' +
        '<td>' + esc(r.section) + '</td><td>' + esc(r.type) + '</td><td class="mc">' + esc(r.machine) + st + (r.m.cmms === 'N' ? '<span class="tag">ไม่อยู่ใน CMMS</span>' : '') + '</td>' +
        '<td>' + esc(r.model) + '</td><td>' + esc(r.period || '—') + '</td><td>' + esc(r.who || '—') + '</td><td>' + progHtml(r) + '</td></tr>';
    }).join('');
    $('tb').querySelectorAll('[data-k]').forEach(function (c) { c.onchange = function () { if (c.checked) SEL[c.dataset.k] = 1; else delete SEL[c.dataset.k]; paintSel(); }; });
    $('tb').querySelectorAll('[data-d]').forEach(function (b) { b.onclick = function () { openDetail(b.dataset.d); }; });
    document.querySelectorAll('#tbl th[data-s]').forEach(function (th) { th.textContent = th.textContent.replace(/ [▲▼]$/, '') + (th.dataset.s === SORT.k ? (SORT.d > 0 ? ' ▲' : ' ▼') : ''); });
    var jobs = list.filter(function (r) { return r.j; });
    var done = jobs.filter(function (r) { return r.j.total && r.j.done >= r.j.total; }).length;
    $('cnt').textContent = 'แสดง ' + list.length + ' แถว · มีแผน ' + jobs.length + ' งาน · เสร็จ ' + done + ' · ค้าง ' + (jobs.length - done);
    paintSel();
  }
  function selKeys() { return visible().filter(function (r) { return r.j && SEL[r.id]; }).map(function (r) { return r.key; }); }
  function paintSel() {
    var vis = visible().filter(function (r) { return r.j; }), n = selKeys().length;
    $('ckAll').checked = vis.length > 0 && n === vis.length; $('ckAll').indeterminate = n > 0 && n < vis.length;
    $('bExport').disabled = !n; $('bExport').textContent = n ? 'Export Excel (' + n + ')' : 'Export Excel';
  }
  $('ckAll').onchange = function () { var on = this.checked; visible().forEach(function (r) { if (!r.j) return; if (on) SEL[r.id] = 1; else delete SEL[r.id]; }); render(); };
  document.querySelectorAll('#tbl th[data-s]').forEach(function (th) {
    th.onclick = function () { var k = th.dataset.s; SORT = { k: k, d: SORT.k === k ? -SORT.d : 1 }; render(); };
  });

  /* ---------- รายละเอียด ---------- */
  function sortRows(rows) {
    var num = function (s) { var n = parseFloat(String(s).replace(/[^\d.]/g, '')); return isFinite(n) && String(s).trim() !== '' ? n : Infinity; };
    return rows.slice().sort(function (a, b) { return (num(a.proc) - num(b.proc)) || (a.i - b.i); });
  }
  function fetchDetails(keys) {
    var out = {}, chunks = [];
    for (var i = 0; i < keys.length; i += 40) chunks.push(keys.slice(i, i + 40));
    return chunks.reduce(function (p, c) {
      return p.then(function () { return call('pmr.detail', { keys: c }, 120000).then(function (r) { Object.assign(out, r.details || {}); }); });
    }, Promise.resolve()).then(function () { return out; });
  }
  function openDetail(key) {
    if (!navigator.onLine) { toast('ต้องต่อเน็ตเพื่อดูรายละเอียด'); return; }
    DET = { key: key, d: null }; show('detail');
    $('dBody').innerHTML = '<div class="empty">กำลังโหลดรายละเอียด…</div>';
    fetchDetails([key]).then(function (o) { DET.d = o[key]; renderDetail(); crumbs(); },
      function (er) { $('dBody').innerHTML = '<div class="errbox">โหลดไม่สำเร็จ: ' + esc(er.message) + '</div>'; });
  }
  function resTxt(r) { return [r.res, r.unit].filter(Boolean).join(' '); }
  function renderDetail() {
    var d = DET.d; if (!d) return;
    var h = '<div class="dhead">' + [['หมายเลขเครื่อง', d.machine], ['Type', d.type], ['Section', d.section], ['Series', d.model], ['เดือน', d.month], ['PM period', d.period + ' · ' + d.job],
      ['ชื่อคนทำ', d.names.join(', ') || '—'], ['เวลาเข้าทำ (Confirm)', d.start || '—'], ['ส่งล่าสุด', d.end || '—'], ['Progression', d.done + '/' + d.total + ' ข้อ']]
      .map(function (x) { return '<div><span>' + x[0] + '</span><b>' + esc(x[1]) + '</b></div>'; }).join('') + '</div>';
    h += '<div class="tw"><table class="t"><thead><tr><th class="nosort">Procedure</th><th class="nosort">No.</th><th class="nosort">Point</th><th class="nosort">Detail</th><th class="nosort">Criteria</th><th class="nosort">ผลการทำ PM</th><th class="nosort">รูป</th></tr></thead><tbody>' +
      sortRows(d.rows).map(function (r) {
        return '<tr><td>' + esc(r.proc) + '</td><td class="mc">' + esc(r.no) + '</td><td>' + esc(r.point) + '</td><td>' + esc(r.detail) + '</td><td>' + esc(r.criteria) + '</td>' +
          '<td class="res">' + (r.v ? '<span class="v ' + r.v + '">' + r.v + '</span>' + (r.fixed ? ' <span class="tag">FIXED</span>' : '') : '<span class="mu">ยังไม่ทำ</span>') +
          (resTxt(r) ? '<div>' + esc(resTxt(r)) + '</div>' : '') + (r.note ? '<div class="mu">Note: ' + esc(r.note) + '</div>' : '') + '</td>' +
          '<td>' + (r.photo ? '<a class="ph" href="' + esc(r.photo) + '" target="_blank" rel="noopener">ดูรูป ↗</a>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    $('dBody').innerHTML = h;
  }
  $('bBack').onclick = function () { show('list'); };
  $('bExport1').onclick = function () { if (DET && DET.d) exportXlsx([DET.key], this, { one: DET.d }); };
  $('bExport').onclick = function () { exportXlsx(selKeys(), this); };

  /* ---------- Export Excel ---------- */
  var XL = null;
  function loadXlsx() {
    if (XL) return Promise.resolve(XL);
    var srcs = ['https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'];
    return new Promise(function (ok, no) {
      (function tryI(i) {
        if (i >= srcs.length) return no(new Error('โหลดตัวสร้าง Excel ไม่ได้ (ต้องมีเน็ต)'));
        var s = document.createElement('script'); s.src = srcs[i];
        s.onload = function () { if (window.XLSX) ok(XL = window.XLSX); else tryI(i + 1); };
        s.onerror = function () { tryI(i + 1); };
        document.head.appendChild(s);
      })(0);
    });
  }
  function exportXlsx(keys, btn, opt) {
    if (!keys.length) return;
    if (!navigator.onLine) { toast('ต้องต่อเน็ตเพื่อ export'); return; }
    var old = btn.textContent; btn.disabled = true; btn.textContent = 'กำลังเตรียม ' + keys.length + ' เครื่อง…';
    Promise.all([loadXlsx(), opt && opt.one ? Promise.resolve((function () { var o = {}; o[keys[0]] = opt.one; return o; })()) : fetchDetails(keys)]).then(function (r) {
      var X = r[0], det = r[1], wb = X.utils.book_new(), used = {};
      var list = keys.map(function (k) { return det[k]; }).filter(Boolean);
      if (list.length > 1) {
        var sum = [['PM report', D ? D.month : ''], [], ['Section', 'Type', 'หมายเลขเครื่อง', 'Series', 'PM period', 'Job', 'ชื่อคนทำ PM', 'เวลาเข้าทำ', 'ส่งล่าสุด', 'ทำแล้ว (ข้อ)', 'ทั้งหมด (ข้อ)', 'Progression %']];
        list.forEach(function (d) { sum.push([d.section, d.type, d.machine, d.model, d.period, d.job, d.names.join(', '), d.start, d.end, d.done, d.total, d.total ? Math.round(d.done / d.total * 100) : 0]); });
        var ws0 = X.utils.aoa_to_sheet(sum); ws0['!cols'] = [12, 14, 20, 12, 12, 6, 22, 19, 19, 10, 10, 10].map(function (w) { return { wch: w }; });
        X.utils.book_append_sheet(wb, ws0, 'Summary'); used.summary = 1;
      }
      list.forEach(function (d) {
        var aoa = [['PM report'], ['หมายเลขเครื่อง', d.machine, 'Type', d.type, 'Section', d.section, 'Series', d.model],
          ['เดือน', d.month, 'PM period', d.period, 'Job', d.job, 'Progression', d.done + '/' + d.total],
          ['วันที่ / เวลาเข้าทำ', d.start, 'ส่งล่าสุด', d.end, 'ชื่อคนทำ', d.names.join(', ')], [],
          ['Procedure number', 'No.', 'Point', 'Detail', 'Criteria', 'ผล (OK/NG/NA)', 'Result', 'Unit', 'Note', 'FIXED', 'ผู้ทำ', 'เวลาส่ง', 'รูป']];
        var rows = sortRows(d.rows), first = aoa.length;
        rows.forEach(function (x) { aoa.push([x.proc, x.no, x.point, x.detail, x.criteria, x.v || 'ยังไม่ทำ', x.res, x.unit, x.note, x.fixed ? 'Y' : '', x.name, x.send, x.photo ? 'ดูรูป' : '']); });
        var ws = X.utils.aoa_to_sheet(aoa);
        rows.forEach(function (x, i) {
          if (!x.photo) return;
          var a = X.utils.encode_cell({ r: first + i, c: 12 });
          ws[a] = { t: 's', v: 'ดูรูป', l: { Target: x.photo, Tooltip: 'เปิดรูปใน Google Drive' } };
        });
        ws['!cols'] = [10, 14, 22, 40, 30, 12, 18, 8, 28, 7, 14, 19, 10].map(function (w) { return { wch: w }; });
        var nm = String(d.machine + (keys.length > 1 && list.filter(function (o) { return o.machine === d.machine; }).length > 1 ? ' ' + d.period : '')).replace(/[\\\/?*\[\]:]/g, '-').slice(0, 31), base = nm, i = 2;
        while (used[nm.toLowerCase()]) { nm = base.slice(0, 28) + '-' + (i++); }
        used[nm.toLowerCase()] = 1;
        X.utils.book_append_sheet(wb, ws, nm);
      });
      var fn = 'PM_report_' + (list.length === 1 ? list[0].machine + '_' : '') + (list[0] ? list[0].month : '') + '.xlsx';
      X.writeFile(wb, fn.replace(/[\\\/:*?"<>|]/g, '-'));
      toast('Export ' + list.length + ' เครื่องแล้ว');
    }).catch(function (er) { toast('Export ไม่สำเร็จ: ' + er.message); }).then(function () { btn.disabled = false; btn.textContent = old; if (btn.id === 'bExport') paintSel(); });
  }

  /* ---------- views + แถบ path ---------- */
  function show(v) {
    VIEW = v; $('v-list').hidden = v !== 'list'; $('v-detail').hidden = v !== 'detail';
    $('hTitle').textContent = v === 'list' ? '1.2 PM report' : '1.2 PM report · ' + (DET ? DET.key.split('|')[1] : '');
    crumbs(); window.scrollTo(0, 0);
  }
  function crumbs() {
    if (!window.Crumb) return;
    var c = ['home', 'pm'];
    if (VIEW === 'list') c.push({ t: '1.2 PM report' });
    else { var a = DET.key.split('|'); c.push({ t: '1.2 PM report', on: function () { show('list'); } }); c.push({ t: a[1] + ' · ' + a[2] + (a[3] !== 'PM' ? ' ' + a[3] : '') + ' · ' + a[0] }); }
    Crumb.set(c);
  }

  show('list');
  load(monthNow());
})();
