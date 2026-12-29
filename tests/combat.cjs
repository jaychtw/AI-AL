// Run with node tests/combat.cjs. No browser, network or dependencies.
// Execute the shipped scripts unchanged. Observe the same menu labels, health
// readouts and win callback that the rest of the game sees.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = name => fs.readFileSync(path.join(__dirname, '..', 'src', name), 'utf8');
const combatScript = new vm.Script(source('combat.js') + '\nCombat;', {filename:'combat.js'});
const story = vm.runInNewContext(source('story.js') + '\nSTORY;');
const battles = story.flatMap(scene => scene.steps.filter(step => step.fight).map(step => ({
  loc:scene.loc, chapter:scene.chapter, party:[...scene.party], enemies:[...step.fight]
})));

// Only the DOM operations used by combat are needed. This records rendered
// text and dispatched actions. It deliberately makes no claims about layout.
class Element {
  constructor() {
    this.style = {};
    this.dataset = {};
    this.classList = { toggle() {} };
    this.children = [];
    this.fields = new Map();
    this.listeners = new Map();
    this.innerHTML = '';
  }
  get firstElementChild() { return this; }
  querySelector(selector) {
    if (!this.fields.has(selector)) this.fields.set(selector, new Element());
    return this.fields.get(selector);
  }
  setAttribute(name, value) { this[name] = value; }
  append(child) { this.children.push(child); }
  remove() {}
  replaceChildren() { this.innerHTML = ''; this.children = []; this.fields.clear(); }
  hasChildNodes() { return !!this.innerHTML || this.children.length > 0; }
  addEventListener(type, callback, {signal}) {
    this.listeners.set(type, callback);
    signal.addEventListener('abort', () => this.listeners.delete(type), {once:true});
  }
}

