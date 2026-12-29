// Run with "node tests/campaign.cjs". No install, browser, or network required.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file));
const source = file => read('src/' + file + '.js').toString();
const { STORY, NAMES, PLACES } = Function(source('story') + '\nreturn { STORY, NAMES, PLACES }')();

const assets = new Set();
function art(id) {
  if (!assets.has(id)) {
    const bytes = read('assets/' + id + '.webp');
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF', id);
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', id);
    assert.equal(bytes.readUInt32LE(4) + 8, bytes.length, 'Truncated asset: ' + id);
    assets.add(id);
  }
  return id;
}
function pair(value, context) {
  assert.equal(value?.length, 2, context);
  for (const text of value) assert(typeof text === 'string' && text.trim(), context);
  assert.match(value[0], /[a-z]/i, context);
  assert.match(value[1], /[\u3400-\u9fff]|^AL$/, context);
}
function point([x, y]) {
  assert(Number.isInteger(x) && x >= 0 && x < 20, 'Invalid x=' + x);
  assert(Number.isInteger(y) && y >= 0 && y < 8, 'Invalid y=' + y);
}
const heroes = ['kevin', 'otto', 'patch', 'venn'];
for (const id of heroes) { art(id + '-up'); art(id + '-step'); }
for (const id of ['cover', 'map', 'ship', 'end', 'transfer', 'farewell']) art(id);
const marks = new Set(), references = new Set(), lines = new Set(), choices = [], fights = [];
function page(dialogue) {
  assert(dialogue?.length, 'Empty page');
  for (const line of dialogue) {
    const [who, en, zh, condition] = line;
    lines.add(line);
    if (who !== '') pair(typeof who === 'string' ? NAMES[who] : who, 'Speaker: ' + who);
    pair([en, zh], 'Dialogue: ' + en);
    if (condition) {
      const key = condition.replace(/^!/, '');
      assert(marks.has(key), 'Condition before choice: ' + condition);
      references.add(key);
    }
  }
}
assert.deepEqual(STORY.map(s => s.chapter), [1,1,2,3,4,5,5,5,6,6,7,7,7,8]);
assert.deepEqual(STORY.map(s => s.day), [0,0,1,1,3,3,6,10,12,12,18,23,30,0]);
assert.deepEqual(STORY.map(s => s.loc), [
  'orphanage','town','tula','factory','city','city','plains','reach',
  'outpost','server','factory','crash','ridge','epilogue'
]);
for (const s of STORY) {
  const solo = ['kevin', 'patch', 'otto', 'venn'][s.chapter - 1];
  assert.deepEqual(s.party, solo ? [solo] : s.chapter === 8 ? ['elder', 'patch'] : heroes);
  s.party.forEach(art);
  art(s.loc);
  pair(PLACES[s.loc], s.loc);
  pair(s.title, 'Chapter ' + s.chapter);
  page(s.intro);
  point(s.start);
  const positions = new Set([String(s.start)]);
  for (const action of [...s.extras, ...s.steps]) {
    point(action.at);
    const key = String(action.at);
    assert(!positions.has(key), 'Duplicate target in ' + s.loc + ': ' + key);
    positions.add(key);
    if (action.sprite) art(action.sprite);
    if (s.steps.includes(action)) pair(action.goal, 'Task in ' + s.loc);
    pair(action.label, 'Action in ' + s.loc);
    page(action.lines);
    if (action.fight) {
      assert(action.fight.length >= 1 && action.fight.length <= 3);
      for (const id of action.fight) {
        assert(['drone','scarab','sentry','wolf'].includes(id), id);
        art(id);
      }
      fights.push(s.party.join(','));
    }
    if (action.choice) {
      choices.push(action.choice.options);
      assert(action.choice.options.length >= 2);
      for (const option of action.choice.options) {
        pair(option.label, 'Option in ' + s.loc);
        assert(option.mark && !marks.has(option.mark), 'Repeated or missing mark: ' + option.mark);
        marks.add(option.mark);
        page(option.lines);
      }
    }
    if (action.after) page(action.after);
  }
}
assert.deepEqual(fights.slice(0, 4), ['kevin', 'patch', 'otto', 'venn']);
assert.deepEqual(fights.slice(4), Array(4).fill(heroes.join(',')));
assert.deepEqual(references, marks, 'A choice lost its later callback');

// Mark every line actually reached. A misspelled negation or two mutually
// exclusive requirements must not silently turn a whole speech into a blank.
const reached = new Set();
const routes = choices.reduce((paths, options) => paths.flatMap(p => options.map(o => [...p, o])), [[]]);
assert.equal(routes.length, 64);
for (const route of routes) {
  const taken = new Set();
  function show(dialogue) {
    const visible = dialogue.filter(([, , , tag]) =>
      !tag || (tag[0] === '!' ? !taken.has(tag.slice(1)) : taken.has(tag)));
    assert(visible.length, 'Empty branch after ' + [...taken].join(', '));
    visible.forEach(line => reached.add(line));
  }
  for (const scene of STORY) {
    show(scene.intro);
    for (const action of [...scene.extras, ...scene.steps]) {
      show(action.lines);
      if (action.choice) {
        const option = route[taken.size];
        taken.add(option.mark);
        show(option.lines);
      }
      if (action.after) show(action.after);
    }
  }
  assert.equal(taken.size, choices.length);
}
assert.equal(reached.size, lines.size, 'Unreachable dialogue');

// Drive the actual field pathfinder with a minimal in-memory drawing surface.
// Each walkthrough visits all optional stops before tackling the main task.
const noop = () => {};
const ctx = new Proxy({}, {get: (obj, key) => obj[key] ?? noop});
const element = () => ({
  style: {}, append: noop, setAttribute: noop, replaceChildren: noop, addEventListener: noop,
  firstElementChild: {getContext: () => ctx}, querySelector: () => ({style: {}})
});
const document = { getElementById: element, createElement: element };
const makeField = Function('document', 'NAMES', 'PLACES', 'Sound', source('field') + '\nreturn makeField')(
  document, NAMES, PLACES, {play: noop});
let paths = 0;
for (const lang of [0, 1]) {
  let arrived, clock = 0;
  const field = makeField({
    art, pictures: Object.fromEntries([...assets].map(id => [id, id])),
    localize: p => p[lang], word: (...p) => p[lang], isQuiet: () => true, isPlaying: () => true,
    onUse: index => { arrived = index; }, onMenu: noop, onAtlas: noop
  });
  for (const [i, scene] of STORY.entries()) {
    const state = {i, pos: scene.start.slice(), visited: []};
    function visit(index) {
      arrived = null;
      field.seek(index);
      for (let tick = 0; tick < 200 && arrived === null; ++tick) field.update(clock += .1, .1);
      assert.equal(arrived, index, 'Unreachable ' + [scene.loc, state.step, index]);
      point(state.pos);
      paths++;
    }
    for (const [step, action] of scene.steps.entries()) {
      state.step = step;
      field.setup(scene, state);
      if (!step) scene.extras.forEach((_, j) => visit(j + 1));
      visit(0);
      if (scene.loc === 'town' && action.sprite === 'crate') {
        field.setup(scene, state, true);
        visit(0);
      }
    }
  }
}
console.log('Campaign OK · ' + STORY.length + ' scenes · ' + routes.length + ' choice paths · ' +
  lines.size + ' bilingual lines · ' + paths + ' field interactions · ' + assets.size + ' WebP files');
