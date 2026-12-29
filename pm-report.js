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
  var MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDT(t) { var m = String(t || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/); return m ? m[3] + ' ' + MON3[+m[2] - 1] + ' ' + m[1] + (m[4] ? ' ' + m[4] + ':' + m[5] : '') : String(t || ''); }
  function hm(min) { min = Math.round(min || 0); return min >= 60 ? Math.floor(min / 60) + ' ชม. ' + (min % 60) + ' นาที' : min + ' นาที'; }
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
             pct: j ? (j.total ? j.done / j.total : 0) : -1, doneAt: j ? (j.doneAt || '') : '' };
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
  $('fMonth').onchange = function () { D = null; $('tb').innerHTML = '<tr><td colspan="9" class="empty">กำลังโหลด…</td></tr>'; load(this.value); };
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
    if (!list.length) $('tb').innerHTML = '<tr><td colspan="9" class="empty">' + (D ? 'ไม่มีเครื่องตามตัวกรอง' : 'กำลังโหลด…') + '</td></tr>';
    else $('tb').innerHTML = list.map(function (r) {
      var st = r.m.status && !/^active$/i.test(r.m.status) ? '<span class="tag st">' + esc(r.m.status) + '</span>' : '';
      return '<tr><td class="ck">' + (r.j ? '<input type="checkbox" data-k="' + esc(r.id) + '"' + (SEL[r.id] ? ' checked' : '') + ' aria-label="เลือก ' + esc(r.machine) + '">' : '') + '</td>' +
        '<td>' + esc(r.section) + '</td><td>' + esc(r.type) + '</td><td class="mc">' + esc(r.machine) + st + (r.m.cmms === 'N' ? '<span class="tag">ไม่อยู่ใน CMMS</span>' : '') + '</td>' +
        '<td>' + esc(r.model) + '</td><td>' + esc(r.period || '—') + '</td><td>' + esc(r.who || '—') + '</td><td>' + progHtml(r) + '</td>' +
        '<td class="nw">' + (r.doneAt ? esc(fmtDT(r.doneAt)) : '<span class="mu">—</span>') + '</td></tr>';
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
      ['ชื่อคนทำ', d.names.join(', ') || '—'], ['เวลาเข้าทำ (Confirm)', d.start ? fmtDT(d.start) : '—'], ['ส่งล่าสุด', d.end ? fmtDT(d.end) : '—'], ['Progression', d.done + '/' + d.total + ' ข้อ'],
      ['วันที่แล้วเสร็จ', d.total && d.done >= d.total && d.end ? fmtDT(d.end) : '—'], ['เวลาทำ PM รวม', d.sessions && d.sessions.length ? hm(d.totalMin) + ' (' + d.sessions.length + ' ครั้ง)' : '—']]
      .map(function (x) { return '<div><span>' + x[0] + '</span><b>' + esc(x[1]) + '</b></div>'; }).join('') + '</div>';
    if (d.sessions && d.sessions.length) {
      h += '<h3 class="sh">เวลาทำ PM · ส่ง ' + d.sessions.length + ' ครั้ง · รวม ' + hm(d.totalMin) + '</h3><div class="tw" style="margin-bottom:12px"><table class="t"><thead><tr><th class="nosort">ครั้งที่</th><th class="nosort">เริ่ม (Confirm)</th><th class="nosort">ส่ง</th><th class="nosort">นาที</th><th class="nosort">จำนวนข้อ</th><th class="nosort">ผู้ส่ง</th><th class="nosort">ประเภท</th></tr></thead><tbody>' +
        d.sessions.map(function (x) { return '<tr><td>' + x.no + '</td><td>' + esc(fmtDT(x.start)) + '</td><td>' + esc(fmtDT(x.send)) + '</td><td>' + (x.min == null ? '—' : x.min) + '</td><td>' + x.n + '</td><td>' + esc(x.name) + '</td><td>' + esc(x.type) + '</td></tr>'; }).join('') +
        '</tbody></table></div>';
    }
    h += '<div class="tw"><table class="t"><thead><tr><th class="nosort">Procedure</th><th class="nosort">No.</th><th class="nosort">Point</th><th class="nosort">Detail</th><th class="nosort">Criteria</th><th class="nosort">ผลการทำ PM</th><th class="nosort">รูป</th></tr></thead><tbody>' +
      sortRows(d.rows).map(function (r) {
        return '<tr' + (r.v === 'NG' ? ' class="rng"' : r.v === 'NA' ? ' class="rna"' : '') + '><td>' + esc(r.proc) + '</td><td class="mc">' + esc(r.no) + '</td><td>' + esc(r.point) + '</td><td>' + esc(r.detail) + '</td><td>' + esc(r.criteria) + '</td>' +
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
    var srcs = ['https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js', 'https://unpkg.com/xlsx-js-style@1.2.0/dist/xlsx.bundle.js'];   // SheetJS + สี/ตัวหนา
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
  /* บันทึกไฟล์: ผ่าน XlsxExtras (แก้ <col level> + ใส่ Excel Table และ Slicer ของคอลัมน์ ผล) */
  function saveXlsx(X, wb, specs, fn) {
    var out = X.write(wb, { bookType: 'xlsx', type: 'array', bookSST: true });
    try { out = window.XlsxExtras.patch(X, out, specs); }
    catch (e) { console.warn('xlsx extras', e); try { out = window.XlsxExtras.patch(X, X.write(wb, { bookType: 'xlsx', type: 'array' }), []); } catch (e2) {} }
    var a = document.createElement('a'), url = URL.createObjectURL(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.href = url; a.download = fn; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }
  function exportXlsx(keys, btn, opt) {
    if (!keys.length) return;
    if (!navigator.onLine) { toast('ต้องต่อเน็ตเพื่อ export'); return; }
    var old = btn.textContent; btn.disabled = true; btn.textContent = 'กำลังเตรียม ' + keys.length + ' เครื่อง…';
    Promise.all([loadXlsx(), opt && opt.one ? Promise.resolve((function () { var o = {}; o[keys[0]] = opt.one; return o; })()) : fetchDetails(keys)]).then(function (r) {
      var X = r[0], det = r[1], wb = X.utils.book_new(), used = {}, specs = [];
      var list = keys.map(function (k) { return det[k]; }).filter(Boolean);
      if (list.length > 1) {
        var sum = [['PM report', D ? D.month : ''], [], ['Section', 'Type', 'หมายเลขเครื่อง', 'Series', 'PM period', 'Job', 'ชื่อคนทำ PM', 'เวลาเข้าทำ', 'ส่งล่าสุด', 'ทำแล้ว (ข้อ)', 'ทั้งหมด (ข้อ)', 'Progression %', 'วันที่แล้วเสร็จ', 'ส่ง (ครั้ง)', 'เวลาทำ PM (นาที)']];
        list.forEach(function (d) { sum.push([d.section, d.type, d.machine, d.model, d.period, d.job, d.names.join(', '), fmtDT(d.start), fmtDT(d.end), d.done, d.total, d.total ? Math.round(d.done / d.total * 100) : 0,
          d.total && d.done >= d.total ? fmtDT(d.end) : '', (d.sessions || []).length, d.totalMin || 0]); });
        var ws0 = X.utils.aoa_to_sheet(sum); ws0['!cols'] = [12, 14, 20, 12, 12, 6, 22, 19, 19, 10, 10, 10, 19, 9, 12].map(function (w) { return { wch: w }; });
        for (var c0 = 0; c0 < 15; c0++) { var a0 = X.utils.encode_cell({ r: 2, c: c0 }); if (ws0[a0]) ws0[a0].s = { font: { bold: true }, fill: { fgColor: { rgb: 'E8EEF4' } } }; }
        if (ws0.A1) ws0.A1.s = { font: { bold: true, sz: 14 } };
        X.utils.book_append_sheet(wb, ws0, 'Summary'); used.summary = 1;
      }
      list.forEach(function (d) {
        // ข้อมูลหัวรายงานเขียนเป็นข้อความยาวในคอลัมน์ A (ไม่ถูกซ่อนเมื่อยุบกลุ่มคอลัมน์ B–E)
        var done = d.total && d.done >= d.total;
        var aoa = [['PM report — ' + d.machine],
          ['หมายเลขเครื่อง: ' + d.machine + '   ·   Type: ' + (d.type || '-') + '   ·   Section: ' + (d.section || '-') + '   ·   Series: ' + (d.model || '-')],
          ['เดือน: ' + d.month + '   ·   PM period: ' + d.period + '   ·   Job: ' + d.job + '   ·   Progression: ' + d.done + '/' + d.total + ' ข้อ'],
          ['เวลาเข้าทำ: ' + (fmtDT(d.start) || '-') + '   ·   ส่งล่าสุด: ' + (fmtDT(d.end) || '-') + '   ·   วันที่แล้วเสร็จ: ' + (done ? fmtDT(d.end) : 'ยังไม่เสร็จ') + '   ·   ชื่อคนทำ: ' + (d.names.join(', ') || '-')],
          ['เวลาทำ PM: ส่ง ' + (d.sessions || []).length + ' ครั้ง   ·   รวม ' + (d.totalMin || 0) + ' นาที (' + hm(d.totalMin) + ')'], []];
        var SC = 5, tHead = aoa.length;                      // ตารางเวลาทำ PM อยู่คอลัมน์ F–L
        var pre = function (row) { return ['', '', '', '', ''].concat(row); };
        aoa.push(pre(['ครั้งที่', 'เริ่ม (Confirm)', 'ส่ง', 'นาที', 'จำนวนข้อ', 'ผู้ส่ง', 'ประเภท']));
        (d.sessions || []).forEach(function (x) { aoa.push(pre([x.no, fmtDT(x.start), fmtDT(x.send), x.min == null ? '' : x.min, x.n, x.name, x.type])); });
        var tTot = aoa.length;
        aoa.push(pre(['รวม', 'ส่ง ' + (d.sessions || []).length + ' ครั้ง', '', d.totalMin || 0, '', hm(d.totalMin), '']));
        aoa[tHead][0] = 'เวลาทำ PM แยกตามครั้งที่ส่ง →';
        aoa.push([]);
        var hdr = aoa.length;
        var HEADERS = ['Procedure number', 'No.', 'Point', 'Detail', 'Criteria', 'ผล (OK/NG/NA)', 'Result', 'Unit', 'Note', 'FIXED', 'ผู้ทำ', 'เวลาส่ง', 'รูป'];
        aoa.push(HEADERS);
        var rows = sortRows(d.rows), first = aoa.length;
        rows.forEach(function (x) { aoa.push([x.proc, x.no, x.point, x.detail, x.criteria, x.v || 'ยังไม่ทำ', x.res, x.unit, x.note, x.fixed ? 'Y' : '', x.name, fmtDT(x.send), x.photo ? 'ดูรูป' : '']); });
        var ws = X.utils.aoa_to_sheet(aoa);
        var st = function (r, c, s) { var a = X.utils.encode_cell({ r: r, c: c }); if (!ws[a]) ws[a] = { t: 's', v: '' }; ws[a].s = Object.assign({}, ws[a].s || {}, s); };
        var B = { font: { bold: true } }, HEAD = { font: { bold: true }, fill: { fgColor: { rgb: 'E8EEF4' } }, border: { bottom: { style: 'thin', color: { rgb: '999999' } } } };
        st(0, 0, { font: { bold: true, sz: 14 } });
        st(4, 0, B); st(tHead, 0, { font: { bold: true, color: { rgb: '555555' } } });
        for (var c = SC; c < SC + 7; c++) { st(tHead, c, HEAD); st(tTot, c, { font: { bold: true }, border: { top: { style: 'thin', color: { rgb: '999999' } } } }); }
        for (c = 0; c < 13; c++) st(hdr, c, HEAD);
        rows.forEach(function (x, i) {
          var fill = x.v === 'NG' ? 'FDE2E1' : x.v === 'NA' ? 'EEEEEE' : '';        // NG = แดงอ่อน · NA = เทาอ่อน
          if (fill) for (var c = 0; c < 13; c++) st(first + i, c, { fill: { patternType: 'solid', fgColor: { rgb: fill } } });
          if (x.photo) {
            var a = X.utils.encode_cell({ r: first + i, c: 12 });
            ws[a] = { t: 's', v: 'ดูรูป', l: { Target: x.photo, Tooltip: 'เปิดรูปใน Google Drive' },
                      s: { font: { color: { rgb: '1155CC' }, underline: true }, fill: fill ? { patternType: 'solid', fgColor: { rgb: fill } } : undefined } };
          }
        });
        // คอลัมน์ B–E (No. / Point / Detail / Criteria) จัดกลุ่ม outline ไว้ — กด +/- ใน Excel เพื่อซ่อน/แสดง
        ws['!cols'] = [16, 14, 22, 40, 30, 14, 18, 18, 28, 9, 14, 19, 12].map(function (w, i) { return i >= 1 && i <= 4 ? { wch: w, level: 1 } : { wch: w }; });
        ws['!outline'] = { summaryRight: true };
        var nm = String(d.machine + (keys.length > 1 && list.filter(function (o) { return o.machine === d.machine; }).length > 1 ? ' ' + d.period : '')).replace(/[\\\/?*\[\]:]/g, '-').slice(0, 31), base = nm, i = 2;
        while (used[nm.toLowerCase()]) { nm = base.slice(0, 28) + '-' + (i++); }
        used[nm.toLowerCase()] = 1;
        // ตารางข้อมูล = Excel Table + Slicer คอลัมน์ "ผล (OK/NG/NA)" มุมขวาบน F1:G6 (ตามแบบที่ปรับใน Excel) · ซ่อนเส้นตาราง
        if (rows.length) specs.push({ sheet: wb.SheetNames.length, ref: 'A' + (hdr + 1) + ':M' + (first + rows.length), headers: HEADERS, slicerCol: 6, caption: 'ผล (OK/NG/NA)', noGrid: true,
          anchor: { col: 5, row: 0, toCol: 6, toColOff: 1219201, toRow: 5, toRowOff: 57150 } });
        X.utils.book_append_sheet(wb, ws, nm);
      });
      var fn = 'PM_report_' + (list.length === 1 ? list[0].machine + '_' : '') + (list[0] ? list[0].month : '') + '.xlsx';
      saveXlsx(X, wb, specs, fn.replace(/[\\\/:*?"<>|]/g, '-'));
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
