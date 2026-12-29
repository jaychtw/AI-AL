// node tests/journey.cjs — offline integration test of both complete journeys.
// Inputs go through game.js key/click listeners and field.js pathfinding. The
// stand-ins provide DOM events, silent audio, drawing surfaces and a clock.
// This tests game flow, not browser layout, graphics or audio quality.
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const read = name => readFileSync(join(__dirname,'..',name), 'utf8');
const scripts = [...read('index.html').matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);

async function boot(language, storage) {
  const ids = new Map(), timers = new Map(), frames = [];
  let time = 0, serial = 0;
  const noop = () => {};
  const context2d = new Proxy({}, { get:(obj,key) => obj[key] ?? noop });
  class Element {
    constructor() {
      this.listeners = new Map();
      this.classList = {add:noop, remove:noop, toggle:noop};
      this.dataset = {};
      this.style = {};
      this.innerHTML = '';
    }
    set innerHTML(value) {
      this.html = value;
      this.children = [];
      this.parts = new Map();
      this.buttons = null;
    }
    get innerHTML() { return this.html; }
    get firstElementChild() { return this; }
    getContext(type) { return type === '2d' ? context2d : null; }
    setAttribute(name,value) { this[name] = value; }
    hasChildNodes() { return Boolean(this.html || this.children.length); }
    append(...children) { this.children.push(...children); }
    replaceChildren() { this.innerHTML = ''; }
    remove() {}
    addEventListener(type,callback,options) {
      this.listeners.set(type,callback);
      options?.signal?.addEventListener('abort', () => this.listeners.delete(type), {once:true});
    }
    emit(type,event) { this.listeners.get(type)?.(event); }
    querySelector(name) {
      if (!this.parts.has(name)) this.parts.set(name,new Element());
      return this.parts.get(name);
    }
    // Only game.js menu controls use this selector API. Field buttons are
    // actual append() calls with their own onclick and navigation handlers.
    querySelectorAll(selector) {
      const container = {
        '#opening button':'title', '.options button':'talk', '.dial':'overlay',
        '.map-go':'overlay', '.end button':'overlay', '.dialog button:not(.x)':'overlay'
      }[selector];
      if (!container) return [];
      return byId(container).actions().filter(b => {
        if (selector === '.dial') return b.dataset.act.startsWith('dial');
        if (selector === '#opening button') return !/^(lang|sound|fullscreen)$/.test(b.dataset.act);
        return !b.className.split(' ').includes('x');
      });
    }
    actions() {
      if (!this.buttons) this.buttons = [...this.html.matchAll(/<button data-act="([^"]+)" class="([^"]*)"/g)].map(m => {
        const button = new Element();
        button.dataset.act = m[1];
        button.className = m[2];
        button.closest = sel => sel === '[data-act]' || sel === 'button' ? button : null;
        button.click = () => byId('stage').emit('click',{target:button});
        return button;
      });
      return this.buttons;
    }
    focus() { document.activeElement = this; }
    matches() { return false; }
  }
  function byId(id) {
    if (!ids.has(id)) ids.set(id,new Element());
    return ids.get(id);
  }
  const document = Object.assign(new Element(), {
    getElementById:byId, createElement:() => new Element(), documentElement:new Element()
  });
  const window = new Element();
  const context = vm.createContext({
    window, document, navigator:{language}, console, AbortController,
    localStorage:{getItem:key => storage.get(key) ?? null, setItem:(key,value) => storage.set(key,value)},
    performance:{now:() => time}, requestAnimationFrame:callback => frames.push(callback),
    matchMedia:q => ({matches:q.includes('reduced-motion') && language === 'zh-TW'}),
    Image:class { async decode() { read(this.src); } },
    setTimeout(callback,delay = 0) {
      timers.set(++serial,{callback,at:time+delay});
      return serial;
    },
    clearTimeout:id => timers.delete(id)
  });
  for (const filename of scripts) {
    let code = read(filename);
    if (filename.endsWith('/game.js')) {
      // A read-only observation point. Gameplay functions stay private and
      // cannot be invoked by the test to bypass any part of progression.
      const end = code.lastIndexOf('})();');
      assert.ok(end > 0);
      code = code.slice(0,end) +
        'window.inspect = () => JSON.stringify({mode,save,carrying});' + code.slice(end);
    }
    vm.runInContext(code, context, {filename});
  }
  const state = () => JSON.parse(window.inspect());
  const story = JSON.parse(vm.runInContext('JSON.stringify(STORY)',context));
  function frame() {
    time += 80;
    for (const callback of frames.splice(0)) callback(time);
  }
  async function flush() {
    await Promise.resolve();
    for (let n=0; timers.size; n++) {
      assert.ok(n < 250,'stalled action');
      const [id,timer] = [...timers].sort((a,b) => a[1].at - b[1].at)[0];
      while (time < timer.at) frame();
      timers.delete(id);
      timer.callback();
      await Promise.resolve();
    }
  }
  async function key(...keys) {
    for (const key of keys) {
      window.emit('keydown',{key,preventDefault:noop});
      window.emit('keyup',{key});
      await flush();
    }
  }
  async function click(id) {
    const button = ['title','overlay','talk'].flatMap(id => byId(id).actions()).find(b => b.dataset.act === id);
    assert.ok(button, 'missing button '+id+' in '+state().mode);
    button.click();
    await flush();
  }
  async function walk(extra = -1) {
    const buttons = byId('field').children;
    const goal = extra < 0 ? buttons.find(b => b.id === 'objective') :
      buttons.filter(b => b.className.startsWith('target '))[extra+1];
    assert.ok(goal, 'missing field target');
    goal.onclick();
    for (let n=0; n<150 && state().mode==='field'; n++) frame();
    await flush();
    assert.notEqual(state().mode,'field','unreachable target '+JSON.stringify(state()));
  }
  // Finish all image decoding jobs before pressing any keys.
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state().mode,'title');
  return {story,state,frame,key,click,walk,html:id=>byId(id).innerHTML,
    result:()=>byId('combat').querySelector('.cb-layer').innerHTML};
}

