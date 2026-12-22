'use strict';

const catalog = window.PAD_CATALOG;
const $ = id => document.getElementById(id);
const attrs = ['なし', '火', '水', '木', '光', '闇'];
const frameSource = assetPath('assets/attribute-frames.png');
const portraitInset = 0.03;
const portraitRadius = 0.05;
const portraits = ['#e5eee6', '#f1d4c9', '#d1e3ee', '#d7ebd5', '#eee7c9', '#e7ddec'];
const types = ['なし', '神', 'ドラゴン', '悪魔', 'マシン', 'バランス', '攻撃', '体力', '回復', '進化用', '能力覚醒用', '強化合成用', '売却用'];
const forms = { normal: '通常・通常進化など', transform: '変身前・変身途中', transformed: '変身後', equip: 'アシスト装備' };
const rankNameColumns = 6;
const rankNameRows = 2;
const rankNameSegmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja') : null;
const awakeningAssist = 49;
const rankNames = ['S', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'];
const rankColors = ['#fa8179', '#f4af6c', '#edcd74', '#afd189', '#7cc5ad', '#75c0e0', '#98b6f1', '#bc9ce4', '#e19cc3', '#d0b295', '#a4c3bb', '#b2bdc7'];
const key = 'pad-tier-board-v1';
const batchSize = 40;
const fmt = new Intl.NumberFormat('ja-JP');
const collation = new Intl.Collator('ja', { numeric: true });
const attributeFields = ['main-attribute', 'sub-attribute', 'third-attribute'];
const filters = ['type', 'rarity', 'form', 'collab', 'series', 'skill-query'];
const selects = filters.filter(id => id !== 'skill-query');
const element = (tag, className, content) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
};

function normalize(value) {
  return value.normalize('NFKC').toLowerCase()
    .replace(/[ァ-ヶ]/g, kana => String.fromCharCode(kana.charCodeAt(0) - 96))
    .replace(/[・･]/g, '');
}

const attributeSlots = new Map([
  ['主', 0], ['主属性', 0], ['副', 1], ['副属性', 1], ['第3', 2], ['第3属性', 2], ['3属性', 2],
]);
const typeNames = new Map(types.slice(1).map((name, index) => [normalize(name), index + 1]));
const searchForms = new Map([
  ['通常形態', 'normal'], ['変身前', 'before'],
  ['変身途中', 'intermediate'], ['変身後', 'transformed'], ['あしすと', 'equip'], ['あしすと装備', 'equip'],
]);

function matchesForm(card, form) {
  if (form === 'before') return card.form === 'transform';
  if (form === 'intermediate') return card.form === 'transformed' && card.changes;
  return card.form === form || (form === 'transform' && card.form === 'transformed' && card.changes);
}

function attributeTerm(term) {
  const match = /^(?:(主属性|副属性|第3属性|3属性|主|副|第3|属性):?)?(火|水|木|光|闇|なし|無)(?:属性)?$/.exec(term);
  if (!match) return null;
  const [, prefix, name] = match;
  if (name === 'なし' && !prefix) return null;
  const value = name === '無' ? 0 : attrs.indexOf(name);
  const slot = attributeSlots.get(prefix);
  if (slot !== undefined) return card => (card.attributes[slot] ?? 0) === value;
  if (value === 0) return card => (card.attributes[0] ?? 0) === 0;
  return card => card.attributes.includes(value);
}

function catalogTerm(term) {
  const attribute = attributeTerm(term);
  if (attribute) return attribute;
  const rarity = /^(?:[★☆星]|れあ(?:度)?:?)(\d+)$/.exec(term);
  if (rarity) {
    const value = Number(rarity[1]);
    return card => card.rarity === value;
  }
  const typeMatch = /^(?:たいぷ:(.+)|(.+?)たいぷ)$/.exec(term);
  if (typeMatch) {
    const type = typeNames.get(typeMatch[1] ?? typeMatch[2]);
    if (type) return card => card.types.includes(type);
  }
  const form = searchForms.get(term);
  if (form) return card => matchesForm(card, form);
  return null;
}

