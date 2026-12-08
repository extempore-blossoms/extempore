export const initial = (prefs = {animation: true, timer: true, sound: false}) => ({
  used: [], mode: null, category: null, round: null, prefs
});

export function validateBank(questions, categories) {
  const ids = new Set(categories.map(category => category.id));
  if (ids.size !== 10 || categories.length !== 10 || categories.some(category => !category.id || !category.name?.trim())) {
    throw new Error('The bank must contain 10 named categories with unique IDs.');
  }
  if (questions.length !== 100 || new Set(questions.map(question => question.id)).size !== 100 ||
    questions.some(question => !question.id || !ids.has(question.category) || !question.text?.trim()) ||
    [...ids].some(id => !questions.some(question => question.category === id))) {
    throw new Error('The bank must contain 100 valid questions with unique IDs across all 10 categories.');
  }
}

export function eligible(questions, used, category = null) {
  const consumed = new Set(used);
  return questions.filter(question => !consumed.has(question.id) && (category === null || question.category === category));
}

function uniformIndex(length) {
  const limit = 2 ** 32 - (2 ** 32 % length);
  const sample = new Uint32Array(1);
  do {
    crypto.getRandomValues(sample);
  } while (sample[0] >= limit);
  return sample[0] % length;
}

export function draw(state, questions, now, delay, choose = uniformIndex) {
  if (state.round || !state.mode || (state.mode === 'category' && state.category === null)) return state;
  const pool = eligible(questions, state.used, state.mode === 'category' ? state.category : null);
  if (!pool.length) return state;
  const id = pool[choose(pool.length)].id;
  return {...state, used: [...state.used, id], round: {
    id, revealAt: now + delay, timed: state.prefs.timer, speakingAt: null, endedAt: null
  }};
}

export function clock(round, now) {
  if (!round || now < round.revealAt) return {phase: 'reveal'};
  if (!round.timed) return {phase: 'untimed'};
  const preparationEnds = round.revealAt + 60000;
  const start = round.speakingAt ?? preparationEnds;
  if (now < start) return {phase: 'prep', seconds: Math.ceil((start - now) / 1000)};
  const elapsed = Math.floor((Math.max(start, round.endedAt ?? now) - start) / 1000);
  return {phase: round.endedAt === null ? 'speaking' : 'ended', seconds: Math.min(elapsed, 120),
    minimum: elapsed >= 60, limit: elapsed >= 120, overtime: Math.max(0, elapsed - 120)};
}

export function readState(storage, key, questions, categories) {
  const raw = storage.getItem(key);
  if (raw === null) return initial();
  const state = JSON.parse(raw);
  const known = new Set(questions.map(question => question.id));
  const {used, mode, category, round, prefs} = state;
  if (!Array.isArray(used) || new Set(used).size !== used.length || used.some(id => !known.has(id)) ||
      ![null, 'random', 'category'].includes(mode) ||
      !(category === null || (mode === 'category' && categories.some(item => item.id === category))) ||
      !['timer', 'animation', 'sound'].every(pref => typeof prefs?.[pref] === 'boolean') ||
      !(round === null || (used.includes(round?.id) && Number.isFinite(round.revealAt) &&
        typeof round.timed === 'boolean' && [round.speakingAt, round.endedAt].every(value => value === null || Number.isFinite(value))))) {
    throw new Error('Saved competition data could not be read safely.');
  }
  return state;
}
