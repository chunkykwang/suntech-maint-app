/* 5. งานที่ได้รับมอบหมาย — 5.1 ตรวจสอบงานที่ได้รับ · 5.2 จ่ายงาน (admin)
 * งาน 1 งานมีหัวข้อย่อยได้ ช่างกดจบงานทีละหัวข้อ + รายละเอียด + รูป (ทุกรูปต้องมีชื่อ) · admin กด Return ให้แก้ไขได้
 * จบงานตอนไม่มีเน็ตได้: คิว 'task.outbox' ส่ง task.done ก่อน แล้วส่งรูปทีละรูป (task.photo)
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  if (!Session.require()) return;

  var USER = Session.user(), ADMIN = Session.isAdmin();
  var TYPES = ['Improvement', 'Repair', 'PM', 'Other'];
  var LIST = { tasks: [] }, OUTBOX = [], REF = { techs: [], machines: [] };
  var VIEW = 'menu', CUR = '', CUR_ITEM = '', PH = [], syncing = false;
  var F = { st: 'open', from: '', to: '', eq: '', type: '', who: '' };
  var A = { type: '', items: [], refs: [] };
  var MAX_KB = 120, MAX_PX = 1600;

  /* ---------- เน็ต / PIN / toast ---------- */
  function paint() {
    var on = navigator.onLine, n = OUTBOX.length;
    $('net').textContent = on ? 'ออนไลน์' : 'ออฟไลน์'; $('net').classList.toggle('off', !on);
    $('pending').hidden = !n; $('pending').textContent = 'รอส่ง ' + n + ' รายการ';
    $('bSync').hidden = !n || !on;
  }
  addEventListener('online', function () { paint(); sync(); loadList(); });
  addEventListener('offline', paint);
  $('bSync').onclick = function () { sync(); };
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
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  var MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtD(t) { var m = String(t || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/); return m ? m[3] + ' ' + MON3[+m[2] - 1] + ' ' + m[1] + (m[4] ? ' ' + m[4] + ':' + m[5] : '') : String(t || ''); }
  function sid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  /* ---------- ข้อมูลประกอบ: ช่าง + เครื่อง (จากแจ้งซ่อม) ---------- */
  function loadRef() {
    return Store.get('repair.init').then(function (d) {
      if (d) REF = { techs: d.techs || [], machines: d.machines || [] };
      if (navigator.onLine && Api.ready() && Api.pin() && (!d || !(d.machines || []).length))
        return call('repair.init', {}, 60000).then(function (x) { Store.set('repair.init', x).catch(function () {}); REF = { techs: x.techs || [], machines: x.machines || [] }; }, function () {});
    }).catch(function () {}).then(function () { if (VIEW === 'assign') fillAssign(); if (VIEW === 'list') fillFilters(); });
  }

  /* ---------- รายการงาน ---------- */
  function loadList() {
    Store.get('task.list').then(function (d) { if (d && d.tasks && !LIST.tasks.length) { LIST = d; render(); } }).catch(function () {});
    if (!navigator.onLine || !Api.ready() || !Api.pin()) return;
    call('task.list', {}, 60000).then(function (d) { LIST = d; Store.set('task.list', d).catch(function () {}); showErr(''); render(); },
      function (er) { if (/Unknown action|ไม่รู้จัก/i.test(er.message)) showErr('เซิร์ฟเวอร์ยังไม่มีระบบงาน — ต้องวางไฟล์ TaskServer.gs ใน Apps Script แล้ว Deploy New version'); else if (er.code !== 'OFFLINE') showErr('โหลดงานไม่สำเร็จ: ' + er.message); });
  }
  function mine(t) { return t.assignees.indexOf(USER) >= 0; }
  function pendingOf(taskId, no) { return OUTBOX.filter(function (o) { return o.taskId === taskId && String(o.itemNo) === String(no); })[0]; }
  function itemStatus(t, it) { return pendingOf(t.id, it.no) ? 'Done' : it.status; }
  function counts(t) {
    var d = 0, r = 0; t.items.forEach(function (it) { var s = itemStatus(t, it); if (s === 'Done') d++; if (s === 'Returned') r++; });
    return { done: d, ret: r, total: t.items.length };
  }
  function taskStatus(t) {
    if (t.status === 'Cancelled') return 'Cancelled';
    var c = counts(t);
    return c.ret ? 'Returned' : (c.total && c.done === c.total ? 'Done' : (c.done ? 'In progress' : 'Open'));
  }
  var ST_TH = { 'Open': 'ยังไม่เริ่ม', 'In progress': 'กำลังทำ', 'Done': 'เสร็จแล้ว', 'Returned': 'ส่งกลับแก้ไข', 'Cancelled': 'ยกเลิก' };
  function stTag(s) { return '<span class="st ' + (s === 'In progress' ? 'In' : s) + '">' + esc(ST_TH[s] || s) + '</span>'; }
  function visible() {
    return LIST.tasks.filter(function (t) {
      if (!ADMIN && !mine(t)) return false;
      if (ADMIN && F.who && t.assignees.indexOf(F.who) < 0) return false;
      var s = taskStatus(t);
      if (F.st === 'open' && ['Open', 'In progress', 'Returned'].indexOf(s) < 0) return false;
      if (F.st === 'Returned' && s !== 'Returned') return false;
      if (F.st === 'Done' && s !== 'Done') return false;
      if (F.st !== 'all' && s === 'Cancelled') return false;
      var d = String(t.at).slice(0, 10);
      if (F.from && d < F.from) return false;
      if (F.to && d > F.to) return false;
      if (F.type && t.type !== F.type) return false;
      if (F.eq && !(String(t.eq).split(/[,;]\s*/).indexOf(F.eq) >= 0 || t.items.some(function (it) { return it.eq === F.eq; }))) return false;
      return true;
    });
  }
  function seg(id, opts, cur, pick) {
    $(id).innerHTML = opts.map(function (o) { return '<button type="button" data-v="' + esc(o[0]) + '"' + (o[0] === cur ? ' class="on"' : '') + '>' + esc(o[1]) + '</button>'; }).join('');
    $(id).querySelectorAll('button').forEach(function (b) { b.onclick = function () { pick(b.dataset.v); }; });
  }
  function optList(sel, list, cur, all) {
    sel.innerHTML = '<option value="">' + all + '</option>' + list.map(function (x) { return '<option' + (x === cur ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('');
  }
  function uniq(a) { var s = {}; return a.filter(function (x) { if (!x || s[x]) return false; s[x] = 1; return true; }).sort(); }
  function fillFilters() {
    var base = LIST.tasks.filter(function (t) { return ADMIN || mine(t); });
    var eqs = [];
    base.forEach(function (t) { String(t.eq || '').split(/[,;]\s*/).forEach(function (e) { eqs.push(e); }); t.items.forEach(function (it) { eqs.push(it.eq); }); });
    optList($('fEq'), uniq(eqs), F.eq, 'ทุกเครื่อง');
    optList($('fType'), TYPES, F.type, 'ทุก type');
    $('gWho').hidden = !ADMIN;
    if (ADMIN) { var w = []; LIST.tasks.forEach(function (t) { w = w.concat(t.assignees); }); optList($('fWho'), uniq(w), F.who, 'ทุกคน'); }
    $('fFrom').value = F.from; $('fTo').value = F.to;
  }
  ['fFrom', 'fTo', 'fEq', 'fType', 'fWho'].forEach(function (id) {
    $(id).onchange = function () { F[{ fFrom: 'from', fTo: 'to', fEq: 'eq', fType: 'type', fWho: 'who' }[id]] = this.value; renderList(); };
  });
  function renderList() {
    seg('segSt', [['open', 'ยังไม่เสร็จ'], ['Returned', 'ส่งกลับแก้ไข'], ['Done', 'เสร็จแล้ว'], ['all', 'ทั้งหมด']], F.st, function (v) { F.st = v; renderList(); });
    fillFilters();
    var rows = visible(), today = ymd(new Date());
    $('lCnt').textContent = 'แสดง ' + rows.length + ' งาน' + (ADMIN ? '' : ' ของ ' + USER);
    $('list').innerHTML = rows.length ? rows.map(function (t) {
      var c = counts(t), s = taskStatus(t), late = t.due && t.due < today && s !== 'Done' && s !== 'Cancelled';
      return '<button type="button" class="tcard" data-id="' + esc(t.id) + '"><span class="tg ' + esc(t.type) + '">' + esc(t.type) + '</span><b>' + esc(t.title) + '</b>' + stTag(s) +
        '<small>' + esc([t.id, 'จ่าย ' + fmtD(t.at), t.assignees.join(', ')].join(' · ')) + (t.due ? ' · <span class="' + (late ? 'late' : '') + '">กำหนด ' + esc(fmtD(t.due)) + (late ? ' (เลยกำหนด)' : '') + '</span>' : '') + '</small>' +
        '<small>หัวข้อ ' + c.done + '/' + c.total + ' เสร็จ' + (c.ret ? ' · ส่งกลับ ' + c.ret : '') + '</small>' +
        '<div class="pg' + (c.total && c.done === c.total ? ' full' : '') + '"><i style="width:' + (c.total ? Math.round(c.done / c.total * 100) : 0) + '%"></i></div></button>';
    }).join('') : '<div class="empty">' + (LIST.tasks.length ? 'ไม่มีงานตามตัวกรอง' : (navigator.onLine ? 'ยังไม่มีงาน' : 'ยังไม่มีข้อมูลในเครื่อง')) + '</div>';
    $('list').querySelectorAll('[data-id]').forEach(function (b) { b.onclick = function () { CUR = b.dataset.id; show('task'); }; });
  }
  function paintMenu() {
    var my = LIST.tasks.filter(mine), open = my.filter(function (t) { return ['Open', 'In progress', 'Returned'].indexOf(taskStatus(t)) >= 0; }).length;
    var ret = my.filter(function (t) { return taskStatus(t) === 'Returned'; }).length;
    $('mList').textContent = my.length ? 'งานของฉันยังไม่เสร็จ ' + open + (ret ? ' · ส่งกลับแก้ไข ' + ret : '') + (OUTBOX.length ? ' · รอส่ง ' + OUTBOX.length : '') : 'งานที่ต้องทำ · กดจบงาน · ใส่รายละเอียดและรูป';
    $('tAssign').hidden = !ADMIN;
  }

  /* ---------- รายละเอียดงาน ---------- */
  function curTask() { return LIST.tasks.filter(function (t) { return t.id === CUR; })[0]; }
  function renderTask() {
    var t = curTask();
    if (!t) { $('task').innerHTML = '<div class="empty">ไม่พบงานนี้</div>'; return; }
    var s = taskStatus(t), can = ADMIN || mine(t);
    var h = '<section class="card"><h2><span class="tg ' + esc(t.type) + '">' + esc(t.type) + '</span>' + esc(t.title) + stTag(s) + '</h2><dl class="dl">' +
      [['Task ID', t.id], ['จ่ายงาน', fmtD(t.at) + ' · ' + t.by], ['ผู้รับงาน', t.assignees.join(', ')], ['กำหนดเสร็จ', t.due ? fmtD(t.due) : ''],
       ['Machine type', t.mtype], ['เครื่อง', t.eq], ['รายละเอียด', t.desc], ['หมายเหตุ', t.note]]
        .filter(function (x) { return String(x[1] || '').trim(); }).map(function (x) { return '<dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd>'; }).join('') + '</dl>' +
      (t.refs.length ? '<div class="ph">' + t.refs.map(function (u, i) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener">รูปตัวอย่าง ' + (i + 1) + ' ↗</a>'; }).join('') + '</div>' : '') +
      (ADMIN && s !== 'Cancelled' ? '<div class="acts" style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn ghost" id="bRetAll">Return ทุกหัวข้อที่จบแล้ว</button><button type="button" class="btn ghost" id="bCancel">ยกเลิกงาน</button></div>' : '') +
      '</section><h2 style="margin:16px 4px 8px;font-size:17px">หัวข้อย่อย (' + counts(t).done + '/' + t.items.length + ')</h2>';
    h += t.items.map(function (it) {
      var p = pendingOf(t.id, it.no), st = p ? 'Done' : it.status;
      var acts = '';
      if (s !== 'Cancelled' && can && !p && st !== 'Done') acts += '<button type="button" class="btn pri" data-done="' + esc(it.no) + '">' + (st === 'Returned' ? 'แก้ไขแล้ว · จบงานอีกครั้ง' : 'จบงาน') + '</button>';
      if (t.type === 'Repair' && (it.eq || t.eq) && st !== 'Done') acts += '<a class="btn ghost" href="repair.html?new=1&eq=' + encodeURIComponent(it.eq || String(t.eq).split(/[,;]/)[0]) + '">ทำใบแจ้งซ่อม</a>';
      if (ADMIN && !p && st === 'Done' && s !== 'Cancelled') acts += '<button type="button" class="btn ghost" data-ret="' + esc(it.no) + '">Return ให้แก้ไข</button>';
      var photos = p ? p.photos.map(function (x) { return x.data ? '<img src="' + x.data + '" alt="' + esc(x.name) + '" title="' + esc(x.name) + '" data-z="1">' : '<a href="' + esc(x.url) + '" target="_blank" rel="noopener">' + esc(x.name) + ' ↗</a>'; }).join('')
        : it.photos.map(function (x) { return '<a href="' + esc(x.url) + '" target="_blank" rel="noopener">' + esc(x.name || 'รูป') + ' ↗</a>'; }).join('');
      return '<div class="item ' + esc(st) + '"><h3>' + esc(it.no) + '. ' + esc(it.title) + (it.eq && it.eq !== it.title ? ' <span class="meta">· ' + esc(it.eq) + '</span>' : '') +
        (p ? '<span class="st wait">' + (p.err ? 'ส่งไม่สำเร็จ' : 'รอส่ง') + '</span>' : stTag(st)) + '</h3>' +
        ((p || st === 'Done') ? '<div class="meta">จบงาน ' + esc(fmtD(p ? p.at : it.doneAt)) + ' · ' + esc(p ? p.by : it.doneBy) + '</div>' : '') +
        (st === 'Returned' || (it.retNote && st !== 'Done') ? '<div class="ret"><b>ส่งกลับแก้ไข</b> ' + esc(fmtD(it.retAt)) + ' · ' + esc(it.retBy) + '<br>' + esc(it.retNote) + '</div>' : '') +
        ((p ? p.detail : it.detail) ? '<div class="det">' + esc(p ? p.detail : it.detail) + '</div>' : '') +
        (photos ? '<div class="ph">' + photos + '</div>' : '') +
        (p && p.err ? '<div class="ret">' + esc(p.err) + ' — จะลองส่งใหม่เมื่อมีเน็ต</div>' : '') +
        (acts ? '<div class="acts">' + acts + '</div>' : '') + '</div>';
    }).join('');
    $('task').innerHTML = h;
    $('task').querySelectorAll('[data-done]').forEach(function (b) { b.onclick = function () { CUR_ITEM = b.dataset.done; show('done'); }; });
    $('task').querySelectorAll('[data-ret]').forEach(function (b) { b.onclick = function () { doReturn(t, b.dataset.ret); }; });
    $('task').querySelectorAll('img[data-z]').forEach(function (im) { im.onclick = function () { zoom(im.src); }; });
    if ($('bRetAll')) $('bRetAll').onclick = function () { doReturn(t, ''); };
    if ($('bCancel')) $('bCancel').onclick = function () {
      if (!confirm('ยกเลิกงาน ' + t.id + ' ?')) return;
      call('task.cancel', { adminPw: Session.adminPw(), taskId: t.id, by: USER }, 60000).then(function () { t.status = 'Cancelled'; toast('ยกเลิกงานแล้ว'); renderTask(); loadList(); }, function (er) { toast('ยกเลิกไม่ได้: ' + er.message); });
    };
  }
  function doReturn(t, no) {
    var note = prompt('เหตุผลที่ส่งกลับให้แก้ไข' + (no ? ' (หัวข้อ ' + no + ')' : ' (ทุกหัวข้อที่จบแล้ว)'));
    if (note == null) return;
    if (!note.trim()) { toast('ต้องใส่เหตุผล'); return; }
    call('task.return', { adminPw: Session.adminPw(), taskId: t.id, itemNo: no, note: note.trim(), by: USER }, 60000).then(function (r) {
      t.items.forEach(function (it) { if (no ? it.no === no : it.status === 'Done') { it.status = 'Returned'; it.retNote = note.trim(); it.retBy = USER; it.retAt = ymd(new Date()); } });
      toast('ส่งกลับให้แก้ไขแล้ว ' + r.returned + ' หัวข้อ'); renderTask(); loadList();
    }, function (er) { toast('ส่งกลับไม่ได้: ' + er.message); });
  }
  function zoom(src) { $('lbImg').src = src; $('lb').hidden = false; }
  $('lb').onclick = function () { $('lb').hidden = true; $('lbImg').src = ''; };

  /* ---------- จบงาน (หัวข้อย่อย) ---------- */
  function kb(u) { return Math.round((u.length - u.indexOf(',') - 1) * 0.75 / 1024); }
  function compress(file, maxKb, maxPx) {
    return new Promise(function (ok, no) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(u);
        var side = Math.min(maxPx, Math.max(img.width, img.height));
        for (var r = 0; r < 6; r++) {
          var s = side / Math.max(img.width, img.height), c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
          var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
          var lo = 0.4, hi = 0.92, d = '';
          for (var i = 0; i < 7; i++) { var q = (lo + hi) / 2, t = c.toDataURL('image/jpeg', q); if (kb(t) <= maxKb) { d = t; lo = q; } else hi = q; }
          if (d) return ok(d);
          side = Math.round(side * 0.8);
        }
        ok(c.toDataURL('image/jpeg', 0.5));
      };
      img.onerror = function () { URL.revokeObjectURL(u); no(new Error('read')); };
      img.src = u;
    });
  }
  function addPhotos(files) {
    files = [].slice.call(files || []); if (!files.length) return;
    $('dPhInfo').textContent = 'กำลังย่อรูป…';
    files.reduce(function (p, f) { return p.then(function () { return compress(f, MAX_KB, MAX_PX).then(function (d) { PH.push({ data: d, name: '' }); renderPh(); }, function () { toast('อ่านรูป ' + f.name + ' ไม่ได้'); }); }); }, Promise.resolve())
      .then(function () { $('dPhInfo').textContent = PH.length ? PH.length + ' รูป · ตั้งชื่อให้ครบทุกรูป' : ''; var e = $('dPh').querySelector('input[data-n]:placeholder-shown'); if (e) e.focus(); });
  }
  function renderPh() {
    $('dPh').innerHTML = PH.map(function (p, i) {
      return '<div class="prow"><img src="' + p.data + '" alt="" data-z="' + i + '"><div class="f" style="margin:0"><input data-n="' + i + '" value="' + esc(p.name) + '" maxlength="80" placeholder="ชื่อรูป (บังคับ) เช่น ก่อนเปลี่ยน, หลังเปลี่ยน" aria-label="ชื่อรูปที่ ' + (i + 1) + '"><span class="err"></span></div>' +
        '<button type="button" class="px" data-x="' + i + '" aria-label="ลบรูป">&times;</button></div>';
    }).join('');
    $('dPh').querySelectorAll('[data-n]').forEach(function (inp) { inp.oninput = function () { PH[+inp.dataset.n].name = inp.value; inp.setAttribute('aria-invalid', 'false'); inp.nextElementSibling.textContent = ''; }; });
    $('dPh').querySelectorAll('[data-x]').forEach(function (b) { b.onclick = function () { PH.splice(+b.dataset.x, 1); renderPh(); }; });
    $('dPh').querySelectorAll('img[data-z]').forEach(function (im) { im.onclick = function () { zoom(im.src); }; });
  }
  $('dCam').onchange = function (e) { addPhotos(e.target.files); e.target.value = ''; };
  $('dGal').onchange = function (e) { addPhotos(e.target.files); e.target.value = ''; };
  function openDone() {
    var t = curTask(), it = t && t.items.filter(function (x) { return x.no === CUR_ITEM; })[0];
    if (!it) { show('task'); return; }
    $('dTitle').textContent = 'จบงาน: ' + it.no + '. ' + it.title;
    $('dSub').textContent = t.title + ' · ' + t.id + (it.status === 'Returned' && it.retNote ? ' · ส่งกลับเพราะ: ' + it.retNote : '');
    $('dDetail').value = ''; PH = []; renderPh(); $('dPhInfo').textContent = ''; $('dWho').textContent = USER;
  }
  $('v-done').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var bad = null;
    PH.forEach(function (p, i) {
      p.name = String(p.name || '').trim();
      if (!p.name) { var inp = $('dPh').querySelector('[data-n="' + i + '"]'); inp.setAttribute('aria-invalid', 'true'); inp.nextElementSibling.textContent = 'ตั้งชื่อรูปนี้'; if (!bad) bad = inp; }
    });
    if (bad) { bad.focus(); bad.scrollIntoView({ block: 'center' }); toast('ทุกรูปต้องมีชื่อ'); return; }
    var names = {}, dup = PH.filter(function (p) { var k = p.name.toLowerCase(); if (names[k]) return true; names[k] = 1; return false; });
    if (dup.length) { toast('ชื่อรูปซ้ำกัน: ' + dup[0].name); return; }
    var now = new Date(), t0 = curTask(), it0 = t0 && t0.items.filter(function (x) { return x.no === CUR_ITEM; })[0];
    var base = it0 ? it0.photos.length : 0;                   // ทำซ้ำหลังถูก Return: เลขรูปต่อจากรูปเดิม (ไม่ทับรูปเก่า)
    var o = { submitId: sid('T'), taskId: CUR, itemNo: CUR_ITEM, by: USER, detail: $('dDetail').value.trim(), at: ymd(now) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes()),
              sent: false, photos: PH.map(function (p, i) { return { n: base + i + 1, name: p.name, data: p.data, done: false }; }) };
    OUTBOX.push(o);
    Store.set('task.outbox', OUTBOX).then(function () { PH = []; paint(); show('task'); toast(navigator.onLine ? 'กำลังส่ง…' : 'เก็บไว้ในเครื่อง จะส่งเมื่อมีเน็ต'); sync(); },
      function () { OUTBOX.pop(); toast('เก็บข้อมูลในเครื่องไม่ได้ (พื้นที่เต็ม?)'); });
  });
  function save() { return Store.set('task.outbox', OUTBOX).catch(function () {}); }
  function sync() {
    if (syncing || !OUTBOX.length || !navigator.onLine || !Api.ready()) return;
    var go = function () {
      syncing = true; paint();
      var o = OUTBOX[0];
      (o.sent ? Promise.resolve() : call('task.done', { payload: { submitId: o.submitId, taskId: o.taskId, itemNo: o.itemNo, by: o.by, detail: o.detail } }, 60000)
        .then(function () { o.sent = true; return save(); }))
        .then(function next() {
          var p = o.photos.filter(function (x) { return !x.done; })[0];
          if (!p) return null;
          return call('task.photo', { taskId: o.taskId, itemNo: o.itemNo, n: p.n, name: p.name, data: p.data }, 90000).then(function (x) {
            p.done = true; p.url = x.url; delete p.data; o.err = '';
            return save().then(function () { if (VIEW === 'task') renderTask(); return next(); });
          });
        }).then(function () {
          OUTBOX.shift();
          return save().then(function () { syncing = false; paint(); toast('ส่งจบงานแล้ว'); loadList(); if (OUTBOX.length) sync(); });
        }, function (er) {
          syncing = false; o.err = er.message; save(); paint(); render();
          if (er.code !== 'OFFLINE') toast('ส่งไม่สำเร็จ: ' + er.message);
        });
    };
    if (!Api.pin()) askPin().then(go); else go();
  }

  /* ---------- 5.2 จ่ายงาน (admin) ---------- */
  function fillAssign() {
    seg('aType', TYPES.map(function (t) { return [t, t]; }), A.type, function (v) { A.type = v; $('aTypeErr').textContent = ''; fillAssign(); });
    var types = uniq(REF.machines.map(function (m) { return m.type; }));
    var cur = $('aMType').value;
    $('aMType').innerHTML = '<option value="">— ไม่ระบุ —</option>' + types.map(function (t) { return '<option' + (t === cur ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('');
    var picked = {}; [].slice.call($('aWho').querySelectorAll('input:checked')).forEach(function (c) { picked[c.value] = 1; });
    var techs = (REF.techs || []).map(function (x) { return typeof x === 'string' ? x : (x.name || x.user || ''); }).filter(String);
    $('aWho').innerHTML = techs.length ? techs.map(function (n) { return '<label><input type="checkbox" value="' + esc(n) + '"' + (picked[n] ? ' checked' : '') + '>' + esc(n) + '</label>'; }).join('')
      : '<span class="note">ยังไม่มีรายชื่อช่างในเครื่อง — ต่อเน็ตแล้วเปิดหน้านี้ใหม่</span>';
    renderMach(); renderItems(); renderRefs();
  }
  $('aMType').onchange = renderMach;
  $('aTitle').addEventListener('input', function () { this.parentNode.querySelector('.err').textContent = ''; });
  $('aWho').addEventListener('change', function () { $('aWhoErr').textContent = ''; });
  function renderMach() {
    var t = $('aMType').value, have = {};
    A.items.forEach(function (x) { if (x.eq) have[x.eq] = 1; });
    var ms = REF.machines.filter(function (m) { return !t || m.type === t; });
    $('aMach').innerHTML = ms.length ? ms.map(function (m) { return '<label><input type="checkbox" value="' + esc(m.eq) + '"' + (have[m.eq] ? ' checked' : '') + '>' + esc(m.eq) + '</label>'; }).join('') : '<span class="note">เลือก Machine type เพื่อดูรายชื่อเครื่อง</span>';
    $('aMach').querySelectorAll('input').forEach(function (c) {
      c.onchange = function () {
        if (c.checked) A.items.push({ title: c.value, eq: c.value });
        else A.items = A.items.filter(function (x) { return x.eq !== c.value; });
        renderItems();
      };
    });
  }
  function renderItems() {
    $('aItems').innerHTML = A.items.map(function (x, i) {
      return '<div class="irow"><input data-t="' + i + '" value="' + esc(x.title) + '" maxlength="200" placeholder="หัวข้อที่ ' + (i + 1) + ' เช่น เครื่องหมายเลข 4" aria-label="หัวข้อที่ ' + (i + 1) + '">' +
        '<select data-e="' + i + '" aria-label="เครื่องของหัวข้อที่ ' + (i + 1) + '"><option value="">— เครื่อง (ไม่บังคับ) —</option>' + REF.machines.map(function (m) { return '<option' + (m.eq === x.eq ? ' selected' : '') + '>' + esc(m.eq) + '</option>'; }).join('') + '</select>' +
        '<button type="button" class="px" data-x="' + i + '" aria-label="ลบหัวข้อ">&times;</button></div>';
    }).join('');
    $('aItems').querySelectorAll('[data-t]').forEach(function (inp) { inp.oninput = function () { A.items[+inp.dataset.t].title = inp.value; }; });
    $('aItems').querySelectorAll('[data-e]').forEach(function (s) { s.onchange = function () { var it = A.items[+s.dataset.e]; if (!it.title || it.title === it.eq) it.title = s.value; it.eq = s.value; renderItems(); renderMach(); }; });
    $('aItems').querySelectorAll('[data-x]').forEach(function (b) { b.onclick = function () { A.items.splice(+b.dataset.x, 1); renderItems(); renderMach(); }; });
    $('aInfo').textContent = (A.items.length ? A.items.length + ' หัวข้อย่อย' : 'ไม่มีหัวข้อย่อย = งานเดียว') + ' · ต้องต่อเน็ต';
  }
  $('aAddItem').onclick = function () { A.items.push({ title: '', eq: '' }); renderItems(); var l = $('aItems').querySelectorAll('[data-t]'); l[l.length - 1].focus(); };
  function renderRefs() {
    $('aRefs').innerHTML = A.refs.map(function (d, i) { return '<div class="prow" style="grid-template-columns:96px auto"><img src="' + d + '" alt="รูปตัวอย่าง ' + (i + 1) + '"><button type="button" class="px" data-r="' + i + '" aria-label="ลบรูป">&times;</button></div>'; }).join('');
    $('aRefs').querySelectorAll('[data-r]').forEach(function (b) { b.onclick = function () { A.refs.splice(+b.dataset.r, 1); renderRefs(); }; });
  }
  $('aRef').onchange = function (e) {
    var files = [].slice.call(e.target.files || []).slice(0, 3 - A.refs.length); e.target.value = '';
    files.reduce(function (p, f) { return p.then(function () { return compress(f, 150, 1600).then(function (d) { A.refs.push(d); renderRefs(); }, function () {}); }); }, Promise.resolve());
  };
  $('v-assign').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var who = [].slice.call($('aWho').querySelectorAll('input:checked')).map(function (c) { return c.value; });
    var first = null;
    $('aTypeErr').textContent = A.type ? '' : 'เลือก type งาน'; if (!A.type) first = first || $('aType');
    var tErr = $('aTitle').parentNode.querySelector('.err'); tErr.textContent = $('aTitle').value.trim() ? '' : 'ใส่ชื่องาน'; if (!$('aTitle').value.trim()) first = first || $('aTitle');
    $('aWhoErr').textContent = who.length ? '' : 'เลือกผู้รับงานอย่างน้อย 1 คน'; if (!who.length) first = first || $('aWho');
    if (first) { first.scrollIntoView({ block: 'center' }); if (first.focus) first.focus(); return; }
    if (!navigator.onLine) { toast('จ่ายงานต้องต่อเน็ต'); return; }
    var d = new Date(), id = 'TK-' + String(d.getFullYear()).slice(2) + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
    var items = A.items.map(function (x) { return { title: String(x.title || '').trim(), eq: x.eq || '' }; }).filter(function (x) { return x.title || x.eq; });
    var eqs = uniq(items.map(function (x) { return x.eq; }));
    var p = { submitId: A.sid || (A.sid = sid('K')), id: id, by: USER, type: A.type, title: $('aTitle').value.trim(), desc: $('aDesc').value.trim(), assignees: who,
              due: $('aDue').value, mtype: $('aMType').value, eq: eqs.join(', '), items: items, refs: A.refs };
    var b = $('bAssign'); b.disabled = true; b.textContent = 'กำลังจ่ายงาน…';
    call('task.assign', { adminPw: Session.adminPw(), payload: p }, 90000).then(function (r) {
      toast('จ่ายงาน ' + r.id + ' แล้ว (' + (r.items || items.length || 1) + ' หัวข้อ)');
      A = { type: '', items: [], refs: [] }; $('aTitle').value = ''; $('aDesc').value = ''; $('aDue').value = ''; $('aMType').value = '';
      CUR = r.id; loadList(); show('list');
    }, function (er) { toast('จ่ายงานไม่สำเร็จ: ' + er.message); }).then(function () { b.disabled = false; b.textContent = 'จ่ายงาน'; });
  });

  /* ---------- views + แถบ path ---------- */
  function render() {
    if (VIEW === 'menu') paintMenu();
    if (VIEW === 'list') renderList();
    if (VIEW === 'task') renderTask();
  }
  function show(v) {
    if (v === 'assign' && !ADMIN) v = 'menu';
    VIEW = v;
    ['menu', 'list', 'task'].forEach(function (k) { $('v-' + k).hidden = k !== v; });
    $('v-done').hidden = v !== 'done'; $('v-assign').hidden = v !== 'assign';
    $('hTitle').textContent = { menu: '5. งานที่ได้รับมอบหมาย', list: '5.1 ตรวจสอบงานที่ได้รับ', task: '5.1 ' + CUR, done: 'จบงาน', assign: '5.2 จ่ายงาน' }[v];
    if (v === 'done') openDone();
    if (v === 'assign') fillAssign();
    render(); crumbs(); window.scrollTo(0, 0);
  }
  function crumbs() {
    if (!window.Crumb) return;
    var top = '5. งานที่ได้รับมอบหมาย', c = ['home'];
    if (VIEW === 'menu') { c.push({ t: top }); return Crumb.set(c); }
    c.push({ t: top, on: function () { show('menu'); } });
    if (VIEW === 'assign') c.push({ t: '5.2 จ่ายงาน' });
    else if (VIEW === 'list') c.push({ t: '5.1 ตรวจสอบงานที่ได้รับ' });
    else {
      c.push({ t: '5.1 ตรวจสอบงานที่ได้รับ', on: function () { show('list'); } });
      if (VIEW === 'task') c.push({ t: CUR });
      else { c.push({ t: CUR, on: function () { show('task'); } }); c.push({ t: 'จบงานหัวข้อ ' + CUR_ITEM }); }
    }
    Crumb.set(c);
  }
  document.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { show(b.dataset.go); }; });

  // เปิดงานตรงจากลิงก์ tasks.html#TK-...
  var hid = decodeURIComponent(location.hash.slice(1));
  Store.get('task.outbox').then(function (o) { OUTBOX = Array.isArray(o) ? o : []; paint(); render(); sync(); }, function () {});
  loadRef();
  if (/^TK-/.test(hid)) { CUR = hid; show('task'); } else show('menu');
  if (navigator.onLine && Api.ready() && !Api.pin()) askPin().then(function () { loadList(); loadRef(); }); else loadList();
})();
