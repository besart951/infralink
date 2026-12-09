/* @ds-bundle: {"format":4,"namespace":"InfraLink","components":[{"name":"Icon"},{"name":"Button"},{"name":"IconButton"},{"name":"SearchInput"},{"name":"Field"},{"name":"InlineInput"},{"name":"Toggle"},{"name":"Chip"},{"name":"TypeBadge"},{"name":"Flag"},{"name":"Tag"},{"name":"TypeRail"},{"name":"MetaBar"},{"name":"Tree"},{"name":"TreeNode"},{"name":"Breadcrumb"},{"name":"PanelHeader"},{"name":"FieldDeviceRow"},{"name":"ObjectTable"},{"name":"TemplateCard"},{"name":"Dialog"},{"name":"Toast"},{"name":"EmptyState"}]} */
(function () {
  var React = window.React;
  var h = React.createElement;
  function cx() { return Array.prototype.filter.call(arguments, Boolean).join(' '); }
  function omit(o, keys) { var r = {}; for (var k in o) { if (keys.indexOf(k) < 0) r[k] = o[k]; } return r; }

  var PATHS = {
    menu: 'M4 6h16M4 12h16M4 18h16',
    plus: 'M12 4v16m8-8H4',
    search: 'M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z',
    chevron: 'M9 5l7 7-7 7',
    copy: 'M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z',
    trash: 'M19 7l-.9 12.1A2 2 0 0116.1 21H7.9a2 2 0 01-2-1.9L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16',
    close: 'M6 18L18 6M6 6l12 12',
    spec: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4',
    building: 'M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4',
    cabinet: 'M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2',
    sps: 'M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2z',
    system: 'M4 7v10c0 2 1 3 3 3h10c2 0 3-1 3-3V7c0-2-1-3-3-3H7C5 4 4 5 4 7z',
    catalog: 'M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10'
  };
  function Icon(p) {
    return h('svg', { className: cx('il-icon', p.className), viewBox: '0 0 24 24', 'aria-hidden': p.label ? undefined : true, role: p.label ? 'img' : undefined, 'aria-label': p.label },
      h('path', { d: PATHS[p.name] || PATHS.system }));
  }

  function Button(p) {
    var variant = p.variant || 'secondary';
    var rest = omit(p, ['variant', 'size', 'icon', 'className', 'children']);
    return h('button', Object.assign({ type: 'button' }, rest, { className: cx('il-btn', variant !== 'secondary' && 'il-btn-' + variant, p.size === 'sm' && 'il-btn-sm', p.className) }),
      p.icon ? h(Icon, { name: p.icon }) : null, p.children);
  }
  function IconButton(p) {
    var rest = omit(p, ['icon', 'label', 'size', 'danger', 'className']);
    return h('button', Object.assign({ type: 'button', 'aria-label': p.label, title: p.label }, rest, { className: cx('il-iconbtn', p.size === 'sm' && 'il-iconbtn-sm', p.danger && 'il-iconbtn-danger', p.className) }),
      h(Icon, { name: p.icon }));
  }

  function SearchInput(p) {
    var rest = omit(p, ['className', 'label']);
    return h('label', { className: cx('il-search', p.className) },
      h(Icon, { name: 'search' }),
      h('input', Object.assign({ type: 'search', className: 'il-input', 'aria-label': p.label || p.placeholder }, rest)));
  }
  function Field(p) {
    var id = p.id || ('il-f-' + String(p.label).replace(/\W+/g, '-').toLowerCase());
    var describedBy = [p.hint ? id + '-hint' : null, p.error ? id + '-error' : null].filter(Boolean).join(' ') || undefined;
    var control = p.options
      ? h('select', { id: id, name: p.name, className: 'il-select', value: p.value, defaultValue: p.defaultValue, onChange: p.onChange, required: p.required, 'aria-invalid': p.error ? 'true' : 'false', 'aria-describedby': describedBy },
          p.options.map(function (o) { return h('option', { key: o.value, value: o.value }, o.label); }))
      : h('input', { id: id, name: p.name, type: p.type || 'text', accept: p.accept, min: p.min, max: p.max, autoComplete: p.autoComplete, className: cx('il-input', p.mono && 'il-mono'), value: p.value, defaultValue: p.defaultValue, onChange: p.onChange, placeholder: p.placeholder, required: p.required, inputMode: p.inputMode, maxLength: p.maxLength, 'aria-invalid': p.error ? 'true' : 'false', 'aria-describedby': describedBy });
    return h('div', { className: 'il-field' },
      h('label', { htmlFor: id }, p.label, p.required ? ' *' : ''),
      control,
      p.hint ? h('span', { id: id + '-hint', className: 'il-field-hint' }, p.hint) : null,
      p.error ? h('span', { id: id + '-error', className: 'il-field-error' }, p.error) : null);
  }
  function InlineInput(p) {
    var rest = omit(p, ['dirty', 'className']);
    return h('input', Object.assign({}, rest, { className: cx('il-inline-input', p.className), 'data-dirty': p.dirty ? 'true' : undefined }));
  }
  function Toggle(p) {
    var rest = omit(p, ['label', 'className']);
    return h('input', Object.assign({ type: 'checkbox', role: 'switch', 'aria-label': p.label }, rest, { 'switch': '', className: cx('il-toggle', p.className) }));
  }
  function Chip(p) {
    var rest = omit(p, ['active', 'className', 'children']);
    return h('button', Object.assign({ type: 'button', 'aria-pressed': p.active ? 'true' : 'false' }, rest, { className: cx('il-chip', p.className) }), p.children);
  }

  var MAIN_TYPES = ['AI', 'AO', 'AV', 'BI', 'BO', 'BV', 'MI', 'MO', 'MV'];
  function TypeBadge(p) {
    var t = String(p.type).toUpperCase();
    return h('span', { className: cx('il-type', 'il-type-' + (MAIN_TYPES.indexOf(t) >= 0 ? t : 'other')) }, p.count != null ? p.count + '× ' + t : t);
  }
  function Flag(p) {
    return h('span', { className: cx('il-flag', p.kind && 'il-flag-' + p.kind) }, p.children);
  }
  function Tag(p) {
    return h('span', { className: cx('il-tag', p.variant === 'count' && 'il-tag-count', p.className) }, p.children);
  }
  function TypeRail(p) {
    var counts = p.counts || {};
    var order = ['AI', 'AO', 'AV', 'BI', 'BO', 'BV', 'MI', 'MO', 'MV', 'CA', 'EE', 'LP', 'NC', 'SC', 'TL'];
    return h('div', { className: 'il-rail', role: 'group', 'aria-label': 'Objekttypen' },
      order.filter(function (t) { return counts[t]; }).map(function (t) {
        var cls = 'il-type-' + (MAIN_TYPES.indexOf(t) >= 0 ? t : 'other');
        return h('button', { key: t, type: 'button', className: cx('il-rail-seg', cls), style: { flex: counts[t] }, title: t + ': ' + counts[t], 'aria-pressed': p.active === t ? 'true' : 'false', onClick: p.onSelect ? function () { p.onSelect(t); } : undefined },
          h('b', null, counts[t]), t);
      }));
  }
  function MetaBar(p) {
    return h('div', { className: 'il-meta' }, (p.items || []).map(function (it, i) {
      return h('span', { key: i },
        h('span', { className: 'il-meta-label' }, it.label + ':'),
        it.editable ? h(InlineInput, { defaultValue: it.value, 'aria-label': it.label, dirty: it.dirty, size: Math.max(String(it.value).length, 6) })
          : h('span', { className: cx('il-meta-value', it.tone && 'il-meta-' + it.tone) }, it.value));
    }));
  }

  var LEVEL_ICON = { building: 'building', cabinet: 'cabinet', sps: 'sps', system: 'system' };
  function TreeNode(p) {
    var level = { building: 0, cabinet: 1, sps: 2, system: 3 }[p.kind] || 0;
    var leaf = p.kind === 'system';
    return h('div', { role: 'treeitem', tabIndex: -1, 'aria-level': level + 1, className: cx('il-tree-node', 'il-tree-l' + level), 'aria-selected': p.selected ? 'true' : 'false', 'aria-expanded': leaf ? undefined : !!p.open, onClick: p.onClick },
      leaf ? null : p.onToggle
        ? h('span', { className: 'il-tree-chev', 'data-tree-toggle': '', onClick: function (e) { e.stopPropagation(); p.onToggle(); } }, h(Icon, { name: 'chevron' }))
        : h(Icon, { name: 'chevron', className: 'il-tree-chev' }),
      h(Icon, { name: LEVEL_ICON[p.kind], className: 'il-icon-' + p.kind }),
      p.code ? h('span', { className: 'il-tree-code' }, p.code) : null,
      h('span', { className: 'il-tree-name' }, p.name),
      p.count ? h('span', { className: 'il-tree-count' }, p.count) : null);
  }
  function Tree(p) {
    var ref = React.useRef(null);
    function items() { return Array.prototype.slice.call(ref.current.querySelectorAll('[role="treeitem"]')); }
    function toggle(item) { (item.querySelector('[data-tree-toggle]') || item).click(); }
    function focus(target) { if (!target) return; items().forEach(function (i) { i.tabIndex = i === target ? 0 : -1; }); target.focus(); }
    React.useEffect(function () {
      var all = items(); if (all.some(function (i) { return i.tabIndex === 0; })) return;
      var start = all.filter(function (i) { return i.getAttribute('aria-selected') === 'true'; })[0] || all[0]; if (start) start.tabIndex = 0;
    }, [p.children]);
    function onKeyDown(e) {
      var all = items(), index = all.indexOf(e.target), cur = all[index]; if (!cur) return;
      var level = Number(cur.getAttribute('aria-level')), expanded = cur.getAttribute('aria-expanded');
      switch (e.key) {
        case 'ArrowDown': focus(all[index + 1]); break;
        case 'ArrowUp': focus(all[index - 1]); break;
        case 'Home': focus(all[0]); break;
        case 'End': focus(all[all.length - 1]); break;
        case 'ArrowRight': if (expanded === 'false') toggle(cur); else if (expanded === 'true') focus(all[index + 1]); break;
        case 'ArrowLeft': if (expanded === 'true') toggle(cur); else focus(all.slice(0, index).filter(function (i) { return Number(i.getAttribute('aria-level')) < level; }).pop()); break;
        case 'Enter': cur.click(); break;
        case ' ': break;
        default: return;
      }
      e.preventDefault();
    }
    // Leertaste löst wie bei <button> beim Loslassen aus (Modern Web Guidance).
    function onKeyUp(e) { if (e.key === ' ' && items().indexOf(e.target) >= 0) e.target.click(); }
    return h('div', { ref: ref, role: 'tree', 'aria-label': p.label, className: 'il-tree', onKeyDown: onKeyDown, onKeyUp: onKeyUp }, p.children);
  }
  function Breadcrumb(p) {
    return h('nav', { 'aria-label': 'Pfad' }, h('ol', { className: 'il-crumbs' }, (p.items || []).map(function (it, i) {
      return h('li', { key: i, className: it.kind ? 'il-crumb-' + it.kind : undefined, 'aria-current': it.kind === 'current' ? 'location' : undefined }, it.label);
    })));
  }
  function PanelHeader(p) {
    return h('div', { className: 'il-panel-header' },
      p.title ? h('div', null, h('h2', { className: 'il-panel-title' }, p.title), p.subtitle ? h('p', { className: 'il-panel-sub' }, p.subtitle) : null)
        : h('span', { className: 'il-panel-label' }, p.label),
      p.actions || null);
  }

  function FieldDeviceRow(p) {
    var s = React.useState(!!p.defaultOpen), open = p.open != null ? p.open : s[0];
    function toggle() { if (p.onToggle) p.onToggle(!open); else s[1](!open); }
    return h('div', { className: 'il-fd' },
      h('div', { className: 'il-fd-head', onClick: toggle },
        h('div', { className: 'il-fd-left' },
          h('span', { 'aria-hidden': true, className: 'il-fd-chev' }, h(Icon, { name: 'chevron', className: 'il-tree-chev' })),
          h('button', { type: 'button', className: 'il-fd-toggle', 'aria-expanded': open, onClick: function (e) { e.stopPropagation(); toggle(); } }, h(Tag, null, p.code), h('span', { className: 'il-fd-name' }, p.name)),
          p.subtitle ? h('span', { className: 'il-fd-sub' }, '· ' + p.subtitle) : null),
        h('div', { className: 'il-fd-right', onClick: function (e) { e.stopPropagation(); } },
          h('div', { className: 'il-fd-actions' },
            h(IconButton, { icon: 'spec', label: 'Spezifikation ' + p.code, size: 'sm', onClick: p.onSpec }),
            h(IconButton, { icon: 'copy', label: p.code + ' duplizieren (nächste Position)', size: 'sm', onClick: p.onDuplicate }),
            h(IconButton, { icon: 'trash', label: p.code + ' löschen', size: 'sm', danger: true, onClick: p.onDelete })),
          h(Tag, { variant: 'count' }, (p.objectCount != null ? p.objectCount : 0) + ' Obj.'))),
      open ? h('div', { className: 'il-fd-body' }, p.children) : null);
  }

  function ObjectTable(p) {
    // renderEdit(row, 'description' | 'stateText' | 'nc') liefert eine bearbeitbare Zelle (FA-554); null = lesend.
    var cell = function (r, column, fallback) { var edit = p.renderEdit ? p.renderEdit(r, column) : null; return edit != null ? edit : fallback; };
    return h('table', { className: 'il-table' },
      h('thead', null, h('tr', null, ['Typ', 'Adr.', 'BACnet Object Name', 'Description', 'Zustandstext', 'NC', 'Flags', 'Aktiv'].map(function (c) { return h('th', { key: c, scope: 'col' }, c); }))),
      h('tbody', null, (p.rows || []).map(function (r) {
        var on = !r.optional || r.active;
        return h('tr', { key: r.id || r.name, 'data-off': on ? undefined : 'true' },
          h('td', null, h(TypeBadge, { type: r.type })),
          h('td', { className: 'il-td-addr' }, r.address),
          h('td', { className: 'il-td-name' }, r.name),
          h('td', null, cell(r, 'description', r.description)),
          h('td', { className: 'il-td-meta' }, cell(r, 'stateText', r.stateText || '–')),
          h('td', { className: 'il-td-addr' }, cell(r, 'nc', r.nc != null ? r.nc : '–')),
          h('td', null, h('span', { className: 'il-td-flags' },
            ['DO', 'AO', 'DI', 'AI'].filter(function (t) { return r.hw && r.hw[t] > 0; }).map(function (t) { return h(Flag, { key: t, kind: 'hw' }, t + ' ' + r.hw[t]); }),
            r.alarm ? h(Flag, { kind: 'alarm' }, 'ALM') : null,
            r.role === 'U' ? h(Flag, { kind: 'u' }, 'U') : null,
            r.deviation ? h(Flag, { kind: 'deviation' }, 'Abw.') : null)),
          h('td', null, r.optional ? h(Toggle, p.onToggle ? { label: 'Optionales Objekt ' + r.address, checked: !!r.active, onChange: function (e) { p.onToggle(r, e.target.checked); } } : { label: 'Optionales Objekt ' + r.address, defaultChecked: !!r.active }) : h('span', { className: 'il-td-base' }, 'Basis')));
      })));
  }

  function TemplateCard(p) {
    var s = React.useState(!!p.defaultOpen), open = s[0];
    var base = (p.objects || []).filter(function (o) { return !o.optional; });
    var counts = {}; base.forEach(function (o) { counts[o.type] = (counts[o.type] || 0) + 1; });
    return h('div', { className: 'il-tpl' },
      h('button', { type: 'button', className: 'il-tpl-head', 'aria-expanded': open, onClick: function () { s[1](!open); } },
        h('div', null, h('div', { className: 'il-tpl-cat' }, p.category, ' \u00b7 ', h('span', { className: 'il-tpl-pattern' }, p.pattern)), h('div', { className: 'il-tpl-name' }, p.title)),
        h(Icon, { name: 'chevron', className: 'il-tree-chev' })),
      h('div', { className: 'il-tpl-pills' }, Object.keys(counts).map(function (t) { return h(TypeBadge, { key: t, type: t, count: counts[t] }); })),
      open ? h('div', { className: 'il-tpl-objs' }, (p.objects || []).map(function (o) {
        return h('div', { key: o.address, className: 'il-tpl-obj', 'data-optional': o.optional ? 'true' : undefined },
          h(TypeBadge, { type: o.type }), h('span', { className: 'il-tpl-addr' }, '_' + o.address), h('span', { className: 'il-tpl-text' }, o.text + (o.optional ? ' (optional)' : '')));
      })) : null,
      h('div', { className: 'il-tpl-foot' },
        h('span', null, base.length + ' Basis · ' + ((p.objects || []).length - base.length) + ' optional'),
        p.onCreate ? h(Button, { variant: 'accent', size: 'sm', icon: 'copy', onClick: p.onCreate }, 'Kopieren & Erstellen') : null));
  }

  var dialogIds = 0;
  function Dialog(p) {
    var ref = React.useRef(null);
    var titleId = React.useState(function () { dialogIds += 1; return 'il-dlg-title-' + dialogIds; })[0];
    React.useEffect(function () {
      var d = ref.current; if (!d) return;
      if (p.open && !d.open) { if (p.inline) d.show(); else d.showModal(); }
      if (!p.open && d.open) d.close();
    }, [p.open, p.inline]);
    return h('dialog', { ref: ref, className: cx('il-dialog', p.wide && 'il-dialog-wide', p.inline && 'il-dialog-inline'), onClose: p.onClose, 'aria-labelledby': titleId },
      h('div', { className: 'il-dialog-head' }, h('h1', { id: titleId, className: 'il-dialog-title' }, p.title), h(IconButton, { icon: 'close', label: 'Schliessen', onClick: function () { if (ref.current) ref.current.close(); } })),
      h('div', { className: 'il-dialog-body' }, p.children),
      p.footer ? h('div', { className: 'il-dialog-foot' }, p.footer) : null);
  }
  function Toast(p) {
    return h('div', { className: cx('il-toast', p.tone && p.tone !== 'info' && 'il-toast-' + p.tone) },
      h('span', { className: 'il-toast-dot', 'aria-hidden': true }), h('span', { className: 'il-toast-text' }, p.children),
      p.onClose ? h(IconButton, { icon: 'close', label: 'Meldung schliessen', size: 'sm', onClick: p.onClose }) : null);
  }
  function EmptyState(p) {
    return h('div', { className: 'il-empty' }, h('p', { className: 'il-empty-title' }, p.title), p.text ? h('p', { className: 'il-empty-text' }, p.text) : null, p.action || null);
  }

  var api = { Icon: Icon, Button: Button, IconButton: IconButton, SearchInput: SearchInput, Field: Field, InlineInput: InlineInput, Toggle: Toggle, Chip: Chip, TypeBadge: TypeBadge, Flag: Flag, Tag: Tag, TypeRail: TypeRail, MetaBar: MetaBar, Tree: Tree, TreeNode: TreeNode, Breadcrumb: Breadcrumb, PanelHeader: PanelHeader, FieldDeviceRow: FieldDeviceRow, ObjectTable: ObjectTable, TemplateCard: TemplateCard, Dialog: Dialog, Toast: Toast, EmptyState: EmptyState };
  window.InfraLink = Object.assign(window.InfraLink || {}, api);
})();