const solutions = {
  '2:tula:3':'13',           // including an initial miss to test feedback
  '3:factory:1':'112333',
  '4:city:1':'2132',        // reset on a wrong first pulse
  '7:ridge:1':'112223'
};
async function win(game, encounter) {
  const {key,state,result} = game;
  assert.equal(state().mode,'battle');
  if (encounter < 4) {
    await key('Enter','Enter'); // signature command, then the empowered hit
  } else {
    const trio = encounter >= 6;
    // Analyze first, charge up, mark a second target and hit the whole line.
    await key('ArrowLeft','2',trio?'2':'1','2','2','2');
    await key('ArrowLeft','2',trio?'1':'2','1','1','1');
    if (encounter === 5) await key('1');
    if (trio) {
      await key('1','1','ArrowLeft','2');
      for (let n=0; n<3 && !result(); n++) await key('1');
    }
  }
  assert.match(result(), /The way is clear|前路已通/, 'battle '+encounter);
  await key('Enter');
  assert.notEqual(state().mode,'battle');
}

for (const [lang,locale] of ['en-US','zh-TW'].entries()) {
  test(locale+' • start, save, reload, four puzzles, eight battles and epilogue', async () => {
    const storage = new Map(), puzzles = [], marks = [], pages = [];
    let game = await boot(locale,storage), fights = 0, discoveries = 0;
    const {story} = game;
    const check = mode => assert.equal(game.state().mode,mode,
      'expected '+mode+' at '+JSON.stringify(game.state()));
    async function readPages() {
      for (let n=0; game.state().mode === 'talk'; n++) {
        assert.ok(n < 30, 'stalled dialogue');
        const html = game.html('talk');
        assert.doesNotMatch(html,/undefined|NaN/);
        const line = html.match(/class="speech">([^<]+)/)?.[1];
        assert.match(line, lang ? /[\u3400-\u9fff]/ : /[a-z]/i);
        pages.push(line);
        game.frame();
        await game.key('z');
      }
    }
    assert.ok(game.html('title').includes(lang?'開始新旅程':'New Game'));
    await game.key('Enter');
    for (const [i,scene] of story.entries()) {
      check('atlas');
      assert.ok(game.html('overlay').includes(scene.title[lang]));
      assert.equal(game.state().save.i,i);
      await game.key('Enter');
      await readPages();
      check('field');
      if (i === 0) {
        await game.key('m'); check('atlas');
        await game.key('Escape','Escape'); check('dialog');
        await game.click('world'); check('atlas');
        await game.key('Escape','Escape'); check('field');
      }
      for (const [j,extra] of scene.extras.entries()) {
        const kits = game.state().save.kits;
        await game.walk(j);
        await readPages(); check('field');
        assert.equal(game.state().save.visited.length,++discoveries);
        assert.equal(game.state().save.kits,kits+(extra.give||0));
        if (extra.give) {
          await game.walk(j);
          await readPages();
          assert.equal(game.state().save.kits,kits+extra.give,'no duplicate rewards');
        }
      }
      for (const [step,task] of scene.steps.entries()) {
        check('field');
        assert.equal(game.state().save.step,step);
        const beat = [scene.chapter,scene.loc,step].join(':');
        await game.walk();
        if (beat === '1:town:1') {
          await readPages(); check('field');
          assert.equal(game.state().carrying,true);
          await game.key('Escape');
          await game.click('quit'); check('title');
          // Recreate the whole VM with only localStorage retained.
          game = await boot(locale,storage);
          await game.key('Enter'); check('field');
          assert.equal(game.state().carrying,true, 'crate survives reloading');
          await game.walk();
        }
        if (game.state().mode === 'puzzle') {
          assert.ok(solutions[beat],'unexpected puzzle at '+beat);
          puzzles.push(beat);
          await game.click('skip'); check('puzzle');
          await game.key(...solutions[beat]); check('talk');
        }
        await readPages();
        if (task.choice) {
          check('choose');
          const option = task.choice.options[lang];
          assert.ok(game.html('talk').includes(option.label[lang]));
          await game.key(String(lang+1));
          marks.push(option.mark);
          await readPages();
        }
        if (task.fight) {
          await win(game,fights++);
          await readPages();
        }
      }
    }
    check('ending');
    const save = game.state().save;
    assert.equal(story.length,14);
    assert.equal(fights,8);
    assert.deepEqual(puzzles,Object.keys(solutions));
    assert.deepEqual(save.marks,marks);
    assert.equal(marks.length,6);
    assert.equal(save.visited.length,discoveries);
    assert.equal(save.done,true);
    assert.match(pages.at(-1),/Patch sits quietly on watch|補丁靜靜坐著/);
    assert.match(game.html('overlay'),/The End|全劇終/);
    await game.key('Enter'); check('title');
    await game.click('practice');
    await win(game,4); check('title');
    await game.click('continue'); check('ending');
    assert.deepEqual(game.state().save,save,'practice leaves the final checkpoint intact');
  });
}
