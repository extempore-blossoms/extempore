import {branding, categories, demo, questions} from './bank.mjs';
import {clock, draw, eligible, initial, readState, validateBank} from './engine.mjs';

const byId = id => document.getElementById(id);
const stage = byId('stage');
const panel = byId('panel');
const confirm = byId('confirm');
const settings = byId('settings');
const key = 'extempore.v1.' + location.pathname + (demo ? '.demo' : '.official');
const read = () => readState(localStorage, key, questions, categories);
const remaining = state => eligible(questions, state.used);
let state;
let bankValid = false;
let busy = false;
let audio;
let timeMarkup = '';
let notifiedRound;

function notice(message = '') {
  const element = byId('notice');
  element.hidden = !message;
  element.textContent = message;
}

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(text, action, style) {
  const element = node('button', text, style);
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
}

function actions(...buttons) {
  const row = node('div', '', 'actions');
  row.append(...buttons);
  return row;
}

function asset(target, path, alt, missing, link) {
  const fallback = () => target.replaceChildren(node('div', missing, 'asset-empty'));
  if (!path) return fallback();
  const img = node('img');
  img.alt = alt;
  img.addEventListener('error', fallback, {once: true});
  if (link && /^https:\/\/chat\.whatsapp\.com\//i.test(link)) {
    const anchor = node('a');
    anchor.href = link;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.append(img);
    target.replaceChildren(anchor);
  } else {
    target.replaceChildren(img);
  }
  img.src = path;
}

async function update(reducer, {reset = false, moveFocus = true, expected = state} = {}) {
  if (!bankValid || busy) return false;
  busy = true;
  let saved = false;
  const commit = () => {
    if (!reset && state?.used.length && localStorage.getItem(key) === null) {
      throw new Error('Competition storage was cleared.');
    }
    const latest = reset ? state ?? initial() : read();
    if (!reset && JSON.stringify(expected) !== JSON.stringify(latest)) {
      state = latest;
      return;
    }
    const next = reducer(latest);
    if (next === latest) return;
    localStorage.setItem(key, JSON.stringify(next));
    state = next;
    saved = true;
  };
  try {
    if (navigator.locks) await navigator.locks.request(key, commit);
    else commit();
    notice(demo ? 'Demo session · sample questions and temporary branding' : '');
    if (moveFocus || !saved) {
      render();
      if (!panel.open && !confirm.open) stage.focus();
    }
  } catch {
    notice('Competition storage is unavailable or damaged. Changes could not be saved.');
  } finally {
    busy = false;
  }
  return saved;
}

function tone(notes) {
  try {
    if (!audio || audio.state !== 'running') return;
    for (const [i, frequency] of notes.entries()) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      const start = audio.currentTime + i * .11;
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(.1, start);
      gain.gain.exponentialRampToValueAtTime(.001, start + .16);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(start);
      oscillator.stop(start + .17);
    }
  } catch {
    // Audio is optional and can be blocked by browser settings.
  }
}

function unlockSound() {
  if (!state?.prefs.sound) return;
  try {
    audio ??= new AudioContext();
    void audio.resume().catch(() => {});
  } catch {
    // The competition can run without audio.
  }
}

function startDraw() {
  unlockSound();
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  void update(current => draw(current, questions, Date.now(), current.prefs.animation && !reduceMotion ? 1400 : 0))
    .then(saved => { if (saved && state.prefs.sound) tone([440, 554, 660]); });
}

function render() {
  timeMarkup = '';
  stage.replaceChildren();
  if (!state) {
    stage.append(node('h2', 'Competition unavailable'));
    return;
  }
  if (state.round) {
    renderRound();
    return;
  }
  const available = remaining(state);
  if (!available.length) {
    stage.append(node('h2', 'ALL QUESTIONS HAVE BEEN ALLOCATED'),
      node('p', 'Open Settings to start a new competition session.'));
    return;
  }
  if (state.mode === null) {
    stage.append(node('h2', 'How will you draw?'), actions(
      button('Random question', () => update(current => ({...current, mode: 'random'})), 'primary'),
      button('Choose your category', () => update(current => ({...current, mode: 'category'})))
    ));
    return;
  }
  stage.append(node('h2', state.mode === 'random' ? 'Random question' : 'Choose your category'));
  if (state.mode === 'category') {
    const grid = node('div', '', 'categories');
    for (const category of categories) {
      const choice = button(category.name, () => update(current => ({...current, category: category.id})));
      choice.disabled = !available.some(question => question.category === category.id);
      if (choice.disabled) choice.append(node('small', 'Exhausted'));
      choice.setAttribute('aria-pressed', String(state.category === category.id));
      grid.append(choice);
    }
    stage.append(grid);
  }
  const pull = button('Draw your question', startDraw, 'primary');
  pull.disabled = state.mode === 'category' && state.category === null;
  stage.append(actions(button('Back', () => update(current => ({...current, mode: null, category: null}))), pull));
}

function format(seconds) {
  return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
}