function harness() {
  const root = new Element(), sounds = [], wins = [], timers = new Map();
  let now = 0, nextID = 0;
  const combat = combatScript.runInNewContext({
    window:{}, AbortController,
    document:{getElementById:() => root, createElement:() => new Element()},
    setTimeout(callback, delay) {
      timers.set(++nextID, {callback, at:now + delay});
      return nextID;
    },
    clearTimeout:id => timers.delete(id)
  });
  // Advance animation and action timers in timestamp order, including the
  // continuations that start the next enemy action after a wait resolves.
  async function settle() {
    await Promise.resolve();
    for (let n = 0; timers.size; n++) {
      assert.ok(n < 120, 'action did not settle');
      const [id, timer] = [...timers.entries()].sort((a,b) => a[1].at - b[1].at)[0];
      timers.delete(id);
      now = timer.at;
      timer.callback();
      await Promise.resolve();
    }
  }
  const html = key => root.querySelector('.cb-' + key).innerHTML;
  const hp = () => [...html('party').matchAll(/class="cb-hp[^"]*">(\d+) \/ (\d+)/g)].map(m => +m[1]);
  return {
    combat, root, wins, sounds, html, hp, settle,
    start(index, options = {}) {
      combat.start({
        ...battles[index], lang:0, hp:{}, kits:3, sprite:id => id,
        sfx:name => sounds.push(name), win:(hp,kits) => wins.push({hp:{...hp}, kits}),
        ...options
      });
    },
    async press(...keys) {
      for (const key of keys) { combat.key(key); await settle(); }
    },
    async tap(dataset) {
      root.listeners.get('click')({target:{closest:() => ({dataset})}});
      await settle();
    }
  };
}

test('story contains the four tutorials and four party encounters in order', () => {
  assert.deepEqual(Array.from(battles, b => [b.loc, b.party.join(), b.enemies.join()]), [
    ['town','kevin','drone'], ['tula','patch','scarab'],
    ['factory','otto','drone'], ['city','venn','sentry'],
    ['plains','kevin,otto,patch,venn','drone,drone'],
    ['reach','kevin,otto,patch,venn','wolf,wolf'],
    ['factory','kevin,otto,patch,venn','drone,sentry,drone'],
    ['crash','kevin,otto,patch,venn','scarab,sentry,scarab']
  ]);
});

const lessons = [
  {skills:['Grit','毅力'], start:120, after:104},       // 84% reduction on a 100 hit
  {skills:['Stealth','潛行'], start:95, after:95},      // evade and reveal enemy HP
  {skills:['Solar','日光充能'], start:95, after:103},   // repair 70, then take 62
  {skills:['Analyze','解析'], start:140, after:95}     // strip shield and halve 90
];
for (const [i, lesson] of lessons.entries()) {
  test(lesson.skills[0] + ' is taught and resolves its solo encounter in both languages', async () => {
    for (const lang of [0,1]) {
      const h = harness(), id = battles[i].party[0];
      h.start(i, {lang, hp:{[id]:lesson.start}, reducedMotion:!!lang});
      assert.ok(h.html('info').includes(lesson.skills[lang]));
      assert.match(h.html('list'), /data-command="1" class="cb-on/);
      if (id === 'venn') assert.match(h.html('head'), /<svg/);
      await h.press('Enter');
      assert.deepEqual(h.hp(), [lesson.after]);
      assert.ok(h.sounds.includes(lesson.skills[0].toLowerCase()));
      if (id === 'venn') assert.doesNotMatch(h.html('head'), /<svg/);
      if (id === 'patch') {
        const foe = h.root.querySelector('.cb-actors').children[1];
        assert.match(foe.querySelector('.cb-tags').innerHTML, /cb-scan/);
      }
      await h.press('Enter');
      assert.ok(h.sounds.includes('win'));
      assert.equal(h.wins.length, 0, 'wait for manual victory dismissal');
      await h.press('z','z');
      assert.deepEqual(h.wins, [{hp:{[id]:lesson.after},kits:3}]);
      assert.equal(h.root.hidden, true);
    }
  });
}

for (const [i, expectedHP] of [
  [4,[116,186,95,116]], [5,[110,210,95,140]],
  [6,[30,192,95,122]], [7,[41,164,95,94]]
]) {
  test(battles[i].loc + ' squad victory with deliberate initiative and target selection', async () => {
    const h = harness(), trio = i >= 6;
    h.start(i, {lang:i%2});
    await h.press('ArrowRight');
    assert.match(h.html('info'), /Otto|奧托/);
    await h.press('ArrowLeft','1','h');
    assert.match(h.html('layer'), /On the road|戰鬥指南/);
    await h.press('Escape');
    assert.match(h.html('list'), /data-pick=/);
    await h.press('x');
    assert.match(h.html('info'), /Kevin|凱文/);

    // Switch to Venn, Analyze the shielded foe first, then charge the others.
    await h.press('ArrowLeft','2',trio?'2':'1','2','2','2');
    assert.match(h.html('head'), /Round 2|第 2 回合/);
    // Mark a second target, swing with Kevin and discharge Otto's area attack.
    await h.press('ArrowLeft','2',trio?'1':'2','1','1','1');
    if (i === 5) await h.press('1');
    if (trio) {
      await h.press('1','1','ArrowLeft','2','1');
      if (i === 7) await h.press('1');
    }
    assert.ok(h.sounds.includes('win'));
    assert.deepEqual(h.hp(), expectedHP);
    await h.press('Enter');
    assert.equal(h.wins.length, 1);
    assert.equal(h.wins[0].kits, 3);
    assert.deepEqual(battles[i].party.map(id => h.wins[0].hp[id]), expectedHP);
  });
}

test('retry refunds supplies and healing carries through to the win callback', async () => {
  const h = harness();
  h.start(0, {hp:{kevin:8,otto:122}, kits:1});
  await h.press('3','Enter'); // 8 + 90 cannot survive the opening charge.
  assert.ok(h.sounds.includes('lose'));
  assert.equal(h.wins.length, 0);
  await h.press('Enter');
  assert.deepEqual(h.hp(), [120]);
  assert.match(h.html('list'), /×1/);
  await h.press('1','3','Enter');
  assert.deepEqual(h.hp(), [78]);
  await h.press('3');
  assert.match(h.html('info'), /Out of field kits/);
  await h.press('1','1','Enter');
  assert.deepEqual(h.wins, [{hp:{kevin:34,otto:122},kits:0}]);
});

test('Defend recovers HP and absorbs damage without consuming kits', async () => {
  const h = harness();
  h.start(0, {hp:{kevin:70}});
  await h.press('4');
  assert.deepEqual(h.hp(), [58]); // +14, then 26 of 100
  assert.match(h.html('list'), /×3/);
});

test('a fallen ally can be revived with a single kit using pointer controls', async () => {
  const h = harness();
  h.start(5, {hp:{patch:1}, kits:2});
  for (let n=0; n<4; n++) await h.tap({foe:'0'});
  assert.equal(h.hp()[2], 0);
  await h.tap({command:'2'});
  await h.tap({hero:'2'});
  assert.equal(h.hp()[2], 90);
  assert.match(h.html('list'), /×1/);
});

test('closing mid-attack cancels the scene and discards rapid repeated input', async () => {
  const h = harness();
  h.start(0);
  h.combat.key('1');
  h.combat.key('4');
  h.combat.close();
  await h.settle();
  assert.equal(h.root.listeners.size, 0);
  assert.equal(h.root.hidden, true);
  assert.deepEqual(h.sounds, ['ok']);
  assert.equal(h.wins.length, 0);
});

test('200 seeded runs of mixed controls stay responsive with valid HP and kit counts', async () => {
  let seed = 1234;
  function pick(values) {
    seed = (seed * 16807) % 2147483647;
    return values[seed % values.length];
  }
  const h = harness();
  for (let run=0; run<200; run++) {
    const battle = pick([4,5,6,7]);
    h.start(battle, {lang:run%2, kits:run%4, reducedMotion:run%3===0});
    for (let move=0; move<60; move++) {
      const menu = h.html('list');
      assert.doesNotMatch(menu + h.html('party'), /NaN|undefined|×-/);
      assert.equal(h.hp().length, 4);
      h.hp().forEach((n,i) => assert.ok(n >= 0 && n <= [120,210,95,140][i]));
      if (h.html('layer')) break;
      assert.match(menu, /data-(command|pick)=/, 'control should return after each action');
      if (menu.includes('data-pick')) {
        await h.press(pick(['ArrowDown','Enter','Enter','x']));
      } else if (pick([0,1,2]) === 0) {
        const actors = h.root.querySelector('.cb-actors').children;
        await h.tap(pick(actors.filter(a => !a.disabled)).dataset);
      } else {
        await h.press(pick(['1','1','2','2','3','4','ArrowLeft','d','Enter']));
      }
    }
    h.combat.close();
  }
});
