// Insight, ranks and the decay of repeated awards.
// Every tunable number here lives in config.json → "insight" and "ranks".

export function rankFor(total, config) {
  let best = config.ranks[0];
  for (const r of config.ranks) if (total >= r.at) best = r;
  return best;
}

export function nextRank(total, config) {
  for (const r of config.ranks) if (total < r.at) return r;
  return null;
}

export function rankAtLeast(state, config, n) {
  return rankFor(state.insight.total, config).n >= n;
}

export function unlocked(state, config, feature) {
  const need = config.unlocks[feature];
  if (need == null) return true;
  return rankFor(state.insight.total, config).n >= need;
}

function channelName(config, channel) {
  return config.insight.channelNames[channel] || channel;
}

// Award Insight. Options:
//   key       unique award key (repeatable awards decay each time they are paid)
//   base      base XP before modifiers
//   channel   "cultivation" | "market" | "workshop"
//   label     what the player is told they earned it for (never names an ailment)
//   decay     default true
//   once      default false; a once-only award is keyed in state.flags.once
//   multiplier extra multiplier (early catch, learned-species trickle, theme)
// Returns { xp, base, channel, label, rankUp } — xp may be 0.
export function award(state, config, opts) {
  const rankBefore = rankFor(state.insight.total, config);
  const { key, base, channel, label } = opts;
  const decay = opts.decay !== false;
  const once = opts.once === true;
  const multiplier = opts.multiplier == null ? 1 : opts.multiplier;
  if (!key || !config.insight.channels.includes(channel)) return { xp: 0, channel, label, rankUp: null };

  state.awards = state.awards || {};
  state.flags = state.flags || {};
  state.flags.once = state.flags.once || {};
  let factor = 1;
  if (once) {
    if (state.flags.once[key]) return { xp: 0, channel, label, rankUp: null };
    state.flags.once[key] = true;
  } else if (decay) {
    const count = state.awards[key] || 0;
    const { repeatedAwardFactor, minimumFactor } = config.insight.decay;
    factor = Math.max(minimumFactor, Math.pow(repeatedAwardFactor, count));
    state.awards[key] = count + 1;
  }
  const xp = Math.max(0, Math.round(base * multiplier * factor));
  if (xp > 0) {
    state.insight.total += xp;
    state.insight.byChannel[channel] += xp;
    state.insight.log.push({ day: state.day, xp, base, channel, label });
    if (state.insight.log.length > 40) state.insight.log.splice(0, state.insight.log.length - 40);
  }
  const rankAfter = rankFor(state.insight.total, config);
  let rankUp = null;
  if (rankAfter.n > rankBefore.n) {
    rankUp = rankAfter;
    state.journal.push({ day: state.day, kind: 'rank', text: `Rank ${rankAfter.n} — ${rankAfter.name}. ${rankAfter.opens}` });
  }
  return { xp, base, channel: channelName(config, channel), label, rankUp };
}

// The "learned species" trickle: after N successful treatments of a species,
// diagnosis and treatment awards for that species pay only a fraction.
export function learnedMultiplier(state, config, speciesId) {
  const c = config.insight.cultivation;
  const n = (state.learned && state.learned[speciesId]) || 0;
  return n >= c.learnedAfter ? c.learnedFactor : 1;
}