function renderRound() {
  const round = state.round;
  const timing = clock(round, Date.now());
  if (timing.phase === 'reveal') {
    const reel = node('div', '?', 'reel');
    reel.setAttribute('aria-hidden', 'true');
    stage.append(reel, node('h2', 'Drawing your question…'));
    stage.dataset.phase = 'reveal';
    return;
  }
  const question = questions.find(item => item.id === round.id);
  const prompt = node('p', question.text, 'question');
  prompt.style.setProperty('--question-size', Math.max(2.2, 5.7 - question.text.length / 115) + 'vw');
  stage.dataset.phase = timing.phase;
  stage.append(node('h2', 'Your question', 'kicker'), prompt);
  const controls = [];
  if (round.timed) {
    const timer = node('p', '', 'clock');
    timer.id = 'timer';
    timer.setAttribute('role', 'timer');
    const status = node('p', '', 'time-status');
    status.id = 'timing-status';
    status.setAttribute('aria-live', 'polite');
    stage.append(timer, status);
    if (timing.phase === 'prep') {
      controls.push(button('Start speaking', () => update(current => {
        const now = Date.now();
        if (clock(current.round, now).phase !== 'prep') return current;
        return {...current, round: {...current.round, speakingAt: now}};
      }), 'primary'));
    }
    if (timing.phase === 'speaking') {
      controls.push(button('End speech', () => update(current => ({
        ...current, round: {...current.round, endedAt: Date.now()}
      })), 'primary'));
    }
    renderTime(timing);
  }
  if (timing.phase === 'ended' || timing.phase === 'untimed') {
    controls.push(button('Next participant', () => update(current => ({
      ...current, round: null, mode: null, category: null
    })), 'primary'));
  }
  stage.append(actions(...controls));
}

function renderTime(timing) {
  const caption = {
    prep: 'Preparation', speaking: 'Speaking', ended: 'Speech ended'
  }[timing.phase];
  if (!caption) return;
  const status = [caption, timing.limit ? 'Time limit reached' :
    timing.minimum ? 'Minimum speaking time reached' : '', timing.overtime ? 'Overtime +' + format(timing.overtime) : '']
    .filter(Boolean).join(' · ');
  const value = format(timing.seconds);
  if (timeMarkup !== value + status) {
    byId('timer').textContent = value;
    const statusElement = byId('timing-status');
    if (statusElement.textContent !== status) statusElement.textContent = status;
    statusElement.classList.toggle('limit', Boolean(timing.limit));
    timeMarkup = value + status;
  }
  if (timing.limit && timing.phase === 'speaking' && notifiedRound !== state.round.id) {
    notifiedRound = state.round.id;
    if (state.prefs.sound) tone([660, 440, 330]);
  }
}

function showSettings() {
  const title = node('h2', 'Competition settings');
  title.id = 'panel-title';
  const fullscreen = button(document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
      fullscreen.textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen';
    } catch {
      fullscreen.textContent = 'Fullscreen unavailable';
    }
  });
  panel.replaceChildren(title, fullscreen);
  if (state) {
    for (const [key, label] of Object.entries({sound: 'Sound effects', animation: 'Reveal animations', timer: 'Timer for future draws'})) {
      const wrapper = node('label', label);
      const input = node('input');
      input.type = 'checkbox';
      input.checked = state.prefs[key];
      input.addEventListener('change', async () => {
        const enabled = input.checked;
        const saved = await update(current => ({...current, prefs: {...current.prefs, [key]: enabled}}), {moveFocus: false});
        if (!saved) input.checked = state.prefs[key];
      });
      wrapper.append(input);
      panel.append(wrapper);
    }
    const available = remaining(state);
    panel.append(node('h3', 'Competition statistics'),
      node('p', questions.length + ' total · ' + state.used.length + ' allocated · ' + available.length + ' remaining'));
    const list = node('ul');
    for (const category of categories) {
      const item = node('li');
      item.append(node('span', category.name), node('strong', String(available.filter(question => question.category === category.id).length)));
      list.append(item);
    }
    panel.append(list);
  }
  const reset = button('Reset all questions', showReset, 'danger');
  reset.disabled = !bankValid;
  panel.append(actions(reset, button('Close', () => panel.close())));
  panel.showModal();
}

function showReset() {
  const title = node('h2', 'Reset competition?');
  title.id = 'reset-title';
  const cancel = button('Cancel', () => confirm.close());
  const proceed = button('Confirm Reset', async () => {
    if (await update(current => initial(current.prefs), {reset: true})) {
      notifiedRound = undefined;
      confirm.close();
      panel.close();
      stage.focus();
    } else {
      byId('reset-error').textContent = 'Reset could not be saved. Check browser storage and try again.';
    }
  }, 'danger');
  const error = node('p');
  error.id = 'reset-error';
  error.setAttribute('role', 'alert');
  confirm.replaceChildren(title,
    node('p', 'Are you sure you want to reset the competition? All 100 questions will become available again, including previously allocated questions.'),
    error, actions(cancel, proceed));
  confirm.showModal();
  cancel.focus();
}

asset(byId('poster'), branding.poster, 'Official Extempore event poster', 'Event poster pending');
asset(byId('qr'), branding.qr, 'WhatsApp group QR code', 'WhatsApp QR pending', branding.invite);
settings.addEventListener('click', showSettings);
try {
  validateBank(questions, categories);
  bankValid = true;
  state = read();
  if (demo) notice('Demo session · sample questions and temporary branding');
} catch (error) {
  notice(bankValid ? 'Saved competition data is unavailable. Check browser storage or use Settings to reset explicitly.' : error.message);
}
render();

setInterval(() => {
  if (!state?.round) return;
  const timing = clock(state.round, Date.now());
  if (stage.dataset.phase !== timing.phase) render();
  else renderTime(timing);
}, 125);

window.addEventListener('storage', event => {
  if (event.key !== key && event.key !== null) return;
  if (!bankValid) return;
  if (event.newValue === null) {
    notice('Competition storage was cleared externally. The open session has been preserved. Use Settings to reset explicitly.');
    return;
  }
  try {
    state = read();
    render();
  } catch {
    notice('Updated competition data could not be read safely.');
  }
});

if (location.protocol !== 'file:' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', {type: 'module'}).catch(() => {
    if (!demo) notice('Offline caching is unavailable. Keep the local backup ready.');
  });
}
