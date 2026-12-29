/* แถบ path หัวแอป: เมนูหลัก / 2. แจ้งซ่อม (BMM) / 2.3 ใบแจ้งซ่อมที่ส่งแล้ว / RR-261214-102324
 * แตะแต่ละท่อนเพื่อกลับไปจุดนั้น · ท่อนสุดท้าย = หน้าที่อยู่ (กดไม่ได้)
 * Crumb.set(['home', 'bmm', { t: '2.3 ใบแจ้งซ่อมที่ส่งแล้ว', on: fn }, { t: 'RR-…' }])
 *   'home' 'pm' 'bmm' 'stock' 'man' 'other' = เมนูหลักแต่ละข้อ (ลิงก์ไปหน้านั้น)
 *   { t, href } = ลิงก์ไปหน้าอื่น · { t, on } = กดแล้วเรียกฟังก์ชันในหน้าเดิม
 * วางไว้ที่ <nav id="crumb"> ถ้ามี ไม่มีจะแทนลิงก์ ← กลับ (a.back) ในหัวหน้า
 */
(function () {
  var M = {
    home:  { t: 'เมนูหลัก', href: './' },
    pm:    { t: '1. Preventive Maintenance (PM)', href: 'pmhub.html' },
    bmm:   { t: '2. แจ้งซ่อม (BMM)', href: 'repair.html' },
    stock: { t: '3. Stock Part system', href: 'parts.html' },
    man:   { t: '4. Machine manual', href: 'manual.html' },
    task:  { t: '5. งานที่ได้รับมอบหมาย', href: 'tasks.html' },
    other: { t: '99. Other', href: 'other.html' }
  };
  var css = document.createElement('style');
  css.textContent = '.crumb{display:flex;flex-wrap:wrap;align-items:center;gap:2px 6px;font-size:13px;line-height:1.45;margin:0 0 6px;min-width:0}' +
    '.crumb a,.crumb button{color:inherit;opacity:.85;text-decoration:underline;text-underline-offset:3px;background:none;border:0;padding:3px 0;margin:0;font:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}' +
    '.crumb a:hover,.crumb button:hover{opacity:1}.crumb .sep{opacity:.55}.crumb b{font-weight:700;overflow-wrap:anywhere}';
  document.head.appendChild(css);

  function host() {
    var el = document.getElementById('crumb');
    if (el) { el.classList.add('crumb'); return el; }
    var a = document.querySelector('header a.back');
    if (!a) return null;
    el = document.createElement('nav'); el.id = 'crumb'; el.className = 'crumb'; el.setAttribute('aria-label', 'ตำแหน่งในแอป');
    a.parentNode.replaceChild(el, a);
    return el;
  }
  function set(items) {
    var el = host(); if (!el) return;
    el.innerHTML = '';
    var list = (items || []).map(function (x) { return typeof x === 'string' ? M[x] : x; }).filter(Boolean);
    list.forEach(function (x, i) {
      if (i) { var s = document.createElement('span'); s.className = 'sep'; s.textContent = '/'; s.setAttribute('aria-hidden', 'true'); el.appendChild(s); }
      var last = i === list.length - 1, n;
      if (last) { n = document.createElement('b'); n.setAttribute('aria-current', 'page'); }
      else if (x.on) { n = document.createElement('button'); n.type = 'button'; n.onclick = x.on; }
      else { n = document.createElement('a'); n.href = x.href || './'; }
      n.textContent = x.t;
      el.appendChild(n);
    });
  }
  window.Crumb = { M: M, set: set };
})();
