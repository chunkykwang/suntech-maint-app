/* Other › UPLOAD PICTURE — v1 offline
 * 1 รอบ = Title + หลายรูป → โฟลเดอร์ "YYYYMMDD_Title_User name" ใน Drive › Upload picture
 * รูปย่อเหลือ ~50–60 KB บนเครื่อง · คิว 'upload.outbox' ส่งทีละรูป (เน็ตหลุดส่งต่อได้, key กันซ้ำ)
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  if (!Session.require()) return;

  var PHOTOS = [], OUTBOX = [], HIST = [], syncing = false;
  var MIN_KB = 50, MAX_KB = 60, MAX_PX = 1600;

  /* ---------- เน็ต / PIN / toast ---------- */
  function paint() {
    var on = navigator.onLine, n = OUTBOX.reduce(function (a, b) { return a + b.photos.filter(function (p) { return !p.done; }).length; }, 0);
    $('net').textContent = on ? 'ออนไลน์' : 'ออฟไลน์'; $('net').classList.toggle('off', !on);
    $('pending').hidden = !n; $('pending').textContent = 'รอส่ง ' + n + ' รูป';
    $('bSync').hidden = !n || !on;
  }
  window.addEventListener('online', function () { paint(); sync(); });
  window.addEventListener('offline', paint);
  $('bSync').onclick = function () { sync(true); };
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
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function cleanTitle(s) { return String(s || '').replace(/[\\\/:*?"<>|#%\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); }
  function userName() { return cleanTitle(Session.user()).slice(0, 40) || 'unknown'; }
  function folderName() { return ($('uDate').value || today()).replace(/-/g, '') + '_' + (cleanTitle($('uTitle').value) || 'Title') + '_' + userName(); }

  /* ---------- ย่อรูป ~50–60 KB ---------- */
  function kb(u) { return Math.round((u.length - u.indexOf(',') - 1) * 0.75 / 1024); }
  function compress(file) {
    return new Promise(function (ok, no) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(u);
        var side = Math.min(MAX_PX, Math.max(img.width, img.height)), best = '';
        for (var r = 0; r < 8; r++) {
          var s = side / Math.max(img.width, img.height), c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
          var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
          // หา quality สูงสุดที่ไม่เกิน 60 KB
          var lo = 0.35, hi = 0.92, d = '';
          for (var i = 0; i < 7; i++) { var q = (lo + hi) / 2, t = c.toDataURL('image/jpeg', q); if (kb(t) <= MAX_KB) { d = t; lo = q; } else hi = q; }
          if (d && (kb(d) >= MIN_KB || lo > 0.8)) return ok(d);     // ได้ 50–60 KB (หรือรูปเล็กอยู่แล้ว)
          if (d && !best) best = d;
          if (!d) side = Math.round(side * 0.8); else return ok(d);
        }
        ok(best || c.toDataURL('image/jpeg', 0.5));
      };
      img.onerror = function () { URL.revokeObjectURL(u); no(new Error('read')); };
      img.src = u;
    });
  }
  function addFiles(list) {
    var files = [].slice.call(list || []); if (!files.length) return;
    $('uInfo').textContent = 'กำลังย่อรูป ' + files.length + ' รูป…';
    var chain = Promise.resolve();
    files.forEach(function (f) {
      chain = chain.then(function () { return compress(f).then(function (d) { PHOTOS.push({ data: d, name: '' }); renderGrid(); }, function () { toast('อ่านรูป ' + f.name + ' ไม่ได้'); }); });
    });
    chain.then(function () { $('uInfo').textContent = PHOTOS.length + ' รูป · รวม ' + PHOTOS.reduce(function (a, p) { return a + kb(p.data); }, 0) + ' KB · ตั้งชื่อรูปเองได้ ถ้าเว้นว่างจะใช้ Title_01, Title_02 …'; });
  }
  $('uCam').onchange = function (e) { addFiles(e.target.files); e.target.value = ''; };
  $('uGal').onchange = function (e) { addFiles(e.target.files); e.target.value = ''; };
  function defName(i) { return (cleanTitle($('uTitle').value) || 'photo') + '_' + pad(i + 1); }
  function renderGrid() {
    $('uGrid').innerHTML = PHOTOS.map(function (p, i) {
      return '<div class="uitem"><div class="ph"><img src="' + p.data + '" alt="รูปที่ ' + (i + 1) + '" data-z="' + i + '"><span class="kb">' + kb(p.data) + ' KB</span>' +
        '<button type="button" class="rx" data-x="' + i + '" aria-label="ลบรูปที่ ' + (i + 1) + '">&times;</button></div>' +
        '<input data-n="' + i + '" value="' + esc(p.name) + '" placeholder="' + esc(defName(i)) + '" aria-label="ชื่อรูปที่ ' + (i + 1) + '" maxlength="80"></div>';
    }).join('');
    $('uGrid').querySelectorAll('[data-x]').forEach(function (b) { b.onclick = function () { PHOTOS.splice(+b.dataset.x, 1); renderGrid(); }; });
    $('uGrid').querySelectorAll('[data-n]').forEach(function (inp) { inp.oninput = function () { PHOTOS[+inp.dataset.n].name = inp.value; }; });
    $('uGrid').querySelectorAll('[data-z]').forEach(function (im) { im.onclick = function () { $('lbImg').src = im.src; $('lb').hidden = false; }; });
    $('bUpload').disabled = !PHOTOS.length;
    $('bUpload').textContent = PHOTOS.length ? 'Upload ' + PHOTOS.length + ' รูป' : 'Upload';
  }
  $('lb').onclick = function () { $('lb').hidden = true; $('lbImg').src = ''; };
  function paintFolder() {
    $('uFolder').textContent = folderName();
    $('uGrid').querySelectorAll('[data-n]').forEach(function (inp) { inp.placeholder = defName(+inp.dataset.n); });
  }
  $('uTitle').addEventListener('input', paintFolder);
  $('uDate').addEventListener('input', paintFolder);
  $('bClear').onclick = function () { if (!PHOTOS.length || confirm('ล้างรูปที่เลือกไว้ทั้งหมด?')) { PHOTOS = []; renderGrid(); $('uNote').value = ''; $('uInfo').textContent = ''; } };

  /* ---------- ส่ง ---------- */
  $('bUpload').onclick = function () {
    var title = cleanTitle($('uTitle').value);
    if (!title) { toast('ใส่ Title ก่อน upload'); $('uTitle').focus(); return; }
    if (!PHOTOS.length) return;
    var id = 'up' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    var b = { id: id, title: title, date: ($('uDate').value || today()).replace(/-/g, ''), folder: folderName(), at: today() + ' ' + new Date().toTimeString().slice(0, 5),
              by: Session.user(), folderId: '', url: '', err: '', note: $('uNote').value.trim(), noteDone: false,
              photos: PHOTOS.map(function (p, i) { return { key: id + '-' + (i + 1), name: p.name.trim() || defName(i), data: p.data, done: false }; }) };
    OUTBOX.push(b);
    Store.set('upload.outbox', OUTBOX).then(function () {
      PHOTOS = []; renderGrid(); $('uTitle').value = ''; $('uNote').value = ''; paintFolder(); $('uInfo').textContent = '';
      renderHist(); paint();
      toast(navigator.onLine ? 'กำลัง upload…' : 'เก็บไว้ในเครื่อง จะ upload เมื่อมีเน็ต');
      sync(true);
    }, function () { OUTBOX.pop(); toast('เก็บรูปในเครื่องไม่ได้ (พื้นที่เต็ม?)'); });
  };

  function save() { return Store.set('upload.outbox', OUTBOX).catch(function () {}); }
  function sync(manual) {
    if (syncing || !OUTBOX.length || !navigator.onLine || !Api.ready()) return;
    var go = function () {
      syncing = true; paint();
      var b = OUTBOX[0];
      var step = b.folderId ? Promise.resolve() : call('upl.start', { date: b.date, title: b.title, by: b.by }, 60000).then(function (r) { b.folderId = r.folderId; b.url = r.url; b.folder = r.folderName; return save(); });
      step.then(function next() {
        var p = b.photos.filter(function (x) { return !x.done; })[0];
        if (!p) return null;
        return call('upl.photo', { folderId: b.folderId, name: p.name, data: p.data, key: p.key, by: b.by }, 90000).then(function (r) {
          p.done = true; p.saved = r.name; delete p.data; b.err = '';
          return save().then(function () { renderHist(); paint(); return next(); });
        });
      }).then(function () {
        if (!b.note || b.noteDone) return null;
        return call('upl.note', { folderId: b.folderId, note: b.note, key: b.id, by: b.by, at: b.at, n: b.photos.length }, 60000)
          .then(function () { b.noteDone = true; return save(); });
      }).then(function () {
        OUTBOX.shift();
        HIST.unshift({ id: b.id, note: b.note || '', title: b.title, folder: b.folder, url: b.url, at: b.at, by: b.by, n: b.photos.length, names: b.photos.map(function (x) { return x.saved || x.name; }) });
        HIST = HIST.slice(0, 30);
        return Promise.all([save(), Store.set('upload.hist', HIST)]).then(function () {
          syncing = false; renderHist(); paint(); toast('Upload ' + b.folder + ' ครบ ' + b.photos.length + ' รูป');
          if (OUTBOX.length) sync();
        });
      }, function (er) {
        syncing = false; b.err = er.message; save(); renderHist(); paint();
        if (manual || er.code !== 'OFFLINE') toast('ยังส่งไม่ได้: ' + er.message);
      });
    };
    if (!Api.pin()) askPin().then(go); else go();
  }

  function renderHist() {
    var rows = OUTBOX.map(function (b) {
      var d = b.photos.filter(function (p) { return p.done; }).length;
      return '<div class="ubatch ' + (b.err ? 'err' : 'wait') + '"><div class="hd"><b>' + esc(b.folder) + '</b><span class="mu">' + esc(b.at) + '</span></div>' +
        '<div class="mu">ส่งแล้ว ' + d + '/' + b.photos.length + ' รูป' + (b.err ? ' · ' + esc(b.err) : navigator.onLine ? '' : ' · รอเน็ต') + '</div>' +
        '<div class="bar"><i style="width:' + Math.round(d / b.photos.length * 100) + '%"></i></div></div>';
    }).concat(HIST.map(function (h) {
      return '<div class="ubatch"><div class="hd"><b>' + esc(h.folder) + '</b><span class="mu">' + esc(h.at) + '</span></div>' +
        '<div class="mu">' + h.n + ' รูป · ' + esc(h.names.slice(0, 4).join(', ')) + (h.names.length > 4 ? ' …' : '') + '</div>' +
        (h.note ? '<div class="mu">Note: ' + esc(h.note.length > 120 ? h.note.slice(0, 118) + '…' : h.note) + '</div>' : '') +
        (h.url ? '<a href="' + esc(h.url) + '" target="_blank" rel="noopener">เปิดโฟลเดอร์ใน Drive ↗</a>' : '') + '</div>';
    }));
    $('hist').innerHTML = rows.length ? rows.join('') : '<div class="empty">ยังไม่เคย upload จากเครื่องนี้</div>';
  }

  $('uDate').value = today(); paintFolder(); renderGrid();
  Promise.all([Store.get('upload.outbox'), Store.get('upload.hist')]).then(function (r) {
    OUTBOX = r[0] || []; HIST = r[1] || []; renderHist(); paint(); sync();
  }, function () { paint(); });
})();