function rankNameCharacters(value) {
  return rankNameSegmenter
    ? Array.from(rankNameSegmenter.segment(value), part => part.segment)
    : Array.from(value);
}

function formatRankName(value) {
  const lines = value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length <= rankNameRows && lines.every(line => rankNameCharacters(line).length <= rankNameColumns)) {
    return lines.join('\n');
  }
  const chars = rankNameCharacters(lines.join(''));
  return Array.from({ length: rankNameRows }, (_, index) =>
    chars.slice(index * rankNameColumns, (index + 1) * rankNameColumns).join('')
  ).filter(Boolean).join('\n');
}

if (!catalog) {
  $('result-count').textContent = '図鑑データを読み込めませんでした。ファイル一式を展開して開いてください。';
} else {
  initialize();
}

function initialize() {
  const tagNames = { ...catalog.series };
  for (const [id, name] of Object.entries(catalog.collabs)) {
    tagNames[id] = name.endsWith('コラボ') ? name : name + 'コラボ';
  }
  const cards = catalog.cards.map(row => {
    const [id, name, attributes, cardTypes, rarity, form, tags, awakenings, , , active, leader, icon, changes] = row;
    const search = normalize([name, ...tags.map(tag => tagNames[tag]).filter(Boolean)].join(' '));
    const activeIds = Array.isArray(active) ? active : [active];
    return { id, name, attributes, types: cardTypes, rarity, form, tags, assistEquip: awakenings?.includes(awakeningAssist) ?? false, activeIds, leader, icon, changes, search };
  });
  const byId = new Map(cards.map(card => [card.id, card]));
  const allRare = [...new Set(cards.map(card => card.rarity).filter(Number.isInteger))].sort((a, b) => b - a);
  const editor = $('editor');
  const board = $('board');
  const tray = $('tray-items');
  const catalogPanel = document.querySelector('.catalog');
  const resultBox = $('results');
  const resultScroll = $('catalog-scroll');
  const dialog = $('move-dialog');
  let state = readState();
  let results = [];
  let renderedCount = 0;
  let dragId = null;
  let dropIndicator = null;
  let statusTimer;
  let skillsPromise;
  let picking = false;
  const assistToggle = $('exclude-assist');
  let excludeAssist = false;
  const selected = new Set();

  function newRank(index) {
    return { name: rankNames[index], ids: [] };
  }

  function readState() {
    const baseline = { title: '', tray: [], ranks: Array.from({ length: 5 }, (_, index) => newRank(index)) };
    try {
      const data = JSON.parse(localStorage.getItem(key));
      if (!data || !Array.isArray(data.ranks) || data.ranks.length < 2 || data.ranks.length > rankNames.length) return baseline;
      const seen = new Set();
      const uniqueIds = ids => Array.isArray(ids) ? ids.filter(id => {
        if (!byId.has(id) || seen.has(id)) return false;
        seen.add(id);
        return true;
      }) : [];
      const ranks = data.ranks.map((rank, index) => {
        const clean = newRank(index);
        if (typeof rank?.name === 'string') clean.name = formatRankName(rank.name) || clean.name;
        clean.ids = uniqueIds(rank?.ids);
        return clean;
      });
      return { ranks, tray: uniqueIds(data.tray), title: typeof data.title === 'string' ? data.title.slice(0, 70) : '' };
    } catch {
      return baseline;
    }
  }

  function notify(message) {
    const notice = $('notice');
    clearTimeout(statusTimer);
    notice.textContent = message;
    notice.hidden = false;
    statusTimer = setTimeout(() => { notice.hidden = true; }, 3600);
  }

  function save() {
    try {
      localStorage.setItem(key, JSON.stringify(state));
      return true;
    } catch {
      notify('このブラウザでは配置を保存できません。');
      return false;
    }
  }

  function option(value, label) {
    const node = element('option', '', label);
    node.value = value;
    return node;
  }

  function fill(id, list, allLabel = 'すべて') {
    $(id).replaceChildren(...(allLabel ? [option('', allLabel)] : []), ...list.map(([value, label]) => option(value, label)));
  }

  function sortedEntries(dictionary) {
    return Object.entries(dictionary).sort((a, b) => collation.compare(a[1], b[1]));
  }

  fill('rank-count', rankNames.slice(1).map((_, index) => [index + 2, index + 2]), null);
  for (const id of attributeFields) fill(id, attrs.map((label, index) => [index, label]), '指定なし');
  fill('type', types.slice(1).map((label, index) => [index + 1, label]));
  fill('rarity', allRare.map(rarity => [rarity, '★' + rarity]));
  fill('form', Object.entries(forms));
  const availableTags = new Set(cards.flatMap(card => card.tags));
  fill('collab', sortedEntries(catalog.collabs).filter(([id]) => availableTags.has(Number(id))));
  fill('series', sortedEntries(catalog.series).filter(([id]) => availableTags.has(Number(id))));
  $('total-count').textContent = fmt.format(cards.length) + '件収録';
  $('title').value = state.title;

  function sourceFor(card) {
    const file = card.icon === 2 ? 'm' + card.id : Math.ceil(card.id / 100);
    return assetPath('assets/icons/' + file + '.webp');
  }

  function positionFor(card) {
    const slice = (card.id - 1) % 100;
    return [slice % 10, Math.floor(slice / 10)];
  }

  function attributeFrames(card) {
    return card.attributes.flatMap((attr, slot) => {
      if (slot === 0) return [[attr >= 1 && attr <= 5 ? attr : 0, 0]];
      return attr >= 1 && attr <= 5 ? [[attr, slot]] : [];
    });
  }

  function portraitFor(card) {
    const portrait = element('span', 'portrait');
    portrait.setAttribute('aria-hidden', 'true');
    const art = element('span', 'portrait-art');
    art.style.setProperty('--portrait-bg', portraits[card.attributes[0]] ?? portraits[0]);
    art.style.setProperty('--portrait-inset', `${portraitInset * 100}%`);
    art.style.setProperty('--portrait-radius', `${portraitRadius * 100}%`);
    if (card.icon) {
      art.style.backgroundImage = `url("${sourceFor(card)}")`;
      if (card.icon === 2) {
        art.classList.add('individual');
      } else {
        const [x, y] = positionFor(card);
        art.style.backgroundPosition = `${x * 100 / 9}% ${y * 100 / 9}%`;
      }
    } else {
      art.textContent = 'No.' + card.id;
    }
    portrait.append(art);
    for (const [column, row] of attributeFrames(card)) {
      const frame = element('span', 'attribute-frame');
      frame.style.backgroundImage = `url("${frameSource}")`;
      frame.style.backgroundPosition = `${column * 20}% ${row * 50}%`;
      portrait.append(frame);
    }
    return portrait;
  }

  function cardButton(card, placed = false) {
    const button = element('button', placed ? 'card in-board' : 'card');
    button.type = 'button';
    const selecting = picking && !placed;
    button.draggable = !selecting;
    button.dataset.monster = String(card.id);
    button.title = `No.${card.id} ${card.name}`;
    button.setAttribute('aria-label', button.title + (selecting ? '' : placed ? 'の配置を変更' : 'の配置先を選ぶ'));
    if (selecting) button.setAttribute('aria-pressed', String(selected.has(card.id)));
    button.append(portraitFor(card));
    if (!placed) button.append(element('span', 'num', 'No.' + card.id), element('span', 'name', card.name));
    button.addEventListener('click', () => {
      if (!selecting) {
        openMoveDialog(card);
        return;
      }
      if (selected.has(card.id)) selected.delete(card.id);
      else selected.add(card.id);
      button.setAttribute('aria-pressed', String(selected.has(card.id)));
      renderSelection();
    });
    button.addEventListener('dragstart', event => {
      dragId = card.id;
      event.dataTransfer.setData('text/plain', String(card.id));
      event.dataTransfer.effectAllowed = 'move';
    });
    button.addEventListener('dragend', endDrag);
    return button;
  }

  function renderBoard() {
    const trayCards = document.createDocumentFragment();
    for (const id of state.tray) trayCards.append(cardButton(byId.get(id), true));
    tray.replaceChildren(trayCards);
    $('tray-count').textContent = fmt.format(state.tray.length) + '体';
    const fragment = document.createDocumentFragment();
    $('rank-count').value = state.ranks.length;
    state.ranks.forEach((rank, index) => {
      const row = element('div', 'rank');
      row.dataset.dropZone = index;
      const label = element('div', 'rank-label');
      label.style.setProperty('--rank-color', rankColors[index]);
      const name = element('textarea');
      name.value = rank.name;
      name.spellcheck = false;
      name.title = '全角6文字×2行まで';
      name.setAttribute('aria-label', (index + 1) + '段目のランク名');
      function sizeName() {
        name.rows = formatRankName(name.value).includes('\n') || name.value.includes('\n') ? 2 : 1;
        name.toggleAttribute('data-short', rankNameCharacters(name.value).length <= 2);
      }
      sizeName();
      name.addEventListener('input', () => {
        rank.name = formatRankName(name.value) || rankNames[index];
        sizeName();
        save();
      });
      name.addEventListener('blur', () => {
        name.value = rank.name;
        sizeName();
      });
      label.append(name);
      const contents = element('div', 'drop-items rank-items');
      contents.append(...rank.ids.map(id => cardButton(byId.get(id), true)));
      row.append(label, contents);
      fragment.append(row);
    });
    board.replaceChildren(fragment);
    board.dataset.empty = String(state.ranks.every(rank => !rank.ids.length));
    const count = state.ranks.reduce((sum, rank) => sum + rank.ids.length, 0);
    $('placed-count').textContent = fmt.format(count) + '体を配置';
    $('clear-board').disabled = count === 0;
    $('export-image').disabled = count === 0;
  }

  function changeRanking() {
    save();
    renderBoard();
    renderCatalog();
  }

  function inWorkspace(id) {
    return state.tray.includes(id) || state.ranks.some(rank => rank.ids.includes(id));
  }

  function relocate(id, destination, target = null, after = false) {
    if (id === target) return;
    for (const ids of [state.tray, ...state.ranks.map(rank => rank.ids)]) {
      const index = ids.indexOf(id);
      if (index >= 0) ids.splice(index, 1);
    }
    selected.delete(id);
    if (destination !== null) {
      const ids = destination === 'tray' ? state.tray : state.ranks[destination].ids;
      const index = ids.indexOf(target);
      if (index < 0) ids.push(id);
      else ids.splice(index + Number(after), 0, id);
    }
    changeRanking();
  }

  function openMoveDialog(card) {
    $('dialog-icon').replaceChildren(portraitFor(card));
    $('dialog-name').textContent = card.name;
    $('dialog-meta').textContent = `No.${card.id} ／ ★${card.rarity} ／ ${attrs[card.attributes[0]] ?? '属性不明'}`;
    dialog.setAttribute('aria-labelledby', 'dialog-name');
    const from = state.ranks.findIndex(rank => rank.ids.includes(card.id));
    const options = state.ranks.map((rank, index) => {
      const button = element('button', '', rank.name);
      button.type = 'button';
      button.style.setProperty('--rank-color', rankColors[index]);
      button.disabled = index === from && rank.ids.at(-1) === card.id;
      button.addEventListener('click', () => {
        dialog.close();
        relocate(card.id, index);
        board.querySelector(`[data-monster="${card.id}"]`)?.focus();
      });
      return button;
    });
    const stage = element('button', 'stage-option', '一時置き場へ');
    stage.type = 'button';
    stage.disabled = state.tray.at(-1) === card.id;
    stage.addEventListener('click', () => {
      dialog.close();
      relocate(card.id, 'tray');
      tray.querySelector(`[data-monster="${card.id}"]`)?.focus();
    });
    options.unshift(stage);
    if (from >= 0 || state.tray.includes(card.id)) {
      const remove = element('button', '', '図鑑に戻す');
      remove.type = 'button';
      remove.addEventListener('click', () => {
        dialog.close();
        relocate(card.id, null);
        (resultBox.querySelector(`[data-monster="${card.id}"]`) ?? $('query')).focus();
      });
      options.push(remove);
    }
    $('move-options').replaceChildren(...options);
    dialog.showModal();
  }

  function endDrag() {
    dragId = null;
    clearDrop();
    catalogPanel.classList.remove('drop-active');
  }

  function clearDrop() {
    if (!dropIndicator) return;
    dropIndicator.contents.classList.remove('drop-active');
    dropIndicator.target?.classList.remove('drop-before', 'drop-after');
    dropIndicator = null;
  }

  function dropPosition(event, row) {
    const target = event.target.closest('.in-board');
    const bounds = target?.getBoundingClientRect();
    return {
      target,
      contents: row.querySelector('.drop-items'),
      after: bounds ? event.clientX >= bounds.left + bounds.width / 2 : false,
    };
  }

  editor.addEventListener('dragover', event => {
    const row = event.target.closest('[data-drop-zone]');
    if (dragId === null || !row) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const next = dropPosition(event, row);
    if (dropIndicator?.contents === next.contents && dropIndicator.target === next.target && dropIndicator.after === next.after) return;
    clearDrop();
    dropIndicator = next;
    next.contents.classList.add('drop-active');
    next.target?.classList.toggle(next.after ? 'drop-after' : 'drop-before', Number(next.target?.dataset.monster) !== dragId);
  });
  editor.addEventListener('dragleave', event => { if (!editor.contains(event.relatedTarget)) clearDrop(); });
  editor.addEventListener('drop', event => {
    const row = event.target.closest('[data-drop-zone]');
    if (dragId === null || !row) return;
    event.preventDefault();
    const { target, after } = dropPosition(event, row);
    const id = dragId;
    endDrag();
    relocate(id, row.dataset.dropZone, target ? Number(target.dataset.monster) : null, after);
  });
  catalogPanel.addEventListener('dragover', event => {
    if (dragId === null || !inWorkspace(dragId)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    catalogPanel.classList.add('drop-active');
  });
  catalogPanel.addEventListener('dragleave', event => {
    if (!catalogPanel.contains(event.relatedTarget)) catalogPanel.classList.remove('drop-active');
  });
  catalogPanel.addEventListener('drop', event => {
    if (dragId === null || !inWorkspace(dragId)) return;
    event.preventDefault();
    const id = dragId;
    endDrag();
    relocate(id, null);
  });

  $('title').addEventListener('input', event => {
    state.title = event.target.value;
    save();
  });
  $('rank-count').addEventListener('change', event => {
    const count = Number(event.target.value);
    if (count > state.ranks.length) {
      while (state.ranks.length < count) state.ranks.push(newRank(state.ranks.length));
    } else {
      const removed = state.ranks.splice(count);
      const moved = removed.reduce((sum, rank) => sum + rank.ids.length, 0);
      if (moved) notify(`${moved}体を図鑑に戻しました。`);
    }
    changeRanking();
  });
  $('clear-board').addEventListener('click', () => {
    if (!confirm('ランクに配置したキャラを図鑑に戻しますか？')) return;
    for (const rank of state.ranks) rank.ids = [];
    changeRanking();
  });

  function loadSkills() {
    if (window.PAD_SKILLS) return Promise.resolve(window.PAD_SKILLS);
    if (!skillsPromise) {
      skillsPromise = loadPadData('assets/skills.js').then(() => {
        if (!window.PAD_SKILLS) throw new Error('Skill data could not be read');
        return window.PAD_SKILLS;
      }).catch(error => {
        skillsPromise = null;
        throw error;
      });
    }
    return skillsPromise;
  }

  function searchTerms(input) {
    return normalize(input).trim().split(/\s+/).filter(Boolean);
  }

  function quickQuery(input) {
    const terms = normalize(input).replace(/(?:^|\s)(?:no\.?|#)\s+(?=\d)/gi, ' #')
      .replace(/\s*:\s*/g, ':').trim().split(/\s+/).filter(Boolean);
    const idPattern = terms.length === 1 ? /^(?:no\.?|#)?(\d+)$/ : /^(?:no\.?|#)(\d+)$/;
    const conditions = [];
    const words = [];
    for (const term of terms) {
      const id = idPattern.exec(term);
      const match = id ? card => card.id === Number(id[1]) : catalogTerm(term);
      if (match) conditions.push(match);
      else words.push(term);
    }
    return { conditions, words };
  }

  function skillIndex(skills) {
    return Object.fromEntries(Object.entries(skills).map(([scope, entries]) => [
      scope,
      Object.fromEntries(Object.entries(entries).map(([id, [name, description]]) => {
        const normalized = id === '1' ? '' : normalize(name);
        return [id, normalized + ' ' + normalize(description)];
      })),
    ]));
  }

  let indexedSkills;
  let searchVersion = 0;

  async function renderCatalog(resetScroll = false) {
    const version = ++searchVersion;
    const skillTerms = searchTerms($('skill-query').value);
    const { conditions, words } = quickQuery($('query').value);
    const allPlaced = new Set(state.ranks.flatMap(rank => rank.ids).concat(state.tray));
    const skillScope = $('skill-scope').value;
    const chosen = Object.fromEntries(selects.map(id => [id, $(id).value]));
    const attributes = attributeFields.flatMap((id, index) => $(id).value === '' ? [] : [[index, Number($(id).value)]]);
    const attributeMode = $('attribute-mode').value;
    const applied = filters.filter(id => $(id).value.trim()).length;
    $('filter-count').hidden = applied === 0;
    $('filter-count').textContent = applied + '件適用中';
    const needsSkills = words.length || skillTerms.length;
    if (needsSkills && !indexedSkills) {
      $('result-count').textContent = 'スキルデータを読み込み中…';
      displayResults([], true);
      try {
        const skills = await loadSkills();
        indexedSkills ??= skillIndex(skills);
      } catch {
        if (version !== searchVersion) return;
        // Names, numbers and tags are still searchable with the catalog alone.
        if (skillTerms.length) {
          $('result-count').textContent = 'スキルデータを読み込めませんでした。';
          return;
        }
      }
    }
    if (version !== searchVersion) return;

    const matchTag = (card, tag) => tag === '' || card.tags.includes(Number(tag));
    const matches = cards.filter(card => {
      if (allPlaced.has(card.id) || (excludeAssist && card.assistEquip) || !conditions.every(matches => matches(card))) return false;
      if (attributes.length) {
        const match = ([index, value]) => (card.attributes[index] ?? 0) === value;
        if (!(attributeMode === 'or' ? attributes.some(match) : attributes.every(match))) return false;
      }
      if (chosen.rarity && Number(chosen.rarity) !== card.rarity) return false;
      if (chosen.type && !card.types.includes(Number(chosen.type))) return false;
      if (chosen.form && !matchesForm(card, chosen.form)) return false;
      if (!matchTag(card, chosen.collab) || !matchTag(card, chosen.series)) return false;

      const active = indexedSkills?.active;
      const matchesActive = word => active && card.activeIds.some(id => active[id]?.includes(word));
      const leader = needsSkills ? indexedSkills?.leader[card.leader] : null;
      if (!words.every(word => card.search.includes(word) || matchesActive(word) ||
          leader?.includes(word) || card.types.includes(typeNames.get(word)))) return false;
      if (!skillTerms.length) return true;
      return skillTerms.every(term => (skillScope !== 'leader' && matchesActive(term)) ||
        (skillScope !== 'active' && leader?.includes(term)));
    });
    const sort = $('sort').value;
    if (sort === 'old') matches.reverse();
    if (sort === 'name') matches.sort((a, b) => collation.compare(a.name, b.name) || b.id - a.id);
    $('result-count').textContent = fmt.format(matches.length) + '件';
    displayResults(matches, resetScroll);
    if (needsSkills && !indexedSkills) $('result-count').textContent += '（スキル名の検索は利用できません）';
  }

  function displayResults(matches, resetScroll) {
    const scrollTop = resetScroll ? 0 : resultScroll.scrollTop;
    const amount = resetScroll ? batchSize : Math.max(batchSize, renderedCount);
    results = matches;
    renderedCount = 0;
    resultBox.replaceChildren();
    if (results.length) appendResults(amount);
    else resultBox.append(element('p', 'empty', '表示できるモンスターがいません。'));
    resultScroll.scrollTop = scrollTop;
    renderSelection();
  }

  function appendResults(amount = batchSize) {
    const batch = results.slice(renderedCount, renderedCount + amount);
    const fragment = document.createDocumentFragment();
    for (const card of batch) fragment.append(cardButton(card));
    resultBox.append(fragment);
    renderedCount += batch.length;
  }

  function visibleCards() {
    const list = resultBox.children;
    const top = resultScroll.scrollTop;
    const bottom = top + resultScroll.clientHeight;
    let start = 0;
    let end = renderedCount;
    while (start < end) {
      const middle = Math.floor((start + end) / 2);
      const card = list[middle];
      if (card.offsetTop + card.offsetHeight <= top) start = middle + 1;
      else end = middle;
    }
    const visible = [];
    for (let index = start; index < renderedCount && list[index].offsetTop < bottom; index++) visible.push(list[index]);
    return visible;
  }

  function renderSelection() {
    $('pick-mode').setAttribute('aria-pressed', String(picking));
    $('pick-mode').textContent = picking ? '選択を終了' : 'まとめて選択';
    $('selection-actions').hidden = !picking;
    if (!picking) return;
    $('select-visible').disabled = !visibleCards().some(card => !selected.has(Number(card.dataset.monster)));
    $('stage-selection').disabled = selected.size === 0;
    $('stage-selection').textContent = fmt.format(selected.size) + '体を置く';
  }

  resultScroll.addEventListener('scroll', () => {
    if (renderedCount < results.length &&
        resultScroll.scrollHeight - resultScroll.scrollTop - resultScroll.clientHeight < resultScroll.clientHeight / 2) appendResults();
    if (picking) renderSelection();
  }, { passive: true });
  window.addEventListener('resize', () => { if (picking) renderSelection(); });

  $('pick-mode').addEventListener('click', () => {
    picking = !picking;
    if (!picking) selected.clear();
    renderCatalog();
  });
  $('select-visible').addEventListener('click', () => {
    for (const card of visibleCards()) {
      selected.add(Number(card.dataset.monster));
      card.setAttribute('aria-pressed', 'true');
    }
    renderSelection();
    $('stage-selection').focus();
  });
  $('stage-selection').addEventListener('click', () => {
    if (!selected.size) return;
    for (const id of selected) state.tray.push(id);
    const count = selected.size;
    selected.clear();
    picking = false;
    changeRanking();
    $('pick-mode').focus();
    notify(`${fmt.format(count)}体を一時置き場に追加しました。`);
  });

  function searchAgain() {
    renderCatalog(true);
  }

  for (const id of ['query', 'skill-query']) $(id).addEventListener('input', searchAgain);
  for (const id of [...attributeFields, ...selects, 'attribute-mode', 'sort', 'skill-scope']) $(id).addEventListener('change', searchAgain);
  function setAssistExclusion(value) {
    excludeAssist = value;
    assistToggle?.setAttribute('aria-pressed', String(value));
    if (value) {
      for (const id of selected) {
        if (byId.get(id).assistEquip) selected.delete(id);
      }
    }
  }

  assistToggle?.addEventListener('click', () => {
    setAssistExclusion(!excludeAssist);
    searchAgain();
  });
  $('reset-filters').addEventListener('click', () => {
    for (const id of [...attributeFields, ...filters]) $(id).value = '';
    $('attribute-mode').value = 'and';
    $('skill-scope').value = 'active';
    setAssistExclusion(false);
    searchAgain();
  });

  function canvasImage(source) {
    return new Promise(resolve => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = source;
    });
  }

  function textWithin(ctx, value, width) {
    if (ctx.measureText(value).width <= width) return value;
    const letters = Array.from(value);
    while (letters.length && ctx.measureText(letters.join('') + '…').width > width) letters.pop();
    return letters.join('') + '…';
  }

  async function exportBoard() {
    const snapshot = { title: state.title.trim() || 'パズドラ ティア表', ranks: state.ranks.map(rank => ({ name: rank.name, ids: [...rank.ids] })) };
    const button = $('export-image');
    button.disabled = true;
    const sources = [...new Set(snapshot.ranks.flatMap(rank => rank.ids.map(id => byId.get(id)).filter(card => card.icon).map(sourceFor)))];
    try {
      sources.push(frameSource);
      const loaded = new Map(await Promise.all(sources.map(async source => [source, await canvasImage(source)])));
      const frames = loaded.get(frameSource);
      if (!frames) throw new Error('Could not load attribute frames');
      const columns = Math.max(8, Math.ceil(Math.sqrt(snapshot.ranks.reduce((sum, rank) => sum + rank.ids.length, 0))));
      const tile = 100;
      const stride = 112;
      const titleH = 78;
      const rows = snapshot.ranks.map(rank => Math.max(1, Math.ceil(rank.ids.length / columns)));
      const names = snapshot.ranks.map(rank => rank.name.split('\n'));
      const canvas = element('canvas');
      const ctx = canvas.getContext('2d');
      const rankFont = 'bold 34px system-ui, sans-serif';
      ctx.font = rankFont;
      const labelW = Math.max(145, Math.ceil(Math.max(...names.flat().map(line => ctx.measureText(line).width))) + 28);
      canvas.width = labelW + columns * stride + 20;
      canvas.height = titleH + rows.reduce((sum, row) => sum + stride * row + 12, 0);
      ctx.fillStyle = '#1d2026';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#14161a';
      ctx.fillRect(0, 0, canvas.width, titleH);
      ctx.fillStyle = '#f0f1f3';
      ctx.font = 'bold 32px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(textWithin(ctx, snapshot.title, canvas.width - 44), 22, titleH / 2);
      let y = titleH;
      snapshot.ranks.forEach((rank, index) => {
        const height = rows[index] * stride + 12;
        ctx.fillStyle = '#262932';
        ctx.fillRect(0, y, labelW, height);
        ctx.fillStyle = rankColors[index];
        ctx.fillRect(0, y, 5, height);
        ctx.font = rankFont;
        ctx.textAlign = 'center';
        const lines = names[index];
        lines.forEach((line, row) => {
          const offset = (row - (lines.length - 1) / 2) * 40;
          ctx.fillText(line, (labelW + 5) / 2, y + height / 2 + offset);
        });
        rank.ids.forEach((id, pos) => {
          const card = byId.get(id);
          const x = labelW + 16 + pos % columns * stride;
          const top = y + 12 + Math.floor(pos / columns) * stride;
          const image = card.icon && loaded.get(sourceFor(card));
          const inset = portraitInset * tile;
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(x + inset, top + inset, tile - inset * 2, tile - inset * 2, portraitRadius * tile);
          ctx.clip();
          ctx.fillStyle = portraits[card.attributes[0]] ?? portraits[0];
          ctx.fillRect(x, top, tile, tile);
          if (image && card.icon === 2) {
            ctx.drawImage(image, x, top, tile, tile);
          } else if (image) {
            const [col, row] = positionFor(card);
            ctx.drawImage(image, col * tile, row * tile, tile, tile, x, top, tile, tile);
          } else {
            ctx.fillStyle = '#182b27';
            ctx.font = 'bold 16px system-ui, sans-serif';
            ctx.fillText('No.' + id, x + tile / 2, top + tile / 2);
          }
          ctx.restore();
          for (const [column, row] of attributeFrames(card)) {
            ctx.drawImage(frames, column * tile, row * tile, tile, tile, x, top, tile, tile);
          }
        });
        ctx.fillStyle = '#383b43';
        ctx.fillRect(0, y + height - 1, canvas.width, 1);
        y += height;
      });
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('PNG encoding failed');
      const url = URL.createObjectURL(blob);
      const download = element('a');
      download.href = url;
      download.download = (snapshot.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[ .]+$/, '') || 'pad-tier') + '.png';
      document.body.append(download);
      download.click();
      download.remove();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    } catch {
      notify('PNGを作成できませんでした。');
    } finally {
      button.disabled = !state.ranks.some(rank => rank.ids.length);
    }
  }

  $('export-image').addEventListener('click', exportBoard);
  renderBoard();
  renderCatalog();
}
