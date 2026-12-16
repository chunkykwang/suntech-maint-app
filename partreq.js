/* 3.4 Part request — ช่างขอ part · รูป name plate + ตัวอย่าง part (หลายรูป) · offline ได้
 * คิว 'preq.outbox': ส่งข้อมูลใบขอก่อน (preq.submit) แล้วส่งรูปทีละรูป (preq.photo) — เน็ตหลุดส่งต่อจากรูปที่ค้างได้
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  if (!Session.require()) return;

  var USER = Session.user(), ADMIN = Session.isAdmin();
  var PH = { plate: [], sample: [] }, OUTBOX = [], LIST = { rows: [], statuses: [] }, MACH = [], PL = null, LINK = null;
  var VIEW = 'menu', DET = null, syncing = false, FW = 'mine', FS = '';
  var MAX_KB = 150, MAX_PX = 1800;      // name plate ต้องอ่านตัวหนังสือออก จึงให้รูปใหญ่กว่า upload ทั่วไป

  /* ---------- เน็ต / PIN / toast ---------- */
  function waitN() { return OUTBOX.length; }
  function paint() {
    var on = navigator.onLine, n = waitN();
    $('net').textContent = on ? 'ออนไลน์' : 'ออฟไลน์'; $('net').classList.toggle('off', !on);
    $('pending').hidden = !n; $('pending').textContent = 'รอส่ง ' + n + ' ใบ';
    $('bSync').hidden = !n || !on;
  }
  addEventListener('online', function () { paint(); sync(); });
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
  function stamp() {
    var d = new Date();
    return { d: d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()), hm: pad(d.getHours()) + ':' + pad(d.getMinutes()),
             id: 'PR-' + String(d.getFullYear()).slice(2) + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) };
  }

  /* ---------- ข้อมูลประกอบ: เครื่อง (จากแจ้งซ่อม) + Part list ---------- */
  function loadRefs() {
    return Promise.all([Store.get('repair.init'), Store.get('parts.list')]).then(function (r) {
      if (r[0] && r[0].machines) MACH = r[0].machines;
      if (r[1] && r[1].parts) PL = r[1].parts;
      fillMach();
      if (navigator.onLine && Api.ready() && Api.pin()) {
        if (!MACH.length) call('repair.init', {}, 60000).then(function (d) { Store.set('repair.init', d).catch(function () {}); MACH = d.machines || []; fillMach(); }, function () {});
        if (!PL) call('part.list', {}, 60000).then(function (d) { Store.set('parts.list', d).catch(function () {}); PL = d.parts || []; }, function () {});
      }
    }).catch(function () {});
  }
  function fillMach() {
    var cur = $('qType').value, types = {};
    MACH.forEach(function (m) { if (m.type) types[m.type] = 1; });
    $('qType').innerHTML = '<option value="">— ไม่ระบุ —</option>' + Object.keys(types).sort().map(function (t) { return '<option>' + esc(t) + '</option>'; }).join('');
    $('qType').value = cur; fillEq();
  }
  function fillEq() {
    var t = $('qType').value, cur = $('qEq').value;
    var list = MACH.filter(function (m) { return !t || m.type === t; });
    $('qEq').innerHTML = '<option value="">— ไม่ระบุ —</option>' + list.map(function (m) { return '<option value="' + esc(m.eq) + '">' + esc(m.eq + (m.desc ? ' · ' + m.desc : '')) + '</option>'; }).join('');
    $('qEq').value = cur;
  }
  $('qType').onchange = fillEq;
  $('qEq').onchange = function () { var m = MACH.filter(function (x) { return x.eq === $('qEq').value; })[0]; if (m && !$('qType').value) { $('qType').value = m.type; fillEq(); $('qEq').value = m.eq; } };

  /* ค้นหาใน Part list (ไม่บังคับ) */
  $('qFind').addEventListener('input', function () {
    var q = this.value.trim().toLowerCase(), box = $('qRes');
    if (!q || !PL) { box.hidden = true; if (q && !PL) toast('ยังไม่มี Part list ในเครื่อง — ต่อเน็ตแล้วลองใหม่'); return; }
    var w = q.split(/\s+/);
    var hits = PL.filter(function (p) { var h = [p.id, p.name, p.model, p.desc, p.brand].join(' ').toLowerCase(); return w.every(function (x) { return h.indexOf(x) >= 0; }); }).slice(0, 30);
    box.innerHTML = hits.length ? hits.map(function (p, i) { return '<button type="button" data-i="' + i + '"><b>' + esc(p.id) + '</b> ' + esc(p.name) + '<small>' + esc([p.model, p.brand, p.unit].filter(Boolean).join(' · ')) + '</small></button>'; }).join('')
      : '<button type="button" disabled>ไม่พบใน Part list — กรอกข้อมูลเองด้านล่าง</button>';
    box.hidden = false;
    box.querySelectorAll('[data-i]').forEach(function (b) { b.onclick = function () { link(hits[+b.dataset.i]); }; });
  });
  document.addEventListener('click', function (e) { if (!e.target.closest || !e.target.closest('.psearch')) $('qRes').hidden = true; });
  function link(p) {
    LINK = p; $('qRes').hidden = true; $('qFind').value = '';
    if (p) {
      $('qName').value = p.name || ''; $('qModel').value = p.model || ''; $('qBrand').value = p.brand || ''; if (p.unit) $('qUnit').value = p.unit;
      $('qLinked').innerHTML = '&#10003; อ้างอิง Part ID <b>' + esc(p.id) + '</b><button type="button" aria-label="ยกเลิกการอ้างอิง">&times;</button>';
      $('qLinked').querySelector('button').onclick = function () { link(null); };
    }
    $('qLinked').hidden = !p;
  }

  /* ---------- รูป ---------- */
  function kb(u) { return Math.round((u.length - u.indexOf(',') - 1) * 0.75 / 1024); }
  function compress(file) {
    return new Promise(function (ok, no) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(u);
        var side = Math.min(MAX_PX, Math.max(img.width, img.height));
        for (var r = 0; r < 6; r++) {
          var s = side / Math.max(img.width, img.height), c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
          var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
          var lo = 0.4, hi = 0.92, d = '';
          for (var i = 0; i < 7; i++) { var q = (lo + hi) / 2, t = c.toDataURL('image/jpeg', q); if (kb(t) <= MAX_KB) { d = t; lo = q; } else hi = q; }
          if (d) return ok(d);
          side = Math.round(side * 0.8);
        }
        ok(c.toDataURL('image/jpeg', 0.5));
      };
      img.onerror = function () { URL.revokeObjectURL(u); no(new Error('read')); };
      img.src = u;
    });
  }
  function addFiles(kind, list) {
    var files = [].slice.call(list || []); if (!files.length) return;
    $('phInfo').textContent = 'กำลังย่อรูป…';
    files.reduce(function (p, f) {
      return p.then(function () { return compress(f).then(function (d) { PH[kind].push(d); renderGrid(kind); }, function () { toast('อ่านรูป ' + f.name + ' ไม่ได้'); }); });
    }, Promise.resolve()).then(paintInfo);
  }
  function paintInfo() { var n = PH.plate.length + PH.sample.length; $('phInfo').textContent = n ? 'รวม ' + n + ' รูป (name plate ' + PH.plate.length + ' · ตัวอย่าง ' + PH.sample.length + ')' : 'รูปย่อเหลือไม่เกิน ~' + MAX_KB + ' KB ต่อรูปก่อนส่ง'; }
  function renderGrid(kind) {
    var box = $(kind === 'plate' ? 'gridPlate' : 'gridSample');
    box.innerHTML = PH[kind].map(function (d, i) {
      return '<div class="uitem"><div class="ph"><img src="' + d + '" alt="รูปที่ ' + (i + 1) + '" data-z="' + i + '"><span class="kb">' + kb(d) + ' KB</span>' +
        '<button type="button" class="rx" data-x="' + i + '" aria-label="ลบรูปที่ ' + (i + 1) + '">&times;</button></div></div>';
    }).join('');
    box.querySelectorAll('[data-x]').forEach(function (b) { b.onclick = function () { PH[kind].splice(+b.dataset.x, 1); renderGrid(kind); paintInfo(); }; });
    box.querySelectorAll('[data-z]').forEach(function (im) { im.onclick = function () { zoom(im.src); }; });
  }
  function zoom(src) { $('lbImg').src = src; $('lb').hidden = false; }
  $('lb').onclick = function () { $('lb').hidden = true; $('lbImg').src = ''; };
  [['cPlate', 'plate'], ['gPlate', 'plate'], ['cSample', 'sample'], ['gSample', 'sample']].forEach(function (a) {
    $(a[0]).onchange = function (e) { addFiles(a[1], e.target.files); e.target.value = ''; };
  });

  /* ---------- ส่ง ---------- */
  function setErr(el, m) { el.setAttribute('aria-invalid', m ? 'true' : 'false'); var e = el.parentNode.querySelector('.err'); if (e) e.textContent = m || ''; }
  function resetForm() {
    ['qName', 'qModel', 'qBrand', 'qUnit', 'qNeed', 'qReason', 'qFind'].forEach(function (i) { $(i).value = ''; });
    $('qQty').value = '1'; $('qUrg').selectedIndex = 0; $('qType').value = ''; fillEq();
    PH = { plate: [], sample: [] }; renderGrid('plate'); renderGrid('sample'); paintInfo(); link(null);
    ['qName', 'qQty', 'qReason'].forEach(function (i) { setErr($(i), ''); });
  }
  $('v-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var first = null;
    var chk = function (id, bad, m) { setErr($(id), bad ? m : ''); if (bad && !first) first = $(id); };
    chk('qName', !$('qName').value.trim(), 'กรุณาใส่ชื่อ part');
    chk('qQty', !(Number($('qQty').value) > 0), 'จำนวนต้องมากกว่า 0');
    chk('qReason', !$('qReason').value.trim(), 'กรุณาบอกเหตุผล / ใช้ทำอะไร');
    if (first) { first.focus(); first.scrollIntoView({ block: 'center' }); return; }
    if (!PH.plate.length && !PH.sample.length && !confirm('ยังไม่มีรูป name plate / ตัวอย่าง part — ส่งโดยไม่มีรูป?')) return;
    var s = stamp(), m = MACH.filter(function (x) { return x.eq === $('qEq').value; })[0];
    var r = { submitId: 'Q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), id: s.id, at: s.d + ' ' + s.hm, by: USER,
      name: $('qName').value.trim(), model: $('qModel').value.trim(), brand: $('qBrand').value.trim(), qty: Number($('qQty').value), unit: $('qUnit').value.trim(),
      mtype: $('qType').value || (m ? m.type : ''), eq: $('qEq').value, urgency: $('qUrg').value, needBy: $('qNeed').value, reason: $('qReason').value.trim(),
      partId: LINK ? LINK.id : '', sent: false,
      photos: PH.plate.map(function (d, i) { return { kind: 'plate', n: i + 1, data: d, done: false }; })
        .concat(PH.sample.map(function (d, i) { return { kind: 'sample', n: i + 1, data: d, done: false }; })) };
    OUTBOX.push(r);
    Store.set('preq.outbox', OUTBOX).then(function () {
      resetForm(); paint(); DET = r.id; show('detail');
      toast(navigator.onLine ? 'กำลังส่ง ' + r.id + '…' : 'เก็บไว้ในเครื่อง จะส่งเมื่อมีเน็ต');
      sync();
    }, function () { OUTBOX.pop(); toast('เก็บข้อมูลในเครื่องไม่ได้ (พื้นที่เต็ม?)'); });
  });

  function save() { return Store.set('preq.outbox', OUTBOX).catch(function () {}); }
  function sync() {
    if (syncing || !OUTBOX.length || !navigator.onLine || !Api.ready()) return;
    var go = function () {
      syncing = true; paint();
      var r = OUTBOX[0];
      var rec = Object.assign({}, r); delete rec.photos; delete rec.sent; delete rec.err;
      (r.sent ? Promise.resolve() : call('preq.submit', { payload: rec }, 60000).then(function (x) { r.sent = true; if (x.id && x.id !== r.id) { if (DET === r.id) DET = x.id; r.id = x.id; } return save(); }))
        .then(function next() {
          var p = r.photos.filter(function (x) { return !x.done; })[0];
          if (!p) return null;
          return call('preq.photo', { id: r.id, kind: p.kind, n: p.n, data: p.data }, 90000).then(function (x) {
            p.done = true; p.url = x.url; delete p.data; r.err = '';
            return save().then(function () { if (VIEW === 'detail') renderDetail(); return next(); });
          });
        }).then(function () {
          OUTBOX.shift();
          return save().then(function () {
            syncing = false; paint(); toast('ส่ง ' + r.id + ' แล้ว');
            loadList(true);
            if (OUTBOX.length) sync();
          });
        }, function (er) {
          syncing = false; r.err = er.message; save(); paint();
          if (VIEW === 'detail' || VIEW === 'list') render();
          if (er.code !== 'OFFLINE') toast('ส่งไม่สำเร็จ: ' + er.message);
        });
    };
    if (!Api.pin()) askPin().then(go); else go();
  }

  /* ---------- รายการ ---------- */
  function loadList(force) {
    Store.get('preq.list').then(function (d) { if (d && d.rows && !LIST.rows.length) { LIST = d; render(); } }).catch(function () {});
    if (!navigator.onLine || !Api.ready() || !Api.pin()) return;
    call('preq.list', {}, 60000).then(function (d) { LIST = d; Store.set('preq.list', d).catch(function () {}); render(); showErr(''); },
      function (er) { if (/Unknown action|ไม่รู้จัก/i.test(er.message)) showErr('เซิร์ฟเวอร์ยังไม่มี Part request — ต้องวางไฟล์ PartRequest.gs ใน Apps Script แล้ว Deploy New version'); });
  }
  function allRows() {
    var have = {};
    var local = OUTBOX.map(function (r) { have[r.id] = 1; return Object.assign({ local: true, status: 'รอส่ง' }, r); });
    return local.concat(LIST.rows.filter(function (r) { return !have[r.id]; }));
  }
  function render() {
    if (VIEW === 'list') renderList();
    if (VIEW === 'detail') renderDetail();
    if (VIEW === 'menu') paintMenu();
  }
  function paintMenu() {
    var mine = allRows().filter(function (r) { return r.by === USER; }), open = mine.filter(function (r) { return ['Received', 'Rejected'].indexOf(r.status) < 0; }).length;
    $('mList').textContent = mine.length ? 'ของฉัน ' + mine.length + ' ใบ · ยังไม่จบ ' + open + (OUTBOX.length ? ' · รอส่ง ' + OUTBOX.length : '') : 'ติดตามสถานะใบขอ';
  }
  function seg(id, opts, cur, pick) {
    $(id).innerHTML = opts.map(function (o) { return '<button type="button" data-v="' + esc(o[0]) + '"' + (o[0] === cur ? ' class="on"' : '') + '>' + esc(o[1]) + '</button>'; }).join('');
    $(id).querySelectorAll('button').forEach(function (b) { b.onclick = function () { pick(b.dataset.v); renderList(); }; });
  }
  function renderList() {
    seg('segWho', [['mine', 'ของฉัน'], ['all', 'ทั้งหมด']], FW, function (v) { FW = v; });
    seg('segSt', [['', 'ทุกสถานะ'], ['open', 'ยังไม่จบ']].concat((LIST.statuses && LIST.statuses.length ? LIST.statuses : ['Requested', 'Approved', 'Ordered', 'Received', 'Rejected']).map(function (s) { return [s, s]; })), FS, function (v) { FS = v; });
    var rows = allRows().filter(function (r) {
      if (FW === 'mine' && r.by !== USER) return false;
      if (FS === 'open') return ['Received', 'Rejected'].indexOf(r.status) < 0;
      if (FS && r.status !== FS) return false;
      return true;
    });
    $('list').innerHTML = rows.length ? rows.map(function (r) {
      var n = r.local ? r.photos.length : (r.plate.length + r.sample.length);
      return '<button type="button" class="lrow" data-id="' + esc(r.id) + '"><b>' + esc(r.name) + '</b> ×' + esc(r.qty) + ' ' + esc(r.unit || '') +
        '<span class="st ' + (r.local ? 'wait' : esc(r.status)) + '">' + esc(r.local ? (r.err ? 'ส่งไม่สำเร็จ' : 'รอส่ง') : r.status) + '</span>' +
        (/ด่วน/.test(r.urgency) ? ' <span class="urg">' + esc(r.urgency) + '</span>' : '') +
        '<small>' + esc([r.id, r.at, r.by, r.eq || r.mtype, n ? n + ' รูป' : ''].filter(Boolean).join(' · ')) + '</small></button>';
    }).join('') : '<div class="empty">' + (navigator.onLine ? 'ยังไม่มีใบขอ' : 'ยังไม่มีข้อมูลในเครื่อง') + '</div>';
    $('list').querySelectorAll('[data-id]').forEach(function (b) { b.onclick = function () { DET = b.dataset.id; show('detail'); }; });
  }
  function photoBlock(title, urls, local) {
    if (!urls.length && !local.length) return '';
    return '<dt>' + title + '</dt><dd><div class="thumbs">' + local.map(function (p, i) { return p.data ? '<img src="' + p.data + '" alt="" data-z="' + i + '">' : (p.url ? '<a href="' + esc(p.url) + '" target="_blank" rel="noopener">รูป ' + p.n + ' ↗</a>' : ''); }).join('') +
      urls.map(function (u, i) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener">รูป ' + (i + 1) + ' ↗</a>'; }).join('') + '</div></dd>';
  }
  function renderDetail() {
    var r = allRows().filter(function (x) { return x.id === DET; })[0];
    if (!r) { $('detail').innerHTML = '<div class="empty">ไม่พบใบขอนี้</div>'; return; }
    var loc = r.local ? r.photos : [];
    var left = loc.filter(function (p) { return !p.done; }).length;
    var h = '<section class="card"><h2>' + esc(r.id) + '<span class="st ' + (r.local ? 'wait' : esc(r.status)) + '">' + esc(r.local ? 'รอส่ง' : r.status) + '</span></h2>' +
      (r.local ? '<p class="note">' + (r.err ? 'ส่งไม่สำเร็จ: ' + esc(r.err) + ' — จะลองใหม่เมื่อมีเน็ต' : (r.sent ? 'ส่งข้อมูลแล้ว · ' : '') + (left ? 'รูปรอส่ง ' + left + ' รูป' : 'กำลังส่ง…')) + '</p>' : '') +
      '<dl class="dl">' + [['ชื่อ part', r.name], ['Model / Part no.', r.model], ['Brand / Maker', r.brand], ['จำนวน', r.qty + ' ' + (r.unit || '')], ['Part ID', r.partId],
        ['Machine type', r.mtype], ['หมายเลขเครื่อง', r.eq], ['ความเร่งด่วน', r.urgency], ['ต้องการภายใน', r.needBy], ['เหตุผล / ใช้ทำอะไร', r.reason],
        ['ผู้ขอ', r.by], ['วันที่ขอ', r.at], ['หมายเหตุ admin', r.adminNote], ['อัปเดตล่าสุด', r.updAt ? r.updAt + ' · ' + (r.updBy || '') : '']]
        .filter(function (x) { return String(x[1] == null ? '' : x[1]).trim(); }).map(function (x) { return '<dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd>'; }).join('') +
      photoBlock('รูป name plate', r.local ? [] : r.plate, loc.filter(function (p) { return p.kind === 'plate'; })) +
      photoBlock('รูปตัวอย่าง part', r.local ? [] : r.sample, loc.filter(function (p) { return p.kind === 'sample'; })) +
      (r.folder ? '<dt>โฟลเดอร์รูป</dt><dd><a href="' + esc(r.folder) + '" target="_blank" rel="noopener">เปิดใน Google Drive ↗</a></dd>' : '') + '</dl></section>';
    if (ADMIN && !r.local) {
      h += '<section class="card"><h2>อัปเดตสถานะ (admin)</h2><div class="row"><div class="f"><label for="aSt">สถานะ</label><select id="aSt">' +
        (LIST.statuses || []).map(function (s) { return '<option' + (s === r.status ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></div></div>' +
        '<div class="f"><label for="aNote">หมายเหตุ</label><textarea id="aNote" maxlength="500">' + esc(r.adminNote || '') + '</textarea></div>' +
        '<button type="button" class="btn pri" id="aSave">บันทึกสถานะ</button></section>';
    }
    $('detail').innerHTML = h;
    $('detail').querySelectorAll('img[data-z]').forEach(function (im) { im.onclick = function () { zoom(im.src); }; });
    if ($('aSave')) $('aSave').onclick = function () {
      var b = this; b.disabled = true;
      call('preq.status', { adminPw: Session.adminPw(), id: r.id, status: $('aSt').value, note: $('aNote').value.trim(), by: USER }, 60000).then(function () {
        r.status = $('aSt').value; r.adminNote = $('aNote').value.trim(); toast('บันทึกแล้ว'); loadList(true); renderDetail();
      }, function (er) { b.disabled = false; toast('บันทึกไม่ได้: ' + er.message); });
    };
  }

  /* ---------- views + แถบ path ---------- */
  function show(v) {
    VIEW = v;
    ['menu', 'list', 'detail'].forEach(function (k) { $('v-' + k).hidden = k !== v; });
    $('v-form').hidden = v !== 'form';
    $('hTitle').textContent = v === 'form' ? '3.4 Part request · ขอ part ใหม่' : '3.4 Part request';
    render(); crumbs(); window.scrollTo(0, 0);
  }
  function crumbs() {
    if (!window.Crumb) return;
    var c = ['home', 'stock'], top = '3.4 Part request';
    if (VIEW === 'menu') c.push({ t: top });
    else {
      c.push({ t: top, on: function () { show('menu'); } });
      if (VIEW === 'form') c.push({ t: 'ขอ part ใหม่' });
      else if (VIEW === 'list') c.push({ t: 'รายการ Part request' });
      else { c.push({ t: 'รายการ Part request', on: function () { show('list'); } }); c.push({ t: DET || '' }); }
    }
    Crumb.set(c);
  }
  document.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { show(b.dataset.go); }; });

  $('who').textContent = USER;
  paintInfo();
  Store.get('preq.outbox').then(function (o) { OUTBOX = Array.isArray(o) ? o : []; paint(); render(); sync(); }, function () {});
  loadRefs();
  show('menu');
  if (navigator.onLine && Api.ready() && !Api.pin()) askPin().then(function () { loadList(); loadRefs(); }); else loadList();
})();
