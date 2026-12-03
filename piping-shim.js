/* Piping Diagram Builder ในแอป MM
 * หน้า piping.html มาจาก artifact เดิม ซึ่งใช้ window.claude.use('db' | 'downloads') ตอนอยู่บน claude.ai
 * ไฟล์นี้ทำ API ชุดเดียวกันให้ทำงานกับ Apps Script ของแอป (pid.list / pid.get / pid.save / pid.del)
 *   แบบเก็บเป็นไฟล์ .json ในโฟลเดอร์ Drive "Piping_Diagrams" — ทุกคนเปิด/บันทึกได้, ลบได้เฉพาะ admin
 *   ไม่มีเน็ต = บันทึกในเครื่อง (localStorage ของหน้าเดิม) แล้วค่อยกดบันทึกอีกครั้งตอนมีเน็ต
 */
(function () {
  'use strict';
  function err(e) {
    var o = new Error(e && e.message || String(e));
    o.code = e && e.code === 'OFFLINE' ? 'offline' : e && e.code === 'PIN' ? 'pin' : e && e.code === 'ADMIN' ? 'admin' : 'error';
    if (o.code === 'offline') o.message = 'ไม่มีเน็ต — บันทึกในเครื่องไว้ก่อน';
    if (o.code === 'pin') o.message = 'เครื่องนี้ยังไม่ได้ใส่ PIN — เปิดหน้าเมนูอื่นแล้วใส่ PIN ก่อน';
    if (o.code === 'admin') o.message = 'ลบแบบได้เฉพาะ admin';
    return o;
  }
  function call(a, p, t) {
    if (!navigator.onLine) return Promise.reject(err({ code: 'OFFLINE' }));
    return Api.call(a, p || {}, t || 60000).catch(function (e) { throw err(e); });
  }
  var coll = {
    doc: function (id) {
      return {
        set: function (o) { return call('pid.save', Object.assign({}, o, { id: id, by: Session.user() }), 120000); },
        delete: function () { return call('pid.del', { id: id, adminPw: Session.adminPw() }); }
      };
    },
    orderBy: function () { return coll; },
    limit: function () { return coll; },
    get: function () {
      return call('pid.list', { limit: 200 }).then(function (rows) {
        rows = rows || [];
        return { empty: !rows.length, docs: rows.map(function (r) { return { id: r.id, data: function () { return r; } }; }) };
      });
    }
  };
  var DB = {
    collection: function () { return coll; },
    getDoc: function (id) { return call('pid.get', { id: id }, 60000).then(function (r) { return r.doc; }); }
  };
  var DL = {
    save: function (o) {
      var blob = o.data instanceof Blob ? o.data : new Blob([o.data], { type: /\.svg$/i.test(o.filename) ? 'image/svg+xml' : /\.csv$/i.test(o.filename) ? 'text/csv' : 'application/json' });
      var file = null; try { file = new File([blob], o.filename, { type: blob.type }); } catch (_) {}
      if (file && navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
        return navigator.share({ files: [file], title: o.filename }).catch(function () {});
      }
      var a = document.createElement('a'), u = URL.createObjectURL(blob);
      a.href = u; a.download = o.filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 10000);
      return Promise.resolve();
    }
  };
  window.claude = {
    use: function (name) {
      if (name === 'db') return Api.ready() ? Promise.resolve(DB) : Promise.reject(err({ code: 'error', message: 'ยังไม่ได้ตั้งค่า API' }));
      if (name === 'downloads') return Promise.resolve(DL);
      return Promise.reject(err({ code: 'error', message: 'unknown capability ' + name }));
    }
  };
})();
